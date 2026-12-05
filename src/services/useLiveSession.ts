import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  buildCombatPayload,
  buildRosterDetails,
  buildPlayerSheet,
  buildShownPayload,
  buildShownCharacter,
  buildShownAsset,
  shareKey,
  type PlayerRosterEntry,
  type ShownItem,
} from './liveSheet';
import { portraitVersion, shrinkImage, shrinkPortrait } from './livePortraits';
import type {
  Asset,
  CharacterEntity,
  PlayInstance,
  ShareRef,
  ShownEntry,
} from '../types/dnd';
import { isImageRef, loadImageDataUrl } from './imageMedia';

/** A request from a phone (already limited to the player's own character by the server). */
export interface PlayerAction {
  type: string;
  level?: number;
  id?: string;
  delta?: number;
}

export interface ClaimInfo {
  characterId: string;
  nickname: string;
}

export interface LiveInfo {
  running: boolean;
  token: string;
  port: number;
  lanUrl: string | null;
  tunnelUrl: string | null;
  clients: number;
  claimed: ClaimInfo[];
}

export type TunnelStatus = 'idle' | 'starting' | 'ready' | 'error';

interface TunnelEvent {
  status: 'starting' | 'ready' | 'error';
  url: string | null;
  error: string | null;
}

export const isDesktopApp = () =>
  typeof window !== 'undefined' &&
  Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);

/** The tunnel URL is the root; the player route lives under /join/<token>. */
export const joinUrlFor = (base: string, token: string) =>
  `${base.replace(/\/$/, '')}/join/${token}`;

/**
 * Owns the live-session lifecycle (server, tunnel, claims) and keeps the phones in sync
 * with the active play instance. It stays mounted with the Live Console so the session
 * survives opening and closing the QR modal.
 */
