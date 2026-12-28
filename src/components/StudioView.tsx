import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CalendarPlus,
  Camera,
  Check,
  Copy,
  Download,
  ExternalLink,
  FlipHorizontal2,
  FolderArchive,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { ReelStage3D, type ExportAudioOptions, type ReelStage3DHandle } from './ReelStage3D';
import type { ExternalAvatarInfo } from '../three/loadExternalAvatar';
import { FACE_EXPRESSION_PRESETS, type FaceExpressionPreset } from '../three/facialExpressions';
import { EMPTY_FORMANTS, extractAudioFormantFeatures, type AudioFormantFeatures } from '../three/phoneticViseme';
import { MovieScenesPanel } from './MovieScenesPanel';
import { TimelineAudioMixer } from './TimelineAudioMixer';
import { DEFAULT_CINEMATIC_FX } from '../data/cinematicFx';
import { AVATAR_PRESETS, STAGE_PRESETS } from '../data/seedData';
import {
  getHighlightSecondaryColor,
  isLightHighlightColor,
  SUBTITLE_COLOR_SWATCHES,
  SUBTITLE_HIGHLIGHT_PRESETS,
} from '../data/subtitleStyles';
import {
  pickSoundtrackMoodForMovie,
  renderProceduralSoundtrack,
  SOUNDTRACK_MOODS,
  startLiveAmbientBed,
  stopLiveAmbientBed,
  unlockLiveSfxAudio,
  type SoundtrackMoodId,
} from '../utils/musicSynth';
import {
  buildCaptionCues,
  buildLocalMovieStoryboard,
  computeMusicGainAtTime,
  DEFAULT_AUDIO_MIX,
  estimateScriptDurationSec,
  formatTimecode,
  getActiveMovieScene,
  getTotalMovieDuration,
  scoreTagsForReach,
} from '../utils/studioLogic';
import {
  buildVoiceToneStyleHint,
  clampVoicePitch,
  clampVoiceSpeed,
  createPitchShifterNode,
  formatVoicePitchLabel,
  formatVoiceSpeedLabel,
  resolveCharacterVoiceTone,
  VOICE_PITCH_MAX,
  VOICE_PITCH_MIN,
  VOICE_SPEED_MAX,
  VOICE_SPEED_MIN,
  type PitchShifterHandle,
} from '../utils/voiceTone';
import type {
  AudioMixConfig,
  AudioMixTrackId,
  AvatarConfig,
  AvatarId,
  BrandConfig,
  CameraPreset,
  CaptionStyle,
  CinematicFxConfig,
  ContentLanguage,
  DeliveryMode,
  MovieScene,
  ProjectArtifact,
  ReelProject,
  RenderQuality,
  SocialPlatform,
  VoiceId,
  VoiceToneSettings,
} from '../types/studio';
import {
  buildThumbnailArtifact,
  buildVideoExportArtifact,
  generateFreeArtifactBundle,
} from '../utils/artifacts';

export interface StudioViewHandle {
  exportMovieBlob: (opts: {
    scenes?: MovieScene[];
    durationSec?: number;
    aspectMode: 'vertical' | 'cinema';
    renderQuality: RenderQuality;
    includeAmbientScore?: boolean;
    audioBase64?: string;
    uploadSafeBitrate?: boolean;
    onProgress?: (pct: number) => void;
  }) => Promise<Blob>;
  captureThumbnailDataUrl: () => string | null;
}

interface StudioViewProps {
  activeReel: ReelProject;
  deferredPlatforms?: SocialPlatform[];
  soundtrackUrl?: string | null;
  soundtrackLabel?: string;
  autoPilotBanner?: { message: string; renderPct?: number; onStop?: () => void } | null;
  onUpdateReel: (updated: ReelProject) => void;
  onScheduleReel: (reel: ReelProject) => void;
  onSaveArtifacts?: (items: ProjectArtifact[]) => void;
  onOpenArtifacts?: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

type InspectorTab = 'script' | 'movies' | 'avatar' | 'brand' | 'tags';

const VOICES: Array<{ id: VoiceId; label: string; note: string }> = [
  { id: 'Kore', label: 'Kore', note: 'Female anchor' },
  { id: 'Puck', label: 'Puck', note: 'Conversational' },
  { id: 'Zephyr', label: 'Zephyr', note: 'Editorial' },
  { id: 'Fenrir', label: 'Fenrir', note: 'Tech analyst' },
  { id: 'Charon', label: 'Charon', note: 'Documentary' },
];

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'waist', label: 'Full Body' },
  { id: 'portrait', label: 'Half Body' },
  { id: 'dynamic', label: 'Hero 3/4' },
  { id: 'closeup', label: 'Close-Up' },
  { id: 'wide', label: 'Wide Shot' },
  { id: 'pov', label: 'POV' },
];

const QUICK_CAMERA_ANGLES: Array<{ id: CameraPreset; label: string }> = [
  { id: 'closeup', label: 'Close-Up' },
  { id: 'wide', label: 'Wide Shot' },
  { id: 'pov', label: 'POV' },
];

const QUICK_STAGE_PRESETS: Array<{ id: AvatarConfig['stage']; label: string; swatch: string; accent: string }> = [
  { id: 'cyber_neon', label: 'Cyber Neon City', swatch: '#09091A', accent: '#F43F8E' },
  { id: 'zen_garden', label: 'Zen Temple Garden', swatch: '#CFD8CE', accent: '#A93226' },
  { id: 'obsidian_loft', label: 'Obsidian Tech Loft', swatch: '#0E1116', accent: '#60A5FA' },
];

const CAPTION_OPTIONS: Array<{ id: CaptionStyle; label: string }> = [
  { id: 'karaoke', label: 'Karaoke' },
  { id: 'broadcast', label: 'Broadcast' },
  { id: 'bold', label: 'Bold Reel' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'off', label: 'Off' },
];

