import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdventureBlueprint,
  Campaign,
  CharacterEntity,
  DndDatabase,
  PartyGroup,
  PlayInstance,
  SfxItem,
  Asset,
} from './types/dnd';
import { SEED_DATABASE } from './data/seedData';
import { getBuiltInSfxCatalog } from './data/sfxCatalog';
import { storageRepository } from './services/storageRepository';
import { soundboardEngine } from './services/audioEngine';
import { useLanguage } from './i18n/LanguageContext';
import { collectLabels } from './services/labels';
import { DashboardView } from './components/DashboardView';
import { AdventureStudioView } from './components/AdventureStudioView';
import { LiveSessionConsole } from './components/LiveSessionConsole';
import { CharactersView } from './components/CharactersView';
import { SfxManagerView } from './components/SfxManagerView';
import { AssetsView } from './components/AssetsView';
import { DataBackupModal } from './components/DataBackupModal';
import { UpdateControl } from './components/UpdateModal';
import { COMMIT_EDIT_EVENT } from './components/EditableText';
import {
  BookOpen,
  Compass,
  Users,
  Volume2,
  Image as ImageIcon,
  VolumeX,
  Flame,
  ShieldCheck,
  Dice5,
  Plus,
  X,
} from 'lucide-react';

type ActiveTab = 'dashboard' | 'studio' | 'console' | 'characters' | 'sfx' | 'assets';