export function useLiveSession(
  instance: PlayInstance | undefined,
  characters: CharacterEntity[],
  /** Called when a player picks a character with a nickname that the instance doesn't have yet. */
  onNickname?: (instance: PlayInstance, characterId: string, nickname: string) => void,
  /** Apply a phone's request; return the updated instance so quick taps build on each other. */
  onPlayerAction?: (
    instance: PlayInstance,
    characterId: string,
    action: PlayerAction
  ) => PlayInstance | void,
  /** Stored assets the DM can show to players. */
  assets: Asset[] = [],
  /** Persist the list of things players can see. */
  onShownChange?: (instance: PlayInstance, shown: ShownEntry[]) => PlayInstance | void
) {
  const desktop = isDesktopApp();
  const [info, setInfo] = useState<LiveInfo | null>(null);
  const [tunnelStatus, setTunnelStatus] = useState<TunnelStatus>('idle');
  const [tunnelUrl, setTunnelUrl] = useState<string | null>(null);
  const [tunnelError, setTunnelError] = useState<string | null>(null);
  const [clients, setClients] = useState(0);
  const [claimed, setClaimed] = useState<ClaimInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sentPayloads = useRef<Map<string, string>>(new Map());
  const portraitSources = useRef<Map<string, string>>(new Map());
  const iconVersions = useRef<Map<string, string>>(new Map());
  const instanceRef = useRef(instance);
  const onNicknameRef = useRef(onNickname);
  const onActionRef = useRef(onPlayerAction);
  instanceRef.current = instance;
  onNicknameRef.current = onNickname;
  onActionRef.current = onPlayerAction;

  useEffect(() => {
    if (!desktop) return;
    invoke<LiveInfo | null>('live_status')
      .then((cur) => {
        if (!cur) return;
        setInfo(cur);
        setClients(cur.clients);
        setClaimed(cur.claimed);
        if (cur.tunnelUrl) {
          setTunnelUrl(cur.tunnelUrl);
          setTunnelStatus('ready');
        }
      })
      .catch(() => {});
    const offs: Array<Promise<() => void>> = [
      listen<number>('live://clients', (e) => setClients(e.payload)),
      listen<ClaimInfo[]>('live://claims', (e) => setClaimed(e.payload)),
      listen<{ characterId: string; action: PlayerAction }>('live://player-action', (e) => {
        const inst = instanceRef.current;
        const handler = onActionRef.current;
        if (!inst || !handler) return;
        const updated = handler(inst, e.payload.characterId, e.payload.action);
        if (updated) instanceRef.current = updated;
      }),
      listen<TunnelEvent>('live://tunnel', (e) => {
        setTunnelStatus(e.payload.status);
        setTunnelUrl(e.payload.url);
        setTunnelError(e.payload.error);
      }),
    ];
    return () => {
      offs.forEach((p) => p.then((off) => off()));
    };
  }, [desktop]);

  // A player's nickname becomes the player name of the character they picked.
  useEffect(() => {
    const inst = instanceRef.current;
    if (!inst || !onNicknameRef.current) return;
    for (const claim of claimed) {
      if (!claim.nickname || !inst.partyCharacterIds.includes(claim.characterId)) continue;
      if (inst.pcStatus[claim.characterId]?.playerOverride === claim.nickname) continue;
      onNicknameRef.current(inst, claim.characterId, claim.nickname);
      break; // the save re-renders; remaining claims are handled on the next pass
    }
  }, [claimed, instance]);

  // Keep every phone in sync: roster, own sheets, combat order and what the DM is showing.
  useEffect(() => {
    if (!desktop || !info || !instance) return;
    const charMap = new Map(characters.map((c) => [c.id, c]));
    const pcs = instance.partyCharacterIds
      .map((id) => charMap.get(id))
      .filter((c): c is CharacterEntity => Boolean(c));
    const combat = instance.activeCombat?.isActive ? instance.activeCombat : null;
    const assetMap = new Map(assets.map((a) => [a.id, a]));
    let cancelled = false;

    // Downscales and uploads a portrait once per image; returns its version, or null if none.
    const ensureIcon = async (id: string, storeAs: string, size: number) => {
      const src = charMap.get(id)?.portraitUrl;
      if (!src || !(isImageRef(src) || src.startsWith('data:image/'))) return null;
      const key = `${storeAs}:${size}`;
      if (portraitSources.current.get(key) !== src) {
        const data = await loadImageDataUrl(src).catch(() => '');
        const small = await shrinkPortrait(data, size);
        if (!small) return null;
        await invoke('live_set_portrait', { characterId: storeAs, dataUrl: small });
        portraitSources.current.set(key, src);
        iconVersions.current.set(key, portraitVersion(small));
      }
      return iconVersions.current.get(key) ?? null;
    };
    const push = async (kind: string, payload: string, send: () => Promise<unknown>) => {
      if (sentPayloads.current.get(kind) === payload) return;
      await send();
      sentPayloads.current.set(kind, payload);
    };

    (async () => {
      try {
        const icons = new Map<string, string>();
        const wanted = new Set<string>(pcs.map((p) => p.id));
        combat?.participants.forEach((p) => p.sourceCharacterId && wanted.add(p.sourceCharacterId));
        for (const id of wanted) {
          const v = await ensureIcon(id, id, 128);
          if (v) icons.set(id, v);
          if (cancelled) return;
        }

        // The roster comes after the icons so the phone's picker can show each hero's portrait.
        const roster: PlayerRosterEntry[] = pcs.map((pc) => ({
          id: pc.id,
          name: instance.pcStatus[pc.id]?.customNameOverride || pc.name,
          subtitle: [pc.classOrArchetype, pc.levelOrCr].filter(Boolean).join(' · '),
          icon: icons.get(pc.id) ?? null,
          details: buildRosterDetails(pc),
        }));
        await invoke('live_set_roster', { entries: roster });

        for (const pc of pcs) {
          const fighting = combat?.participants.find(
            (p) => p.kind === 'pc' && p.sourceCharacterId === pc.id
          );
          const payload = JSON.stringify(
            buildPlayerSheet(pc, instance.pcStatus[pc.id], icons.get(pc.id) ?? null, fighting)
          );
          await push(`view:${pc.id}`, payload, () =>
            invoke('live_set_view', { characterId: pc.id, payload })
          );
          if (cancelled) return;
        }

        const combatPayload = JSON.stringify(buildCombatPayload(combat, icons));
        await push('combat', combatPayload, () =>
          invoke('live_set_shared', { kind: 'combat', payload: combatPayload })
        );

        // What the DM is showing: built only from stored entities. Each phone gets the list of
        // the things shown to everyone plus those shown to its character.
        const visible: Array<{ entry: ShownEntry; item: ShownItem }> = [];
        for (const entry of instance.shown ?? []) {
          const key = shareKey(entry.ref);
          if (entry.ref.kind === 'character') {
            const shown = charMap.get(entry.ref.id);
            if (!shown) continue;
            const iconId = `shown:${shown.id}`;
            const icon = await ensureIcon(shown.id, iconId, 480);
            visible.push({ entry, item: buildShownCharacter(shown, icon, iconId) });
          } else {
            const asset = assetMap.get(entry.ref.id);
            if (!asset) continue;
            if (asset.imageUrl && portraitSources.current.get(key) !== asset.imageUrl) {
              const data = await loadImageDataUrl(asset.imageUrl).catch(() => '');
              const small = await shrinkImage(data, 1280);
              if (small) {
                await invoke('live_set_portrait', { characterId: key, dataUrl: small });
                portraitSources.current.set(key, asset.imageUrl);
                iconVersions.current.set(key, portraitVersion(small));
              }
            }
            const version = asset.imageUrl ? iconVersions.current.get(key) ?? null : null;
            visible.push({ entry, item: buildShownAsset(asset, version, key) });
          }
          if (cancelled) return;
        }
        for (const pc of pcs) {
          const payload = JSON.stringify(buildShownPayload(visible, pc.id));
          await push(`shownFor:${pc.id}`, payload, () =>
            invoke('live_set_shown_for', { characterId: pc.id, payload })
          );
        }
      } catch (e) {
        if (!cancelled) setError(String(e));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [desktop, info, instance, characters, assets]);

  const start = useCallback(async (useTunnel: boolean) => {
    setBusy(true);
    setError(null);
    setTunnelError(null);
    setTunnelUrl(null);
    setTunnelStatus(useTunnel ? 'starting' : 'idle');
    sentPayloads.current.clear();
    portraitSources.current.clear();
    iconVersions.current.clear();
    try {
      const started = await invoke<LiveInfo>('live_start', { useTunnel });
      setInfo(started);
      setClaimed(started.claimed);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const stop = useCallback(async () => {
    setBusy(true);
    try {
      await invoke('live_stop');
      setInfo(null);
      setClients(0);
      setClaimed([]);
      setTunnelUrl(null);
      setTunnelStatus('idle');
      sentPayloads.current.clear();
      portraitSources.current.clear();
      iconVersions.current.clear();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const release = useCallback(async (characterId: string) => {
    try {
      await invoke('live_release', { characterId });
    } catch (e) {
      setError(String(e));
    }
  }, []);

  const saveShown = (change: (current: ShownEntry[]) => ShownEntry[]) => {
    const inst = instanceRef.current;
    if (!inst || !onShownChange) return;
    const updated = onShownChange(inst, change(inst.shown ?? []));
    if (updated) instanceRef.current = updated;
  };
  const without = (list: ShownEntry[], ref: ShareRef) =>
    list.filter((e) => shareKey(e.ref) !== shareKey(ref));

  const joinUrl = info
    ? tunnelUrl
      ? joinUrlFor(tunnelUrl, info.token)
      : info.lanUrl
    : null;

  return {
    desktop,
    info,
    joinUrl,
    tunnelStatus,
    tunnelUrl,
    tunnelError,
    clients,
    claimed,
    error,
    busy,
    /** What players can see in this instance, newest first. */
    shown: instance?.shown ?? [],
    /** Show a stored character or asset to everyone (`targets` null) or to some players. */
    show: (ref: ShareRef, targets: string[] | null) =>
      saveShown((cur) => [{ ref, targets, shownAt: new Date().toISOString() }, ...without(cur, ref)]),
    hide: (ref: ShareRef) => saveShown((cur) => without(cur, ref)),
    hideAll: () => saveShown(() => []),
    start,
    stop,
    release,
  };
}

export type LiveSessionApi = ReturnType<typeof useLiveSession>;