export const StudioView = forwardRef<StudioViewHandle, StudioViewProps>(function StudioView(
  {
    activeReel,
    deferredPlatforms = [],
    soundtrackUrl = null,
    soundtrackLabel = '',
    autoPilotBanner = null,
    onUpdateReel,
    onScheduleReel,
    onSaveArtifacts,
    onOpenArtifacts,
    onNotify,
  },
  ref
) {
  const stageRef = useRef<ReelStage3DHandle | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const bgMusicRef = useRef<HTMLAudioElement | null>(null);
  const analyserRef = useRef<{
    ctx: AudioContext;
    analyser: AnalyserNode;
    pitchShifter: PitchShifterHandle;
    data: Uint8Array<ArrayBuffer>;
  } | null>(null);
  const audioFormantRef = useRef<AudioFormantFeatures>(EMPTY_FORMANTS);
  const prevEnergyRef = useRef(0);
  const [expressionOverride, setExpressionOverride] = useState<FaceExpressionPreset>('auto');
  const [selectedToneCharacterId, setSelectedToneCharacterId] = useState<AvatarId>(activeReel.avatar.id);

  const [tab, setTab] = useState<InspectorTab>('script');
  const [aspectMode, setAspectMode] = useState<'vertical' | 'cinema'>('vertical');
  const [renderQuality, setRenderQuality] = useState<RenderQuality>('uhd_4k');
  const [movieModeEnabled, setMovieModeEnabled] = useState(true);
  const [multiCast, setMultiCast] = useState(false);
  const [generatingScenes, setGeneratingScenes] = useState(false);
  const [generatingLongMovie, setGeneratingLongMovie] = useState(false);
  const [synthesizingSceneId, setSynthesizingSceneId] = useState<string | null>(null);
  const [synthesizingAllVoices, setSynthesizingAllVoices] = useState(false);
  const lastSpokenSceneRef = useRef<string | null>(null);
  const wallClockAnchorRef = useRef<{ startedAtMs: number; startTimeSec: number }>({
    startedAtMs: 0,
    startTimeSec: 0,
  });
  const pendingSeekSecRef = useRef<number | null>(null);
  const activeSceneStartRef = useRef(0);
  const lastAudioSrcKeyRef = useRef<string>('');
  const liveBedActiveRef = useRef(false);
  const [audioMutedNotice, setAudioMutedNotice] = useState(false);
  const externalFileInputRef = useRef<HTMLInputElement | null>(null);
  const [externalAvatarFile, setExternalAvatarFile] = useState<File | null>(null);
  const [externalAvatarInfo, setExternalAvatarInfo] = useState<ExternalAvatarInfo | null>(null);
  const [externalAvatarFlip, setExternalAvatarFlip] = useState(false);
  const [externalAvatarLoading, setExternalAvatarLoading] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [audioEnergy, setAudioEnergy] = useState(0);
  const [synthesizing, setSynthesizing] = useState(false);
  const [generatingScript, setGeneratingScript] = useState(false);
  const [optimizingTags, setOptimizingTags] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [topicPrompt, setTopicPrompt] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [copiedTags, setCopiedTags] = useState(false);
  const [rationale, setRationale] = useState('');
  const [synthTrackCache, setSynthTrackCache] = useState<Record<string, string>>({});
  const synthCacheRef = useRef<Record<string, string>>({});
  const [synthesizingMusic, setSynthesizingMusic] = useState(false);
  const [customUploadUrl, setCustomUploadUrl] = useState<string | null>(null);
  const customUploadUrlRef = useRef<string | null>(null);
  const lastSoundtrackUrlRef = useRef<string | null>(soundtrackUrl);
  const [autoMovieAudio, setAutoMovieAudio] = useState(true);

  const language: ContentLanguage = activeReel.language || activeReel.avatar.language || 'hi-IN';
  const deliveryMode: DeliveryMode = activeReel.deliveryMode || 'talk';
  const movieScenes = activeReel.movieScenes || [];
  const cinematicFx: CinematicFxConfig = activeReel.cinematicFx || DEFAULT_CINEMATIC_FX;
  const isMovieActive = movieModeEnabled && movieScenes.length > 0;
  const audioMix: AudioMixConfig = useMemo(
    () => ({ ...DEFAULT_AUDIO_MIX, ...(activeReel.audioMix || {}) }),
    [activeReel.audioMix]
  );

  // Clean up generated object URLs, pitch shifter, and live fallback audio on unmount
  useEffect(() => {
    return () => {
      stopLiveAmbientBed();
      liveBedActiveRef.current = false;
      analyserRef.current?.pitchShifter.dispose();
      Object.values(synthCacheRef.current).forEach((u) => URL.revokeObjectURL(u));
      if (customUploadUrlRef.current) URL.revokeObjectURL(customUploadUrlRef.current);
    };
  }, []);

  // Keep selected voice-tone target synced when active reel changes
  useEffect(() => {
    setSelectedToneCharacterId(activeReel.avatar.id);
  }, [activeReel.id, activeReel.avatar.id]);

  // Automatically select newly attached tracks coming from Free Media Lab
  useEffect(() => {
    if (soundtrackUrl && soundtrackUrl !== lastSoundtrackUrlRef.current) {
      lastSoundtrackUrlRef.current = soundtrackUrl;
      onUpdateReel({
        ...activeReel,
        audioMix: {
          ...audioMix,
          trackId: 'custom',
          customLabel: soundtrackLabel || 'Free Media Lab Track',
          muted: false,
        },
      });
    } else if (!soundtrackUrl) {
      lastSoundtrackUrlRef.current = null;
    }
  }, [soundtrackUrl, soundtrackLabel]);

  const autoSelectedMoodId = useMemo<SoundtrackMoodId | null>(() => {
    if (!isMovieActive || !autoMovieAudio || audioMix.trackId !== 'none') return null;
    return pickSoundtrackMoodForMovie(movieScenes, activeReel.niche);
  }, [isMovieActive, autoMovieAudio, audioMix.trackId, movieScenes, activeReel.niche]);

  const effectiveBgMusicUrl = useMemo(() => {
    if (audioMix.trackId === 'custom') return customUploadUrl || soundtrackUrl || null;
    const targetMoodId = audioMix.trackId !== 'none' ? audioMix.trackId : autoSelectedMoodId;
    if (!targetMoodId) return null;
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === targetMoodId);
    if (!preset) return null;
    const bpm = audioMix.trackId !== 'none' ? (audioMix.bpmOverride ?? preset.defaultBpm) : preset.defaultBpm;
    return synthTrackCache[`${preset.id}_${bpm}`] || null;
  }, [audioMix.trackId, audioMix.bpmOverride, autoSelectedMoodId, customUploadUrl, soundtrackUrl, synthTrackCache]);

  // Auto-render preset or mood-matched movie soundtrack seamlessly in the background
  useEffect(() => {
    if (audioMix.trackId === 'custom') return;
    const targetMoodId = audioMix.trackId !== 'none' ? audioMix.trackId : autoSelectedMoodId;
    if (!targetMoodId) return;
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === targetMoodId);
    if (!preset) return;
    const bpm = Math.max(
      64,
      Math.min(
        148,
        Math.round(audioMix.trackId !== 'none' ? (audioMix.bpmOverride ?? preset.defaultBpm) : preset.defaultBpm)
      )
    );
    const key = `${preset.id}_${bpm}`;
    if (synthCacheRef.current[key]) return;
    let cancelled = false;
    setSynthesizingMusic(true);
    renderProceduralSoundtrack({ mood: preset.id, durationSec: 24, bpm, intensity: 0.72 })
      .then((rendered) => {
        if (cancelled) {
          URL.revokeObjectURL(rendered.url);
          return;
        }
        synthCacheRef.current[key] = rendered.url;
        setSynthTrackCache((prev) => ({ ...prev, [key]: rendered.url }));
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setSynthesizingMusic(false);
      });
    return () => {
      cancelled = true;
    };
  }, [audioMix.trackId, audioMix.bpmOverride, autoSelectedMoodId]);

  const baseDurationSec = useMemo(
    () => Math.max(activeReel.durationSec || 0, estimateScriptDurationSec(activeReel.script, language) || 12),
    [activeReel.durationSec, activeReel.script, language]
  );

  const durationSec = useMemo(
    () => (isMovieActive ? Math.max(3, getTotalMovieDuration(movieScenes)) : baseDurationSec),
    [isMovieActive, movieScenes, baseDurationSec]
  );

  const activeMovieInfo = useMemo(
    () => (isMovieActive ? getActiveMovieScene(movieScenes, currentTime) : null),
    [isMovieActive, movieScenes, currentTime]
  );

  const effectiveAvatar: AvatarConfig = useMemo(() => {
    if (!activeMovieInfo) return activeReel.avatar;
    const sc = activeMovieInfo.scene;
    if (sc.characterId === activeReel.avatar.id) {
      return {
        ...activeReel.avatar,
        stage: sc.stage,
        camera: sc.camera,
        voice: sc.voice,
      };
    }
    const preset = AVATAR_PRESETS.find((p) => p.id === sc.characterId);
    if (!preset) return { ...activeReel.avatar, stage: sc.stage, camera: sc.camera };
    return {
      ...preset.defaults,
      stage: sc.stage,
      camera: sc.camera,
      voice: sc.voice,
      language,
    };
  }, [activeMovieInfo, activeReel.avatar, language]);

  const activeAudioBase64 = activeMovieInfo
    ? activeMovieInfo.scene.audioBase64
    : activeReel.audioBase64;

  const cues = useMemo(
    () => buildCaptionCues(activeReel.script, baseDurationSec),
    [activeReel.script, baseDurationSec]
  );

  const activeMovieCues = useMemo(
    () =>
      activeMovieInfo
        ? buildCaptionCues(activeMovieInfo.scene.dialogue, activeMovieInfo.scene.durationSec)
        : [],
    [activeMovieInfo]
  );

  const activeCueMeta = useMemo(() => {
    if (activeMovieInfo) {
      const found = activeMovieCues.find(
        (c) => activeMovieInfo.localTimeSec >= c.startSec && activeMovieInfo.localTimeSec < c.endSec
      );
      const fallback = activeMovieCues[activeMovieCues.length - 1];
      if (found) {
        return {
          text: found.text,
          startSec: found.startSec,
          endSec: found.endSec,
          timeSec: activeMovieInfo.localTimeSec,
        };
      }
      return {
        text: fallback?.text || activeMovieInfo.scene.dialogue,
        startSec: fallback?.startSec ?? 0,
        endSec: fallback?.endSec ?? Math.max(1, activeMovieInfo.scene.durationSec),
        timeSec: activeMovieInfo.localTimeSec,
      };
    }

    const found = cues.find((c) => currentTime >= c.startSec && currentTime < c.endSec);
    if (found) {
      return {
        text: found.text,
        startSec: found.startSec,
        endSec: found.endSec,
        timeSec: currentTime,
      };
    }
    if (currentTime === 0 && cues.length > 0) {
      return {
        text: cues[0].text,
        startSec: cues[0].startSec,
        endSec: cues[0].endSec,
        timeSec: 0,
      };
    }
    const last = cues[cues.length - 1];
    return {
      text: currentTime === 0 ? activeReel.hook : last?.text || '',
      startSec: last?.startSec ?? 0,
      endSec: last?.endSec ?? Math.max(1, baseDurationSec),
      timeSec: currentTime,
    };
  }, [activeMovieInfo, activeMovieCues, cues, currentTime, activeReel.hook, baseDurationSec]);

  const activeCue = activeCueMeta.text;

  const tagScore = useMemo(
    () => scoreTagsForReach(activeReel.tags, activeReel.title, activeReel.hook),
    [activeReel.tags, activeReel.title, activeReel.hook]
  );

  // Keep scene start time ref aligned for millisecond-accurate Movie Mode A/V sync
  activeSceneStartRef.current = activeMovieInfo ? activeMovieInfo.startSec : 0;

  // Auto-speak / play per-scene audio when crossing scene boundaries in Movie Mode
  useEffect(() => {
    if (!isPlaying || exporting || !activeMovieInfo) {
      if (!isPlaying) lastSpokenSceneRef.current = null;
      return;
    }
    const sc = activeMovieInfo.scene;
    if (lastSpokenSceneRef.current === sc.id) return;
    lastSpokenSceneRef.current = sc.id;
    wallClockAnchorRef.current = {
      startedAtMs: performance.now(),
      startTimeSec: currentTime,
    };

    const sceneTone = resolveCharacterVoiceTone(activeReel.avatar, sc.characterId);

    if (sc.audioBase64 && audioRef.current) {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      const targetSrc = `data:audio/wav;base64,${sc.audioBase64}`;
      const el = audioRef.current;
      el.muted = Boolean(audioMix.muted);
      el.volume = Math.max(0, Math.min(1, audioMix.muted ? 0 : audioMix.voiceVolume));
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = true;
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      el.playbackRate = sceneTone.speed;
      analyserRef.current?.pitchShifter.setPitch(sceneTone.pitch);
      const seekSec = Math.max(0, activeMovieInfo.localTimeSec);
      if (lastAudioSrcKeyRef.current !== sc.audioBase64) {
        lastAudioSrcKeyRef.current = sc.audioBase64;
        pendingSeekSecRef.current = seekSec;
        if (el.getAttribute('src') !== targetSrc) {
          el.src = targetSrc;
          el.load();
        }
      } else {
        try {
          el.currentTime = seekSec;
        } catch {
          pendingSeekSecRef.current = seekSec;
        }
      }
      el.play().catch(() => {});
    } else if ('speechSynthesis' in window && sc.dialogue.trim() && !audioMix.muted) {
      audioRef.current?.pause();
      window.speechSynthesis.cancel();
      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignore
      }
      const utter = new SpeechSynthesisUtterance(sc.dialogue);
      utter.lang = language === 'en-US' ? 'en-US' : 'hi-IN';
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        language === 'en-US'
          ? voices.find((v) => /en[-_]?US/i.test(v.lang))
          : voices.find((v) => /hi[-_]?IN|^hi/i.test(v.lang));
      if (preferred) utter.voice = preferred;
      const baseRate = deliveryMode === 'song' ? 0.96 : language === 'en-US' ? 1.06 : 0.98;
      utter.rate = Math.max(0.5, Math.min(2.0, baseRate * sceneTone.speed));
      utter.pitch = Math.max(0.5, Math.min(2.0, sceneTone.pitch));
      window.speechSynthesis.speak(utter);
    }
  }, [
    isPlaying,
    exporting,
    activeMovieInfo?.scene.id,
    language,
    deliveryMode,
    audioMix.muted,
    audioMix.voiceVolume,
    activeReel.avatar,
  ]);

  // Sync background instrumental bed playback, looping, fades, and voiceover auto-ducking
  // with an instant Web Audio ambient pad fallback if the WAV track is still rendering or blocked.
  useEffect(() => {
    const el = bgMusicRef.current;
    const hasAutoTrack = Boolean(autoSelectedMoodId && autoMovieAudio);
    const wantsMusic = Boolean(
      isPlaying && !exporting && !audioMix.muted && (audioMix.trackId !== 'none' || hasAutoTrack)
    );

    if (!wantsMusic) {
      el?.pause();
      if (liveBedActiveRef.current) {
        stopLiveAmbientBed();
        liveBedActiveRef.current = false;
      }
      return;
    }

    const ttsSpeaking =
      typeof window !== 'undefined' && 'speechSynthesis' in window && window.speechSynthesis.speaking;
    const isVoiceActive = Boolean(
      (activeAudioBase64 && audioRef.current && !audioRef.current.paused) || ttsSpeaking
    );
    const effectiveMix =
      audioMix.trackId === 'none' && hasAutoTrack
        ? { ...audioMix, musicVolume: Math.min(0.28, audioMix.musicVolume || 0.24), autoDuck: true }
        : audioMix;
    const targetVol = computeMusicGainAtTime(effectiveMix, currentTime, durationSec, isVoiceActive);

    if (el && effectiveBgMusicUrl) {
      el.muted = false;
      el.volume = Math.max(0, Math.min(1, targetVol));
      if (el.paused) {
        const loopDur = Number.isFinite(el.duration) && el.duration > 0.2 ? el.duration : 24;
        try {
          if (el.readyState >= 1) {
            el.currentTime = currentTime % loopDur;
          }
        } catch {
          // Wait until audio metadata is loaded
        }
        el.play()
          .then(() => {
            if (liveBedActiveRef.current) {
              stopLiveAmbientBed();
              liveBedActiveRef.current = false;
            }
          })
          .catch(() => {
            // Browser blocked <audio>.play(); keep Web Audio ambient bed audible
            if (!liveBedActiveRef.current) {
              startLiveAmbientBed(activeMovieInfo?.scene.mood || 'confident', Math.max(0.05, targetVol * 0.45));
              liveBedActiveRef.current = true;
            }
          });
      } else if (liveBedActiveRef.current) {
        stopLiveAmbientBed();
        liveBedActiveRef.current = false;
      }
    } else if (!liveBedActiveRef.current) {
      // WAV soundtrack is still rendering — play live procedural chord pad right away
      startLiveAmbientBed(activeMovieInfo?.scene.mood || 'confident', Math.max(0.05, targetVol * 0.45));
      liveBedActiveRef.current = true;
    }
  }, [
    isPlaying,
    exporting,
    effectiveBgMusicUrl,
    audioMix,
    autoSelectedMoodId,
    autoMovieAudio,
    currentTime,
    durationSec,
    activeAudioBase64,
    activeMovieInfo?.scene.mood,
  ]);

  const activeSpeakingCharacterId: AvatarId = activeMovieInfo
    ? activeMovieInfo.scene.characterId
    : activeReel.avatar.id;
  const activePlaybackVoiceTone = useMemo(
    () => resolveCharacterVoiceTone(activeReel.avatar, activeSpeakingCharacterId),
    [activeReel.avatar, activeSpeakingCharacterId]
  );
  const selectedToneProfile = useMemo(
    () => resolveCharacterVoiceTone(activeReel.avatar, selectedToneCharacterId),
    [activeReel.avatar, selectedToneCharacterId]
  );

  // Keep voiceover element volume, mute, pitch-preserving speed & real-time pitch shifter synchronized
  useEffect(() => {
    const el = audioRef.current;
    if (el) {
      el.muted = Boolean(audioMix.muted);
      el.volume = Math.max(0, Math.min(1, audioMix.muted ? 0 : audioMix.voiceVolume));
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = true;
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      el.playbackRate = activePlaybackVoiceTone.speed;
    }
    analyserRef.current?.pitchShifter.setPitch(activePlaybackVoiceTone.pitch);
    if (!audioMix.muted) setAudioMutedNotice(false);
  }, [audioMix.voiceVolume, audioMix.muted, activeAudioBase64, activePlaybackVoiceTone]);

  const updateCharacterVoiceTone = (characterId: AvatarId, patch: Partial<VoiceToneSettings>) => {
    const current = resolveCharacterVoiceTone(activeReel.avatar, characterId);
    const next: VoiceToneSettings = {
      pitch: clampVoicePitch(patch.pitch ?? current.pitch),
      speed: clampVoiceSpeed(patch.speed ?? current.speed),
    };
    const nextMap: Partial<Record<AvatarId, VoiceToneSettings>> = {
      ...(activeReel.avatar.characterVoiceTones || {}),
      [characterId]: next,
    };
    updateAvatar({
      characterVoiceTones: nextMap,
      ...(characterId === activeReel.avatar.id
        ? { voicePitch: next.pitch, voiceSpeed: next.speed }
        : {}),
    });
  };

  const handlePreviewVoiceTone = (characterId: AvatarId) => {
    if (!('speechSynthesis' in window)) {
      onNotify('Voice preview is not supported in this browser.', 'error');
      return;
    }
    unlockLiveSfxAudio();
    const preset = AVATAR_PRESETS.find((p) => p.id === characterId);
    const tone = resolveCharacterVoiceTone(activeReel.avatar, characterId);
    const charName = preset?.name || 'Character';
    const sampleText =
      language === 'en-US'
        ? `Hey, I am ${charName}! This is how my voice sounds right now.`
        : `नमस्ते, मैं ${charName} हूँ! यह मेरी आवाज़ और बोलने की रफ़्तार का प्रीव्यू है।`;
    window.speechSynthesis.cancel();
    try {
      window.speechSynthesis.resume();
    } catch {
      // Ignore
    }
    const utter = new SpeechSynthesisUtterance(sampleText);
    utter.lang = language === 'en-US' ? 'en-US' : 'hi-IN';
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      language === 'en-US'
        ? voices.find((v) => /en[-_]?US/i.test(v.lang))
        : voices.find((v) => /hi[-_]?IN|^hi/i.test(v.lang));
    if (preferred) utter.voice = preferred;
    const baseRate = deliveryMode === 'song' ? 0.96 : language === 'en-US' ? 1.06 : 0.98;
    utter.rate = Math.max(0.5, Math.min(2.0, baseRate * tone.speed));
    utter.pitch = Math.max(0.5, Math.min(2.0, tone.pitch));
    window.speechSynthesis.speak(utter);
  };

  const updateAudioMix = (patch: Partial<AudioMixConfig>) => {
    onUpdateReel({
      ...activeReel,
      audioMix: { ...audioMix, ...patch },
    });
  };

  const ensureSynthTrack = async (moodId: SoundtrackMoodId, bpmOverride?: number) => {
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === moodId);
    if (!preset) return;
    const bpm = Math.max(64, Math.min(148, Math.round(bpmOverride ?? preset.defaultBpm)));
    const key = `${moodId}_${bpm}`;
    if (synthCacheRef.current[key]) {
      return synthCacheRef.current[key];
    }
    setSynthesizingMusic(true);
    try {
      const rendered = await renderProceduralSoundtrack({
        mood: moodId,
        durationSec: 24,
        bpm,
        intensity: 0.72,
      });
      synthCacheRef.current[key] = rendered.url;
      setSynthTrackCache((prev) => ({ ...prev, [key]: rendered.url }));
      onNotify(`Ready: ${preset.label} (${bpm} BPM) mixed into 3D Studio timeline.`, 'success');
      return rendered.url;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not render instrumental track.', 'error');
      return null;
    } finally {
      setSynthesizingMusic(false);
    }
  };

  const handleSelectMixTrack = async (trackId: AudioMixTrackId) => {
    if (trackId === 'none') {
      updateAudioMix({ trackId: 'none' });
      return;
    }
    if (trackId === 'custom') {
      updateAudioMix({
        trackId: 'custom',
        customLabel: audioMix.customLabel || soundtrackLabel || 'Custom Audio Track',
        muted: false,
      });
      return;
    }
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === trackId);
    updateAudioMix({
      trackId,
      bpmOverride: preset?.defaultBpm,
      muted: false,
    });
    await ensureSynthTrack(trackId, preset?.defaultBpm);
  };

  const handleUploadLocalMusic = (file: File) => {
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name)) {
      onNotify('Select a valid audio file (.mp3, .wav, .ogg, .m4a).', 'error');
      return;
    }
    if (customUploadUrlRef.current) {
      URL.revokeObjectURL(customUploadUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    customUploadUrlRef.current = url;
    setCustomUploadUrl(url);
    const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 42);
    updateAudioMix({
      trackId: 'custom',
      customLabel: cleanName,
      muted: false,
    });
    onNotify(`Loaded "${cleanName}" into the 3D Studio audio timeline.`, 'success');
  };

  const handleApplyMixBpm = async () => {
    const preset = SOUNDTRACK_MOODS.find((m) => m.id === audioMix.trackId);
    if (!preset) return;
    await ensureSynthTrack(preset.id, audioMix.bpmOverride ?? preset.defaultBpm);
  };

  // Advance playback timer in true 1.0x real-time wall clock (or locked to real WAV audio currentTime)
  useEffect(() => {
    if (!isPlaying || exporting) {
      setAudioEnergy(0);
      audioFormantRef.current = EMPTY_FORMANTS;
      prevEnergyRef.current = 0;
      return;
    }

    wallClockAnchorRef.current = {
      startedAtMs: performance.now(),
      startTimeSec: currentTime,
    };

    let rafId = 0;
    let lastUiUpdate = performance.now();

    const loop = (now: number) => {
      const el = audioRef.current;
      const audioPlaying = Boolean(
        el && !el.paused && !el.ended && el.readyState >= 2 && activeAudioBase64
      );

      // Extract real-time phonetic formants every animation frame with zero React re-renders
      if (audioPlaying && analyserRef.current && analyserRef.current.ctx.state === 'running') {
        const { analyser, data } = analyserRef.current;
        const feats = extractAudioFormantFeatures(analyser, data, prevEnergyRef.current);
        prevEnergyRef.current = feats.energy;
        audioFormantRef.current = feats;
      } else {
        audioFormantRef.current = EMPTY_FORMANTS;
      }

      const elapsedSinceUi = now - lastUiUpdate;
      if (elapsedSinceUi >= 55) {
        if (audioFormantRef.current.active) {
          setAudioEnergy(audioFormantRef.current.energy);
        }

        let nextTime: number;
        if (audioPlaying && el) {
          nextTime = isMovieActive
            ? activeSceneStartRef.current + el.currentTime
            : el.currentTime;
          // Keep wall-clock anchor aligned so pauses/scene ends continue smoothly with zero jump
          wallClockAnchorRef.current = {
            startedAtMs: now,
            startTimeSec: nextTime,
          };
        } else {
          const anchor = wallClockAnchorRef.current;
          nextTime = anchor.startTimeSec + (now - anchor.startedAtMs) / 1000;
        }

        if (nextTime >= durationSec) {
          setIsPlaying(false);
          lastSpokenSceneRef.current = null;
          audioRef.current?.pause();
          bgMusicRef.current?.pause();
          if (liveBedActiveRef.current) {
            stopLiveAmbientBed();
            liveBedActiveRef.current = false;
          }
          if ('speechSynthesis' in window) window.speechSynthesis.cancel();
          setCurrentTime(0);
          return;
        }

        setCurrentTime(nextTime);
        lastUiUpdate = now;
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, exporting, durationSec, isMovieActive, activeAudioBase64]);

  const ensureAudioAnalyser = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (analyserRef.current) {
      if (analyserRef.current.ctx.state === 'suspended') {
        await analyserRef.current.ctx.resume().catch(() => {});
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      // CRITICAL: Only route <audio> through createMediaElementSource if AudioContext is
      // actively running — otherwise a suspended AudioContext permanently mutes <audio>.
      if (ctx.state !== 'running') {
        ctx.close().catch(() => {});
        return;
      }
      const source = ctx.createMediaElementSource(el);
      const pitchShifter = createPitchShifterNode(ctx, activePlaybackVoiceTone.pitch);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.42;
      source.connect(pitchShifter.input);
      pitchShifter.output.connect(analyser);
      analyser.connect(ctx.destination);
      analyserRef.current = {
        ctx,
        analyser,
        pitchShifter,
        data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
      };
    } catch {
      // Leave native <audio> playback untouched if Web Audio graph creation fails
    }
  };

  const handleTogglePlay = async () => {
    if (isPlaying) {
      setIsPlaying(false);
      lastSpokenSceneRef.current = null;
      audioRef.current?.pause();
      bgMusicRef.current?.pause();
      if (liveBedActiveRef.current) {
        stopLiveAmbientBed();
        liveBedActiveRef.current = false;
      }
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
      return;
    }

    // Unlock Web Audio SFX + speech synthesis synchronously inside the user click gesture
    unlockLiveSfxAudio();
    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignore
      }
    }

    const startTime = currentTime >= durationSec - 0.5 ? 0 : currentTime;
    if (startTime !== currentTime) setCurrentTime(0);
    wallClockAnchorRef.current = { startedAtMs: performance.now(), startTimeSec: startTime };
    setAudioMutedNotice(Boolean(audioMix.muted));

    // Unlock & start background soundtrack directly inside the user gesture so browsers never block it
    const hasAutoTrack = Boolean(autoSelectedMoodId && autoMovieAudio);
    const wantsMusic = !audioMix.muted && (audioMix.trackId !== 'none' || hasAutoTrack);
    if (wantsMusic) {
      const bgEl = bgMusicRef.current;
      if (bgEl && effectiveBgMusicUrl) {
        bgEl.muted = false;
        const effectiveMix =
          audioMix.trackId === 'none' && hasAutoTrack
            ? { ...audioMix, musicVolume: Math.min(0.28, audioMix.musicVolume || 0.24), autoDuck: true }
            : audioMix;
        bgEl.volume = Math.max(0, Math.min(1, computeMusicGainAtTime(effectiveMix, startTime, durationSec, false)));
        const loopDur = Number.isFinite(bgEl.duration) && bgEl.duration > 0.2 ? bgEl.duration : 24;
        try {
          if (bgEl.readyState >= 1) bgEl.currentTime = startTime % loopDur;
        } catch {
          // Wait for metadata
        }
        bgEl.play().catch(() => {
          if (!liveBedActiveRef.current) {
            startLiveAmbientBed(activeMovieInfo?.scene.mood || 'confident', 0.09);
            liveBedActiveRef.current = true;
          }
        });
      } else if (!liveBedActiveRef.current) {
        startLiveAmbientBed(activeMovieInfo?.scene.mood || 'confident', 0.09);
        liveBedActiveRef.current = true;
      }
    }

    // Start active voiceover directly inside the click gesture (both Movie Mode & Single-Reel Mode)
    const startMovieInfo = isMovieActive ? getActiveMovieScene(movieScenes, startTime) : null;
    const startAudioBase64 = startMovieInfo ? startMovieInfo.scene.audioBase64 : activeReel.audioBase64;
    const startSeekSec = startMovieInfo ? Math.max(0, startMovieInfo.localTimeSec) : startTime;
    const startDialogue = startMovieInfo ? startMovieInfo.scene.dialogue : activeReel.script;

    const startCharacterId: AvatarId = startMovieInfo
      ? startMovieInfo.scene.characterId
      : activeReel.avatar.id;
    const startTone = resolveCharacterVoiceTone(activeReel.avatar, startCharacterId);

    if (startAudioBase64 && audioRef.current) {
      const el = audioRef.current;
      el.muted = Boolean(audioMix.muted);
      el.volume = Math.max(0, Math.min(1, audioMix.muted ? 0 : audioMix.voiceVolume));
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).preservesPitch = true;
      (el as HTMLAudioElement & { preservesPitch?: boolean; webkitPreservesPitch?: boolean }).webkitPreservesPitch = true;
      el.playbackRate = startTone.speed;
      analyserRef.current?.pitchShifter.setPitch(startTone.pitch);
      const targetSrc = `data:audio/wav;base64,${startAudioBase64}`;
      if (lastAudioSrcKeyRef.current !== startAudioBase64 || el.getAttribute('src') !== targetSrc) {
        lastAudioSrcKeyRef.current = startAudioBase64;
        pendingSeekSecRef.current = startSeekSec;
        el.src = targetSrc;
      } else {
        try {
          el.currentTime = startSeekSec;
        } catch {
          pendingSeekSecRef.current = startSeekSec;
        }
      }
      if (startMovieInfo) {
        lastSpokenSceneRef.current = startMovieInfo.scene.id;
      }
      // Start native <audio> playback right inside the click gesture, then attach analyser + live pitch shifter
      el.play()
        .then(() => {
          ensureAudioAnalyser().catch(() => {});
        })
        .catch(() => {
          // Proceed with visual playback if browser blocks audio
        });
    } else if ('speechSynthesis' in window && startDialogue.trim() && !audioMix.muted) {
      window.speechSynthesis.cancel();
      try {
        window.speechSynthesis.resume();
      } catch {
        // Ignore
      }
      const utter = new SpeechSynthesisUtterance(startDialogue);
      const speechLang = language === 'en-US' ? 'en-US' : 'hi-IN';
      utter.lang = speechLang;
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        language === 'en-US'
          ? voices.find((v) => /en[-_]?US/i.test(v.lang))
          : voices.find((v) => /hi[-_]?IN|^hi/i.test(v.lang));
      if (preferred) utter.voice = preferred;
      const baseRate = deliveryMode === 'song' ? 0.96 : language === 'en-US' ? 1.06 : 0.98;
      utter.rate = Math.max(0.5, Math.min(2.0, baseRate * startTone.speed));
      utter.pitch = Math.max(0.5, Math.min(2.0, (deliveryMode === 'song' ? 1.12 : 1.0) * startTone.pitch));
      if (startMovieInfo) {
        lastSpokenSceneRef.current = startMovieInfo.scene.id;
      }
      window.speechSynthesis.speak(utter);
    }

    setIsPlaying(true);
  };

  const handleResetPlayback = () => {
    setIsPlaying(false);
    setCurrentTime(0);
    setAudioEnergy(0);
    lastSpokenSceneRef.current = null;
    pendingSeekSecRef.current = null;
    wallClockAnchorRef.current = { startedAtMs: performance.now(), startTimeSec: 0 };
    if (audioRef.current) {
      audioRef.current.pause();
      try {
        audioRef.current.currentTime = 0;
      } catch {
        // Ignore if not yet loaded
      }
    }
    if (bgMusicRef.current) {
      bgMusicRef.current.pause();
      try {
        bgMusicRef.current.currentTime = 0;
      } catch {
        // Ignore if not yet loaded
      }
    }
    if (liveBedActiveRef.current) {
      stopLiveAmbientBed();
      liveBedActiveRef.current = false;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  const updateAvatar = (patch: Partial<AvatarConfig>) => {
    onUpdateReel({ ...activeReel, avatar: { ...activeReel.avatar, ...patch } });
  };

  const updateBrand = (patch: Partial<BrandConfig>) => {
    onUpdateReel({ ...activeReel, brand: { ...activeReel.brand, ...patch } });
  };

  const handleSynthesizeVoiceover = async () => {
    if (!activeReel.script.trim()) {
      onNotify('Enter a script before generating a voiceover.', 'error');
      return;
    }
    setSynthesizing(true);
    try {
      const tone = resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id);
      const res = await fetch('/api/ai/voiceover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: activeReel.script,
          voice: activeReel.avatar.voice,
          style: buildVoiceToneStyleHint(activeReel.avatar.voiceStyle, tone),
          language,
          deliveryMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Voiceover request failed.');
      onUpdateReel({ ...activeReel, audioBase64: data.audioBase64 });
      const langLabel = language === 'en-US' ? 'English' : language === 'hinglish' ? 'Hinglish' : 'Hindi';
      const modeLabel = deliveryMode === 'song' ? 'song' : 'voiceover';
      onNotify(`Synchronized ${langLabel} ${modeLabel} (${data.voice}) ready.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Voiceover generation failed.', 'error');
    } finally {
      setSynthesizing(false);
    }
  };

  const handleGenerateScript = async () => {
    const prompt = topicPrompt.trim();
    if (!prompt) {
      onNotify('Enter a topic or trend idea first.', 'error');
      return;
    }
    setGeneratingScript(true);
    try {
      const res = await fetch('/api/ai/generate-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: prompt,
          channelName: activeReel.brand.channelName,
          niche: activeReel.niche,
          language,
          deliveryMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Script generation failed.');
      onUpdateReel({
        ...activeReel,
        title: data.title,
        hook: data.hook,
        script: data.script,
        description: data.description,
        tags: data.tags,
        language,
        deliveryMode,
        durationSec: estimateScriptDurationSec(data.script, language),
        audioBase64: undefined,
      });
      setCurrentTime(0);
      setTopicPrompt('');
      onNotify(
        deliveryMode === 'song'
          ? 'New Hindi song reel lyrics loaded into studio.'
          : 'New viral script loaded into studio.',
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Script generation failed.', 'error');
    } finally {
      setGeneratingScript(false);
    }
  };

  const handleOptimizeTags = async () => {
    setOptimizingTags(true);
    try {
      const res = await fetch('/api/ai/optimize-tags', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeReel.title,
          script: activeReel.script,
          tags: activeReel.tags,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Tag optimization failed.');
      onUpdateReel({
        ...activeReel,
        title: data.optimizedTitle || activeReel.title,
        hook: data.optimizedHook || activeReel.hook,
        tags: data.tags || activeReel.tags,
      });
      setRationale(data.rationale || '');
      onNotify('Tags, title, and hook optimized for Shorts/Reels reach.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Tag optimization failed.', 'error');
    } finally {
      setOptimizingTags(false);
    }
  };

  const buildAudioExportOptions = (
    scenesToUse: MovieScene[],
    fallbackAudioBase64?: string,
    includeAmbient = false,
    uploadSafeBitrate = false
  ): ExportAudioOptions => {
    const clips: NonNullable<ExportAudioOptions['sceneAudioClips']> = [];
    const sceneMoods: NonNullable<ExportAudioOptions['sceneMoods']> = [];
    let cursor = 0;
    for (const sc of scenesToUse) {
      const dur = Math.max(2, sc.durationSec || 4);
      const scTone = resolveCharacterVoiceTone(activeReel.avatar, sc.characterId);
      if (sc.audioBase64) {
        clips.push({
          startSec: cursor,
          durationSec: dur,
          audioBase64: sc.audioBase64,
          voicePitch: scTone.pitch,
          voiceSpeed: scTone.speed,
        });
      }
      sceneMoods.push({
        startSec: cursor,
        durationSec: dur,
        mood: sc.mood,
        transitionIn: sc.transitionIn,
        action: sc.action,
      });
      cursor += dur;
    }
    const baseTone = resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id);
    const useAutoBg = Boolean(autoMovieAudio && scenesToUse.length > 0 && audioMix.trackId === 'none');
    const musicUrlToBake =
      !audioMix.muted && (audioMix.trackId !== 'none' || useAutoBg)
        ? effectiveBgMusicUrl || soundtrackUrl || null
        : null;
    return {
      sceneAudioClips: clips.length > 0 ? clips : undefined,
      sceneMoods: sceneMoods.length > 0 ? sceneMoods : undefined,
      audioBase64: clips.length === 0 ? fallbackAudioBase64 : undefined,
      voicePitch: baseTone.pitch,
      voiceSpeed: baseTone.speed,
      bgMusicUrl: musicUrlToBake,
      bgMusicVolume: useAutoBg ? Math.min(0.24, audioMix.musicVolume || 0.2) : audioMix.musicVolume,
      voiceVolume: audioMix.voiceVolume,
      autoDuck: audioMix.autoDuck,
      fadeInSec: audioMix.fadeInSec,
      fadeOutSec: audioMix.fadeOutSec,
      includeAmbientScore: (includeAmbient || useAutoBg) && !musicUrlToBake,
      includeAutoSfx: !audioMix.muted && autoMovieAudio && scenesToUse.length > 0,
      uploadSafeBitrate,
    };
  };

  useImperativeHandle(ref, () => ({
    captureThumbnailDataUrl: () =>
      stageRef.current?.captureSnapshotDataUrl('hd_1080p', 'jpeg') ?? null,
    exportMovieBlob: async (opts) => {
      if (!stageRef.current) {
        throw new Error('3D stage is not mounted yet.');
      }
      setAspectMode(opts.aspectMode);
      setRenderQuality(opts.renderQuality);
      const useScenes = opts.scenes && opts.scenes.length > 0 ? opts.scenes : movieScenes;
      const hasScenes = useScenes.length > 0;
      if (hasScenes) setMovieModeEnabled(true);

      // Give React + Three.js one brief frame cycle to apply aspect, scenes, and avatar
      await new Promise((r) => setTimeout(r, 220));

      const targetDuration = Math.min(
        180,
        Math.max(
          4,
          opts.durationSec ?? (hasScenes ? getTotalMovieDuration(useScenes) : baseDurationSec)
        )
      );

      setExporting(true);
      setExportPct(0);
      setIsPlaying(true);
      setCurrentTime(0);
      lastSpokenSceneRef.current = null;
      try {
        const audioOpts = buildAudioExportOptions(
          hasScenes ? useScenes : [],
          opts.audioBase64 ?? activeReel.audioBase64,
          Boolean(opts.includeAmbientScore),
          Boolean(opts.uploadSafeBitrate)
        );
        return await stageRef.current.exportReelWebM(
          targetDuration,
          (pct) => {
            setExportPct(pct);
            opts.onProgress?.(pct);
          },
          (t) => setCurrentTime(t),
          opts.renderQuality,
          audioOpts
        );
      } finally {
        setExporting(false);
        setExportPct(0);
        setIsPlaying(false);
        setCurrentTime(0);
      }
    },
  }));

  const handleExportVideo = async () => {
    if (!stageRef.current || exporting) return;
    const prevTime = currentTime;
    const wasPlaying = isPlaying;
    setExporting(true);
    setExportPct(0);
    setIsPlaying(true);
    const targetDuration = isMovieActive
      ? Math.min(180, Math.max(4, durationSec))
      : Math.min(18, Math.max(4, durationSec));
    const resLabel = renderQuality === 'uhd_4k' ? '4K UHD' : '1080p HD';
    const dimLabel =
      renderQuality === 'uhd_4k'
        ? aspectMode === 'cinema'
          ? '3840×2160'
          : '2160×3840'
        : aspectMode === 'cinema'
          ? '1920×1080'
          : '1080×1920';
    try {
      const audioOpts = buildAudioExportOptions(
        isMovieActive ? movieScenes : [],
        activeReel.audioBase64,
        isMovieActive && autoMovieAudio,
        false
      );
      const blob = await stageRef.current.exportReelWebM(
        targetDuration,
        (pct) => setExportPct(pct),
        (t) => setCurrentTime(t),
        renderQuality,
        audioOpts
      );
      const url = URL.createObjectURL(blob);
      const exportName = `${activeReel.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 42) || 'zedcom-reel'}-${renderQuality === 'uhd_4k' ? '4k' : '1080p'}.webm`;
      const a = document.createElement('a');
      a.href = url;
      a.download = exportName;
      a.click();
      if (onSaveArtifacts) {
        onSaveArtifacts([buildVideoExportArtifact(activeReel, exportName, blob.size, url)]);
      } else {
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }
      onNotify(
        isMovieActive
          ? `Exported ${resLabel} (${dimLabel}) ${aspectMode === 'cinema' ? '16:9' : '9:16'} 3D movie (${movieScenes.length} scenes, ${targetDuration}s).`
          : `Exported ${resLabel} (${dimLabel}) 9:16 3D reel (.webm).`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Video export failed.', 'error');
    } finally {
      setExporting(false);
      setExportPct(0);
      setIsPlaying(wasPlaying);
      setCurrentTime(prevTime);
    }
  };

  const handleCaptureThumbnail = () => {
    const dataUrl = stageRef.current?.captureSnapshotDataUrl(renderQuality);
    if (!dataUrl) {
      onNotify('3D preview not ready yet.', 'error');
      return;
    }
    const resLabel = renderQuality === 'uhd_4k' ? '4K UHD' : '1080p HD';
    const dimLabel =
      renderQuality === 'uhd_4k'
        ? aspectMode === 'cinema'
          ? '3840×2160'
          : '2160×3840'
        : aspectMode === 'cinema'
          ? '1920×1080'
          : '1080×1920';
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${activeReel.id}-${renderQuality === 'uhd_4k' ? '4k' : '1080p'}-thumbnail.png`;
    a.click();
    if (onSaveArtifacts) {
      onSaveArtifacts([buildThumbnailArtifact(activeReel, dataUrl, `${resLabel} Snapshot`)]);
    }
    onNotify(`Downloaded ${resLabel} PNG snapshot (${dimLabel}) & saved to Artifacts.`, 'success');
  };

  const handleSaveFreeArtifactsBundle = () => {
    if (!onSaveArtifacts) return;
    const snap = stageRef.current?.captureSnapshotDataUrl('hd_1080p', 'jpeg');
    const items = generateFreeArtifactBundle(activeReel, snap);
    onSaveArtifacts(items);
    onNotify(`Saved ${items.length} free artifacts (SRT, VTT, Storyboard, SEO, JSON${snap ? ', Snapshot' : ''}).`, 'success');
  };

  const togglePlatform = (p: SocialPlatform) => {
    const has = activeReel.platforms.includes(p);
    const next = has
      ? activeReel.platforms.filter((item) => item !== p)
      : [...activeReel.platforms, p];
    if (next.length === 0) return;
    onUpdateReel({ ...activeReel, platforms: next });
  };

  const handleAddTag = () => {
    const clean = tagDraft.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '');
    if (!clean || activeReel.tags.includes(clean)) {
      setTagDraft('');
      return;
    }
    onUpdateReel({ ...activeReel, tags: [...activeReel.tags, clean].slice(0, 15) });
    setTagDraft('');
  };

  const handleCopyTags = () => {
    const formatted = activeReel.tags.map((t) => `#${t}`).join(' ');
    navigator.clipboard?.writeText(formatted).catch(() => {});
    setCopiedTags(true);
    setTimeout(() => setCopiedTags(false), 1800);
    onNotify('Copied hashtags to clipboard.', 'success');
  };

  const handleAutoSplitMovie = () => {
    if (!activeReel.script.trim()) {
      onNotify('Write or generate a script first.', 'error');
      return;
    }
    const scenes = buildLocalMovieStoryboard(activeReel.script, activeReel.avatar, language, multiCast);
    onUpdateReel({ ...activeReel, movieScenes: scenes });
    setMovieModeEnabled(true);
    setCurrentTime(0);
    lastSpokenSceneRef.current = null;
    onNotify(`Created ${scenes.length} 3D movie scenes from your script.`, 'success');
  };

  const handleGenerateAiMovieScenes = async () => {
    if (!activeReel.script.trim()) {
      onNotify('Write or generate a script first.', 'error');
      return;
    }
    setGeneratingScenes(true);
    try {
      const res = await fetch('/api/ai/generate-movie-storyboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeReel.title,
          script: activeReel.script,
          primaryAvatarId: activeReel.avatar.id,
          primaryVoice: activeReel.avatar.voice,
          language,
          multiCast,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate movie scenes.');
      const scenes: MovieScene[] = Array.isArray(data.scenes) ? data.scenes : [];
      if (scenes.length === 0) throw new Error('No scenes returned. Try Auto-Split Script.');
      onUpdateReel({ ...activeReel, movieScenes: scenes });
      setMovieModeEnabled(true);
      setAspectMode('cinema');
      setCurrentTime(0);
      lastSpokenSceneRef.current = null;
      onNotify(`Directed ${scenes.length} cinematic 3D movie scenes.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Storyboard generation failed.', 'error');
    } finally {
      setGeneratingScenes(false);
    }
  };

  const handleGenerateLongMovie = async (topic: string, targetDurationSec: number) => {
    setGeneratingLongMovie(true);
    try {
      const res = await fetch('/api/ai/long-movie-director', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic,
          targetDurationSec,
          language,
          multiCast,
          channelName: activeReel.brand.channelName,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not generate long movie.');
      const scenes: MovieScene[] = Array.isArray(data.scenes) ? data.scenes : [];
      if (scenes.length === 0) throw new Error('No scenes returned. Try a more detailed topic.');
      const totalDur = Math.max(
        targetDurationSec,
        Number(data.totalDurationSec) || getTotalMovieDuration(scenes)
      );
      onUpdateReel({
        ...activeReel,
        title: String(data.title || activeReel.title).slice(0, 110),
        hook: String(data.hook || activeReel.hook),
        script: String(data.script || activeReel.script),
        description: String(data.description || activeReel.description),
        tags: Array.isArray(data.tags) && data.tags.length > 0 ? data.tags : activeReel.tags,
        durationSec: totalDur,
        movieScenes: scenes,
        cinematicFx: { ...cinematicFx, transition: 'seamless_glide' },
      });
      setMovieModeEnabled(true);
      setAspectMode('cinema');
      setCurrentTime(0);
      lastSpokenSceneRef.current = null;
      onNotify(
        `Directed ${scenes.length} interconnected scenes (${totalDur}s movie) with walking, activities & seamless transitions.`,
        'success'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Long movie generation failed.', 'error');
    } finally {
      setGeneratingLongMovie(false);
    }
  };

  const updateCinematicFx = (patch: Partial<CinematicFxConfig>) => {
    onUpdateReel({
      ...activeReel,
      cinematicFx: { ...cinematicFx, ...patch },
    });
  };

  const handleUpdateScene = (sceneId: string, patch: Partial<MovieScene>) => {
    const next = movieScenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s));
    onUpdateReel({ ...activeReel, movieScenes: next });
  };

  const handleAddScene = () => {
    const newScene: MovieScene = {
      id: `scene-${Date.now()}`,
      title: language === 'en-US' ? `Scene ${movieScenes.length + 1}` : `दृश्य ${movieScenes.length + 1}`,
      dialogue: language === 'en-US' ? 'Write the dialogue for this scene.' : 'इस दृश्य का संवाद यहाँ लिखें।',
      stageDirection: language === 'en-US' ? 'Slow push-in with warm delivery' : 'धीमे ज़ूम के साथ आत्मविश्वास भरी प्रस्तुति',
      characterId: activeReel.avatar.id,
      voice: activeReel.avatar.voice,
      stage: activeReel.avatar.stage,
      camera: 'portrait',
      cameraMove: 'push_in',
      mood: 'confident',
      durationSec: 5,
    };
    onUpdateReel({ ...activeReel, movieScenes: [...movieScenes, newScene] });
    setMovieModeEnabled(true);
  };

  const handleDeleteScene = (sceneId: string) => {
    const next = movieScenes.filter((s) => s.id !== sceneId);
    onUpdateReel({ ...activeReel, movieScenes: next });
    if (next.length === 0) setCurrentTime(0);
  };

  const handleMoveScene = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= movieScenes.length) return;
    const copy = [...movieScenes];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    onUpdateReel({ ...activeReel, movieScenes: copy });
  };

  const handleJumpToScene = (index: number) => {
    let cursor = 0;
    for (let i = 0; i < index && i < movieScenes.length; i++) {
      cursor += Math.max(2, movieScenes[i].durationSec || 4);
    }
    setMovieModeEnabled(true);
    setCurrentTime(cursor);
    wallClockAnchorRef.current = { startedAtMs: performance.now(), startTimeSec: cursor };
    lastSpokenSceneRef.current = null;
  };

  const synthesizeSingleScene = async (scene: MovieScene): Promise<string> => {
    const scTone = resolveCharacterVoiceTone(activeReel.avatar, scene.characterId);
    const baseStyle =
      scene.mood === 'dramatic'
        ? 'Dramatic cinematic Indian Hindi narrator with expressive pacing'
        : scene.mood === 'excited'
          ? 'Energetic upbeat Hindi storyteller'
          : activeReel.avatar.voiceStyle;
    const res = await fetch('/api/ai/voiceover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: scene.dialogue,
        voice: scene.voice,
        style: buildVoiceToneStyleHint(baseStyle, scTone),
        language,
        deliveryMode,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Scene voiceover failed.');
    return String(data.audioBase64 || '');
  };

  const handleGenerateSceneVoice = async (sceneId: string) => {
    const target = movieScenes.find((s) => s.id === sceneId);
    if (!target || !target.dialogue.trim()) return;
    setSynthesizingSceneId(sceneId);
    try {
      const audioBase64 = await synthesizeSingleScene(target);
      handleUpdateScene(sceneId, { audioBase64 });
      onNotify(`Voice ready for ${target.title}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Scene voice generation failed.', 'error');
    } finally {
      setSynthesizingSceneId(null);
    }
  };

  const handleGenerateAllSceneVoices = async () => {
    if (movieScenes.length === 0) return;
    setSynthesizingAllVoices(true);
    const updated = [...movieScenes];
    let voiced = 0;
    try {
      for (let i = 0; i < updated.length; i++) {
        if (updated[i].audioBase64) {
          voiced++;
          continue;
        }
        setSynthesizingSceneId(updated[i].id);
        const audioBase64 = await synthesizeSingleScene(updated[i]);
        updated[i] = { ...updated[i], audioBase64 };
        voiced++;
      }
      onUpdateReel({ ...activeReel, movieScenes: updated });
      onNotify(`Generated voiceovers for ${voiced} movie scenes.`, 'success');
    } catch (err) {
      onUpdateReel({ ...activeReel, movieScenes: updated });
      onNotify(err instanceof Error ? err.message : 'Voice generation paused.', 'error');
    } finally {
      setSynthesizingSceneId(null);
      setSynthesizingAllVoices(false);
    }
  };

  return (
    <div
      className={`grid grid-cols-1 gap-6 items-start ${
        aspectMode === 'cinema'
          ? 'xl:grid-cols-[minmax(440px,540px)_1fr]'
          : 'xl:grid-cols-[minmax(320px,410px)_1fr]'
      }`}
    >
      {/* Hidden synchronized audio element */}
      <audio
        ref={audioRef}
        preload="auto"
        src={activeAudioBase64 ? `data:audio/wav;base64,${activeAudioBase64}` : undefined}
        onLoadedMetadata={(e) => {
          if (pendingSeekSecRef.current !== null) {
            const target = Math.max(0, pendingSeekSecRef.current);
            pendingSeekSecRef.current = null;
            try {
              e.currentTarget.currentTime = target;
            } catch {
              // Ignore seek errors
            }
          }
        }}
        onEnded={() => {
          if (!isMovieActive) {
            setIsPlaying(false);
            setCurrentTime(0);
            bgMusicRef.current?.pause();
            if (liveBedActiveRef.current) {
              stopLiveAmbientBed();
              liveBedActiveRef.current = false;
            }
          }
        }}
      />

      {/* Hidden looping free or uploaded background instrumental bed */}
      {effectiveBgMusicUrl && (
        <audio
          ref={bgMusicRef}
          src={effectiveBgMusicUrl}
          loop
          preload="auto"
          aria-label={audioMix.customLabel || soundtrackLabel || 'Background instrumental track'}
        />
      )}

      {/* Left column: 3D Reel / Movie Preview + Playback Dock */}
      <section className="flex flex-col gap-3">
        {autoPilotBanner && (
          <div
            className={`mx-auto flex w-full items-center justify-between gap-2 rounded-lg border border-[#E5484D]/45 bg-[#1B1215] px-3 py-2 text-xs text-slate-100 ${
              aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E5484D] shrink-0" />
              <span className="truncate">{autoPilotBanner.message}</span>
            </div>
            {autoPilotBanner.onStop && (
              <button
                type="button"
                onClick={autoPilotBanner.onStop}
                className="rounded border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:bg-white/10 shrink-0"
              >
                Stop
              </button>
            )}
          </div>
        )}

        {/* Aspect Ratio & 4K UHD Quality Toolbar */}
        <div
          className={`mx-auto flex w-full flex-wrap items-center justify-between gap-2 ${
            aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
          }`}
        >
          <div className="flex items-center gap-1 rounded-lg bg-[#11161F] p-1 border border-white/10">
            <button
              type="button"
              onClick={() => setAspectMode('vertical')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                aspectMode === 'vertical' ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              9:16 Reel
            </button>
            <button
              type="button"
              onClick={() => setAspectMode('cinema')}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                aspectMode === 'cinema' ? 'bg-[#E5484D] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              16:9 Movie
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Render resolution quality"
              className="flex items-center gap-1 rounded-lg bg-[#11161F] p-1 border border-white/10"
            >
              <button
                type="button"
                onClick={() => setRenderQuality('hd_1080p')}
                className={`rounded-md px-2 py-1 text-[11px] font-mono font-medium transition-colors whitespace-nowrap ${
                  renderQuality === 'hd_1080p' ? 'bg-[#1C2432] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                1080p
              </button>
              <button
                type="button"
                onClick={() => setRenderQuality('uhd_4k')}
                className={`rounded-md px-2 py-1 text-[11px] font-mono font-semibold transition-colors whitespace-nowrap ${
                  renderQuality === 'uhd_4k' ? 'bg-[#2563EB] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                4K UHD
              </button>
            </div>

            {movieScenes.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMovieModeEnabled((v) => !v);
                  setCurrentTime(0);
                }}
                className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  movieModeEnabled
                    ? 'border-[#E5484D]/50 bg-[#E5484D]/12 text-[#F87171]'
                    : 'border-white/10 bg-[#11161F] text-slate-400 hover:text-slate-200'
                }`}
              >
                {movieModeEnabled ? `Movie (${movieScenes.length})` : 'Movie Off'}
              </button>
            )}
          </div>
        </div>

        <div
          className={`mx-auto w-full relative transition-all ${
            aspectMode === 'cinema' ? 'max-w-[540px] aspect-[16/9]' : 'max-w-[380px] aspect-[9/16]'
          }`}
        >
          <ReelStage3D
            ref={stageRef}
            avatar={effectiveAvatar}
            brand={activeReel.brand}
            isPlaying={isPlaying}
            currentTimeSec={currentTime}
            activeCaption={activeCue}
            activeCaptionStartSec={activeCueMeta.startSec}
            activeCaptionEndSec={activeCueMeta.endSec}
            captionTimeSec={activeCueMeta.timeSec}
            hookText={activeReel.hook}
            audioEnergy={audioEnergy}
            audioFormantRef={audioFormantRef}
            expressionOverride={expressionOverride}
            deliveryMode={deliveryMode}
            movieScene={activeMovieInfo?.scene || null}
            movieSceneIndex={activeMovieInfo?.index || 0}
            movieSceneTotal={isMovieActive ? movieScenes.length : 0}
            movieSceneProgress={activeMovieInfo?.progress || 0}
            aspectMode={aspectMode}
            renderQuality={renderQuality}
            cinematicFx={cinematicFx}
            autoSfx={autoMovieAudio && !audioMix.muted}
            externalAvatarFile={externalAvatarFile}
            externalAvatarFlip={externalAvatarFlip}
            onExternalAvatarLoaded={(info) => {
              setExternalAvatarLoading(false);
              setExternalAvatarInfo(info);
              if (info) {
                onNotify(`Loaded custom 3D character: ${info.fileName}`, 'success');
              }
            }}
            onExternalAvatarError={(msg) => {
              setExternalAvatarLoading(false);
              setExternalAvatarFile(null);
              setExternalAvatarInfo(null);
              onNotify(msg, 'error');
            }}
          />
        </div>

        {/* Active Reel Camera Angle Switcher */}
        <div
          className={`mx-auto w-full rounded-xl border border-white/10 bg-[#11161F] px-3 py-2.5 ${
            aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
          }`}
          data-testid="camera-angle-switcher"
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
              <Camera className="h-3.5 w-3.5 text-[#E5484D]" />
              Camera Angle
            </span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {CAMERA_OPTIONS.find((c) => c.id === effectiveAvatar.camera)?.label || effectiveAvatar.camera}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Camera angle switcher">
            {QUICK_CAMERA_ANGLES.map((angle) => {
              const active = effectiveAvatar.camera === angle.id;
              return (
                <button
                  key={angle.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    updateAvatar({ camera: angle.id });
                    if (activeMovieInfo) {
                      handleUpdateScene(activeMovieInfo.scene.id, { camera: angle.id });
                    }
                  }}
                  className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#E5484D] bg-[#E5484D]/18 text-white'
                      : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {angle.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Background Stage Environment Preset Selector */}
        <div
          className={`mx-auto w-full rounded-xl border border-white/10 bg-[#11161F] px-3 py-2.5 ${
            aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
          }`}
          data-testid="stage-environment-selector"
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-medium text-slate-300">Stage Environment</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {STAGE_PRESETS.find((s) => s.id === effectiveAvatar.stage)?.label || effectiveAvatar.stage}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Stage environment preset selector">
            {QUICK_STAGE_PRESETS.map((env) => {
              const active = effectiveAvatar.stage === env.id;
              return (
                <button
                  key={env.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    updateAvatar({ stage: env.id });
                    if (activeMovieInfo) {
                      handleUpdateScene(activeMovieInfo.scene.id, { stage: env.id });
                    }
                  }}
                  className={`inline-flex flex-1 min-w-[105px] items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#E5484D] bg-[#E5484D]/18 text-white'
                      : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/20"
                    style={{ background: `linear-gradient(135deg, ${env.swatch} 48%, ${env.accent} 52%)` }}
                  />
                  <span>{env.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Facial Expression Picker */}
        <div
          className={`mx-auto w-full rounded-xl border border-white/10 bg-[#11161F] px-3 py-2.5 ${
            aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-400">
            <span className="font-medium text-slate-300">Face Expression</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
              {expressionOverride}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Character facial expression">
            {FACE_EXPRESSION_PRESETS.map((preset) => {
              const active = expressionOverride === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setExpressionOverride(preset.id)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? 'border-[#E5484D]/70 bg-[#E5484D] text-white'
                      : 'border-white/10 bg-[#0A0D12] text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Compact Timeline & Transport Controls */}
        <div
          className={`mx-auto w-full rounded-xl border border-white/10 bg-[#11161F] p-3.5 ${
            aspectMode === 'cinema' ? 'max-w-[540px]' : 'max-w-[380px]'
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between text-xs text-slate-400">
            <span className="font-mono tabular-nums text-slate-200">
              {formatTimecode(currentTime)} / {formatTimecode(durationSec)}
            </span>
            <span>
              {effectiveAvatar.voice} · {language === 'en-US' ? 'EN' : language === 'hinglish' ? 'Hinglish' : 'हिंदी'}
              <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
              {activeMovieInfo
                ? `SC ${activeMovieInfo.index + 1}/${movieScenes.length}`
                : deliveryMode === 'song'
                  ? 'Song'
                  : 'Talk'}
            </span>
          </div>

          <div className="mb-3">
            <input
              type="range"
              aria-label="Timeline scrubber"
              min={0}
              max={durationSec}
              step={0.1}
              value={Math.min(currentTime, durationSec)}
              onChange={(e) => {
                const val = Number(e.target.value);
                setCurrentTime(val);
                wallClockAnchorRef.current = { startedAtMs: performance.now(), startTimeSec: val };
                lastSpokenSceneRef.current = null;
                if (!isMovieActive && audioRef.current && activeReel.audioBase64) {
                  try {
                    audioRef.current.currentTime = val;
                  } catch {
                    pendingSeekSecRef.current = val;
                  }
                }
              }}
              className="block h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
            />
            {isMovieActive && movieScenes.length > 1 && (
              <div className="mt-2 flex items-center gap-1">
                {movieScenes.map((sc, idx) => {
                  const widthPct = Math.max(8, (Math.max(2, sc.durationSec || 4) / durationSec) * 100);
                  const active = activeMovieInfo?.index === idx;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleJumpToScene(idx)}
                      style={{ flexBasis: `${widthPct}%` }}
                      title={`Jump to Scene ${idx + 1}: ${sc.title}`}
                      className={`h-5 rounded text-[10px] font-mono transition-colors ${
                        active
                          ? 'bg-[#E5484D]/25 text-[#FCA5A5] ring-1 ring-[#E5484D]/50'
                          : 'bg-[#18202C] text-slate-400 hover:bg-[#222C3B] hover:text-slate-200'
                      }`}
                    >
                      S{idx + 1}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {isMovieActive && (
            <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#151B26] px-2.5 py-1.5 text-[11px]">
              <div className="flex min-w-0 items-center gap-1.5 text-slate-300">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-[#F87171]" />
                <span className="truncate">
                  {audioMix.trackId === 'none' && autoSelectedMoodId
                    ? `Auto Score: ${SOUNDTRACK_MOODS.find((m) => m.id === autoSelectedMoodId)?.label || 'Cinematic'} + SFX`
                    : autoMovieAudio
                      ? 'Auto Transition SFX & Footsteps On'
                      : 'Auto Movie Score & SFX Off'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAutoMovieAudio((prev) => !prev)}
                className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  autoMovieAudio
                    ? 'bg-[#E5484D]/25 text-[#FCA5A5] ring-1 ring-[#E5484D]/40'
                    : 'bg-white/5 text-slate-400 hover:text-slate-200'
                }`}
              >
                {autoMovieAudio ? 'On' : 'Off'}
              </button>
            </div>
          )}

          <TimelineAudioMixer
            audioMix={audioMix}
            durationSec={durationSec}
            currentTimeSec={currentTime}
            isSynthesizing={synthesizingMusic}
            isPlaying={isPlaying}
            hasAttachedLabTrack={Boolean(soundtrackUrl)}
            attachedLabLabel={soundtrackLabel}
            hasCustomUpload={Boolean(customUploadUrl)}
            onChangeMix={updateAudioMix}
            onSelectTrack={handleSelectMixTrack}
            onUploadFile={handleUploadLocalMusic}
            onApplyBpm={handleApplyMixBpm}
            onSeek={(val) => {
              setCurrentTime(val);
              wallClockAnchorRef.current = { startedAtMs: performance.now(), startTimeSec: val };
              lastSpokenSceneRef.current = null;
              if (!isMovieActive && audioRef.current && activeReel.audioBase64) {
                try {
                  audioRef.current.currentTime = val;
                } catch {
                  pendingSeekSecRef.current = val;
                }
              }
              if (bgMusicRef.current && effectiveBgMusicUrl) {
                const loopDur =
                  Number.isFinite(bgMusicRef.current.duration) && bgMusicRef.current.duration > 0.2
                    ? bgMusicRef.current.duration
                    : 24;
                try {
                  bgMusicRef.current.currentTime = val % loopDur;
                } catch {
                  // Metadata loading
                }
              }
            }}
          />

          {audioMutedNotice && audioMix.muted && (
            <div className="mb-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
              <span>Audio mixer is muted — playback is silent.</span>
              <button
                type="button"
                onClick={() => {
                  updateAudioMix({ muted: false });
                  setAudioMutedNotice(false);
                }}
                className="rounded bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/30"
              >
                Unmute
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#d53f44] transition-colors whitespace-nowrap"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {isPlaying ? 'Pause' : isMovieActive ? 'Play Movie' : 'Play'}
              </button>
              <button
                type="button"
                onClick={handleResetPlayback}
                aria-label="Restart preview"
                className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-300 hover:text-white transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCaptureThumbnail}
                aria-label="Download thumbnail"
                title={`Save ${renderQuality === 'uhd_4k' ? '4K UHD' : '1080p HD'} PNG snapshot`}
                className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-300 hover:text-white transition-colors"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
              {onSaveArtifacts && (
                <button
                  type="button"
                  onClick={handleSaveFreeArtifactsBundle}
                  aria-label="Save free artifacts"
                  title="Save SRT, VTT, Storyboard, SEO Pack, JSON & Snapshot to Free Artifacts"
                  className="inline-flex items-center justify-center rounded-lg border border-white/10 bg-[#18202C] p-2 text-slate-300 hover:border-emerald-400/45 hover:text-emerald-300 transition-colors"
                >
                  <FolderArchive className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportVideo}
              disabled={exporting}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs font-medium text-slate-100 hover:bg-[#222C3B] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {exporting
                ? `Exporting ${exportPct}%`
                : aspectMode === 'cinema'
                  ? `Export ${renderQuality === 'uhd_4k' ? '4K' : 'HD'} Movie`
                  : `Export ${renderQuality === 'uhd_4k' ? '4K' : 'HD'} .webm`}
            </button>
          </div>

          {onSaveArtifacts && onOpenArtifacts && (
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/8 pt-2 text-[11px] text-slate-400">
              <span>Free Plan Artifacts · Zero API cost</span>
              <button
                type="button"
                onClick={onOpenArtifacts}
                className="font-medium text-slate-200 hover:text-[#FCA5A5] transition-colors"
              >
                Open Library →
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Right column: Studio Production Inspector */}
      <section className="rounded-xl border border-white/10 bg-[#11161F]">
        {/* Segmented Inspector Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 px-4 py-3">
          <div role="tablist" aria-label="Studio inspector tabs" className="flex items-center gap-1 rounded-lg bg-[#0A0D12] p-1 overflow-x-auto">
            {(
              [
                { id: 'script', label: 'Script', aria: 'Script & Voice' },
                { id: 'movies', label: movieScenes.length > 0 ? `Movie (${movieScenes.length})` : 'Movie Scenes', aria: 'Movie Scenes' },
                { id: 'avatar', label: '3D Avatar', aria: '3D Avatar' },
                { id: 'brand', label: 'Brand', aria: 'Brand & Stage' },
                { id: 'tags', label: 'Tags', aria: 'Tags & Schedule' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                role="tab"
                type="button"
                aria-label={item.aria}
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'bg-[#1C2432] text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onScheduleReel(activeReel)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#d53f44] transition-colors whitespace-nowrap shrink-0"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            Queue
          </button>
        </div>

        <div className="p-5 sm:p-6">
          {tab === 'script' && (
            <div className="space-y-5">
              {activeReel.storyPlot && (
                <div className="rounded-lg border border-[#E5484D]/25 bg-[#0D121A] p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#FCA5A5]">
                      Auto-Pilot Story Plot · {activeReel.storyPlot.genre}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200">{activeReel.storyPlot.logline}</p>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="rounded bg-[#11161F] p-2">
                      <span className="block font-mono text-[10px] text-slate-500">SETUP</span>
                      <span className="text-slate-300">{activeReel.storyPlot.plotActs.setup}</span>
                    </div>
                    <div className="rounded bg-[#11161F] p-2">
                      <span className="block font-mono text-[10px] text-slate-500">CONFLICT</span>
                      <span className="text-slate-300">{activeReel.storyPlot.plotActs.conflict}</span>
                    </div>
                    <div className="rounded bg-[#11161F] p-2">
                      <span className="block font-mono text-[10px] text-slate-500">TWIST</span>
                      <span className="text-slate-300">{activeReel.storyPlot.plotActs.twist}</span>
                    </div>
                    <div className="rounded bg-[#11161F] p-2">
                      <span className="block font-mono text-[10px] text-slate-500">RESOLUTION</span>
                      <span className="text-slate-300">{activeReel.storyPlot.plotActs.resolution}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Language & Delivery Mode Row (defaults to Hindi hi-IN) */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/8 bg-[#0D121A] px-4 py-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs font-medium text-slate-400">Language</span>
                  <div className="flex items-center gap-1 rounded-lg bg-[#161D28] p-1">
                    {(
                      [
                        { id: 'hi-IN', label: 'हिंदी (Hindi)' },
                        { id: 'hinglish', label: 'Hinglish' },
                        { id: 'en-US', label: 'English' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onUpdateReel({
                            ...activeReel,
                            language: opt.id,
                            avatar: { ...activeReel.avatar, language: opt.id },
                            durationSec: estimateScriptDurationSec(activeReel.script, opt.id),
                            audioBase64: undefined,
                          })
                        }
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          language === opt.id
                            ? 'bg-[#E5484D] text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-medium text-slate-400">Delivery</span>
                  <div className="flex items-center gap-1 rounded-lg bg-[#161D28] p-1">
                    {(
                      [
                        { id: 'talk', label: 'Voice Talk' },
                        { id: 'song', label: 'Hindi Song' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() =>
                          onUpdateReel({
                            ...activeReel,
                            deliveryMode: m.id,
                            audioBase64: undefined,
                          })
                        }
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                          deliveryMode === m.id
                            ? 'bg-[#1C2432] text-white ring-1 ring-white/15'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {m.id === 'song' && language === 'en-US' ? 'Song / Jingle' : m.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Quick AI Script / Song Draft Row */}
              <div className="rounded-lg border border-white/8 bg-[#0D121A] p-4">
                <label htmlFor="topic-prompt" className="mb-1.5 block text-xs font-medium text-slate-300">
                  {deliveryMode === 'song'
                    ? 'Write rhythmic reel song / jingle lyrics from a topic'
                    : 'Draft a new viral reel script from a topic'}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="topic-prompt"
                    type="text"
                    value={topicPrompt}
                    onChange={(e) => setTopicPrompt(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleGenerateScript()}
                    placeholder={
                      deliveryMode === 'song'
                        ? 'जैसे: AI से रोज़ रील्स बनाने पर मज़ेदार हिंदी गाना'
                        : 'जैसे: 2027 में 3 फ्री AI वीडियो एडिटिंग टूल्स'
                    }
                    className="flex-1 rounded-lg border border-white/10 bg-[#161D28] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateScript}
                    disabled={generatingScript}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1F2937] px-4 py-2 text-xs font-semibold text-white hover:bg-[#2A374A] disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {generatingScript ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
                    {generatingScript
                      ? 'Writing...'
                      : deliveryMode === 'song'
                        ? language === 'en-US'
                          ? 'Generate Song'
                          : 'Generate Hindi Song'
                        : language === 'en-US'
                          ? 'Generate Script'
                          : 'Generate Hindi Script'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="reel-title" className="mb-1.5 block text-xs font-medium text-slate-400">
                    Reel Title
                  </label>
                  <input
                    id="reel-title"
                    type="text"
                    value={activeReel.title}
                    onChange={(e) => onUpdateReel({ ...activeReel, title: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reel-hook" className="mb-1.5 block text-xs font-medium text-slate-400">
                    Opening 3-Second Hook
                  </label>
                  <input
                    id="reel-hook"
                    type="text"
                    value={activeReel.hook}
                    onChange={(e) => onUpdateReel({ ...activeReel, hook: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <label htmlFor="reel-script" className="font-medium text-slate-400">
                    {deliveryMode === 'song' ? 'Hindi Song / Jingle Lyrics' : 'Spoken Voiceover Script'}
                  </label>
                  <span className="font-mono tabular-nums text-slate-400">
                    {activeReel.script.trim().split(/\s+/).filter(Boolean).length} words
                    <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                    ~{estimateScriptDurationSec(activeReel.script, language)}s runtime
                  </span>
                </div>
                <textarea
                  id="reel-script"
                  rows={5}
                  value={activeReel.script}
                  onChange={(e) =>
                    onUpdateReel({
                      ...activeReel,
                      script: e.target.value,
                      durationSec: estimateScriptDurationSec(e.target.value, language),
                    })
                  }
                  className="w-full resize-y rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2.5 text-sm leading-relaxed text-slate-100 focus:border-[#E5484D] focus:outline-none"
                />
              </div>

              {/* Synchronized Voiceover Synthesis Controls */}
              <div className="border-t border-white/10 pt-5">
                <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white">
                      {deliveryMode === 'song' ? 'Synchronized Hindi Song Voice' : 'Synchronized Hindi Voiceover'}
                    </h3>
                    <p className="text-xs text-slate-400">
                      Generates studio {language === 'en-US' ? 'English' : 'Hindi (hi-IN)'} WAV audio synced to cartoon lip-sync and character gestures.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSynthesizeVoiceover}
                    disabled={synthesizing}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#E5484D]/50 bg-[#E5484D]/15 px-4 py-2 text-xs font-semibold text-[#F87171] hover:bg-[#E5484D]/25 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    {synthesizing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
                    {synthesizing
                      ? 'Synthesizing...'
                      : deliveryMode === 'song'
                        ? language === 'en-US'
                          ? 'Generate Song Voice'
                          : 'Generate Hindi Song Voice'
                        : language === 'en-US'
                          ? 'Generate Voiceover'
                          : 'Generate Hindi Voiceover'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {VOICES.map((v) => {
                    const active = activeReel.avatar.voice === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => updateAvatar({ voice: v.id })}
                        className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                          active
                            ? 'border-[#E5484D] bg-[#E5484D]/12 text-white'
                            : 'border-white/8 bg-[#18202C] text-slate-300 hover:border-white/20'
                        }`}
                      >
                        <div className="text-xs font-semibold">{v.label}</div>
                        <div className="truncate text-[11px] text-slate-400">{v.note}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Per-Character Voice Pitch & Speed Control */}
                <div
                  className="mt-4 space-y-3.5 rounded-xl border border-white/10 bg-[#141A24] p-3.5"
                  data-testid="voice-tone-panel"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold text-white">
                        Character Voice Pitch & Speed
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Customize vocal tone and delivery tempo for each character individually.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePreviewVoiceTone(selectedToneCharacterId)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#E5484D]/45 bg-[#E5484D]/15 px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] transition-colors hover:bg-[#E5484D]/25"
                      >
                        <Volume2 className="h-3 w-3" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateCharacterVoiceTone(selectedToneCharacterId, { pitch: 1.0, speed: 1.0 })
                        }
                        className="rounded-md border border-white/12 bg-[#1B2330] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* Character target selector */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {AVATAR_PRESETS.map((preset) => {
                      const active = selectedToneCharacterId === preset.id;
                      const presetTone = resolveCharacterVoiceTone(activeReel.avatar, preset.id);
                      const customized =
                        Math.abs(presetTone.pitch - 1.0) >= 0.02 ||
                        Math.abs(presetTone.speed - 1.0) >= 0.02;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setSelectedToneCharacterId(preset.id)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                              : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          {preset.name}
                          {customized && (
                            <span className="ml-1.5 font-mono text-[10px] text-amber-300">
                              {presetTone.pitch.toFixed(1)}/{presetTone.speed.toFixed(1)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <label htmlFor="voice-pitch-range" className="text-slate-300">
                          Voice Pitch
                        </label>
                        <span className="font-mono tabular-nums text-[11px] text-white">
                          {formatVoicePitchLabel(selectedToneProfile.pitch)}
                        </span>
                      </div>
                      <input
                        id="voice-pitch-range"
                        type="range"
                        min={VOICE_PITCH_MIN}
                        max={VOICE_PITCH_MAX}
                        step={0.02}
                        value={selectedToneProfile.pitch}
                        onChange={(e) =>
                          updateCharacterVoiceTone(selectedToneCharacterId, {
                            pitch: Number(e.target.value),
                          })
                        }
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                        <span>Deep</span>
                        <span>Natural</span>
                        <span>Bright</span>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <label htmlFor="voice-speed-range" className="text-slate-300">
                          Delivery Speed
                        </label>
                        <span className="font-mono tabular-nums text-[11px] text-white">
                          {formatVoiceSpeedLabel(selectedToneProfile.speed)}
                        </span>
                      </div>
                      <input
                        id="voice-speed-range"
                        type="range"
                        min={VOICE_SPEED_MIN}
                        max={VOICE_SPEED_MAX}
                        step={0.02}
                        value={selectedToneProfile.speed}
                        onChange={(e) =>
                          updateCharacterVoiceTone(selectedToneCharacterId, {
                            speed: Number(e.target.value),
                          })
                        }
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                      />
                      <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                        <span>Slow</span>
                        <span>Normal</span>
                        <span>Fast</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Timed Caption Preview List */}
              <div className="border-t border-white/10 pt-4">
                <div className="mb-2 text-xs font-medium text-slate-400">
                  Synced Subtitle Cues ({cues.length})
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
                  {cues.map((cue) => {
                    const active = currentTime >= cue.startSec && currentTime < cue.endSec;
                    return (
                      <button
                        key={cue.id}
                        type="button"
                        onClick={() => setCurrentTime(cue.startSec)}
                        className={`flex w-full items-center gap-3 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                          active ? 'bg-[#E5484D]/18 text-white' : 'text-slate-300 hover:bg-white/5'
                        }`}
                      >
                        <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                          {formatTimecode(cue.startSec)}
                        </span>
                        <span className="truncate">{cue.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'movies' && (
            <MovieScenesPanel
              scenes={movieScenes}
              activeSceneIndex={activeMovieInfo?.index ?? -1}
              multiCast={multiCast}
              language={language}
              cinematicFx={cinematicFx}
              generatingScenes={generatingScenes}
              generatingLongMovie={generatingLongMovie}
              synthesizingSceneId={synthesizingSceneId}
              synthesizingAllVoices={synthesizingAllVoices}
              exporting={exporting}
              exportPct={exportPct}
              onToggleMultiCast={setMultiCast}
              onUpdateCinematicFx={updateCinematicFx}
              onGenerateLongMovie={handleGenerateLongMovie}
              onGenerateAiScenes={handleGenerateAiMovieScenes}
              onAutoSplitLocal={handleAutoSplitMovie}
              onGenerateAllVoices={handleGenerateAllSceneVoices}
              onGenerateSceneVoice={handleGenerateSceneVoice}
              onExportMovie={handleExportVideo}
              onJumpToScene={handleJumpToScene}
              onUpdateScene={handleUpdateScene}
              onAddScene={handleAddScene}
              onDeleteScene={handleDeleteScene}
              onMoveScene={handleMoveScene}
            />
          )}

          {tab === 'avatar' && (
            <div className="space-y-6">
              <div className="rounded-xl border border-white/10 bg-[#141A24] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white">
                      3D Human Character Plugin (.GLB / .GLTF / .VRM)
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      Import a free photorealistic or stylized rigged character directly onto the 4K stage.
                      Auto-scales to 1.54m, grounds feet on the floor, and binds lip-sync, blinking, and bones.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={externalFileInputRef}
                      type="file"
                      accept=".glb,.gltf,.vrm"
                      className="hidden"
                      onChange={(e: ChangeEvent<HTMLInputElement>) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (!/\.(glb|gltf|vrm)$/i.test(file.name)) {
                          onNotify('Please select a .glb, .gltf, or .vrm 3D character file.', 'error');
                          return;
                        }
                        if (file.size > 120 * 1024 * 1024) {
                          onNotify('3D character file must be under 120 MB for smooth browser playback.', 'error');
                          return;
                        }
                        setExternalAvatarLoading(true);
                        setExternalAvatarFlip(false);
                        setExternalAvatarFile(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={externalAvatarLoading}
                      onClick={() => externalFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#d63d42] disabled:opacity-60"
                    >
                      {externalAvatarLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {externalAvatarLoading ? 'Loading…' : 'Import .GLB / .VRM'}
                    </button>
                  </div>
                </div>

                {externalAvatarInfo && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#1B2330] px-3 py-2.5">
                    <div className="min-w-0">
                      <div className="truncate font-mono text-xs text-white">
                        {externalAvatarInfo.fileName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-400">
                        {externalAvatarInfo.meshCount} meshes
                        {externalAvatarInfo.hasLipSync ? ' · Lip-Sync' : ''}
                        {externalAvatarInfo.hasBlink ? ' · Blink' : ''}
                        {externalAvatarInfo.hasBones ? ' · Skeleton' : ''}
                        {externalAvatarInfo.animationCount > 0
                          ? ` · ${externalAvatarInfo.animationCount} clip${externalAvatarInfo.animationCount > 1 ? 's' : ''}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setExternalAvatarFlip((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          externalAvatarFlip
                            ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                            : 'border-white/12 bg-[#141A24] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <FlipHorizontal2 className="h-3 w-3" />
                        Flip 180°
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setExternalAvatarFile(null);
                          setExternalAvatarInfo(null);
                          setExternalAvatarFlip(false);
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-[#141A24] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
                      >
                        <X className="h-3 w-3" />
                        Use Built-In Cast
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/8 pt-2.5 text-[11px] text-slate-400">
                  <span className="text-slate-500">Free tools:</span>
                  {[
                    { label: 'Ready Player Me', href: 'https://readyplayer.me/' },
                    { label: 'Blender', href: 'https://www.blender.org/' },
                    { label: 'VRoid Studio', href: 'https://vroid.com/en/studio' },
                    { label: 'Sketchfab CC0', href: 'https://sketchfab.com/features/free-3d-models' },
                  ].map((tool) => (
                    <a
                      key={tool.label}
                      href={tool.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-slate-300 transition-colors hover:text-white"
                    >
                      {tool.label}
                      <ExternalLink className="h-2.5 w-2.5 text-slate-500" />
                    </a>
                  ))}
                </div>

                <p className="mt-2 text-[11px] text-slate-500">
                  Free-tier Gemini AI scripts, storyboards, and voiceover stay 100% free — add your{' '}
                  <span className="font-mono text-slate-400">GEMINI_API_KEY</span> in Settings → Secrets.
                </p>
              </div>

              <div>
                <h3 className="mb-3 text-sm font-semibold text-white">Select 3D Cartoon Character</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {AVATAR_PRESETS.map((preset) => {
                    const active = !externalAvatarInfo && activeReel.avatar.id === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          if (externalAvatarFile) {
                            setExternalAvatarFile(null);
                            setExternalAvatarInfo(null);
                            setExternalAvatarFlip(false);
                          }
                          const savedTone = resolveCharacterVoiceTone(activeReel.avatar, preset.id);
                          updateAvatar({
                            ...preset.defaults,
                            stage: activeReel.avatar.stage,
                            camera: activeReel.avatar.camera,
                            characterVoiceTones: activeReel.avatar.characterVoiceTones,
                            voicePitch: savedTone.pitch,
                            voiceSpeed: savedTone.speed,
                          });
                        }}
                        className={`rounded-xl border p-4 text-left transition-colors ${
                          active
                            ? 'border-[#E5484D] bg-[#E5484D]/10'
                            : 'border-white/8 bg-[#18202C] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-white">
                            {preset.name}
                          </span>
                          <span className="text-[11px] text-slate-400">{preset.archetype}</span>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-400">
                          {preset.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 border-t border-white/10 pt-5 sm:grid-cols-3 lg:grid-cols-5">
                {(
                  [
                    { label: 'Hoodie / Jacket', key: 'primaryColor' },
                    { label: 'Accent Trim', key: 'accentColor' },
                    { label: 'Skin Tone', key: 'skinTone' },
                    { label: 'Hair Color', key: 'hairColor' },
                  ] as const
                ).map((field) => (
                  <label key={field.key} className="block">
                    <span className="mb-1.5 block text-xs text-slate-400">{field.label}</span>
                    <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-1.5">
                      <input
                        type="color"
                        value={activeReel.avatar[field.key]}
                        onChange={(e) => updateAvatar({ [field.key]: e.target.value })}
                        className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[11px] text-slate-300">
                        {activeReel.avatar[field.key].toUpperCase()}
                      </span>
                    </div>
                  </label>
                ))}
                <label className="block">
                  <span className="mb-1.5 block text-xs text-slate-400">Eye Color</span>
                  <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-1.5">
                    <input
                      type="color"
                      value={
                        activeReel.avatar.eyeColor ||
                        (activeReel.avatar.id === 'nova'
                          ? '#5F7C76'
                          : activeReel.avatar.id === 'kai'
                            ? '#69442B'
                            : activeReel.avatar.id === 'mina'
                              ? '#4A2A1A'
                              : '#3D6B5E')
                      }
                      onChange={(e) => updateAvatar({ eyeColor: e.target.value })}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] text-slate-300">
                      {(
                        activeReel.avatar.eyeColor ||
                        (activeReel.avatar.id === 'nova'
                          ? '#5F7C76'
                          : activeReel.avatar.id === 'kai'
                            ? '#69442B'
                            : activeReel.avatar.id === 'mina'
                              ? '#4A2A1A'
                              : '#3D6B5E')
                      ).toUpperCase()}
                    </span>
                  </div>
                </label>
              </div>

              {/* Human-Like Realism & PBR Finish Controls */}
              <div
                className="space-y-4 rounded-xl border border-white/10 bg-[#141A24] p-4"
                data-testid="human-realism-panel"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-white">
                      Human Realism & Skin Finish
                    </h4>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Tune character proportions, subsurface warmth, micro-detail, hair silk sheen, and eye sparkle in real time.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateAvatar({
                        realismMode: 'human',
                        skinFinish: 'natural',
                        skinWarmth: 0.58,
                        skinDetail: 0.65,
                        hairGloss: 0.72,
                        eyeSparkle: 0.75,
                      })
                    }
                    className="rounded-md border border-white/12 bg-[#1B2330] px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:border-white/25 hover:text-white"
                  >
                    Reset
                  </button>
                </div>

                {/* Proportions Mode Toggle */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-slate-400">
                    Character Proportions
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(
                      [
                        { id: 'stylized', label: 'Stylized Pixar', note: 'Expressive big eyes & classic charm' },
                        { id: 'balanced', label: 'Balanced 3D', note: 'Refined cheeks, almond eyes & sleek hair' },
                        { id: 'human', label: 'Realistic Human', note: 'Sculpted jaw, cheekbones, pores & nostrils' },
                      ] as const
                    ).map((mode) => {
                      const active = (activeReel.avatar.realismMode || 'human') === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => updateAvatar({ realismMode: mode.id })}
                          className={`rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-[#E5484D] bg-[#E5484D]/12 text-white'
                              : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <div className="text-xs font-semibold">{mode.label}</div>
                          <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
                            {mode.note}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Skin Finish Presets */}
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium text-slate-400">
                    Skin Surface Finish
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {(
                      [
                        { id: 'natural', label: 'Velvet Natural' },
                        { id: 'dewy', label: 'Dewy Studio' },
                        { id: 'matte', label: 'Broadcast Matte' },
                        { id: 'golden', label: 'Golden Sunlit' },
                      ] as const
                    ).map((preset) => {
                      const active = (activeReel.avatar.skinFinish || 'natural') === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => updateAvatar({ skinFinish: preset.id })}
                          className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                              : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/20'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4 Live PBR Sliders */}
                <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2">
                  {(
                    [
                      { key: 'skinWarmth', label: 'Subsurface Warmth', fallback: 0.58 },
                      { key: 'skinDetail', label: 'Skin Micro-Detail', fallback: 0.65 },
                      { key: 'hairGloss', label: 'Hair Silk & Gloss', fallback: 0.72 },
                      { key: 'eyeSparkle', label: 'Eye Catchlight Sparkle', fallback: 0.75 },
                    ] as const
                  ).map((slider) => {
                    const value =
                      typeof activeReel.avatar[slider.key] === 'number'
                        ? (activeReel.avatar[slider.key] as number)
                        : slider.fallback;
                    return (
                      <div key={slider.key}>
                        <div className="mb-1.5 flex items-center justify-between text-[11px]">
                          <label htmlFor={`realism-${slider.key}`} className="text-slate-400">
                            {slider.label}
                          </label>
                          <span className="font-mono tabular-nums text-white">
                            {Math.round(value * 100)}%
                          </span>
                        </div>
                        <input
                          id={`realism-${slider.key}`}
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={value}
                          onChange={(e) =>
                            updateAvatar({ [slider.key]: Number(e.target.value) })
                          }
                          className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 border-t border-white/10 pt-5 sm:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <label htmlFor="gesture-range" className="text-slate-400">
                      Gesture & Head-Nod Energy
                    </label>
                    <span className="font-mono tabular-nums text-white">
                      {activeReel.avatar.gestureIntensity.toFixed(1)}x
                    </span>
                  </div>
                  <input
                    id="gesture-range"
                    type="range"
                    min={0.3}
                    max={1.5}
                    step={0.1}
                    value={activeReel.avatar.gestureIntensity}
                    onChange={(e) => updateAvatar({ gestureIntensity: Number(e.target.value) })}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                  />
                </div>

                <div>
                  <span className="mb-2 block text-xs text-slate-400">Camera Framing</span>
                  <div className="flex flex-wrap gap-1.5">
                    {CAMERA_OPTIONS.map((cam) => (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => updateAvatar({ camera: cam.id })}
                        className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          activeReel.avatar.camera === cam.id
                            ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                            : 'border-white/10 bg-[#18202C] text-slate-300 hover:border-white/25'
                        }`}
                      >
                        {cam.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-white/10 pt-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <label htmlFor="avatar-voice-pitch-range" className="text-slate-400">
                        Voice Pitch ({AVATAR_PRESETS.find((p) => p.id === activeReel.avatar.id)?.name || 'Character'})
                      </label>
                      <span className="font-mono tabular-nums text-[11px] text-white">
                        {formatVoicePitchLabel(resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id).pitch)}
                      </span>
                    </div>
                    <input
                      id="avatar-voice-pitch-range"
                      type="range"
                      min={VOICE_PITCH_MIN}
                      max={VOICE_PITCH_MAX}
                      step={0.02}
                      value={resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id).pitch}
                      onChange={(e) =>
                        updateCharacterVoiceTone(activeReel.avatar.id, { pitch: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                    />
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <label htmlFor="avatar-voice-speed-range" className="text-slate-400">
                        Voice Speed
                      </label>
                      <span className="font-mono tabular-nums text-[11px] text-white">
                        {formatVoiceSpeedLabel(resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id).speed)}
                      </span>
                    </div>
                    <input
                      id="avatar-voice-speed-range"
                      type="range"
                      min={VOICE_SPEED_MIN}
                      max={VOICE_SPEED_MAX}
                      step={0.02}
                      value={resolveCharacterVoiceTone(activeReel.avatar, activeReel.avatar.id).speed}
                      onChange={(e) =>
                        updateCharacterVoiceTone(activeReel.avatar.id, { speed: Number(e.target.value) })
                      }
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-[#1F2937] accent-[#E5484D]"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'brand' && (
            <div className="space-y-6">
              <div>
                <h3 className="mb-3 text-sm font-semibold text-white">3D Studio Stage Lighting</h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {STAGE_PRESETS.map((stage) => {
                    const active = activeReel.avatar.stage === stage.id;
                    return (
                      <button
                        key={stage.id}
                        type="button"
                        onClick={() => updateAvatar({ stage: stage.id })}
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          active
                            ? 'border-[#E5484D] bg-[#E5484D]/12 text-white'
                            : 'border-white/8 bg-[#18202C] text-slate-300 hover:border-white/20'
                        }`}
                      >
                        <div className="mb-2 flex items-center gap-1.5">
                          <span className="h-3.5 w-3.5 rounded-sm border border-white/15" style={{ backgroundColor: stage.bgHex }} />
                          <span className="h-3.5 w-3.5 rounded-sm border border-white/15" style={{ backgroundColor: stage.rimColor }} />
                        </div>
                        <div className="text-xs font-semibold">{stage.label}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 border-t border-white/10 pt-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="brand-channel" className="mb-1.5 block text-xs text-slate-400">
                    Channel Name
                  </label>
                  <input
                    id="brand-channel"
                    type="text"
                    value={activeReel.brand.channelName}
                    onChange={(e) => updateBrand({ channelName: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="brand-handle" className="mb-1.5 block text-xs text-slate-400">
                    Channel Handle Watermark
                  </label>
                  <input
                    id="brand-handle"
                    type="text"
                    value={activeReel.brand.handle}
                    onChange={(e) => updateBrand({ handle: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm font-mono text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="brand-tagline" className="mb-1.5 block text-xs text-slate-400">
                    Lower-Third Tagline
                  </label>
                  <input
                    id="brand-tagline"
                    type="text"
                    value={activeReel.brand.tagline}
                    onChange={(e) => updateBrand({ tagline: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-sm text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 border-t border-white/10 pt-5 sm:grid-cols-3">
                <label className="block">
                  <span className="mb-1.5 block text-xs text-slate-400">Brand Accent</span>
                  <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-[#18202C] px-2.5 py-1.5">
                    <input
                      type="color"
                      value={activeReel.brand.accentColor}
                      onChange={(e) => updateBrand({ accentColor: e.target.value })}
                      className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-xs text-slate-300">
                      {activeReel.brand.accentColor.toUpperCase()}
                    </span>
                  </div>
                </label>

                <div>
                  <label htmlFor="wm-pos" className="mb-1.5 block text-xs text-slate-400">
                    Watermark Placement
                  </label>
                  <select
                    id="wm-pos"
                    value={activeReel.brand.watermarkPosition}
                    onChange={(e) =>
                      updateBrand({ watermarkPosition: e.target.value as BrandConfig['watermarkPosition'] })
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
                  >
                    <option value="top-right">Top Right</option>
                    <option value="top-left">Top Left</option>
                    <option value="bottom-right">Bottom Right</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </div>

                <div>
                  <span className="mb-1.5 block text-xs text-slate-400">Caption Style</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CAPTION_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateBrand({ captionStyle: opt.id })}
                        className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                          activeReel.brand.captionStyle === opt.id
                            ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                            : 'border-white/10 bg-[#18202C] text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* YouTube Shorts Subtitle Highlight Style Customizer */}
              {(() => {
                const activeHighlight = activeReel.brand.subtitleHighlight || 'pill';
                const hlColor =
                  activeReel.brand.subtitleHighlightColor ||
                  activeReel.brand.accentColor ||
                  '#E5484D';
                const hlSecondary = getHighlightSecondaryColor(hlColor);
                const darkOnChip = isLightHighlightColor(hlColor);
                const captionsOff = activeReel.brand.captionStyle === 'off';

                const getSampleWordStyle = (styleId: typeof activeHighlight) => {
                  const chipInk = darkOnChip ? '#0A0D12' : '#FFFFFF';
                  if (styleId === 'neon') {
                    return {
                      color: '#FFFFFF',
                      backgroundColor: 'rgba(10,13,18,0.75)',
                      border: `1px solid ${hlColor}`,
                      boxShadow: `0 0 10px ${hlColor}AA, inset 0 0 6px ${hlColor}44`,
                      textShadow: `0 0 8px ${hlColor}`,
                    };
                  }
                  if (styleId === 'bounce') {
                    return {
                      color: chipInk,
                      backgroundColor: hlColor,
                      boxShadow: `0 4px 12px ${hlColor}77`,
                      transform: 'translateY(-1px) scale(1.06)',
                    };
                  }
                  if (styleId === 'underline') {
                    return {
                      color: '#FFFFFF',
                    };
                  }
                  if (styleId === 'gradient') {
                    return {
                      color: chipInk,
                      backgroundImage: `linear-gradient(135deg, ${hlColor}, ${hlSecondary})`,
                      boxShadow: `0 2px 10px ${hlColor}66`,
                    };
                  }
                  if (styleId === 'glow_text') {
                    return {
                      color: hlColor,
                      textShadow: `0 0 10px ${hlColor}CC, 0 0 18px ${hlColor}77`,
                    };
                  }
                  return {
                    color: chipInk,
                    backgroundColor: hlColor,
                    boxShadow: `0 2px 10px ${hlColor}66`,
                  };
                };

                return (
                  <div
                    className={`space-y-4 border-t border-white/10 pt-5 ${
                      captionsOff ? 'opacity-50' : ''
                    }`}
                    data-testid="subtitle-highlight-picker"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-white">
                          Subtitle Highlight Style
                        </h4>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          Customize how each active word stands out in YouTube Shorts preview and exports.
                        </p>
                      </div>
                      <div
                        data-testid="subtitle-highlight-preview"
                        className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#0A0D12] px-3 py-1.5 font-display text-xs font-bold"
                      >
                        <span className="text-white">Watch</span>
                        <span
                          className={`relative inline-block rounded px-1.5 py-0.5 ${
                            activeHighlight === 'underline' ? 'pb-1' : ''
                          }`}
                          style={getSampleWordStyle(activeHighlight)}
                        >
                          Viral
                          {activeHighlight === 'underline' && (
                            <span
                              aria-hidden="true"
                              className="absolute left-0 bottom-0 h-[3px] w-full rounded-full"
                              style={{
                                backgroundImage: `linear-gradient(90deg, ${hlColor}, ${hlSecondary})`,
                                boxShadow: `0 0 6px ${hlColor}AA`,
                              }}
                            />
                          )}
                        </span>
                        <span className="text-white/50">Shorts</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {SUBTITLE_HIGHLIGHT_PRESETS.map((preset) => {
                        const selected = activeHighlight === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={captionsOff}
                            onClick={() => updateBrand({ subtitleHighlight: preset.id })}
                            className={`rounded-lg border p-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                              selected
                                ? 'border-[#E5484D] bg-[#E5484D]/12'
                                : 'border-white/10 bg-[#18202C] hover:border-white/25'
                            }`}
                          >
                            <div className="mb-2 flex h-8 items-center justify-center rounded-md bg-[#0A0D12] px-2 font-display text-xs font-bold">
                              <span
                                className={`relative inline-block rounded px-1.5 py-0.5 ${
                                  preset.id === 'underline' ? 'pb-1' : ''
                                }`}
                                style={getSampleWordStyle(preset.id)}
                              >
                                Pop
                                {preset.id === 'underline' && (
                                  <span
                                    aria-hidden="true"
                                    className="absolute left-0 bottom-0 h-[3px] w-full rounded-full"
                                    style={{
                                      backgroundImage: `linear-gradient(90deg, ${hlColor}, ${hlSecondary})`,
                                      boxShadow: `0 0 6px ${hlColor}AA`,
                                    }}
                                  />
                                )}
                              </span>
                            </div>
                            <div className="text-[11px] font-semibold text-white">
                              {preset.label}
                            </div>
                            <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
                              {preset.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/8 bg-[#141A24] px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-slate-400">Highlight Color</span>
                        <label className="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-[#18202C] px-2 py-1">
                          <input
                            type="color"
                            disabled={captionsOff}
                            value={hlColor}
                            onChange={(e) =>
                              updateBrand({ subtitleHighlightColor: e.target.value })
                            }
                            className="h-4 w-4 cursor-pointer rounded border-0 bg-transparent p-0"
                          />
                          <span className="font-mono text-[10px] text-slate-300">
                            {hlColor.toUpperCase()}
                          </span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          {SUBTITLE_COLOR_SWATCHES.map((swatch) => {
                            const isSwatchActive =
                              hlColor.toUpperCase() === swatch.hex.toUpperCase();
                            return (
                              <button
                                key={swatch.hex}
                                type="button"
                                disabled={captionsOff}
                                title={swatch.label}
                                aria-label={`Set highlight color to ${swatch.label}`}
                                onClick={() =>
                                  updateBrand({ subtitleHighlightColor: swatch.hex })
                                }
                                className={`h-5 w-5 rounded-full border transition-transform ${
                                  isSwatchActive
                                    ? 'scale-110 border-white ring-1 ring-white/60'
                                    : 'border-white/20 hover:scale-105'
                                }`}
                                style={{ backgroundColor: swatch.hex }}
                              />
                            );
                          })}
                        </div>
                      </div>

                      {activeReel.brand.subtitleHighlightColor && (
                        <button
                          type="button"
                          disabled={captionsOff}
                          onClick={() => updateBrand({ subtitleHighlightColor: undefined })}
                          className="text-[11px] font-medium text-slate-400 transition-colors hover:text-white"
                        >
                          Match Brand Accent
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeReel.brand.showLowerThird}
                  onChange={(e) => updateBrand({ showLowerThird: e.target.checked })}
                  className="h-4 w-4 rounded accent-[#E5484D]"
                />
                Display branded lower-third banner in preview and exported video
              </label>
            </div>
          )}

          {tab === 'tags' && (
            <div className="space-y-5">
              {/* Target Publishing Platforms */}
              <div>
                <h3 className="mb-2.5 text-sm font-semibold text-white">Target Distribution Channels</h3>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'youtube', label: 'YouTube Shorts' },
                      { id: 'instagram', label: 'Instagram Reels' },
                      { id: 'facebook', label: 'Facebook Reels' },
                    ] as const
                  ).map((p) => {
                    const selected = activeReel.platforms.includes(p.id);
                    const isDeferred = deferredPlatforms.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePlatform(p.id)}
                        className={`rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
                          selected
                            ? 'border-[#E5484D] bg-[#E5484D]/15 text-white'
                            : 'border-white/10 bg-[#18202C] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {selected ? '✓ ' : ''}
                        {p.label}
                        {isDeferred && (
                          <span className="ml-1.5 text-[10px] font-normal text-amber-300/90">
                            · Later
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Scheduled Publish Slot */}
              <div className="grid grid-cols-1 gap-4 border-t border-white/10 pt-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="schedule-dt" className="mb-1.5 block text-xs text-slate-400">
                    Scheduled Release Time
                  </label>
                  <input
                    id="schedule-dt"
                    type="datetime-local"
                    value={activeReel.scheduledAt.slice(0, 16)}
                    onChange={(e) => {
                      const d = new Date(e.target.value);
                      if (!Number.isNaN(d.getTime())) {
                        onUpdateReel({ ...activeReel, scheduledAt: d.toISOString() });
                      }
                    }}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs font-mono text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reel-niche" className="mb-1.5 block text-xs text-slate-400">
                    Content Niche
                  </label>
                  <input
                    id="reel-niche"
                    type="text"
                    value={activeReel.niche}
                    onChange={(e) => onUpdateReel({ ...activeReel, niche: e.target.value })}
                    className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs text-white focus:border-[#E5484D] focus:outline-none"
                  />
                </div>
              </div>

              {/* Reach Optimizer & Tags */}
              <div className="border-t border-white/10 pt-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      SEO & Tag Reach Optimization
                    </h3>
                    <p className="text-xs text-slate-400 tabular-nums">
                      Estimated tag reach readiness: <span className="font-mono font-semibold text-white">{tagScore.score}/100</span>
                      <span aria-hidden="true" className="mx-1.5 text-slate-600">·</span>
                      {activeReel.tags.length} tags
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyTags}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#222C3B]"
                    >
                      {copiedTags ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy Tags
                    </button>
                    <button
                      type="button"
                      onClick={handleOptimizeTags}
                      disabled={optimizingTags}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F2937] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2A374A] disabled:opacity-60"
                    >
                      {optimizingTags ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                      Optimize with AI
                    </button>
                  </div>
                </div>

                <div className="mb-3 flex gap-2">
                  <input
                    type="text"
                    aria-label="Add hashtag"
                    value={tagDraft}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                    placeholder="Add tag (e.g. youtubeautomation)"
                    className="flex-1 rounded-lg border border-white/10 bg-[#18202C] px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-[#E5484D] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#222C3B]"
                  >
                    Add
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-300">
                  {activeReel.tags.map((tag) => (
                    <span key={tag} className="inline-flex items-center gap-1 font-mono">
                      #{tag}
                      <button
                        type="button"
                        aria-label={`Remove tag ${tag}`}
                        onClick={() =>
                          onUpdateReel({
                            ...activeReel,
                            tags: activeReel.tags.filter((t) => t !== tag),
                          })
                        }
                        className="text-slate-500 hover:text-red-400"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>

                {rationale && (
                  <p className="mt-3 text-xs leading-relaxed text-emerald-300/90">
                    {rationale}
                  </p>
                )}

                {tagScore.feedback.length > 0 && (
                  <ul className="mt-3 space-y-1 text-xs text-slate-400">
                    {tagScore.feedback.map((tip) => (
                      <li key={tip}>— {tip}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border-t border-white/10 pt-4">
                <label htmlFor="reel-desc" className="mb-1.5 block text-xs text-slate-400">
                  Upload Description
                </label>
                <textarea
                  id="reel-desc"
                  rows={3}
                  value={activeReel.description}
                  onChange={(e) => onUpdateReel({ ...activeReel, description: e.target.value })}
                  className="w-full rounded-lg border border-white/10 bg-[#18202C] px-3.5 py-2 text-xs leading-relaxed text-slate-100 focus:border-[#E5484D] focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
});
