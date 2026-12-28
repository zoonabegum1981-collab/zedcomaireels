import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clapperboard,
  Download,
  Film,
  Link2,
  Loader2,
  Play,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { COLOR_GRADE_PRESETS, TRANSITION_OPTIONS } from '../data/cinematicFx';
import { AVATAR_PRESETS, STAGE_PRESETS } from '../data/seedData';
import { CHARACTER_ACTION_OPTIONS, WALK_DIRECTION_OPTIONS } from '../three/characterActions';
import type {
  AvatarId,
  CameraMove,
  CameraPreset,
  CharacterAction,
  CinematicFxConfig,
  ContentLanguage,
  MovieScene,
  MovieShotType,
  SceneMood,
  SetPropPreset,
  StagePresetId,
  TransitionStyle,
  WalkDirection,
} from '../types/studio';

interface MovieScenesPanelProps {
  scenes: MovieScene[];
  activeSceneIndex: number;
  multiCast: boolean;
  language: ContentLanguage;
  cinematicFx: CinematicFxConfig;
  generatingScenes: boolean;
  generatingLongMovie: boolean;
  synthesizingSceneId: string | null;
  synthesizingAllVoices: boolean;
  exporting: boolean;
  exportPct: number;
  onToggleMultiCast: (val: boolean) => void;
  onUpdateCinematicFx: (patch: Partial<CinematicFxConfig>) => void;
  onGenerateLongMovie: (topic: string, targetDurationSec: number) => void;
  onGenerateAiScenes: () => void;
  onAutoSplitLocal: () => void;
  onGenerateAllVoices: () => void;
  onGenerateSceneVoice: (sceneId: string) => void;
  onExportMovie: () => void;
  onJumpToScene: (index: number) => void;
  onUpdateScene: (sceneId: string, patch: Partial<MovieScene>) => void;
  onAddScene: () => void;
  onDeleteScene: (sceneId: string) => void;
  onMoveScene: (index: number, delta: -1 | 1) => void;
}

const CAMERA_MOVE_OPTIONS: Array<{ id: CameraMove; label: string }> = [
  { id: 'push_in', label: 'Push In' },
  { id: 'pull_out', label: 'Pull Out' },
  { id: 'pan_left', label: 'Pan Left' },
  { id: 'pan_right', label: 'Pan Right' },
  { id: 'static', label: 'Static' },
];

const CAMERA_SHOT_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'waist', label: 'Full Body' },
  { id: 'portrait', label: 'Half Body' },
  { id: 'dynamic', label: 'Hero 3/4' },
  { id: 'closeup', label: 'Close-Up' },
  { id: 'wide', label: 'Wide Shot' },
  { id: 'pov', label: 'POV' },
];

const MOOD_OPTIONS: Array<{ id: SceneMood; label: string }> = [
  { id: 'confident', label: 'Confident' },
  { id: 'excited', label: 'Excited' },
  { id: 'thoughtful', label: 'Thoughtful' },
  { id: 'warm', label: 'Warm' },
  { id: 'dramatic', label: 'Dramatic' },
];

