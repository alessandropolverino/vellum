import React, { useState } from 'react';
import { Presentation, Square, Users, QrCode, Image as ImageIcon, User } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { LiveSessionApi } from '../services/useLiveSession';
import { shareKey } from '../services/liveSheet';
import type { Asset, CharacterEntity, ShareRef, ShownEntry } from '../types/dnd';
import { imageSrc } from '../services/imageMedia';

interface ShareToPlayersPanelProps {
  live: LiveSessionApi;
  /** The stored entity this panel shares (a character/NPC/monster or an asset). */
  target: ShareRef;
  /** Names of the party's characters, used to label connected players. */
  characterNames: Record<string, string>;
  /** Opens the QR / join dialog when no live session is running yet. */
  onOpenLive: () => void;
}

/**
 * Entity-based "show to players" control, placed next to the stat block / asset modal.
 * Only stored entities can be shown; the DM picks everyone or some of the connected players.
 */
export const ShareToPlayersPanel: React.FC<ShareToPlayersPanelProps> = ({
  live,
  target,
  characterNames,
  onOpenLive,
}) => {
  const { tr } = useLanguage();
  const share = live.shown.find((e) => shareKey(e.ref) === shareKey(target));
  const [selected, setSelected] = useState<string[]>(() => share?.targets ?? []);
  const running = Boolean(live.info);
  const players = Object.entries(characterNames).map(([characterId, name]) => ({
    characterId,
    name,
    claim: live.claimed.find((c) => c.characterId === characterId),
  }));
  const audience = useAudienceLabel(characterNames);

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const chosen = selected.filter((id) => players.some((p) => p.characterId === id));

  return (
    <aside className="w-full lg:w-72 shrink-0 rounded-xl border border-stone-700 bg-stone-900/95 p-4 space-y-3 text-stone-200 shadow-2xl">
      <h4 className="flex items-center gap-2 text-sm font-bold text-amber-300">
        <Presentation className="w-4 h-4" />
        {tr('Show to players', 'Mostra ai giocatori')}
      </h4>

      {!live.desktop ? (
        <p className="text-xs text-stone-400">
          {tr(
            'Showing content to players needs the desktop app.',
            "Mostrare contenuti ai giocatori richiede l'app desktop."
          )}
        </p>
      ) : !running ? (
        <div className="space-y-2">
          <p className="text-xs text-stone-400">
            {tr(
              'No live session is running. Start one so players can connect from their phones.',
              'Nessuna sessione live attiva. Avviala per far collegare i giocatori dal telefono.'
            )}
          </p>
          <button
            onClick={onOpenLive}
            className="w-full px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-amber-200 text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <QrCode className="w-4 h-4" />
            {tr('Open player link (QR)', 'Apri link giocatori (QR)')}
          </button>
        </div>
      ) : (
        <>
          {share && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/50 bg-stone-950 px-2 py-1.5 text-xs">
              <span className="text-amber-200">{audience(share)}</span>
              <button
                onClick={() => live.hide(target)}
                className="shrink-0 px-2 py-0.5 rounded bg-stone-800 hover:bg-stone-700 flex items-center gap-1"
              >
                <Square className="w-3 h-3 fill-current" />
                {tr('Hide', 'Nascondi')}
              </button>
            </div>
          )}

          <button
            onClick={() => live.show(target, null)}
            className="w-full px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-stone-950 text-xs font-bold"
          >
            {tr('Show to everyone', 'Mostra a tutti')}
          </button>

          <div className="space-y-1.5 border-t border-stone-800 pt-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-400">
              <Users className="w-3.5 h-3.5" />
              {tr('Only to selected players', 'Solo ai giocatori selezionati')}
            </div>
            {players.length === 0 ? (
              <p className="text-xs text-stone-500">
                {tr('No characters in this party yet.', 'Nessun personaggio in questo gruppo.')}
              </p>
            ) : (
              <ul className="space-y-1">
                {players.map((p) => (
                  <li key={p.characterId}>
                    <label className="flex items-center gap-2 rounded-lg bg-stone-950 border border-stone-800 px-2 py-1.5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.includes(p.characterId)}
                        onChange={() => toggle(p.characterId)}
                      />
                      <span className="truncate">
                        {p.name}
                        <span className="text-stone-500">
                          {' · '}
                          {p.claim
                            ? p.claim.nickname || tr('connected', 'connesso')
                            : tr('not connected', 'non connesso')}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
            <button
              disabled={chosen.length === 0}
              onClick={() => live.show(target, chosen)}
              className="w-full px-3 py-2 rounded-lg bg-stone-800 hover:bg-stone-700 text-amber-200 text-xs font-bold disabled:opacity-40"
            >
              {tr('Show to selected', 'Mostra ai selezionati')}
            </button>
          </div>
        </>
      )}
    </aside>
  );
};

/** "Everyone", or the names of the characters that can see an entry. */
function useAudienceLabel(characterNames: Record<string, string>) {
  const { tr } = useLanguage();
  return (entry: ShownEntry) => {
    if (entry.targets === null) return tr('Visible to everyone', 'Visibile a tutti');
    const names = entry.targets.map((id) => characterNames[id] ?? id).join(', ');
    return tr(`Visible to ${names}`, `Visibile a ${names}`);
  };
}

interface ShownToPlayersListProps {
  live: LiveSessionApi;
  characters: CharacterEntity[];
  assets: Asset[];
  characterNames: Record<string, string>;
  /** Opens the entity's window, where the DM can also change who sees it. */
  onOpen: (ref: ShareRef) => void;
}

/** The DM's side tab: everything players can currently see, each of which can be hidden. */
export const ShownToPlayersList: React.FC<ShownToPlayersListProps> = ({
  live,
  characters,
  assets,
  characterNames,
  onOpen,
}) => {
  const { tr } = useLanguage();
  const audience = useAudienceLabel(characterNames);

  return (
    <div className="bg-stone-900/90 border border-stone-800 rounded-xl p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-header text-xs font-bold text-amber-400 uppercase tracking-wider">
          {tr('Shown to Players', 'Mostrati ai Giocatori')}
        </span>
        {live.shown.length > 1 && (
          <button
            onClick={() => live.hideAll()}
            className="text-[11px] text-stone-400 hover:text-red-300 cursor-pointer"
          >
            {tr('Hide all', 'Nascondi tutto')}
          </button>
        )}
      </div>
      {live.shown.length === 0 ? (
        <p className="text-xs text-stone-500">
          {tr(
            'Nothing is shown. Open a tagged character, NPC, monster or asset and use "Show to players".',
            'Niente in mostra. Apri un personaggio, PNG, mostro o asset taggato e usa "Mostra ai giocatori".'
          )}
        </p>
      ) : (
        <ul className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
          {live.shown.map((entry) => {
            const asset =
              entry.ref.kind === 'asset' ? assets.find((a) => a.id === entry.ref.id) : undefined;
            const entity =
              asset ??
              (entry.ref.kind === 'character'
                ? characters.find((c) => c.id === entry.ref.id)
                : undefined);
            const Icon = entry.ref.kind === 'asset' ? ImageIcon : User;
            return (
              <li
                key={shareKey(entry.ref)}
                className="flex items-center gap-2 rounded-lg bg-stone-950 border border-stone-800 p-2 text-xs"
              >
                <button
                  disabled={!entity}
                  onClick={() => onOpen(entry.ref)}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer disabled:cursor-default"
                >
                  {asset?.imageUrl ? (
                    <img
                      src={imageSrc(asset.imageUrl)}
                      alt=""
                      className="w-9 h-9 shrink-0 rounded object-cover border border-stone-700"
                    />
                  ) : (
                    <span className="w-9 h-9 shrink-0 rounded bg-stone-800 flex items-center justify-center text-amber-300">
                      <Icon className="w-4 h-4" />
                    </span>
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-bold text-amber-200">
                      {entity?.name ?? tr('Deleted item', 'Elemento eliminato')}
                    </span>
                    <span className="block truncate text-stone-400">{audience(entry)}</span>
                  </span>
                </button>
                <button
                  onClick={() => live.hide(entry.ref)}
                  className="shrink-0 px-2 py-1 rounded bg-stone-800 hover:bg-stone-700 text-stone-200 flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  {tr('Hide', 'Nascondi')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/** Parchment-style preview of an asset (image and caption), matching the stat block look. */
export const AssetPreviewCard: React.FC<{ asset: Asset }> = ({ asset }) => (
  <div className="relative rounded-sm border-2 border-[#58180D]/80 bg-[#fdf5e0] text-[#2b170e] shadow-xl overflow-hidden font-serif">
    <div className="h-2 bg-gradient-to-r from-[#58180D] via-[#c9ad6a] to-[#58180D] border-b border-[#58180D]" />
    <div className="p-5 space-y-3">
      <h3 className="font-header text-xl md:text-2xl font-extrabold tracking-wide text-[#58180D] uppercase break-words pr-10">
        {asset.name}
      </h3>
      {asset.imageUrl && (
        <img
          src={imageSrc(asset.imageUrl)}
          alt={asset.caption || asset.name}
          className="w-full max-h-[60vh] object-contain rounded border border-[#58180D]/30 bg-black/5"
        />
      )}
      {asset.caption && <p className="italic text-sm">{asset.caption}</p>}
    </div>
  </div>
);
