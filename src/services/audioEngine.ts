import { SfxItem, SynthPresetId } from '../types/dnd';
import { storageRepository } from './storageRepository';

interface ActiveTrack {
  item: SfxItem;
  loop: boolean;
  volume: number; // track level, before the master volume
  paused: boolean;
  isFile: boolean;
  canPause: boolean;
  canLoop: boolean;
  stopFn: () => void;
  applyVolumeFn: () => void;
  setPausedFn: (paused: boolean) => void;
  setLoopFn: (loop: boolean) => void;
  seekFn: (seconds: number) => void;
  progressFn: () => TrackProgress | null;
}

export interface TrackProgress {
  current: number;
  duration: number;
}

export type TrackState = Pick<
  ActiveTrack,
  'item' | 'loop' | 'volume' | 'paused' | 'isFile' | 'canPause' | 'canLoop'
>;

/** Live adjustments to a sound, kept until the app closes or the catalog defaults change. */
interface TrackOverride {
  baseVolume: number;
  baseLoop: boolean;
  volume: number;
  loop: boolean;
}

// Synth presets that keep sounding until stopped, with their length when not looping.
const CONTINUOUS_PRESET_MS: Partial<Record<SynthPresetId, number>> = {
  tavern_hearth: 4000,
  rain_storm: 4000,
  dungeon_wind: 4000,
  crypt_whispers: 4500,
  combat_drums: 3200,
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

class SoundboardEngine {
  private ctx: AudioContext | null = null;
  private activeTracks: Map<string, ActiveTrack> = new Map();
  private listeners: Set<() => void> = new Set();
  private masterVolume = 0.85;
  private overrides: Map<string, TrackOverride> = new Map();

  private getContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  isPlaying(sfxId: string): boolean {
    return this.activeTracks.has(sfxId);
  }

  getActiveTrackIds(): string[] {
    return Array.from(this.activeTracks.keys());
  }

  getTracks(): TrackState[] {
    return Array.from(this.activeTracks.values());
  }

  getProgress(sfxId: string): TrackProgress | null {
    return this.activeTracks.get(sfxId)?.progressFn() ?? null;
  }

  private getSettings(item: SfxItem): { volume: number; loop: boolean } {
    const o = this.overrides.get(item.id);
    if (o && o.baseVolume === item.defaultVolume && o.baseLoop === item.loop) {
      return { volume: o.volume, loop: o.loop };
    }
    return { volume: item.defaultVolume, loop: item.loop };
  }

  private remember({ item, volume, loop }: ActiveTrack) {
    this.overrides.set(item.id, {
      baseVolume: item.defaultVolume,
      baseLoop: item.loop,
      volume,
      loop,
    });
  }

  setTrackVolume(sfxId: string, vol: number) {
    const track = this.activeTracks.get(sfxId);
    if (!track) return;
    track.volume = clamp01(vol);
    track.applyVolumeFn();
    this.remember(track);
    this.notify();
  }

  setTrackLoop(sfxId: string, loop: boolean) {
    const track = this.activeTracks.get(sfxId);
    if (!track || !track.canLoop) return;
    track.loop = loop;
    track.setLoopFn(loop);
    this.remember(track);
    this.notify();
  }

  setPaused(sfxId: string, paused: boolean) {
    const track = this.activeTracks.get(sfxId);
    if (!track || !track.canPause || track.paused === paused) return;
    track.paused = paused;
    track.setPausedFn(paused);
    this.notify();
  }

  seek(sfxId: string, seconds: number) {
    this.activeTracks.get(sfxId)?.seekFn(seconds);
    this.notify();
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  setMasterVolume(vol: number) {
    this.masterVolume = clamp01(vol);
    this.activeTracks.forEach((track) => track.applyVolumeFn());
    this.notify();
  }

  stop(sfxId: string) {
    const track = this.activeTracks.get(sfxId);
    if (track) {
      track.stopFn();
      this.activeTracks.delete(sfxId);
      this.notify();
    }
  }

  stopAll() {
    for (const track of this.activeTracks.values()) {
      track.stopFn();
    }
    this.activeTracks.clear();
    this.notify();
  }

  toggle(item: SfxItem) {
    if (this.isPlaying(item.id)) {
      this.stop(item.id);
    } else {
      this.play(item);
    }
  }

  play(item: SfxItem) {
    // If looping track is already active, toggle it off; if one-shot, restart it
    const active = this.activeTracks.get(item.id);
    if (active) {
      this.stop(item.id);
      if (active.loop) return;
    }

    const { volume, loop } = this.getSettings(item);

    // 1. If user provided a custom audio file URL / DataURL / media protocol, play via HTMLAudioElement
    if (item.customAudioUrl && item.customAudioUrl.trim().length > 0) {
      let audio: HTMLAudioElement | null = null;
      const level = () => clamp01(track.volume * this.masterVolume);
      const fallback = (err: unknown) => {
        // Stopping a track that is still buffering also rejects play(): no fallback then.
        if (!isCurrent() || track.paused) return;
        console.warn('Errore riproduzione file audio custom, fallback su synth:', err);
        track.stopFn();
        this.playProceduralSynth(item, track.volume, track.loop);
      };
      const track: ActiveTrack = {
        item,
        loop,
        volume,
        paused: false,
        isFile: true,
        canPause: true,
        canLoop: true,
        stopFn: () => {
          if (!audio) return;
          audio.pause();
          audio.currentTime = 0;
        },
        applyVolumeFn: () => {
          if (audio) audio.volume = level();
        },
        setPausedFn: (paused) => {
          if (!audio) return;
          if (paused) audio.pause();
          else audio.play().catch(fallback);
        },
        setLoopFn: (next) => {
          if (audio) audio.loop = next;
        },
        seekFn: (seconds) => {
          if (audio) audio.currentTime = seconds;
        },
        progressFn: () =>
          audio && Number.isFinite(audio.duration) && audio.duration > 0
            ? { current: audio.currentTime, duration: audio.duration }
            : null,
      };
      this.activeTracks.set(item.id, track);
      this.notify();

      // False once this playback was stopped or replaced, even if the sound was started again.
      const isCurrent = () => this.activeTracks.get(item.id) === track;

      storageRepository.resolveAudioUrl(item.customAudioUrl).then((resolvedUrl) => {
        if (!isCurrent()) return;
        audio = new Audio(resolvedUrl);
        audio.loop = track.loop;
        audio.volume = level();
        audio.onended = () => {
          if (!track.loop && isCurrent()) {
            this.activeTracks.delete(item.id);
            this.notify();
          }
        };
        if (!track.paused) audio.play().catch(fallback);
      });
      return;
    }

    // 2. Built-in procedural Web Audio synthesizer
    this.playProceduralSynth(item, volume, loop);
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 3): AudioBuffer {
    const bufferSize = ctx.sampleRate * seconds;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playProceduralSynth(item: SfxItem, volume: number, loop: boolean) {
    const ctx = this.getContext();
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(clamp01(volume * this.masterVolume), ctx.currentTime);
    masterGain.connect(ctx.destination);

    let stopped = false;
    const cleanupFns: Array<() => void> = [];

    const registerCleanup = (fn: () => void) => cleanupFns.push(fn);

    let finishTimer: number | undefined;
    registerCleanup(() => window.clearTimeout(finishTimer));
    const finishOneShot = (durationMs: number) => {
      window.clearTimeout(finishTimer);
      finishTimer = window.setTimeout(() => {
        if (!stopped) {
          teardown();
          this.activeTracks.delete(item.id);
          this.notify();
        }
      }, durationMs);
    };
    const teardown = () => {
      stopped = true;
      cleanupFns.forEach((fn) => fn());
      try {
        masterGain.disconnect();
      } catch {}
    };

    const preset: SynthPresetId = item.synthPreset || 'thunder_clap';
    const now = ctx.currentTime;

    switch (preset) {
      case 'tavern_hearth':
      case 'rain_storm':
      case 'dungeon_wind': {
        // Warm crackling fire or rain ambience loop
        const noise = ctx.createBufferSource();
        noise.buffer = this.createNoiseBuffer(ctx, 4);
        noise.loop = true;

        const filter = ctx.createBiquadFilter();
        filter.type = preset === 'rain_storm' ? 'bandpass' : 'lowpass';
        filter.frequency.value = preset === 'rain_storm' ? 950 : 360;

        noise.connect(filter);
        filter.connect(masterGain);
        noise.start();
        registerCleanup(() => {
          try {
            noise.stop();
          } catch {}
        });

        // Subtle crackle/gust interval
        const interval = window.setInterval(() => {
          if (stopped) return;
          const popOsc = ctx.createOscillator();
          const popGain = ctx.createGain();
          popOsc.type = 'triangle';
          popOsc.frequency.setValueAtTime(
            preset === 'rain_storm' ? 180 + Math.random() * 120 : 90 + Math.random() * 220,
            ctx.currentTime
          );
          popGain.gain.setValueAtTime(0.08, ctx.currentTime);
          popGain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
          popOsc.connect(popGain);
          popGain.connect(masterGain);
          popOsc.start();
          popOsc.stop(ctx.currentTime + 0.13);
        }, preset === 'rain_storm' ? 450 : 280);

        registerCleanup(() => window.clearInterval(interval));
        break;
      }

      case 'crypt_whispers': {
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        osc1.type = 'sine';
        osc2.type = 'sawtooth';
        osc1.frequency.value = 65.41; // C2 drone
        osc2.frequency.value = 98.0; // G2 fifth

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 240;

        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 0.25;
        lfoGain.gain.value = 90;
        lfo.connect(filter.frequency);

        osc1.connect(filter);
        osc2.connect(filter);
        filter.connect(masterGain);

        osc1.start();
        osc2.start();
        lfo.start();
        registerCleanup(() => {
          try {
            osc1.stop();
            osc2.stop();
            lfo.stop();
          } catch {}
        });
        break;
      }

      case 'combat_drums': {
        const triggerDrumHit = (freq: number, dur: number, accent: number) => {
          if (stopped) return;
          const t = ctx.currentTime;
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t);
          osc.frequency.exponentialRampToValueAtTime(32, t + dur);
          g.gain.setValueAtTime(accent, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + dur);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(t);
          osc.stop(t + dur + 0.02);
        };

        let step = 0;
        triggerDrumHit(115, 0.28, 0.9);
        const interval = window.setInterval(() => {
          step = (step + 1) % 4;
          if (step === 0) triggerDrumHit(115, 0.28, 0.9);
          else if (step === 2) triggerDrumHit(88, 0.22, 0.65);
          else if (step === 3) triggerDrumHit(140, 0.14, 0.45);
        }, 320);

        registerCleanup(() => window.clearInterval(interval));
        break;
      }

      case 'thunder_clap': {
        const noise = ctx.createBufferSource();
        noise.buffer = this.createNoiseBuffer(ctx, 2.8);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(750, now);
        filter.frequency.exponentialRampToValueAtTime(75, now + 2.5);

        const g = ctx.createGain();
        g.gain.setValueAtTime(1.0, now);
        g.gain.exponentialRampToValueAtTime(0.01, now + 2.6);

        noise.connect(filter);
        filter.connect(g);
        g.connect(masterGain);
        noise.start(now);
        noise.stop(now + 2.7);
        finishOneShot(2700);
        break;
      }

      case 'creaking_door': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(135, now);
        osc.frequency.linearRampToValueAtTime(92, now + 0.7);
        osc.frequency.linearRampToValueAtTime(160, now + 1.4);
        osc.frequency.linearRampToValueAtTime(60, now + 2.0);

        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 320;
        filter.Q.value = 4;

        g.gain.setValueAtTime(0.01, now);
        g.gain.linearRampToValueAtTime(0.65, now + 0.2);
        g.gain.exponentialRampToValueAtTime(0.01, now + 2.1);

        osc.connect(filter);
        filter.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 2.15);
        finishOneShot(2200);
        break;
      }

      case 'sword_clash':
      case 'trap_trigger': {
        const freqs = preset === 'sword_clash' ? [920, 1480, 2150, 2760] : [540, 1180, 1720];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx % 2 === 0 ? 'square' : 'sawtooth';
          osc.frequency.setValueAtTime(f, now + idx * 0.03);
          osc.frequency.exponentialRampToValueAtTime(f * 0.65, now + 0.55);
          g.gain.setValueAtTime(0.35, now + idx * 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now + idx * 0.03);
          osc.stop(now + 0.65);
        });
        finishOneShot(750);
        break;
      }

      case 'dragon_roar': {
        const osc = ctx.createOscillator();
        const noise = ctx.createBufferSource();
        noise.buffer = this.createNoiseBuffer(ctx, 2.5);

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(150, now);
        osc.frequency.linearRampToValueAtTime(75, now + 1.2);
        osc.frequency.linearRampToValueAtTime(42, now + 2.3);

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(420, now);
        filter.frequency.linearRampToValueAtTime(140, now + 2.3);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.05, now);
        g.gain.linearRampToValueAtTime(0.95, now + 0.35);
        g.gain.exponentialRampToValueAtTime(0.01, now + 2.4);

        osc.connect(filter);
        noise.connect(filter);
        filter.connect(g);
        g.connect(masterGain);

        osc.start(now);
        noise.start(now);
        osc.stop(now + 2.45);
        noise.stop(now + 2.45);
        finishOneShot(2500);
        break;
      }

      case 'arcane_blast': {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(180, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.35);
        osc.frequency.exponentialRampToValueAtTime(65, now + 1.2);

        g.gain.setValueAtTime(0.7, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 1.25);

        osc.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 1.3);
        finishOneShot(1350);
        break;
      }

      case 'healing_chime': {
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + i * 0.11);
          g.gain.setValueAtTime(0.35, now + i * 0.11);
          g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 1.4);
          osc.connect(g);
          g.connect(masterGain);
          osc.start(now + i * 0.11);
          osc.stop(now + i * 0.11 + 1.45);
        });
        finishOneShot(1900);
        break;
      }

      case 'war_horn':
      case 'dice_roll':
      default: {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(110, now); // A2 horn
        osc.frequency.linearRampToValueAtTime(164.81, now + 0.4); // E3

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 460;

        g.gain.setValueAtTime(0.02, now);
        g.gain.linearRampToValueAtTime(0.75, now + 0.35);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.0);

        osc.connect(filter);
        filter.connect(g);
        g.connect(masterGain);
        osc.start(now);
        osc.stop(now + 2.05);
        finishOneShot(2100);
        break;
      }
    }

    const durationMs = CONTINUOUS_PRESET_MS[preset];
    const continuous = durationMs !== undefined;
    if (continuous && !loop) finishOneShot(durationMs);

    const track: ActiveTrack = {
      item,
      loop: continuous && loop,
      volume,
      paused: false,
      isFile: false,
      // Short effects cannot be paused or looped.
      canPause: continuous,
      canLoop: continuous,
      stopFn: teardown,
      applyVolumeFn: () => {
        masterGain.gain.setValueAtTime(clamp01(track.volume * this.masterVolume), ctx.currentTime);
      },
      setPausedFn: (paused) => {
        if (paused) {
          teardown();
          return;
        }
        // A synth ambience has no position: resuming builds it again.
        this.playProceduralSynth(item, track.volume, track.loop);
      },
      setLoopFn: (next) => {
        if (track.paused) return;
        if (next) window.clearTimeout(finishTimer);
        else if (durationMs !== undefined) finishOneShot(durationMs);
      },
      seekFn: () => {},
      progressFn: () => null,
    };
    this.activeTracks.set(item.id, track);

    this.notify();
  }
}

export const soundboardEngine = new SoundboardEngine();