export function MovieScenesPanel({
  scenes,
  activeSceneIndex,
  multiCast,
  language,
  cinematicFx,
  generatingScenes,
  generatingLongMovie,
  synthesizingSceneId,
  synthesizingAllVoices,
  exporting,
  exportPct,
  onToggleMultiCast,
  onUpdateCinematicFx,
  onGenerateLongMovie,
  onGenerateAiScenes,
  onAutoSplitLocal,
  onGenerateAllVoices,
  onGenerateSceneVoice,
  onExportMovie,
  onJumpToScene,
  onUpdateScene,
  onAddScene,
  onDeleteScene,
  onMoveScene,
}: MovieScenesPanelProps) {
  const [longTopic, setLongTopic] = useState('');
  const [targetSec, setTargetSec] = useState(75);
  const totalSec = scenes.reduce((sum, s) => sum + Math.max(2, s.durationSec || 4), 0);
  const voicedCount = scenes.filter((s) => Boolean(s.audioBase64)).length;

  return (
    <div className="space-y-5">
      {/* 1+ Minute Continuous AI Movie Generator */}
      <div className="rounded-lg border border-[#E5484D]/35 bg-[#121620] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-[#E5484D]" />
              Long Movie Generator (1–3 Min Continuous)
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Choose any topic and AI writes a 1+ minute script with characters walking, acting, and interconnected seamless scene transitions.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_132px]">
          <input
            type="text"
            value={longTopic}
            onChange={(e) => setLongTopic(e.target.value)}
            placeholder={
              language === 'en-US'
                ? 'Topic, e.g. Two friends discover a glowing drone in midnight Mumbai'
                : 'विषय लिखें, जैसे: आधी रात मुंबई में एक रहस्यमयी ड्रोन की कहानी'
            }
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
          />
          <select
            aria-label="Target movie duration"
            value={targetSec}
            onChange={(e) => setTargetSec(Number(e.target.value) || 75)}
            className="w-full rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
          >
            <option value={65}>65s (1+ min)</option>
            <option value={75}>75s (1.25 min)</option>
            <option value={90}>90s (1.5 min)</option>
            <option value={120}>120s (2 min)</option>
            <option value={150}>150s (2.5 min)</option>
          </select>
        </div>
        <button
          type="button"
          onClick={() => {
            if (longTopic.trim()) onGenerateLongMovie(longTopic.trim(), targetSec);
          }}
          disabled={generatingLongMovie || !longTopic.trim()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#E5484D] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-55 transition-colors"
        >
          {generatingLongMovie ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Film className="h-3.5 w-3.5" />
          )}
          {generatingLongMovie
            ? `Directing ${targetSec}s Continuous Movie...`
            : `Generate ${targetSec}s Continuous AI Movie`}
        </button>
      </div>

      {/* Director Controls Toolbar */}
      <div className="rounded-lg border border-white/8 bg-[#0D121A] p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Film className="h-4 w-4 text-[#E5484D]" />
              3D Script-to-Movie Director
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Turns your {language === 'en-US' ? 'script' : 'Hindi script'} into directed 3D scenes with character acting, camera moves, stage cuts, and synced dialogue.
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-[#161D28] p-1">
            <button
              type="button"
              onClick={() => onToggleMultiCast(false)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                !multiCast ? 'bg-[#1C2432] text-white ring-1 ring-white/15' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Single Character
            </button>
            <button
              type="button"
              onClick={() => onToggleMultiCast(true)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                multiCast ? 'bg-[#1C2432] text-white ring-1 ring-white/15' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Multi-Cast (4)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onGenerateAiScenes}
            disabled={generatingScenes}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#E5484D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {generatingScenes ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Clapperboard className="h-3.5 w-3.5" />}
            {generatingScenes ? 'Directing Scenes...' : 'Generate Movie Scenes'}
          </button>

          <button
            type="button"
            onClick={onAutoSplitLocal}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B] transition-colors whitespace-nowrap"
          >
            <Scissors className="h-3.5 w-3.5" />
            Auto-Split Script
          </button>

          {scenes.length > 0 && (
            <button
              type="button"
              onClick={onGenerateAllVoices}
              disabled={synthesizingAllVoices}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5484D]/45 bg-[#E5484D]/12 px-3 py-2 text-xs font-semibold text-[#F87171] hover:bg-[#E5484D]/22 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {synthesizingAllVoices ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
              {synthesizingAllVoices ? 'Voicing...' : `Voice All (${voicedCount}/${scenes.length})`}
            </button>
          )}

          <button
            type="button"
            onClick={onAddScene}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222C3B] transition-colors whitespace-nowrap ${
              scenes.length === 0 ? 'col-span-2' : ''
            }`}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Scene
          </button>
        </div>

        {scenes.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5 text-[11px] text-slate-400">
            <span className="font-mono tabular-nums">
              {scenes.length} scenes · {totalSec}s movie runtime
            </span>
            <button
              type="button"
              onClick={onExportMovie}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-[11px] font-semibold text-[#0A0D12] hover:bg-slate-200 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {exporting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
              {exporting ? `Rendering ${exportPct}%` : 'Export Full Movie'}
            </button>
          </div>
        )}
      </div>

      {/* Cinematic Look & FX Controls */}
      <div className="rounded-lg border border-white/8 bg-[#0D121A] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white">Cinematic Look &amp; Transitions</span>
          <select
            aria-label="Scene transition style"
            value={cinematicFx.transition}
            onChange={(e) => onUpdateCinematicFx({ transition: e.target.value as CinematicFxConfig['transition'] })}
            className="rounded-md border border-white/10 bg-[#18202C] px-2.5 py-1 text-[11px] text-slate-100 focus:border-[#E5484D] focus:outline-none"
          >
            {TRANSITION_OPTIONS.map((t) => (
              <option key={t.id} value={t.id}>
                Cut: {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {COLOR_GRADE_PRESETS.map((preset) => {
            const active = cinematicFx.colorGrade === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onUpdateCinematicFx({ colorGrade: preset.id })}
                className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[#E5484D] bg-[#E5484D]/12 text-white'
                    : 'border-white/8 bg-[#161D28] text-slate-300 hover:border-white/20'
                }`}
              >
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/15"
                  style={{ background: preset.swatch }}
                  aria-hidden="true"
                />
                <span className="truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1 text-[11px] text-slate-300">
          {(
            [
              { key: 'letterbox', label: '2.39:1 Letterbox' },
              { key: 'vignette', label: 'Vignette' },
              { key: 'filmGrain', label: 'Film Grain' },
              { key: 'lensFlare', label: 'Lens Flare' },
              { key: 'particles', label: 'Bokeh Dust' },
            ] as const
          ).map((fx) => (
            <label key={fx.key} className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cinematicFx[fx.key]}
                onChange={(e) => onUpdateCinematicFx({ [fx.key]: e.target.checked })}
                className="h-3.5 w-3.5 rounded accent-[#E5484D]"
              />
              {fx.label}
            </label>
          ))}
        </div>
      </div>

      {/* Empty State */}
      {scenes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/12 bg-[#0D121A] px-6 py-10 text-center">
          <Clapperboard className="mx-auto mb-3 h-8 w-8 text-slate-500" />
          <p className="text-sm font-medium text-slate-200">No movie scenes built yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-400">
            Click <strong className="text-white">Generate Movie Scenes</strong> for AI camera direction, or{' '}
            <strong className="text-white">Auto-Split Script</strong> to build playable 3D scenes immediately from your script.
          </p>
        </div>
      ) : (
        <div className="max-h-[520px] space-y-3 overflow-y-auto pr-1">
          {scenes.map((scene, idx) => {
            const isActive = idx === activeSceneIndex;
            const isVoicing = synthesizingSceneId === scene.id;
            return (
              <div
                key={scene.id}
                className={`rounded-xl border p-4 transition-colors ${
                  isActive
                    ? 'border-[#E5484D] bg-[#E5484D]/8'
                    : 'border-white/8 bg-[#141A24] hover:border-white/18'
                }`}
              >
                {/* Card Header */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onJumpToScene(idx)}
                      title="Play from this scene"
                      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-mono font-semibold transition-colors ${
                        isActive
                          ? 'bg-[#E5484D] text-white'
                          : 'bg-[#1C2432] text-slate-200 hover:bg-[#273244]'
                      }`}
                    >
                      <Play className="h-2.5 w-2.5" />
                      SC {String(idx + 1).padStart(2, '0')}
                    </button>
                    <input
                      type="text"
                      value={scene.title}
                      onChange={(e) => onUpdateScene(scene.id, { title: e.target.value })}
                      aria-label={`Scene ${idx + 1} title`}
                      className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-white hover:border-white/10 focus:border-[#E5484D] focus:bg-[#18202C] focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onGenerateSceneVoice(scene.id)}
                      disabled={isVoicing}
                      title="Generate voiceover for this scene"
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        scene.audioBase64
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-white/10 bg-[#18202C] text-slate-300 hover:text-white'
                      }`}
                    >
                      {isVoicing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Volume2 className="h-3 w-3" />}
                      {scene.audioBase64 ? 'Voiced' : 'Voice'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveScene(idx, -1)}
                      disabled={idx === 0}
                      aria-label="Move scene up"
                      className="rounded-md border border-white/10 bg-[#18202C] p-1 text-slate-400 hover:text-white disabled:opacity-35"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveScene(idx, 1)}
                      disabled={idx === scenes.length - 1}
                      aria-label="Move scene down"
                      className="rounded-md border border-white/10 bg-[#18202C] p-1 text-slate-400 hover:text-white disabled:opacity-35"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteScene(scene.id)}
                      aria-label="Delete scene"
                      className="rounded-md border border-white/10 bg-[#18202C] p-1 text-slate-400 hover:text-[#F87171]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                {/* Dialogue */}
                <textarea
                  rows={2}
                  value={scene.dialogue}
                  onChange={(e) => onUpdateScene(scene.id, { dialogue: e.target.value, audioBase64: undefined })}
                  aria-label={`Scene ${idx + 1} dialogue`}
                  placeholder="संवाद लिखें..."
                  className="mb-2.5 w-full resize-y rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs leading-relaxed text-slate-100 focus:border-[#E5484D] focus:outline-none"
                />

                {/* Stage Direction */}
                <input
                  type="text"
                  value={scene.stageDirection}
                  onChange={(e) => onUpdateScene(scene.id, { stageDirection: e.target.value })}
                  aria-label={`Scene ${idx + 1} acting direction`}
                  placeholder="अभिनय / कैमरा निर्देश..."
                  className="mb-3 w-full rounded-md border border-white/8 bg-[#0F141D] px-3 py-1.5 text-[11px] text-slate-300 placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
                />

                {/* Scene Controls Grid (2 clean rows of 3 so labels stay fully readable) */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Character</span>
                    <select
                      value={scene.characterId}
                      onChange={(e) => {
                        const charId = e.target.value as AvatarId;
                        const preset = AVATAR_PRESETS.find((p) => p.id === charId);
                        onUpdateScene(scene.id, {
                          characterId: charId,
                          voice: preset?.defaults.voice || scene.voice,
                          audioBase64: undefined,
                        });
                      }}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {AVATAR_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Set</span>
                    <select
                      value={scene.stage}
                      onChange={(e) => onUpdateScene(scene.id, { stage: e.target.value as StagePresetId })}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {STAGE_PRESETS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Shot</span>
                    <select
                      value={scene.camera}
                      onChange={(e) => onUpdateScene(scene.id, { camera: e.target.value as CameraPreset })}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {CAMERA_SHOT_OPTIONS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Motion</span>
                    <select
                      value={scene.cameraMove}
                      onChange={(e) => onUpdateScene(scene.id, { cameraMove: e.target.value as CameraMove })}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {CAMERA_MOVE_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Mood</span>
                    <select
                      value={scene.mood}
                      onChange={(e) => onUpdateScene(scene.id, { mood: e.target.value as SceneMood })}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {MOOD_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Sec</span>
                    <input
                      type="number"
                      min={2}
                      max={30}
                      value={scene.durationSec}
                      onChange={(e) =>
                        onUpdateScene(scene.id, {
                          durationSec: Math.max(2, Math.min(30, Number(e.target.value) || 4)),
                        })
                      }
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 font-mono text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    />
                  </label>

                  <label className="block col-span-2 sm:col-span-1">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Framing</span>
                    <select
                      value={scene.shotType || 'solo'}
                      onChange={(e) => {
                        const shotType = e.target.value as MovieShotType;
                        const fallbackCoStar =
                          AVATAR_PRESETS.find((p) => p.id !== scene.characterId)?.id || 'kai';
                        onUpdateScene(scene.id, {
                          shotType,
                          secondaryCharacterId:
                            shotType === 'solo'
                              ? undefined
                              : scene.secondaryCharacterId && scene.secondaryCharacterId !== scene.characterId
                                ? scene.secondaryCharacterId
                                : fallbackCoStar,
                        });
                      }}
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      <option value="solo">Solo Speaker</option>
                      <option value="two_shot">Two-Shot</option>
                      <option value="over_shoulder">Over-Shoulder</option>
                    </select>
                  </label>

                  {(scene.shotType === 'two_shot' || scene.shotType === 'over_shoulder') && (
                    <label className="block col-span-2 sm:col-span-1">
                      <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Co-Star</span>
                      <select
                        value={
                          scene.secondaryCharacterId && scene.secondaryCharacterId !== scene.characterId
                            ? scene.secondaryCharacterId
                            : AVATAR_PRESETS.find((p) => p.id !== scene.characterId)?.id || 'kai'
                        }
                        onChange={(e) =>
                          onUpdateScene(scene.id, {
                            secondaryCharacterId: e.target.value as AvatarId,
                          })
                        }
                        className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                      >
                        {AVATAR_PRESETS.filter((p) => p.id !== scene.characterId).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="block col-span-2 sm:col-span-1">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Set Prop</span>
                    <select
                      value={scene.propPreset || 'none'}
                      onChange={(e) =>
                        onUpdateScene(scene.id, { propPreset: e.target.value as SetPropPreset })
                      }
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      <option value="none">None</option>
                      <option value="desk_mic">Desk + Mic</option>
                      <option value="holo_screen">Holo Screen</option>
                      <option value="neon_city">Neon City</option>
                      <option value="bookshelf">Bookshelf</option>
                    </select>
                  </label>

                  <label className="block col-span-2 sm:col-span-1">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Action</span>
                    <select
                      value={scene.action || 'idle_talk'}
                      onChange={(e) =>
                        onUpdateScene(scene.id, { action: e.target.value as CharacterAction })
                      }
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {CHARACTER_ACTION_OPTIONS.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {(scene.action === 'walk_in' ||
                    scene.action === 'walk_across' ||
                    scene.action === 'walk_out' ||
                    scene.action === 'jog') && (
                    <label className="block col-span-2 sm:col-span-1">
                      <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Walk Path</span>
                      <select
                        value={scene.walkDirection || 'left_to_right'}
                        onChange={(e) =>
                          onUpdateScene(scene.id, { walkDirection: e.target.value as WalkDirection })
                        }
                        className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                      >
                        {WALK_DIRECTION_OPTIONS.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="block col-span-2 sm:col-span-1">
                    <span className="mb-1 block text-[10px] uppercase tracking-wider text-slate-500">Transition In</span>
                    <select
                      value={scene.transitionIn || cinematicFx.transition}
                      onChange={(e) =>
                        onUpdateScene(scene.id, { transitionIn: e.target.value as TransitionStyle })
                      }
                      className="w-full rounded-md border border-white/10 bg-[#18202C] px-2 py-1.5 text-[11px] text-white focus:border-[#E5484D] focus:outline-none"
                    >
                      {TRANSITION_OPTIONS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {scene.continuityNote && (
                  <div className="flex items-center gap-1.5 border-t border-white/6 pt-2 text-[11px] text-slate-400">
                    <Link2 className="h-3 w-3 shrink-0 text-[#E5484D]" />
                    <span className="truncate">{scene.continuityNote}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
