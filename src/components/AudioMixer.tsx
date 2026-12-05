import React, { useEffect, useState } from 'react';
import { Pause, Play, Repeat, RotateCcw, SlidersHorizontal, Square, VolumeX } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { soundboardEngine, TrackState } from '../services/audioEngine';

const formatTime = (seconds: number) => {
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

const iconButton =
  'p-1.5 rounded border border-stone-800 bg-stone-900 hover:bg-stone-800 text-stone-300 cursor-pointer disabled:opacity-30 disabled:cursor-default';

const VolumeSlider: React.FC<{ label: string; value: number; onChange: (v: number) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <div className="flex items-center gap-2">
    <input
      type="range"
      min={0}
      max={100}
      value={Math.round(value * 100)}
      onChange={(e) => onChange(Number(e.target.value) / 100)}
      aria-label={label}
      className="flex-1 min-w-0 accent-amber-500 cursor-pointer"
    />
    <span className="w-9 text-right text-[10px] font-mono text-stone-400">
      {Math.round(value * 100)}%
    </span>
  </div>
);

const TrackRow: React.FC<{ track: TrackState }> = ({ track }) => {
  const { tr } = useLanguage();
  const { id, name } = track.item;
  const progress = soundboardEngine.getProgress(id);
  const pauseLabel = track.paused ? tr('Resume', 'Riprendi') : tr('Pause', 'Pausa');
  const loopLabel = track.loop ? tr('Loop on', 'Loop attivo') : tr('Loop off', 'Loop disattivato');

  return (
    <div className="p-2.5 rounded-lg bg-stone-950 border border-stone-800 space-y-1.5">
      <div className="flex items-center gap-1">
        <span
          className={`flex-1 min-w-0 truncate text-xs font-bold ${
            track.paused ? 'text-stone-500' : 'text-amber-200'
          }`}
        >
          {name}
        </span>
        <button
          onClick={() => soundboardEngine.setPaused(id, !track.paused)}
          disabled={!track.canPause}
          title={pauseLabel}
          aria-label={`${pauseLabel}: ${name}`}
          className={iconButton}
        >
          {track.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
        </button>
        {track.isFile && (
          <button
            onClick={() => soundboardEngine.seek(id, 0)}
            title={tr('Back to start', "Torna all'inizio")}
            aria-label={`${tr('Back to start', "Torna all'inizio")}: ${name}`}
            className={iconButton}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          onClick={() => soundboardEngine.setTrackLoop(id, !track.loop)}
          disabled={!track.canLoop}
          title={loopLabel}
          aria-label={`Loop: ${name}`}
          aria-pressed={track.loop}
          className={`${iconButton} ${track.loop ? '!border-amber-500 !text-amber-300' : ''}`}
        >
          <Repeat className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => soundboardEngine.stop(id)}
          title="Stop"
          aria-label={`Stop: ${name}`}
          className={iconButton}
        >
          <Square className="w-3.5 h-3.5 fill-current" />
        </button>
      </div>

      <VolumeSlider
        label={`${tr('Volume', 'Volume')}: ${name}`}
        value={track.volume}
        onChange={(v) => soundboardEngine.setTrackVolume(id, v)}
      />

      {progress && (
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={progress.duration}
            step="any"
            value={progress.current}
            onChange={(e) => soundboardEngine.seek(id, Number(e.target.value))}
            aria-label={`${tr('Position', 'Posizione')}: ${name}`}
            className="flex-1 min-w-0 accent-stone-400 cursor-pointer"
          />
          <span className="text-[10px] font-mono text-stone-500">
            {formatTime(progress.current)} / {formatTime(progress.duration)}
          </span>
        </div>
      )}
    </div>
  );
};

/** Live controls for the master volume and every sound currently playing. */
export const AudioMixer: React.FC = () => {
  const { tr } = useLanguage();
  const [, setTick] = useState(0);
  const tracks = soundboardEngine.getTracks();
  const followsPosition = tracks.some((t) => t.isFile);

  useEffect(() => soundboardEngine.subscribe(() => setTick((t) => t + 1)), []);

  // Playback position changes without engine notifications.
  useEffect(() => {
    if (!followsPosition) return;
    const timer = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(timer);
  }, [followsPosition]);

  return (
    <div className="bg-stone-900/90 border border-stone-800 rounded-xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="font-header text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
          <SlidersHorizontal className="w-4 h-4" /> Mixer
        </span>
        {tracks.length > 0 && (
          <button
            onClick={() => soundboardEngine.stopAll()}
            className="text-[10px] px-2 py-0.5 rounded bg-red-900 text-amber-100 font-bold flex items-center gap-1 cursor-pointer"
          >
            <VolumeX className="w-3 h-3" /> {tr('Stop All', 'Stop Tutti')}
          </button>
        )}
      </div>

      <div className="space-y-1">
        <div className="text-[10px] uppercase text-stone-400">
          {tr('Master volume', 'Volume generale')}
        </div>
        <VolumeSlider
          label={tr('Master volume', 'Volume generale')}
          value={soundboardEngine.getMasterVolume()}
          onChange={(v) => soundboardEngine.setMasterVolume(v)}
        />
      </div>

      {tracks.length === 0 ? (
        <p className="text-xs text-stone-500 italic">
          {tr(
            'Start a sound to control it here.',
            'Avvia un suono per controllarlo da qui.'
          )}
        </p>
      ) : (
        tracks.map((t) => <TrackRow key={t.item.id} track={t} />)
      )}
    </div>
  );
};
