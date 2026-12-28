import { useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  Music2,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SOUNDTRACK_MOODS } from '../utils/musicSynth';
import { buildMusicWaveformBars } from '../utils/studioLogic';
import type { AudioMixConfig, AudioMixTrackId } from '../types/studio';

interface TimelineAudioMixerProps {
  audioMix: AudioMixConfig;
  durationSec: number;
  currentTimeSec: number;
  isSynthesizing: boolean;
  isPlaying: boolean;
  hasAttachedLabTrack: boolean;
  attachedLabLabel: string;
  hasCustomUpload: boolean;
  onChangeMix: (patch: Partial<AudioMixConfig>) => void;
  onSelectTrack: (trackId: AudioMixTrackId) => void;
  onUploadFile: (file: File) => void;
  onSeek: (timeSec: number) => void;
  onApplyBpm: () => void;
}

const MOOD_ACCENT: Record<string, string> = {
  cinematic_thriller: '#E5484D',
  tech_pulse: '#3B82F6',
  bollywood_warm: '#F59E0B',
  inspiring_doc: '#10B981',
  lofi_chill: '#8B5CF6',
  epic_action: '#F97316',
  custom: '#06B6D4',
};

export function TimelineAudioMixer({
  audioMix,
  durationSec,
  currentTimeSec,
  isSynthesizing,
  isPlaying,
  hasAttachedLabTrack,
  attachedLabLabel,
  hasCustomUpload,
  onChangeMix,
  onSelectTrack,
  onUploadFile,
  onSeek,
  onApplyBpm,
}: TimelineAudioMixerProps) {
  const [expanded, setExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedMoodPreset = useMemo(
    () => SOUNDTRACK_MOODS.find((m) => m.id === audioMix.trackId) || null,
    [audioMix.trackId]
  );

  const isTrackActive = audioMix.trackId !== 'none';
  const accentColor = MOOD_ACCENT[audioMix.trackId] || '#64748B';
  const effectiveBpm = audioMix.bpmOverride ?? selectedMoodPreset?.defaultBpm ?? 96;

  const waveformBars = useMemo(() => {
    if (!isTrackActive) return [];
    const seed = `${audioMix.trackId}-${effectiveBpm}-${audioMix.customLabel || ''}`;
    return buildMusicWaveformBars(seed, 42, audioMix.fadeInSec, audioMix.fadeOutSec, durationSec);
  }, [isTrackActive, audioMix.trackId, audioMix.customLabel, audioMix.fadeInSec, audioMix.fadeOutSec, effectiveBpm, durationSec]);

  const progressPct = Math.max(0, Math.min(100, (currentTimeSec / Math.max(0.1, durationSec)) * 100));

  return (
    <div className="mb-3 rounded-lg border border-white/8 bg-[#0D121A] px-2.5 py-2">
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/wav,audio/mpeg,audio/mp3,audio/ogg,audio/mp4,audio/x-m4a,audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadFile(f);
          e.target.value = '';
        }}
      />

      {/* Compact single-row music lane header */}
      <div className="flex items-center gap-1.5">
        <span
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#151C28]"
          style={{ color: isTrackActive && !audioMix.muted ? accentColor : '#64748B' }}
        >
          {isSynthesizing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Music2 className="h-3.5 w-3.5" />
          )}
        </span>

        <select
          aria-label="Background instrumental track"
          value={audioMix.trackId}
          onChange={(e) => onSelectTrack(e.target.value as AudioMixTrackId)}
          className="min-w-0 flex-1 truncate rounded-md border border-white/10 bg-[#151C28] px-2 py-1 text-[11px] font-medium text-slate-200 focus:border-[#E5484D]/60 focus:outline-none"
        >
          <option value="none">No Music Track</option>
          <optgroup label="Free Instrumental Beds">
            {SOUNDTRACK_MOODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.defaultBpm} BPM
              </option>
            ))}
          </optgroup>
          {(hasAttachedLabTrack || hasCustomUpload || audioMix.trackId === 'custom') && (
            <optgroup label="Attached / Local Audio">
              <option value="custom">
                {audioMix.customLabel || (hasAttachedLabTrack ? attachedLabLabel : 'Local Audio Track')}
              </option>
            </optgroup>
          )}
        </select>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Upload local instrumental (.mp3 / .wav / .ogg / .m4a)"
          aria-label="Upload local instrumental track"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#151C28] text-slate-300 hover:bg-[#1E2736] hover:text-white transition-colors"
        >
          <Upload className="h-3 w-3" />
        </button>

        {isTrackActive && (
          <button
            type="button"
            onClick={() => onChangeMix({ muted: !audioMix.muted })}
            title={audioMix.muted ? 'Unmute background music' : 'Mute background music'}
            aria-label={audioMix.muted ? 'Unmute background music' : 'Mute background music'}
            className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors ${
              audioMix.muted
                ? 'border-amber-500/40 bg-amber-500/12 text-amber-300'
                : 'border-white/10 bg-[#151C28] text-slate-300 hover:bg-[#1E2736] hover:text-white'
            }`}
          >
            {audioMix.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
          </button>
        )}

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label="Toggle audio mixer controls"
          className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            expanded
              ? 'border-[#E5484D]/50 bg-[#E5484D]/14 text-[#FCA5A5]'
              : 'border-white/10 bg-[#151C28] text-slate-300 hover:bg-[#1E2736] hover:text-white'
          }`}
        >
          <SlidersHorizontal className="h-3 w-3" />
          Mix
          {expanded ? <ChevronUp className="h-2.5 w-2.5" /> : <ChevronDown className="h-2.5 w-2.5" />}
        </button>
      </div>

      {/* Scrubbable mini waveform lane showing fade & volume envelope */}
      {isTrackActive && (
        <button
          type="button"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            onSeek(Number((ratio * durationSec).toFixed(1)));
          }}
          title="Click anywhere on the music lane to scrub preview"
          aria-label="Music track waveform timeline"
          className="relative mt-2 flex h-7 w-full items-center gap-[2px] overflow-hidden rounded-md border border-white/6 bg-[#090D13] px-1.5"
        >
          {waveformBars.map((amp, i) => {
            const barPct = ((i + 0.5) / waveformBars.length) * 100;
            const passed = barPct <= progressPct;
            const effectiveScale = audioMix.muted ? 0.2 : Math.max(0.25, audioMix.musicVolume * 1.4);
            const hPct = Math.max(14, Math.min(92, Math.round(amp * effectiveScale * 88)));
            return (
              <span
                key={i}
                className="flex-1 rounded-[1px] transition-opacity"
                style={{
                  height: `${hPct}%`,
                  backgroundColor: accentColor,
                  opacity: audioMix.muted ? 0.18 : passed ? (isPlaying ? 0.95 : 0.8) : 0.34,
                }}
              />
            );
          })}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 top-0 w-[2px] bg-white/90"
            style={{ left: `${progressPct}%` }}
          />
        </button>
      )}

      {/* Expandable Audio Mixer Panel */}
      {expanded && (
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-white/8 pt-2.5 text-[11px]">
          <label className="space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span>Music Level</span>
              <span className="font-mono tabular-nums text-slate-200">
                {Math.round(audioMix.musicVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={audioMix.musicVolume}
              onChange={(e) => onChangeMix({ musicVolume: Number(e.target.value), muted: false })}
              className="block h-1.5 w-full cursor-pointer appearance-none rounded bg-[#1F2937]"
              style={{ accentColor }}
            />
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span>Voice Level</span>
              <span className="font-mono tabular-nums text-slate-200">
                {Math.round(audioMix.voiceVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.25}
              step={0.05}
              value={audioMix.voiceVolume}
              onChange={(e) => onChangeMix({ voiceVolume: Number(e.target.value) })}
              className="block h-1.5 w-full cursor-pointer appearance-none rounded bg-[#1F2937] accent-[#E5484D]"
            />
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span>Fade In</span>
              <span className="font-mono tabular-nums text-slate-200">
                {audioMix.fadeInSec.toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={4}
              step={0.2}
              value={audioMix.fadeInSec}
              onChange={(e) => onChangeMix({ fadeInSec: Number(e.target.value) })}
              className="block h-1.5 w-full cursor-pointer appearance-none rounded bg-[#1F2937] accent-slate-300"
            />
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between text-slate-400">
              <span>Fade Out</span>
              <span className="font-mono tabular-nums text-slate-200">
                {audioMix.fadeOutSec.toFixed(1)}s
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={4}
              step={0.2}
              value={audioMix.fadeOutSec}
              onChange={(e) => onChangeMix({ fadeOutSec: Number(e.target.value) })}
              className="block h-1.5 w-full cursor-pointer appearance-none rounded bg-[#1F2937] accent-slate-300"
            />
          </label>

          {selectedMoodPreset && (
            <div className="col-span-2 flex items-center gap-2 pt-0.5">
              <div className="flex-1 space-y-1">
                <div className="flex items-center justify-between text-slate-400">
                  <span>Tempo</span>
                  <span className="font-mono tabular-nums text-slate-200">{effectiveBpm} BPM</span>
                </div>
                <input
                  type="range"
                  min={64}
                  max={148}
                  step={2}
                  value={effectiveBpm}
                  onChange={(e) => onChangeMix({ bpmOverride: Number(e.target.value) })}
                  className="block h-1.5 w-full cursor-pointer appearance-none rounded bg-[#1F2937]"
                  style={{ accentColor }}
                />
              </div>
              <button
                type="button"
                disabled={isSynthesizing}
                onClick={onApplyBpm}
                className="mt-3.5 rounded-md border border-white/12 bg-[#18202C] px-2.5 py-1 text-[10px] font-medium text-slate-100 hover:bg-[#222C3B] disabled:opacity-50 whitespace-nowrap"
              >
                {isSynthesizing ? 'Rendering…' : 'Update'}
              </button>
            </div>
          )}

          <div className="col-span-2 flex items-center justify-between gap-2 pt-0.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={audioMix.autoDuck}
                onChange={(e) => onChangeMix({ autoDuck: e.target.checked })}
                className="h-3.5 w-3.5 rounded border-white/20 bg-[#151C28] accent-[#E5484D]"
              />
              <span>Auto-duck under voice</span>
            </label>
            <span className="text-[10px] text-slate-500">Baked into .webm export</span>
          </div>
        </div>
      )}
    </div>
  );
}