export const App: React.FC = () => {
  const { lang, setLang, tr } = useLanguage();
  const [db, setDb] = useState<DndDatabase>(SEED_DATABASE);
  // Labels used anywhere (assets, characters, sounds): feeds autocomplete and the list filters.
  const labelOptions = useMemo(
    () =>
      collectLabels(
        db.assets,
        db.characters.filter((c) => !c.instanceOnlyId),
        db.sfxCatalog,
        db.adventures.flatMap((a) => a.scenes.flatMap((s) => s.encounters))
      ),
    [db.assets, db.characters, db.sfxCatalog, db.adventures]
  );
  const [storageSource, setStorageSource] = useState<string>('Loading...');
  const [lastSaveInfo, setLastSaveInfo] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lastSavedTime, setLastSavedTime] = useState<string>('');
  const [externalUpdateNotice, setExternalUpdateNotice] = useState<string | null>(null);
  const pendingSavesRef = useRef<number>(0);
  const isSavingRef = useRef<boolean>(false);
  const lastMtimeRef = useRef<number>(0);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');

  const [selectedAdventureId, setSelectedAdventureId] = useState<string>(
    SEED_DATABASE.adventures[0]?.id || ''
  );
  const [activeInstanceId, setActiveInstanceId] = useState<string>(
    SEED_DATABASE.playInstances[0]?.id || ''
  );

  // New Instance Launcher Modal
  const [newInstanceAdventure, setNewInstanceAdventure] =
    useState<AdventureBlueprint | null>(null);
  const [newInstName, setNewInstName] = useState('');
  const [newInstPartyId, setNewInstPartyId] = useState('');

  // Quick Dice Roller in bottom bar
  const [diceResult, setDiceResult] = useState<string | null>(null);
  const [, setAudioTick] = useState(0);

  useEffect(() => {
    storageRepository.loadDatabase().then(({ db: loaded, source, mtimeMs }) => {
      setDb(loaded);
      setStorageSource(source);
      if (mtimeMs) {
        lastMtimeRef.current = mtimeMs;
      }
      if (loaded.lastSavedAt) {
        setLastSavedTime(new Date(loaded.lastSavedAt).toLocaleTimeString(lang === 'it' ? 'it-IT' : 'en-US'));
      }
      if (loaded.adventures[0]) setSelectedAdventureId(loaded.adventures[0].id);
      if (loaded.playInstances[0]) setActiveInstanceId(loaded.playInstances[0].id);
    });
  }, []);

  useEffect(() => {
    return soundboardEngine.subscribe(() => setAudioTick((t) => t + 1));
  }, []);

  // Don't lose a postponed save when the app is closed.
  useEffect(() => {
    // Commit the block being typed in before flushing, so the write includes it.
    const commitFocusedEdit = () => {
      const focused = document.activeElement as HTMLElement | null;
      focused?.dispatchEvent(new Event(COMMIT_EDIT_EVENT));
      focused?.blur();
    };
    const commitAndFlush = () => {
      commitFocusedEdit();
      return storageRepository.flushPendingSave();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (window.__TAURI_INTERNALS__) return;
      commitFocusedEdit();
      if (!storageRepository.hasPendingSave()) return;
      void storageRepository.flushPendingSave();
      e.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    // Mobile OSes kill backgrounded apps without a close event: save as soon as the app is hidden.
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') void commitAndFlush();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    let unlisten: (() => void) | undefined;
    let disposed = false;
    if (window.__TAURI_INTERNALS__) {
      import('@tauri-apps/api/window')
        .then(({ getCurrentWindow }) =>
          getCurrentWindow().onCloseRequested(async () => {
            // Never keep the window open forever if the disk write hangs.
            await Promise.race([commitAndFlush(), new Promise((r) => setTimeout(r, 3000))]);
          })
        )
        .then((fn) => {
          if (disposed) fn();
          else unlisten = fn;
        })
        .catch((err) => console.warn('Close handler unavailable:', err));
    }
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Clear external update toast after 4 seconds
  useEffect(() => {
    if (!externalUpdateNotice) return;
    const t = setTimeout(() => {
      setExternalUpdateNotice(null);
    }, 4000);
    return () => clearTimeout(t);
  }, [externalUpdateNotice]);

  // Live Auto-Sync: Poll for external disk modifications (CLI / Agent) and check on window focus
  useEffect(() => {
    let isChecking = false;

    const checkUpdate = async () => {
      if (isChecking || isSavingRef.current || pendingSavesRef.current > 0) return;
      isChecking = true;
      try {
        const result = await storageRepository.checkExternalUpdate(lastMtimeRef.current);
        if (result.hasChanged && result.db) {
          lastMtimeRef.current = result.mtimeMs || Date.now();
          setDb(result.db);
          if (result.source) setStorageSource(result.source);
          if (result.db.lastSavedAt) {
            setLastSavedTime(
              new Date(result.db.lastSavedAt).toLocaleTimeString(lang === 'it' ? 'it-IT' : 'en-US')
            );
          }
          setExternalUpdateNotice(
            tr(
              'Database updated from external process (CLI / Agent)',
              'Database aggiornato da processo esterno (CLI / Agente)'
            )
          );
        } else if (result.mtimeMs) {
          lastMtimeRef.current = Math.max(lastMtimeRef.current, result.mtimeMs);
        }
      } catch (err) {
        console.warn('Live sync check error:', err);
      } finally {
        isChecking = false;
      }
    };

    const onFocus = () => {
      checkUpdate();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkUpdate();
      }
    };

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    const intervalId = setInterval(checkUpdate, 2500);

    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      clearInterval(intervalId);
    };
  }, [lang, tr]);

  const persistDb = (nextDb: DndDatabase) => {
    setDb(nextDb);
    setSaveStatus('saving');
    pendingSavesRef.current += 1;
    isSavingRef.current = true;
    storageRepository.queueSave(nextDb).then((res) => {
      if (res.mtimeMs) {
        lastMtimeRef.current = res.mtimeMs;
      }
      const adapterLabel =
        res.adapter === 'tauri-fs'
          ? 'Tauri FS'
          : res.adapter === 'local-disk-api'
          ? './data/vellum-db.json'
          : tr('Local Storage', 'Storage Locale');
      const timeLabel = new Date(res.savedAt).toLocaleTimeString(
        lang === 'it' ? 'it-IT' : 'en-US'
      );
      pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
      if (pendingSavesRef.current === 0) {
        setSaveStatus('saved');
      }
      setLastSavedTime(timeLabel);
      setLastSaveInfo(
        `${tr('Saved to', 'Salvato su')} ${adapterLabel} (${timeLabel})`
      );
    }).catch((err) => {
      console.error('Failed to save database:', err);
      pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
      setSaveStatus('error');
    }).finally(() => {
      isSavingRef.current = false;
    });
  };

  // Upsert / Delete handlers
  const handleSaveAdventure = (adv: AdventureBlueprint) => {
    const exists = db.adventures.some((a) => a.id === adv.id);
    const nextAdventures = exists
      ? db.adventures.map((a) => (a.id === adv.id ? adv : a))
      : [...db.adventures, adv];
    persistDb({ ...db, adventures: nextAdventures });
  };

  const handleDeleteAdventure = (id: string) => {
    const nextAdventures = db.adventures.filter((a) => a.id !== id);
    persistDb({ ...db, adventures: nextAdventures });
    if (nextAdventures[0]) setSelectedAdventureId(nextAdventures[0].id);
  };

  const handleSaveCampaign = (camp: Campaign) => {
    const exists = db.campaigns.some((c) => c.id === camp.id);
    const nextCampaigns = exists
      ? db.campaigns.map((c) => (c.id === camp.id ? camp : c))
      : [...db.campaigns, camp];
    persistDb({ ...db, campaigns: nextCampaigns });
  };

  const handleSaveCharacter = (char: CharacterEntity) => {
    const exists = db.characters.some((c) => c.id === char.id);
    const nextChars = exists
      ? db.characters.map((c) => (c.id === char.id ? char : c))
      : [...db.characters, char];
    persistDb({ ...db, characters: nextChars });
  };

  const handleDeleteCharacter = (id: string) => {
    persistDb({
      ...db,
      characters: db.characters.filter((c) => c.id !== id),
    });
  };

  const handleSaveParty = (party: PartyGroup) => {
    const exists = db.parties.some((p) => p.id === party.id);
    const nextParties = exists
      ? db.parties.map((p) => (p.id === party.id ? party : p))
      : [...db.parties, party];
    persistDb({ ...db, parties: nextParties });
  };

  const handleDeleteParty = (id: string) => {
    persistDb({
      ...db,
      parties: db.parties.filter((p) => p.id !== id),
    });
  };

  const handleSaveSfx = (item: SfxItem) => {
    const exists = db.sfxCatalog.some((s) => s.id === item.id);
    const nextSfx = exists
      ? db.sfxCatalog.map((s) => (s.id === item.id ? item : s))
      : [...db.sfxCatalog, item];
    persistDb({ ...db, sfxCatalog: nextSfx });
  };

  const handleDeleteSfx = (id: string) => {
    soundboardEngine.stop(id);
    persistDb({
      ...db,
      sfxCatalog: db.sfxCatalog.filter((s) => s.id !== id),
    });
  };

  const handleSaveAsset = (asset: Asset) => {
    const exists = db.assets.some((a) => a.id === asset.id);
    const nextAssets = exists
      ? db.assets.map((a) => (a.id === asset.id ? asset : a))
      : [...db.assets, asset];
    persistDb({ ...db, assets: nextAssets });
  };

  const handleDeleteAsset = (id: string) => {
    persistDb({ ...db, assets: db.assets.filter((a) => a.id !== id) });
  };

  const handleSaveInstance = (inst: PlayInstance) => {
    const exists = db.playInstances.some((i) => i.id === inst.id);
    const nextInstances = exists
      ? db.playInstances.map((i) => (i.id === inst.id ? inst : i))
      : [inst, ...db.playInstances];
    persistDb({ ...db, playInstances: nextInstances });
  };

  const handleDeleteInstance = (id: string) => {
    const nextInstances = db.playInstances.filter((i) => i.id !== id);
    persistDb({ ...db, playInstances: nextInstances });
    if (nextInstances[0]) setActiveInstanceId(nextInstances[0].id);
  };

  const openLaunchInstanceModal = (adv?: AdventureBlueprint) => {
    const targetAdv = adv || db.adventures[0];
    if (!targetAdv) {
      // Nothing to play yet: send the user to write a story first
      setActiveTab('studio');
      return;
    }
    const defaultParty = db.parties[0];
    setNewInstanceAdventure(targetAdv);
    setNewInstPartyId(defaultParty?.id || '__custom_empty__');
    const countForAdv =
      db.playInstances.filter((i) => i.adventureId === targetAdv.id).length + 1;
    setNewInstName(
      `Run #${countForAdv} — ${defaultParty?.name || tr('Custom Group', 'Gruppo Personalizzato')}`
    );
  };

  const handleCreateNewInstance = () => {
    if (!newInstanceAdventure) return;
    const chosenParty =
      newInstPartyId === '__custom_empty__'
        ? undefined
        : db.parties.find((p) => p.id === newInstPartyId);
    const partyCharIds =
      newInstPartyId === '__custom_empty__'
        ? []
        : chosenParty?.memberCharacterIds ||
          db.characters.filter((c) => c.kind === 'pc' && !c.isPreGenBlueprint).map((c) => c.id);

    const pcStatus: PlayInstance['pcStatus'] = {};
    partyCharIds.forEach((pcId) => {
      const ch = db.characters.find((c) => c.id === pcId);
      if (ch) {
        pcStatus[pcId] = {
          characterId: pcId,
          hpCurrent: ch.hpMax,
          tempHp: 0,
          conditions: [],
          inspiration: false,
          sessionNotes: '',
        };
      }
    });

    const firstScene = newInstanceAdventure.scenes[0];
    const newInst: PlayInstance = {
      id: `inst-${Date.now()}`,
      adventureId: newInstanceAdventure.id,
      instanceName:
        newInstName.trim() ||
        `${tr('New Session', 'Nuova Sessione')} (${newInstanceAdventure.title})`,
      groupName: chosenParty?.name || tr('Custom Table Group', 'Tavolo Personalizzato'),
      partyCharacterIds: partyCharIds,
      status: 'active',
      sessionCount: 1,
      currentSceneId: firstScene?.id || '',
      visitedSceneIds: firstScene ? [firstScene.id] : [],
      sceneNotes: {},
      pcStatus,
      timeline: [
        {
          id: `log-init-${Date.now()}`,
          timestamp: new Date().toISOString(),
          sceneId: firstScene?.id || '',
          sceneTitle: firstScene
            ? `${firstScene.code}: ${firstScene.title}`
            : tr('Start', 'Inizio'),
          category: 'narrative',
          title: tr('New Story Instance Started', 'Avvio Nuova Istanza della Storia'),
          details: tr(
            `Started adventure "${newInstanceAdventure.title}" with group "${
              chosenParty?.name || 'Custom Table Group'
            }".`,
            `Iniziata l’avventura "${newInstanceAdventure.title}" con il gruppo "${
              chosenParty?.name || 'Tavolo Personalizzato'
            }".`
          ),
          pinnedForRecap: true,
        },
      ],
      activeCombat: null,
      startedAt: new Date().toISOString(),
      lastPlayedAt: new Date().toISOString(),
    };

    handleSaveInstance(newInst);
    setActiveInstanceId(newInst.id);
    setNewInstanceAdventure(null);
    setActiveTab('console');
  };

  const handleSwitchLanguage = (nextLang: 'en' | 'it') => {
    setLang(nextLang);
    // Re-translate built-in sounds the user has not renamed
    const otherLang = nextLang === 'en' ? 'it' : 'en';
    const previous = new Map(getBuiltInSfxCatalog(otherLang).map((s) => [s.id, s]));
    const next = new Map(getBuiltInSfxCatalog(nextLang).map((s) => [s.id, s]));
    let changed = false;
    const sfxCatalog = db.sfxCatalog.map((item) => {
      const was = previous.get(item.id);
      const now = next.get(item.id);
      if (was && now && item.name === was.name && item.description === was.description) {
        changed = true;
        return { ...item, name: now.name, description: now.description };
      }
      return item;
    });
    if (changed) persistDb({ ...db, sfxCatalog });
  };

  const rollQuickDie = (sides: number) => {
    const val = Math.floor(Math.random() * sides) + 1;
    setDiceResult(`d${sides} → ${val}`);
  };

  const activeTrackIds = soundboardEngine.getActiveTrackIds();

  return (
    <div className="min-h-screen flex flex-col bg-stone-950 text-stone-100">
      {/* Top Navigation Header */}
      <header className="sticky top-0 z-40 bg-stone-950/95 backdrop-blur border-b border-stone-800/70 px-4 lg:px-6 py-2">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          {/* Brand */}
          <div
            onClick={() => setActiveTab('dashboard')}
            className="cursor-pointer flex items-center gap-2.5"
          >
            <div className="w-8 h-8 rounded-lg bg-stone-800 flex items-center justify-center border border-stone-700">
              <BookOpen className="w-4 h-4 text-amber-400" />
            </div>
            <div className="font-header text-base font-bold tracking-wider text-stone-200 leading-none">
              VELLUM
            </div>
          </div>

          {/* Primary Module Tabs */}
          <nav className="flex flex-wrap items-center gap-1">
            {(
              [
                ['dashboard', Compass, tr('Dashboard', 'Dashboard')],
                ['studio', BookOpen, tr('Story Editor', 'Editor Storia')],
                ['console', Flame, tr('Live Session', 'Partita Live')],
                ['characters', Users, tr('Characters', 'Personaggi')],
                ['sfx', Volume2, tr('SFX', 'SFX')],
                ['assets', ImageIcon, tr('Assets', 'Asset')],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer ${
                  activeTab === id
                    ? 'bg-stone-800 text-amber-300'
                    : 'text-stone-400 hover:text-stone-200 hover:bg-stone-900'
                }`}
              >
                <Icon className="w-4 h-4" /> {label}
              </button>
            ))}
          </nav>

          {/* Language switcher + data manager (export, import, backups and demo reset live in the modal) */}
          <div className="flex items-center gap-2 text-xs">
            <div
              className="flex items-center gap-0.5"
              title={tr('UI Language (English / Italiano)', 'Lingua Interfaccia (English / Italiano)')}
            >
              {(['en', 'it'] as const).map((code) => (
                <button
                  key={code}
                  onClick={() => handleSwitchLanguage(code)}
                  className={`px-2 py-1 rounded text-[11px] font-semibold transition cursor-pointer ${
                    lang === code
                      ? 'bg-stone-800 text-amber-300'
                      : 'text-stone-500 hover:text-stone-300'
                  }`}
                >
                  {code.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              onClick={() => setIsBackupModalOpen(true)}
              title={`${lastSaveInfo || storageSource} — ${tr('Data & Backups', 'Dati & Backup')}`}
              className="p-2 rounded-lg text-stone-400 hover:text-stone-200 hover:bg-stone-900 transition cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>

            <UpdateControl />
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 lg:px-6 py-5">
        {activeTab === 'dashboard' && (
          <DashboardView
            campaigns={db.campaigns}
            adventures={db.adventures}
            instances={db.playInstances}
            onOpenAdventureInStudio={(advId) => {
              setSelectedAdventureId(advId);
              setActiveTab('studio');
            }}
            onOpenInstanceInConsole={(instId) => {
              setActiveInstanceId(instId);
              setActiveTab('console');
            }}
            onOpenNewInstanceModal={(adv) => openLaunchInstanceModal(adv)}
            onNavigateTab={(t) => setActiveTab(t)}
          />
        )}

        {activeTab === 'studio' && (
          <AdventureStudioView
            adventures={db.adventures}
            campaigns={db.campaigns}
            characters={db.characters}
            sfxCatalog={db.sfxCatalog}
            assets={db.assets}
            labelOptions={labelOptions}
            selectedAdventureId={selectedAdventureId}
            onSelectAdventure={setSelectedAdventureId}
            onSaveAdventure={handleSaveAdventure}
            onDeleteAdventure={handleDeleteAdventure}
            onSaveCampaign={handleSaveCampaign}
            onLaunchInstanceModal={(adv) => openLaunchInstanceModal(adv)}
            saveStatus={saveStatus}
            lastSavedTime={lastSavedTime}
            lastSaveInfo={lastSaveInfo}
          />
        )}

        {activeTab === 'console' && (
          <LiveSessionConsole
            instances={db.playInstances}
            adventures={db.adventures}
            characters={db.characters}
            parties={db.parties}
            sfxCatalog={db.sfxCatalog}
            assets={db.assets}
            activeInstanceId={activeInstanceId}
            onSelectInstance={setActiveInstanceId}
            onSaveInstance={handleSaveInstance}
            onSaveCharacter={handleSaveCharacter}
            onDeleteInstance={handleDeleteInstance}
            onOpenNewInstanceModal={(adv) => openLaunchInstanceModal(adv)}
          />
        )}

        {activeTab === 'characters' && (
          <CharactersView
            characters={db.characters}
            parties={db.parties}
            labelOptions={labelOptions}
            onSaveCharacter={handleSaveCharacter}
            onDeleteCharacter={handleDeleteCharacter}
            onSaveParty={handleSaveParty}
            onDeleteParty={handleDeleteParty}
          />
        )}

        {activeTab === 'sfx' && (
          <SfxManagerView
            sfxCatalog={db.sfxCatalog}
            labelOptions={labelOptions}
            onSaveSfx={handleSaveSfx}
            onDeleteSfx={handleDeleteSfx}
          />
        )}

        {activeTab === 'assets' && (
          <AssetsView
            assets={db.assets}
            labelOptions={labelOptions}
            onSaveAsset={handleSaveAsset}
            onDeleteAsset={handleDeleteAsset}
          />
        )}
      </main>

      {/* Bottom Quick Dice & Active Audio Bar */}
      <footer className="sticky bottom-0 z-30 bg-stone-950/95 backdrop-blur border-t border-stone-800/70 px-4 lg:px-6 py-1.5">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
          {/* Quick Dice Roller */}
          <div className="flex items-center gap-1.5">
            <Dice5 className="w-4 h-4 text-stone-500 mr-1" />
            {[4, 6, 8, 10, 12, 20, 100].map((sides) => (
              <button
                key={sides}
                onClick={() => rollQuickDie(sides)}
                className="px-2 py-0.5 rounded text-stone-400 hover:bg-stone-800 hover:text-amber-300 font-mono text-[11px] transition cursor-pointer"
              >
                d{sides}
              </button>
            ))}
            {diceResult && (
              <span className="ml-2 px-3 py-0.5 rounded-full bg-stone-800 text-amber-300 font-semibold">
                🎲 {diceResult}
              </span>
            )}
          </div>

          {/* Active audio (shown only while something plays) */}
          {activeTrackIds.length > 0 && (
            <div className="flex items-center gap-2">
              {activeTrackIds.map((id) => {
                const item = db.sfxCatalog.find((s) => s.id === id);
                if (!item) return null;
                return (
                  <button
                    key={id}
                    onClick={() => soundboardEngine.stop(id)}
                    className="px-2.5 py-1 rounded-full bg-stone-800 text-amber-300 text-[11px] font-medium flex items-center gap-1"
                  >
                    <Volume2 className="w-3 h-3" /> {item.name} ×
                  </button>
                );
              })}
              <button
                onClick={() => soundboardEngine.stopAll()}
                className="px-2.5 py-1 rounded bg-stone-800 hover:bg-red-900/60 text-stone-300 text-[11px] font-medium flex items-center gap-1"
              >
                <VolumeX className="w-3 h-3" /> {tr('Stop All', 'Stop Tutti')}
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* Modal: Launch New Play Instance for a Group */}
      {newInstanceAdventure && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-stone-900 border border-stone-700 rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-header text-xl font-bold text-amber-400">
                {tr('Launch New Play Instance', 'Avvia Nuova Istanza di Gioco')}
              </h3>
              <button
                onClick={() => setNewInstanceAdventure(null)}
                className="text-stone-400 hover:text-stone-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-stone-400 leading-relaxed">
              {tr(
                'You are creating a new independent instance for ',
                'Stai creando una nuova istanza indipendente per la storia '
              )}
              <strong className="text-amber-300">{newInstanceAdventure.title}</strong>.{' '}
              {tr(
                'All notes, choices, combat states, and PC hit points will be isolated for this group.',
                'Tutte le note, le scelte, i combattimenti e i PF dei PG saranno isolati per questo gruppo.'
              )}
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-stone-400 mb-1 font-semibold">
                  {tr('Choose Adventure / Module', 'Scegli Avventura / Modulo')}
                </label>
                <select
                  value={newInstanceAdventure.id}
                  onChange={(e) => {
                    const found = db.adventures.find((a) => a.id === e.target.value);
                    if (found) setNewInstanceAdventure(found);
                  }}
                  className="w-full px-3 py-2 rounded bg-stone-950 border border-stone-700 text-stone-100 font-bold"
                >
                  {db.adventures.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} (
                      {a.type === 'oneshot'
                        ? 'One-Shot'
                        : tr('Campaign Module', 'Modulo Campagna')}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-stone-400 mb-1 font-semibold">
                  {tr(
                    'Select Party Group (or Custom Table)',
                    'Seleziona il Gruppo (o Tavolo Personalizzato)'
                  )}
                </label>
                <select
                  value={newInstPartyId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setNewInstPartyId(pid);
                    const count =
                      db.playInstances.filter(
                        (i) => i.adventureId === newInstanceAdventure.id
                      ).length + 1;
                    if (pid === '__custom_empty__') {
                      setNewInstName(
                        `Run #${count} — ${tr('Custom Table', 'Tavolo Personalizzato')}`
                      );
                    } else {
                      const p = db.parties.find((x) => x.id === pid);
                      if (p) {
                        setNewInstName(`Run #${count} — ${p.name}`);
                      }
                    }
                  }}
                  className="w-full px-3 py-2 rounded bg-stone-950 border border-stone-700 text-amber-300 font-bold"
                >
                  {db.parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.memberCharacterIds.length} {tr('PCs', 'PG')})
                    </option>
                  ))}
                  <option value="__custom_empty__">
                    {tr(
                      '✨ Custom / Empty Party (Add Pre-Gen Blueprints or Custom PCs in Console)',
                      '✨ Gruppo Vuoto / Personalizzato (Aggiungi Blueprint Pre-Gen o PG Custom in Console)'
                    )}
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-stone-400 mb-1 font-semibold">
                  {tr(
                    'Instance / Session Identifier Name',
                    'Nome Identificativo dell’Istanza / Sessione'
                  )}
                </label>
                <input
                  type="text"
                  value={newInstName}
                  onChange={(e) => setNewInstName(e.target.value)}
                  placeholder={tr(
                    'e.g. Friday Group - Session 1',
                    'es. Gruppo del Venerdì - Sessione 1'
                  )}
                  className="w-full px-3 py-2 rounded bg-stone-950 border border-stone-700 text-stone-100 font-bold"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-stone-800">
              <button
                onClick={() => setNewInstanceAdventure(null)}
                className="px-3 py-2 rounded-lg bg-stone-800 text-stone-300 font-semibold"
              >
                {tr('Cancel', 'Annulla')}
              </button>
              <button
                onClick={handleCreateNewInstance}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-stone-950 font-extrabold flex items-center gap-1.5 shadow"
              >
                <Plus className="w-4 h-4" />{' '}
                {tr(
                  'Create Instance & Open DM Console',
                  'Crea Istanza & Apri Console DM'
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* External Update Live Notification Toast */}
      {externalUpdateNotice && (
        <div className="fixed bottom-12 right-6 z-50 flex items-center gap-2.5 bg-emerald-950/95 border border-emerald-500/60 text-emerald-200 px-4 py-2.5 rounded-lg shadow-2xl text-xs font-semibold backdrop-blur animate-fade-in">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
          </span>
          <span>{externalUpdateNotice}</span>
        </div>
      )}

      {/* Data Preservation & Backups Modal */}
      <DataBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        db={db}
        storageSource={storageSource}
        lastSaveInfo={lastSaveInfo}
        onDatabaseReplaced={(nextDb) => persistDb(nextDb)}
      />
    </div>
  );
};
