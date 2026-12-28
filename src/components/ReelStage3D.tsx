import { forwardRef, useEffect, useImperativeHandle, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  buildAvatarRig,
  createBackdropPanelTexture,
  createBrightCycloramaTexture,
  createContactShadowTexture,
  createGoldenBokehBackdropTexture,
  createStudioFloorTexture,
  type AvatarRig,
} from '../three/buildAvatarRig';
import {
  loadExternalAvatarFromFile,
  type ExternalAvatarInfo,
  type ExternalAvatarRig,
} from '../three/loadExternalAvatar';
import { buildSetPropGroup, type SetPropRig } from '../three/buildSetProps';
import {
  buildStageEnvironment,
  isCustomEnvironmentStage,
  type StageEnvironmentRig,
} from '../three/buildStageEnvironments';
import {
  applyCharacterActionPose,
  inferActionFromDirection,
  isLocomotionAction,
} from '../three/characterActions';
import {
  computeHumanFacialExpression,
  createBlinkState,
  stepBlinkState,
  type FaceExpressionPreset,
} from '../three/facialExpressions';
import {
  EMPTY_FORMANTS,
  evaluatePhoneticVisemeFrame,
  extractFormantTrackFromAudioBuffer,
  sampleBakedFormantTracks,
  type AudioFormantFeatures,
  type BakedFormantTrack,
  type PhoneticCue,
} from '../three/phoneticViseme';
import { createBokehParticleTexture, createHaloGlowTexture } from '../three/realisticTextures';
import { COLOR_GRADE_PRESETS, DEFAULT_CINEMATIC_FX } from '../data/cinematicFx';
import { AVATAR_PRESETS, STAGE_PRESETS } from '../data/seedData';
import { getHighlightSecondaryColor, isLightHighlightColor } from '../data/subtitleStyles';
import {
  playLiveFootstepSfx,
  playLiveMoodCueSfx,
  playLiveTransitionSfx,
  scheduleFootstepSfx,
  scheduleMoodCueSfx,
  scheduleMovieAmbientScore,
  scheduleTransitionSfx,
} from '../utils/musicSynth';
import { computeKaraokeWordTimings } from '../utils/studioLogic';
import {
  clampVoicePitch,
  clampVoiceSpeed,
  createPitchShifterNode,
  type PitchShifterHandle,
} from '../utils/voiceTone';
import type {
  AvatarConfig,
  BrandConfig,
  CharacterAction,
  CinematicFxConfig,
  DeliveryMode,
  MovieScene,
  RenderQuality,
  SceneMood,
  TransitionStyle,
} from '../types/studio';

export interface ExportAudioClip {
  startSec: number;
  durationSec: number;
  audioBase64?: string;
  voicePitch?: number;
  voiceSpeed?: number;
}

export interface ExportSceneCue {
  startSec: number;
  durationSec: number;
  mood: SceneMood;
  transitionIn?: TransitionStyle;
  action?: CharacterAction;
}

export interface ExportAudioOptions {
  audioBase64?: string;
  audioMimeType?: string;
  voicePitch?: number;
  voiceSpeed?: number;
  sceneAudioClips?: ExportAudioClip[];
  sceneMoods?: ExportSceneCue[];
  bgMusicUrl?: string | null;
  bgMusicVolume?: number;
  voiceVolume?: number;
  autoDuck?: boolean;
  fadeInSec?: number;
  fadeOutSec?: number;
  includeAmbientScore?: boolean;
  includeAutoSfx?: boolean;
  /** Prefer lower bitrate suited for direct YouTube API upload payloads */
  uploadSafeBitrate?: boolean;
}

export interface ReelStage3DHandle {
  exportReelWebM: (
    durationSec: number,
    onProgress?: (pct: number) => void,
    onSeekTime?: (timeSec: number) => void,
    quality?: RenderQuality,
    audioOptions?: ExportAudioOptions
  ) => Promise<Blob>;
  captureSnapshotDataUrl: (quality?: RenderQuality, format?: 'png' | 'jpeg') => string | null;
}

interface ReelStage3DProps {
  avatar: AvatarConfig;
  brand: BrandConfig;
  isPlaying: boolean;
  currentTimeSec: number;
  activeCaption: string;
  activeCaptionStartSec?: number;
  activeCaptionEndSec?: number;
  captionTimeSec?: number;
  hookText: string;
  audioEnergy?: number;
  audioFormantRef?: MutableRefObject<AudioFormantFeatures>;
  expressionOverride?: FaceExpressionPreset;
  deliveryMode?: DeliveryMode;
  movieScene?: MovieScene | null;
  movieSceneIndex?: number;
  movieSceneTotal?: number;
  movieSceneProgress?: number;
  aspectMode?: 'vertical' | 'cinema';
  renderQuality?: RenderQuality;
  cinematicFx?: CinematicFxConfig;
  autoSfx?: boolean;
  externalAvatarFile?: File | null;
  externalAvatarFlip?: boolean;
  onExternalAvatarLoaded?: (info: ExternalAvatarInfo | null) => void;
  onExternalAvatarError?: (message: string) => void;
}

const CAMERA_PRESETS: Record<
  AvatarConfig['camera'],
  { pos: [number, number, number]; target: [number, number, number]; fov?: number }
> = {
  portrait: { pos: [0.05, 1.04, 1.98], target: [0, 0.96, 0], fov: 32 },
  waist: { pos: [0.06, 0.86, 3.05], target: [0, 0.78, 0], fov: 32 },
  dynamic: { pos: [-0.95, 0.94, 2.75], target: [0, 0.8, 0], fov: 32 },
  closeup: { pos: [0.04, 1.24, 1.18], target: [0, 1.21, 0], fov: 30 },
  wide: { pos: [0.08, 1.06, 4.35], target: [0, 0.82, 0], fov: 36 },
  pov: { pos: [0.0, 1.25, 0.92], target: [0.0, 1.22, 0], fov: 42 },
};

function isLightStageId(stageId: string): boolean {
  return stageId === 'cyclorama' || stageId === 'editorial' || stageId === 'zen_garden';
}

const _targetPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();

export const ReelStage3D = forwardRef<ReelStage3DHandle, ReelStage3DProps>(function ReelStage3D(
  {
    avatar,
    brand,
    isPlaying,
    currentTimeSec,
    activeCaption,
    activeCaptionStartSec = 0,
    activeCaptionEndSec = 0,
    captionTimeSec,
    hookText,
    audioEnergy = 0,
    audioFormantRef,
    expressionOverride = 'auto',
    deliveryMode = 'talk',
    movieScene = null,
    movieSceneIndex = 0,
    movieSceneTotal = 0,
    movieSceneProgress = 0,
    aspectMode = 'vertical',
    renderQuality = 'uhd_4k',
    cinematicFx = DEFAULT_CINEMATIC_FX,
    autoSfx = true,
    externalAvatarFile = null,
    externalAvatarFlip = false,
    onExternalAvatarLoaded,
    onExternalAvatarError,
  },
  ref
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const transitionOverlayRef = useRef<HTMLDivElement | null>(null);
  const visemeHudRef = useRef<HTMLDivElement | null>(null);
  const exportFormantsRef = useRef<AudioFormantFeatures>(EMPTY_FORMANTS);
  const cuesCacheRef = useRef<{ key: string; cues: PhoneticCue[] }>({ key: '', cues: [] });
  const lastHudLabelRef = useRef<string>('');
  const lastSceneIdxRef = useRef<number>(movieSceneIndex);
  const stateRef = useRef({
    avatar,
    brand,
    isPlaying,
    currentTimeSec,
    activeCaption,
    activeCaptionStartSec,
    activeCaptionEndSec,
    captionTimeSec,
    hookText,
    audioEnergy,
    audioFormantRef,
    expressionOverride,
    deliveryMode,
    movieScene,
    movieSceneIndex,
    movieSceneTotal,
    movieSceneProgress,
    aspectMode,
    renderQuality,
    cinematicFx,
    autoSfx,
    externalAvatarFlip,
    onExternalAvatarLoaded,
    onExternalAvatarError,
  });
  stateRef.current = {
    avatar,
    brand,
    isPlaying,
    currentTimeSec,
    activeCaption,
    activeCaptionStartSec,
    activeCaptionEndSec,
    captionTimeSec,
    hookText,
    audioEnergy,
    audioFormantRef,
    expressionOverride,
    deliveryMode,
    movieScene,
    movieSceneIndex,
    movieSceneTotal,
    movieSceneProgress,
    aspectMode,
    renderQuality,
    cinematicFx,
    autoSfx,
    externalAvatarFlip,
    onExternalAvatarLoaded,
    onExternalAvatarError,
  };

  const sceneRefs = useRef<{
    renderer: THREE.WebGLRenderer | null;
    scene: THREE.Scene | null;
    camera: THREE.PerspectiveCamera | null;
    controls: OrbitControls | null;
    rig: AvatarRig | null;
    secondaryRig: AvatarRig | null;
    propRig: SetPropRig | null;
    envRig: StageEnvironmentRig | null;
    externalRig: ExternalAvatarRig | null;
    maxAniso: number;
    hemiLight: THREE.HemisphereLight | null;
    keyLight: THREE.DirectionalLight | null;
    rimLight: THREE.DirectionalLight | null;
    hairLight: THREE.DirectionalLight | null;
    fillLight: THREE.DirectionalLight | null;
    keySoftbox: THREE.RectAreaLight | null;
    fillSoftbox: THREE.RectAreaLight | null;
    isSoftwareGl: boolean;
    floorMesh: THREE.Mesh | null;
    shadowPlane: THREE.Mesh | null;
    backdropMesh: THREE.Mesh | null;
    brightBackdropMesh: THREE.Mesh | null;
    haloMesh: THREE.Mesh | null;
    overheadRing: THREE.Mesh | null;
    pillarCols: THREE.Mesh[];
    pillarStrips: THREE.Mesh[];
    bokehPoints: THREE.Points | null;
    userDragging: boolean;
    transitioningCamera: boolean;
    lastAvatarKey: string;
    lastSecondaryKey: string;
    lastPropKey: string;
    lastStageKey: string;
    lastBrandKey: string;
    lastGradeKey: string;
    requestRenderFn: (() => void) | null;
    syncPropsFn: (() => void) | null;
    stepSceneAtFn: ((dt: number, simElapsed: number) => void) | null;
    resetAnimClockFn: (() => void) | null;
    exportClockActive: boolean;
  }>({
    renderer: null,
    scene: null,
    camera: null,
    controls: null,
    rig: null,
    secondaryRig: null,
    propRig: null,
    envRig: null,
    externalRig: null,
    maxAniso: 8,
    hemiLight: null,
    keyLight: null,
    rimLight: null,
    hairLight: null,
    fillLight: null,
    keySoftbox: null,
    fillSoftbox: null,
    isSoftwareGl: true,
    floorMesh: null,
    shadowPlane: null,
    backdropMesh: null,
    brightBackdropMesh: null,
    haloMesh: null,
    overheadRing: null,
    pillarCols: [],
    pillarStrips: [],
    bokehPoints: null,
    userDragging: false,
    transitioningCamera: false,
    lastAvatarKey: '',
    lastSecondaryKey: '',
    lastPropKey: '',
    lastStageKey: '',
    lastBrandKey: '',
    lastGradeKey: '',
    requestRenderFn: null,
    syncPropsFn: null,
    stepSceneAtFn: null,
    resetAnimClockFn: null,
    exportClockActive: false,
  });

  useImperativeHandle(ref, () => ({
    captureSnapshotDataUrl: (quality?: RenderQuality, format: 'png' | 'jpeg' = 'png') => {
      const { renderer, scene, camera, isSoftwareGl } = sceneRefs.current;
      const container = mountRef.current;
      if (!renderer || !scene || !camera) return null;

      const q = quality || stateRef.current.renderQuality || 'uhd_4k';
      const isCinema = stateRef.current.aspectMode === 'cinema';
      // For JPEG thumbnails cap at crisp 1280x720 / 720x1280 so YouTube thumbnail upload stays well under 2 MB
      const use4K = format === 'png' && q === 'uhd_4k' && !isSoftwareGl;
      const targetW =
        format === 'jpeg'
          ? isCinema
            ? 1280
            : 720
          : isCinema
            ? use4K
              ? 3840
              : 1920
            : use4K
              ? 2160
              : 1080;
      const targetH =
        format === 'jpeg'
          ? isCinema
            ? 720
            : 1280
          : isCinema
            ? use4K
              ? 2160
              : 1080
            : use4K
              ? 3840
              : 1920;

      const prevRatio = renderer.getPixelRatio();
      const prevSize = new THREE.Vector2();
      renderer.getSize(prevSize);
      const prevAspect = camera.aspect;

      try {
        renderer.setPixelRatio(1);
        renderer.setSize(targetW, targetH, false);
        camera.aspect = targetW / targetH;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
        return format === 'jpeg'
          ? renderer.domElement.toDataURL('image/jpeg', 0.88)
          : renderer.domElement.toDataURL('image/png');
      } catch {
        renderer.render(scene, camera);
        return format === 'jpeg'
          ? renderer.domElement.toDataURL('image/jpeg', 0.88)
          : renderer.domElement.toDataURL('image/png');
      } finally {
        const restoreW = container ? Math.max(240, container.clientWidth) : prevSize.x;
        const restoreH = container ? Math.max(180, container.clientHeight) : prevSize.y;
        renderer.setPixelRatio(prevRatio);
        renderer.setSize(restoreW, restoreH, true);
        camera.aspect = prevAspect;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      }
    },
    exportReelWebM: async (
      durationSec: number,
      onProgress?: (pct: number) => void,
      onSeekTime?: (timeSec: number) => void,
      quality?: RenderQuality,
      audioOptions?: ExportAudioOptions
    ) => {
      const { renderer, scene, camera, controls, isSoftwareGl } = sceneRefs.current;
      const container = mountRef.current;
      if (!renderer || !scene || !camera) {
        throw new Error('3D stage is not ready yet.');
      }

      const q = quality || stateRef.current.renderQuality || 'uhd_4k';
      const isCinema = stateRef.current.aspectMode === 'cinema';
      const use4K = q === 'uhd_4k' && !isSoftwareGl;
      const w = isCinema ? (use4K ? 3840 : 1920) : use4K ? 2160 : 1080;
      const h = isCinema ? (use4K ? 2160 : 1080) : use4K ? 3840 : 1920;
      // Scale factor relative to original 960x540 / 540x960 overlay metrics
      const uiScale = isCinema ? w / 960 : w / 540;

      const compCanvas = document.createElement('canvas');
      compCanvas.width = w;
      compCanvas.height = h;
      const ctx = compCanvas.getContext('2d')!;

      const clampedDur = Math.max(2, Math.min(180, durationSec));
      const stream = compCanvas.captureStream(30);

      // Optional Web Audio muxing: bake real AI voiceovers, soundtrack URL, or gentle cinematic ambient score
      let audioCtx: AudioContext | null = null;
      let hasAudioTrack = false;
      let bakedExportTracks: BakedFormantTrack[] = [];
      const activeAudioSources: AudioScheduledSourceNode[] = [];
      const activePitchShifters: PitchShifterHandle[] = [];
      const wantsAudio = Boolean(
        audioOptions &&
          (audioOptions.audioBase64 ||
            audioOptions.bgMusicUrl ||
            audioOptions.includeAmbientScore ||
            audioOptions.includeAutoSfx ||
            audioOptions.sceneAudioClips?.some((c) => Boolean(c.audioBase64)))
      );

      if (wantsAudio && audioOptions) {
        try {
          const AudioCtor =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          audioCtx = new AudioCtor();
          const dest = audioCtx.createMediaStreamDestination();
          const masterGain = audioCtx.createGain();
          masterGain.gain.value = 1.0;
          masterGain.connect(dest);

          const decodeBase64Audio = async (b64: string, mime = 'audio/wav'): Promise<AudioBuffer | null> => {
            try {
              const clean = b64.replace(/^data:[^;]+;base64,/, '');
              const bin = atob(clean);
              const bytes = new Uint8Array(bin.length);
              for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
              // Try native AudioContext decoding first
              try {
                return await audioCtx!.decodeAudioData(bytes.buffer.slice(0));
              } catch {
                // Fallback via data URI fetch
                const resp = await fetch(`data:${mime};base64,${clean}`);
                const ab = await resp.arrayBuffer();
                return await audioCtx!.decodeAudioData(ab);
              }
            } catch {
              return null;
            }
          };

          const baseStart = audioCtx.currentTime + 0.08;
          const targetVoiceGain = Math.max(0, Math.min(1.25, audioOptions.voiceVolume ?? 1.0));
          const voiceWindows: Array<{ start: number; end: number }> = [];
          let scheduledAnyVoice = false;
          const bakedTracks: BakedFormantTrack[] = [];

          if (audioOptions.sceneAudioClips && audioOptions.sceneAudioClips.length > 0) {
            for (const clip of audioOptions.sceneAudioClips) {
              if (!clip.audioBase64) continue;
              const buf = await decodeBase64Audio(clip.audioBase64, audioOptions.audioMimeType || 'audio/wav');
              if (!buf) continue;
              const clipPitch = clampVoicePitch(clip.voicePitch ?? audioOptions.voicePitch);
              const clipSpeed = clampVoiceSpeed(clip.voiceSpeed ?? audioOptions.voiceSpeed);
              const src = audioCtx.createBufferSource();
              src.buffer = buf;
              src.playbackRate.value = clipSpeed;
              const shifter = createPitchShifterNode(audioCtx, clipPitch);
              activePitchShifters.push(shifter);
              const g = audioCtx.createGain();
              g.gain.value = targetVoiceGain;
              src.connect(shifter.input);
              shifter.output.connect(g);
              g.connect(masterGain);
              const startOffset = Math.max(0, clip.startSec);
              const maxDur = Math.min(buf.duration / clipSpeed, Math.max(0.5, clip.durationSec));
              src.start(baseStart + startOffset, 0, Math.min(buf.duration, maxDur * clipSpeed));
              voiceWindows.push({ start: startOffset, end: startOffset + maxDur });
              bakedTracks.push(extractFormantTrackFromAudioBuffer(buf, startOffset, maxDur));
              activeAudioSources.push(src);
              scheduledAnyVoice = true;
            }
          } else if (audioOptions.audioBase64) {
            const buf = await decodeBase64Audio(
              audioOptions.audioBase64,
              audioOptions.audioMimeType || 'audio/wav'
            );
            if (buf) {
              const clipPitch = clampVoicePitch(audioOptions.voicePitch);
              const clipSpeed = clampVoiceSpeed(audioOptions.voiceSpeed);
              const src = audioCtx.createBufferSource();
              src.buffer = buf;
              src.playbackRate.value = clipSpeed;
              const shifter = createPitchShifterNode(audioCtx, clipPitch);
              activePitchShifters.push(shifter);
              const g = audioCtx.createGain();
              g.gain.value = targetVoiceGain;
              src.connect(shifter.input);
              shifter.output.connect(g);
              g.connect(masterGain);
              const maxDur = Math.min(buf.duration / clipSpeed, clampedDur);
              src.start(baseStart, 0, Math.min(buf.duration, maxDur * clipSpeed));
              voiceWindows.push({ start: 0, end: maxDur });
              bakedTracks.push(extractFormantTrackFromAudioBuffer(buf, 0, maxDur));
              activeAudioSources.push(src);
              scheduledAnyVoice = true;
            }
          }
          // Attach baked formant tracks on a closure-local reference for deterministic export lip-sync
          bakedExportTracks = bakedTracks;

          // Optional attached or timeline-selected instrumental background track with fades & auto-ducking
          if (audioOptions.bgMusicUrl) {
            try {
              const bgRes = await fetch(audioOptions.bgMusicUrl);
              const bgAb = await bgRes.arrayBuffer();
              const bgBuf = await audioCtx.decodeAudioData(bgAb);
              const bgSrc = audioCtx.createBufferSource();
              bgSrc.buffer = bgBuf;
              bgSrc.loop = true;
              const bgGain = audioCtx.createGain();
              const baseMusicVol = Math.max(
                0,
                Math.min(1, audioOptions.bgMusicVolume ?? (scheduledAnyVoice ? 0.16 : 0.42))
              );
              const shouldDuck = (audioOptions.autoDuck ?? true) && scheduledAnyVoice;
              const fadeIn = Math.max(0, Math.min(clampedDur * 0.4, audioOptions.fadeInSec ?? 1.0));
              const fadeOut = Math.max(0, Math.min(clampedDur * 0.4, audioOptions.fadeOutSec ?? 1.8));
              const fullLevel = Math.max(0.0001, baseMusicVol);
              const duckedLevel = Math.max(0.0001, baseMusicVol * 0.38);

              // Sample fade envelope cleanly
              bgGain.gain.setValueAtTime(fadeIn > 0 ? 0.0001 : fullLevel, baseStart);
              if (fadeIn > 0) {
                bgGain.gain.linearRampToValueAtTime(fullLevel, baseStart + fadeIn);
              }
              if (shouldDuck && voiceWindows.length > 0) {
                const sorted = [...voiceWindows].sort((a, b) => a.start - b.start);
                for (const w of sorted) {
                  const s = Math.max(0, Math.min(clampedDur - 0.1, w.start));
                  const e = Math.max(s + 0.1, Math.min(clampedDur, w.end));
                  const atk = Math.max(baseStart, baseStart + s - 0.18);
                  const rel = Math.min(baseStart + clampedDur, baseStart + e + 0.25);
                  bgGain.gain.setValueAtTime(fullLevel, atk);
                  bgGain.gain.linearRampToValueAtTime(duckedLevel, baseStart + s + 0.08);
                  bgGain.gain.setValueAtTime(duckedLevel, Math.max(baseStart + s + 0.1, baseStart + e - 0.05));
                  bgGain.gain.linearRampToValueAtTime(fullLevel, rel);
                }
              }
              if (fadeOut > 0) {
                const fadeOutStart = Math.max(baseStart + 0.1, baseStart + clampedDur - fadeOut);
                bgGain.gain.setValueAtTime(shouldDuck ? duckedLevel : fullLevel, fadeOutStart);
                bgGain.gain.linearRampToValueAtTime(0.0001, baseStart + clampedDur);
              }

              bgSrc.connect(bgGain);
              bgGain.connect(masterGain);
              bgSrc.start(baseStart, 0, clampedDur);
              activeAudioSources.push(bgSrc);
            } catch {
              // Skip unreadable soundtrack silently
            }
          } else if (audioOptions.includeAmbientScore) {
            const moodSegs = audioOptions.sceneMoods || [];
            const ambientNodes = scheduleMovieAmbientScore(
              audioCtx,
              masterGain,
              baseStart,
              clampedDur,
              moodSegs.map((m) => ({
                startSec: m.startSec,
                durationSec: m.durationSec,
                mood: m.mood,
              })),
              scheduledAnyVoice ? 0.08 : 0.14,
              voiceWindows,
              audioOptions.autoDuck ?? true
            );
            activeAudioSources.push(...ambientNodes);
          }

          // Bake synchronized cinematic transition SFX, mood cues & subtle footsteps
          if (audioOptions.includeAutoSfx && audioOptions.sceneMoods && audioOptions.sceneMoods.length > 0) {
            audioOptions.sceneMoods.forEach((sc, idx) => {
              const scStart = Math.max(0, Math.min(clampedDur - 0.1, sc.startSec));
              if (idx > 0) {
                scheduleTransitionSfx(
                  audioCtx!,
                  masterGain,
                  baseStart + scStart,
                  sc.transitionIn || 'seamless_glide',
                  0.13
                );
              }
              scheduleMoodCueSfx(audioCtx!, masterGain, baseStart + scStart + 0.05, sc.mood, 0.075);

              if (sc.action && isLocomotionAction(sc.action)) {
                const isJog = sc.action === 'jog';
                const stepInterval = isJog ? 0.33 : 0.58;
                const walkEnd = Math.min(clampedDur, scStart + Math.max(0.6, sc.durationSec * 0.88));
                for (let ft = scStart + 0.25; ft < walkEnd; ft += stepInterval) {
                  scheduleFootstepSfx(audioCtx!, masterGain, baseStart + ft, isJog, 0.042);
                }
              }
            });
          }

          if (audioCtx.state === 'suspended') {
            await audioCtx.resume().catch(() => {});
          }
          const audioTracks = dest.stream.getAudioTracks();
          if (
            audioTracks.length > 0 &&
            (scheduledAnyVoice ||
              audioOptions.bgMusicUrl ||
              audioOptions.includeAmbientScore ||
              audioOptions.includeAutoSfx)
          ) {
            for (const tr of audioTracks) stream.addTrack(tr);
            hasAudioTrack = true;
          }
        } catch {
          // Graceful fallback to video-only WebM if Web Audio fails
          hasAudioTrack = false;
        }
      }

      const preferredMime = hasAudioTrack
        ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((m) =>
            MediaRecorder.isTypeSupported(m)
          ) || 'video/webm'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : 'video/webm';

      const bitrate = audioOptions?.uploadSafeBitrate
        ? use4K
          ? 10_000_000
          : 4_200_000
        : use4K
          ? 24_000_000
          : 12_000_000;
      const recorder = new MediaRecorder(stream, {
        mimeType: preferredMime,
        videoBitsPerSecond: bitrate,
        ...(hasAudioTrack ? { audioBitsPerSecond: 128_000 } : {}),
      });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      const done = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error('Video export recording failed.'));
        recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
      });

      const prevRatio = renderer.getPixelRatio();
      const prevSize = new THREE.Vector2();
      renderer.getSize(prevSize);
      const prevAspect = camera.aspect;

      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();

      // Support long-form 1+ minute continuous movies cleanly without truncation
      const targetFps = hasAudioTrack
        ? clampedDur > 90
          ? 7
          : clampedDur > 55
            ? 9
            : 12
        : clampedDur <= 12
          ? 16
          : 9;
      const totalFrames = hasAudioTrack
        ? Math.min(960, Math.max(24, Math.round(clampedDur * targetFps)))
        : Math.min(360, Math.max(40, Math.round(clampedDur * targetFps)));
      const frameDelayMs = Math.max(24, Math.round(clampedDur <= 12 ? 42 : clampedDur > 55 ? 24 : 32));
      let lastExportSceneIdx = -1;
      let activeExportTransition: string = 'seamless_glide';
      let transStep = 0;
      const transTotal = Math.max(6, Math.round(targetFps * 0.68));
      let transitionAlpha = 0;
      let transitionColor = '#000000';
      const prevFrameCanvas = document.createElement('canvas');
      prevFrameCanvas.width = w;
      prevFrameCanvas.height = h;
      const prevFrameCtx = prevFrameCanvas.getContext('2d');
      let hasPrevFrame = false;
      const wallStartMs = performance.now();
      let prevExportTime = 0;
      sceneRefs.current.resetAnimClockFn?.();
      sceneRefs.current.exportClockActive = true;
      recorder.start();

      try {
        for (let i = 0; i < totalFrames; i++) {
          const exportTime = (i / Math.max(1, totalFrames - 1)) * clampedDur;
          const exportDt = i === 0 ? 1 / Math.max(1, targetFps) : Math.max(0.016, Math.min(0.12, exportTime - prevExportTime));
          prevExportTime = exportTime;
          if (onSeekTime) {
            onSeekTime(exportTime);
            await new Promise((r) => setTimeout(r, hasAudioTrack ? 12 : 18));
          }

          // Guarantee updated avatar rig, set, backdrop, baked audio formants & deterministic frame at exportTime
          exportFormantsRef.current =
            bakedExportTracks.length > 0
              ? sampleBakedFormantTracks(bakedExportTracks, exportTime)
              : EMPTY_FORMANTS;
          sceneRefs.current.syncPropsFn?.();
          sceneRefs.current.stepSceneAtFn?.(exportDt, exportTime);

          const s = stateRef.current;
          const grade = COLOR_GRADE_PRESETS.find((g) => g.id === s.cinematicFx.colorGrade) || COLOR_GRADE_PRESETS[0];

          // Snap/glide camera cleanly to active movie scene shot + actor tracking + dolly progress
          if (s.movieScene && controls) {
            const preset = CAMERA_PRESETS[s.avatar.camera] || CAMERA_PRESETS.waist;
            const p = Math.max(0, Math.min(1, s.movieSceneProgress || 0));
            const eased = p * p * (3 - 2 * p);
            const cinemaDistMult =
              (s.aspectMode === 'cinema' ? 1.24 : 1.0) *
              (s.movieScene.shotType === 'two_shot' ? 1.38 : s.movieScene.shotType === 'over_shoulder' ? 1.12 : 1.0);
            let dx = 0;
            let dy = 0;
            let dz = 0;
            if (s.movieScene.cameraMove === 'push_in') dz = -0.34 * eased;
            else if (s.movieScene.cameraMove === 'pull_out') dz = -0.32 * (1 - eased);
            else if (s.movieScene.cameraMove === 'pan_left') dx = 0.24 - 0.48 * eased;
            else if (s.movieScene.cameraMove === 'pan_right') dx = -0.24 + 0.48 * eased;
            if (s.movieScene.mood === 'dramatic') dy = -0.04 * eased;

            const actorX = sceneRefs.current.rig?.root.position.x || 0;
            const followX = actorX * 0.42;

            const targetFov = preset.fov ?? 32;
            if (Math.abs(camera.fov - targetFov) > 0.05) {
              camera.fov = targetFov;
              camera.updateProjectionMatrix();
            }

            camera.position.set(
              preset.pos[0] + dx + followX,
              preset.pos[1] + dy,
              Math.max(0.84, preset.pos[2] * cinemaDistMult + dz)
            );
            controls.target.set(preset.target[0] + followX * 0.78, preset.target[1], preset.target[2]);
            controls.update();

            if (lastExportSceneIdx !== -1 && s.movieSceneIndex !== lastExportSceneIdx) {
              const txStyle = s.movieScene.transitionIn || s.cinematicFx.transition || 'seamless_glide';
              activeExportTransition = txStyle;
              if (txStyle === 'dip_black' || txStyle === 'flash') {
                transitionColor = txStyle === 'flash' ? '#FFF8EE' : '#000000';
                transitionAlpha = txStyle === 'flash' ? 0.78 : 0.96;
                transStep = 0;
              } else if (txStyle !== 'cut' && hasPrevFrame) {
                transStep = transTotal;
                transitionAlpha = 0;
              } else {
                transStep = 0;
                transitionAlpha = 0;
              }
            }
            lastExportSceneIdx = s.movieSceneIndex;
          }

          renderer.render(scene, camera);

          if (transStep > 0 && hasPrevFrame) {
            const tRaw = 1 - transStep / transTotal; // 0 -> 1
            const t = tRaw * tRaw * (3 - 2 * tRaw);
            ctx.save();
            ctx.filter = grade.cssFilter;
            if (activeExportTransition === 'whip_pan') {
              const shift = Math.round(t * w);
              ctx.drawImage(prevFrameCanvas, -shift, 0, w, h);
              ctx.drawImage(renderer.domElement, w - shift, 0, w, h);
              const streakAlpha = Math.sin(t * Math.PI) * 0.28;
              ctx.fillStyle = `rgba(255,248,235,${streakAlpha.toFixed(3)})`;
              ctx.fillRect(0, 0, w, h);
            } else if (activeExportTransition === 'zoom_through') {
              const zPrev = 1 + t * 0.18;
              const zNext = 0.92 + t * 0.08;
              ctx.globalAlpha = 1 - t;
              ctx.drawImage(prevFrameCanvas, (w - w * zPrev) / 2, (h - h * zPrev) / 2, w * zPrev, h * zPrev);
              ctx.globalAlpha = t;
              ctx.drawImage(renderer.domElement, (w - w * zNext) / 2, (h - h * zNext) / 2, w * zNext, h * zNext);
            } else if (activeExportTransition === 'light_wipe') {
              ctx.drawImage(prevFrameCanvas, 0, 0, w, h);
              ctx.globalAlpha = t;
              ctx.drawImage(renderer.domElement, 0, 0, w, h);
              ctx.globalAlpha = 1;
              const beamX = -w * 0.2 + t * w * 1.4;
              const lg = ctx.createLinearGradient(beamX - w * 0.25, 0, beamX + w * 0.25, 0);
              lg.addColorStop(0, 'rgba(255,220,160,0)');
              lg.addColorStop(0.5, `rgba(255,236,195,${(Math.sin(t * Math.PI) * 0.58).toFixed(3)})`);
              lg.addColorStop(1, 'rgba(255,220,160,0)');
              ctx.fillStyle = lg;
              ctx.fillRect(0, 0, w, h);
            } else {
              // seamless_glide & crossfade: genuine frame-to-frame cross-dissolve (zero black break!)
              ctx.drawImage(prevFrameCanvas, 0, 0, w, h);
              ctx.globalAlpha = t;
              ctx.drawImage(renderer.domElement, 0, 0, w, h);
            }
            ctx.restore();
            transStep -= 1;
          } else {
            ctx.save();
            ctx.filter = grade.cssFilter;
            ctx.drawImage(renderer.domElement, 0, 0, w, h);
            ctx.restore();
          }

          // Cache clean rendered frame for seamless cross-scene blending at next scene boundary
          if (prevFrameCtx) {
            prevFrameCtx.drawImage(renderer.domElement, 0, 0, w, h);
            hasPrevFrame = true;
          }

          // Burn in subtle anamorphic lens flare streak
          if (s.cinematicFx.lensFlare) {
            const flareY = Math.round(h * 0.24);
            const flareH = Math.round(18 * uiScale);
            const flareG = ctx.createLinearGradient(0, flareY, w, flareY);
            flareG.addColorStop(0, 'rgba(0,0,0,0)');
            flareG.addColorStop(0.5, 'rgba(255,245,220,0.16)');
            flareG.addColorStop(0.75, 'rgba(56,189,248,0.12)');
            flareG.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = flareG;
            ctx.fillRect(0, flareY - flareH, w, flareH * 2);
          }

          // Burn in cinematic vignette
          if (s.cinematicFx.vignette) {
            const vg = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
            vg.addColorStop(0, 'rgba(0,0,0,0)');
            vg.addColorStop(1, 'rgba(0,0,0,0.52)');
            ctx.fillStyle = vg;
            ctx.fillRect(0, 0, w, h);
          }

          // Burn in scene cut transition fade/flash
          if (transitionAlpha > 0.02) {
            ctx.save();
            ctx.globalAlpha = transitionAlpha;
            ctx.fillStyle = transitionColor;
            ctx.fillRect(0, 0, w, h);
            ctx.restore();
            transitionAlpha = Math.max(0, transitionAlpha - 0.16);
          }

          // Burn in anamorphic 2.39:1 letterbox bars in cinema export
          if (s.cinematicFx.letterbox && isCinema) {
            const barH = Math.round(h * 0.085);
            ctx.fillStyle = '#000000';
            ctx.fillRect(0, 0, w, barH);
            ctx.fillRect(0, h - barH, w, barH);
          }

          // Burn in movie scene slate when in Movie Mode
          if (s.movieScene && s.movieSceneTotal > 0) {
            const label = `SC ${String(s.movieSceneIndex + 1).padStart(2, '0')}/${String(s.movieSceneTotal).padStart(2, '0')} · ${s.movieScene.title}`.slice(0, 32);
            const sx = 24 * uiScale;
            const sy = 24 * uiScale;
            ctx.fillStyle = 'rgba(10,13,18,0.8)';
            ctx.fillRect(sx, sy, 280 * uiScale, 34 * uiScale);
            ctx.fillStyle = s.brand.accentColor;
            ctx.fillRect(sx, sy, 4 * uiScale, 34 * uiScale);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `600 ${Math.round(13 * uiScale)}px "Noto Sans Devanagari", Outfit, sans-serif`;
            ctx.textAlign = 'left';
            ctx.fillText(label, 36 * uiScale, 46 * uiScale);
          }

          // Burn in channel branding watermark
          if (s.brand.watermarkPosition !== 'hidden') {
            ctx.fillStyle = 'rgba(10,13,18,0.72)';
            const wmX = s.brand.watermarkPosition === 'top-left' && !s.movieScene ? 24 * uiScale : w - 188 * uiScale;
            const wmY = s.brand.watermarkPosition === 'bottom-right' ? h - 84 * uiScale : 24 * uiScale;
            ctx.fillRect(wmX, wmY, 164 * uiScale, 34 * uiScale);
            ctx.fillStyle = s.brand.accentColor;
            ctx.fillRect(wmX, wmY, 4 * uiScale, 34 * uiScale);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `600 ${Math.round(14 * uiScale)}px "Noto Sans Devanagari", Outfit, sans-serif`;
            ctx.textAlign = 'left';
            ctx.fillText((s.brand.handle || '@zedcomai').slice(0, 18), wmX + 12 * uiScale, wmY + 22 * uiScale);
          }

          // Burn in lower-third channel name
          if (s.brand.showLowerThird) {
            const ltY = isCinema ? h - 72 * uiScale : h - 180 * uiScale;
            const ltW = isCinema ? 360 * uiScale : w - 56 * uiScale;
            ctx.fillStyle = 'rgba(10,13,18,0.78)';
            ctx.fillRect(28 * uiScale, ltY, ltW, 50 * uiScale);
            ctx.fillStyle = s.brand.accentColor;
            ctx.fillRect(28 * uiScale, ltY, ltW, 3 * uiScale);
            ctx.fillStyle = '#FFFFFF';
            ctx.font = `700 ${Math.round(18 * uiScale)}px "Noto Sans Devanagari", Outfit, sans-serif`;
            ctx.fillText(s.brand.channelName.slice(0, 28), 44 * uiScale, ltY + 32 * uiScale);
          }

          // Burn in active caption cue with animated customizable subtitle highlights
          if (s.brand.captionStyle !== 'off' && (s.activeCaption || s.hookText)) {
            const text = s.activeCaption || s.hookText;
            const isKaraoke = s.brand.captionStyle === 'karaoke';
            const highlightStyle = s.brand.subtitleHighlight || 'pill';
            const hlColor = s.brand.subtitleHighlightColor || s.brand.accentColor || '#E5484D';
            const hlSecondary = getHighlightSecondaryColor(hlColor);
            const darkOnChip = isLightHighlightColor(hlColor);
            const isBoxlessHighlight = highlightStyle === 'underline' || highlightStyle === 'glow_text';

            const sampleTime =
              s.isPlaying && typeof s.captionTimeSec === 'number'
                ? s.captionTimeSec
                : (i / Math.max(1, totalFrames)) * clampedDur;
            const kStart = s.isPlaying ? s.activeCaptionStartSec : 0;
            const kEnd =
              s.isPlaying && s.activeCaptionEndSec > s.activeCaptionStartSec
                ? s.activeCaptionEndSec
                : Math.max(1.2, clampedDur);
            const { words } = computeKaraokeWordTimings(text, kStart, kEnd, sampleTime);

            const fontSize = Math.round((isCinema ? 20 : isKaraoke ? 26 : 23) * uiScale);
            ctx.font = `700 ${fontSize}px "Noto Sans Devanagari", Outfit, sans-serif`;
            const maxLineW = isCinema ? w - 220 * uiScale : w - 88 * uiScale;
            const wordPadTotal = (isBoxlessHighlight ? 4 : isKaraoke ? 12 : 6) * uiScale;
            const gapW = ctx.measureText(' ').width + (isKaraoke ? 10 : 6) * uiScale;

            // Wrap words into centered lines
            const lines: Array<typeof words> = [];
            let currentLine: typeof words = [];
            let lineW = 0;
            for (const word of words) {
              const ww = ctx.measureText(word.text).width + wordPadTotal;
              if (currentLine.length > 0 && lineW + gapW + ww > maxLineW) {
                lines.push(currentLine);
                currentLine = [word];
                lineW = ww;
              } else {
                lineW = currentLine.length === 0 ? ww : lineW + gapW + ww;
                currentLine.push(word);
              }
            }
            if (currentLine.length > 0) lines.push(currentLine);

            const lineH = fontSize * 1.48;
            const capH = Math.max((isCinema ? 52 : 76) * uiScale, lines.length * lineH + 28 * uiScale);
            const capY = (isCinema ? h - 134 * uiScale : h - 290 * uiScale) - (capH - (isCinema ? 52 : 84) * uiScale) / 2;
            const capW = isCinema ? w - 200 * uiScale : w - 64 * uiScale;
            const capX = (w - capW) / 2;

            if (s.brand.captionStyle !== 'minimal') {
              ctx.fillStyle = isKaraoke ? 'rgba(10,13,18,0.82)' : 'rgba(10,13,18,0.86)';
              ctx.fillRect(capX, capY, capW, capH);
            }

            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            lines.forEach((line, li) => {
              const widths = line.map((wd) => ctx.measureText(wd.text).width);
              const totalW =
                widths.reduce((acc, v) => acc + v + wordPadTotal, 0) +
                Math.max(0, line.length - 1) * gapW;
              let cursorX = w / 2 - totalW / 2;
              const centerY = capY + 14 * uiScale + lineH * (li + 0.5);

              line.forEach((wd, wi) => {
                const ww = widths[wi];
                const padX = (isBoxlessHighlight ? 2 : isKaraoke ? 6 : 3) * uiScale;
                if (wd.state === 'active') {
                  ctx.save();
                  const boxX = cursorX - 2 * uiScale;
                  const boxY = centerY - fontSize * 0.66;
                  const boxW = ww + padX * 2 + 4 * uiScale;
                  const boxH = fontSize * 1.32;
                  const rad = 6 * uiScale;

                  if (highlightStyle === 'bounce') {
                    const p = Math.min(1, wd.progress * 2.2);
                    const scale = p < 0.5 ? 0.88 + p * 0.58 : 1.17 - (p - 0.5) * 0.2;
                    const cx = boxX + boxW / 2;
                    ctx.translate(cx, centerY - 2 * uiScale);
                    ctx.scale(scale, scale);
                    ctx.translate(-cx, -centerY);
                    ctx.shadowColor = 'rgba(0,0,0,0.45)';
                    ctx.shadowBlur = 12 * uiScale;
                    ctx.fillStyle = hlColor;
                    ctx.beginPath();
                    ctx.roundRect(boxX, boxY, boxW, boxH, 8 * uiScale);
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = darkOnChip ? '#0A0D12' : '#FFFFFF';
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  } else if (highlightStyle === 'neon') {
                    ctx.fillStyle = 'rgba(10,13,18,0.72)';
                    ctx.shadowColor = hlColor;
                    ctx.shadowBlur = 20 * uiScale;
                    ctx.beginPath();
                    ctx.roundRect(boxX, boxY, boxW, boxH, rad);
                    ctx.fill();
                    ctx.strokeStyle = hlColor;
                    ctx.lineWidth = Math.max(1.5, 2 * uiScale);
                    ctx.stroke();
                    ctx.shadowBlur = 14 * uiScale;
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  } else if (highlightStyle === 'gradient') {
                    const grad = ctx.createLinearGradient(boxX, boxY, boxX + boxW, boxY + boxH);
                    grad.addColorStop(0, hlColor);
                    grad.addColorStop(1, hlSecondary);
                    ctx.shadowColor = hlColor;
                    ctx.shadowBlur = 12 * uiScale;
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.roundRect(boxX, boxY, boxW, boxH, rad);
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = darkOnChip ? '#0A0D12' : '#FFFFFF';
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  } else if (highlightStyle === 'underline') {
                    const barW = Math.max(10 * uiScale, ww * Math.max(0.32, wd.progress));
                    const barY = centerY + fontSize * 0.52;
                    const barH = Math.max(3, 4 * uiScale);
                    const grad = ctx.createLinearGradient(cursorX + padX, barY, cursorX + padX + ww, barY);
                    grad.addColorStop(0, hlColor);
                    grad.addColorStop(1, hlSecondary);
                    ctx.fillStyle = grad;
                    ctx.shadowColor = hlColor;
                    ctx.shadowBlur = 10 * uiScale;
                    ctx.beginPath();
                    ctx.roundRect(cursorX + padX, barY, barW, barH, barH / 2);
                    ctx.fill();
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = '#FFFFFF';
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  } else if (highlightStyle === 'glow_text') {
                    ctx.shadowColor = hlColor;
                    ctx.shadowBlur = 18 * uiScale;
                    ctx.fillStyle = hlColor;
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  } else {
                    ctx.fillStyle = hlColor;
                    ctx.beginPath();
                    ctx.roundRect(boxX, boxY, boxW, boxH, rad);
                    ctx.fill();
                    ctx.fillStyle = darkOnChip ? '#0A0D12' : '#FFFFFF';
                    ctx.fillText(wd.text, cursorX + padX, centerY);
                  }
                  ctx.restore();
                } else {
                  ctx.fillStyle = wd.state === 'spoken' ? '#FFFFFF' : 'rgba(255,255,255,0.58)';
                  ctx.fillText(wd.text, cursorX + padX, centerY);
                }
                cursorX += ww + wordPadTotal + gapW;
              });
            });
            ctx.textBaseline = 'alphabetic';
          }

          onProgress?.(Math.round(((i + 1) / totalFrames) * 100));
          if (hasAudioTrack) {
            const targetElapsedMs = exportTime * 1000;
            const remainingMs = targetElapsedMs - (performance.now() - wallStartMs);
            if (remainingMs > 4) {
              await new Promise((r) => setTimeout(r, Math.min(remainingMs, 180)));
            } else {
              await new Promise((r) => setTimeout(r, 8));
            }
          } else {
            await new Promise((r) => setTimeout(r, frameDelayMs));
          }
        }

        if (hasAudioTrack) {
          const tailMs = clampedDur * 1000 - (performance.now() - wallStartMs);
          if (tailMs > 20) {
            await new Promise((r) => setTimeout(r, Math.min(tailMs, 4000)));
          }
        }

        recorder.stop();
        return await done;
      } finally {
        sceneRefs.current.exportClockActive = false;
        for (const src of activeAudioSources) {
          try {
            src.stop();
          } catch {
            // Already stopped
          }
        }
        for (const shifter of activePitchShifters) {
          shifter.dispose();
        }
        if (audioCtx) {
          audioCtx.close().catch(() => {});
        }
        const restoreW = container ? Math.max(240, container.clientWidth) : prevSize.x;
        const restoreH = container ? Math.max(180, container.clientHeight) : prevSize.y;
        renderer.setPixelRatio(prevRatio);
        renderer.setSize(restoreW, restoreH, true);
        camera.aspect = prevAspect;
        camera.updateProjectionMatrix();
        renderer.render(scene, camera);
      }
    },
  }));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = Math.max(240, container.clientWidth);
    const height = Math.max(180, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    // Keep live preview crisp and fluid (full 4K/1080p resolution is still rendered on export)
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)
    );
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    const handleContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    const initialStage = STAGE_PRESETS.find((s) => s.id === stateRef.current.avatar.stage) || STAGE_PRESETS[0];
    const initialIsLight = isLightStageId(initialStage.id);
    renderer.toneMappingExposure = initialIsLight ? 0.99 : 1.02;

    scene.background = new THREE.Color(initialStage.bgHex);
    scene.fog = new THREE.FogExp2(initialStage.bgHex, initialIsLight ? 0.032 : 0.082);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envMap = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envMap;
    scene.environmentIntensity = initialIsLight ? 0.56 : 0.44;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.08, 40);
    const initCam = CAMERA_PRESETS[stateRef.current.avatar.camera] || CAMERA_PRESETS.waist;
    camera.fov = initCam.fov ?? 32;
    camera.position.set(...initCam.pos);
    camera.updateProjectionMatrix();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initCam.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 0.72;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = Math.PI * 0.2;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.update();

    controls.addEventListener('start', () => {
      sceneRefs.current.userDragging = true;
      sceneRefs.current.transitioningCamera = false;
    });
    controls.addEventListener('end', () => {
      sceneRefs.current.userDragging = false;
    });

    // Studio lighting balanced for both bright Pixar cyclorama & dark broadcast stages
    const hemiLight = new THREE.HemisphereLight(
      initialIsLight ? '#F0F6FF' : '#C8DCFF',
      initialIsLight ? '#C9CED6' : '#3A261A',
      initialIsLight ? 0.92 : 0.48
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialStage.keyColor, initialIsLight ? 1.54 : 1.56);
    keyLight.position.set(1.6, 2.7, 3.4);
    keyLight.castShadow = !isSoftwareGl;
    // 2048px across the tight [-1.6, 1.6] frustum gives ~1.5mm shadow precision at 4x lower GPU cost
    const shadowSize = 2048;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -0.2;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 10;
    keyLight.shadow.bias = -0.00018;
    keyLight.shadow.normalBias = 0.01;
    keyLight.shadow.radius = 2.2;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(initialIsLight ? '#EBF3FF' : '#CBD9F4', initialIsLight ? 0.8 : 0.66);
    fillLight.position.set(-2.2, 1.9, 2.6);
    scene.add(fillLight);

    const bounceLight = new THREE.DirectionalLight('#FFE5D1', initialIsLight ? 0.36 : 0.28);
    bounceLight.position.set(0.1, 0.5, 2.4);
    scene.add(bounceLight);

    const rimLight = new THREE.DirectionalLight(initialStage.rimColor, initialIsLight ? 1.24 : 1.72);
    rimLight.position.set(-1.3, 2.35, -2.9);
    scene.add(rimLight);

    // Overhead crisp hair-crown & shoulder kicker light for sharp studio separation
    const hairLight = new THREE.DirectionalLight(initialIsLight ? '#FFF4DF' : initialStage.rimColor, initialIsLight ? 0.92 : 1.12);
    hairLight.position.set(0.95, 2.85, -2.4);
    scene.add(hairLight);

    // Cinema-grade RectAreaLight studio softboxes aimed at cartoon eyes & rounded face
    let keySoftbox: THREE.RectAreaLight | null = null;
    let fillSoftbox: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      keySoftbox = new THREE.RectAreaLight(initialStage.keyColor, initialIsLight ? 1.9 : 2.1, 1.4, 1.6);
      keySoftbox.position.set(1.25, 1.75, 2.0);
      keySoftbox.lookAt(0, 1.18, 0);
      scene.add(keySoftbox);

      fillSoftbox = new THREE.RectAreaLight('#DCEBFF', initialIsLight ? 1.25 : 1.15, 1.6, 1.3);
      fillSoftbox.position.set(-1.55, 1.55, 1.85);
      fillSoftbox.lookAt(0, 1.1, 0);
      scene.add(fillSoftbox);
    }

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Grounded studio floor
    const floorTex = createStudioFloorTexture(initialStage.floorHex, maxAniso);
    const floorGeo = new THREE.CircleGeometry(12, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: floorTex,
      roughness: initialIsLight ? 0.86 : 0.72,
      metalness: initialIsLight ? 0.04 : 0.14,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = 0;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Soft contact shadow disc directly under cartoon sneakers (grounded at y = 0.0)
    const shadowTex = createContactShadowTexture();
    const shadowPlaneGeo = new THREE.CircleGeometry(0.68, 48);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: initialIsLight ? 0.42 : 0.55,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.004;
    scene.add(shadowPlane);

    // Bright smooth studio cyclorama backdrop OR dreamy Golden Hour sunlit bokeh room
    const brightBackdropTex =
      initialStage.id === 'editorial'
        ? createGoldenBokehBackdropTexture(maxAniso)
        : createBrightCycloramaTexture('#B9CADE', '#E2EBF4', maxAniso);
    const brightBackdropGeo = new THREE.PlaneGeometry(14, 9);
    const brightBackdropMat = new THREE.MeshBasicMaterial({
      map: brightBackdropTex,
      depthWrite: true,
    });
    const brightBackdropMesh = new THREE.Mesh(brightBackdropGeo, brightBackdropMat);
    brightBackdropMesh.position.set(0, 2.2, -3.2);
    brightBackdropMesh.visible = initialIsLight;
    scene.add(brightBackdropMesh);

    // Branded acoustic backdrop panel behind the avatar (dark broadcast stages)
    const backdropTex = createBackdropPanelTexture(stateRef.current.brand, maxAniso);
    const backdropGeo = new THREE.PlaneGeometry(3.2, 3.2);
    const backdropMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      map: backdropTex,
      roughness: 0.85,
      metalness: 0.08,
    });
    const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
    backdropMesh.position.set(0, 1.55, -1.65);
    backdropMesh.visible = !initialIsLight;
    scene.add(backdropMesh);

    // Volumetric-style radial backlight halo glow behind presenter (dark broadcast stages)
    const haloTex = createHaloGlowTexture(stateRef.current.brand.accentColor || '#E5484D');
    const haloGeo = new THREE.PlaneGeometry(3.4, 3.4);
    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.position.set(0, 1.55, -1.52);
    haloMesh.visible = !initialIsLight;
    scene.add(haloMesh);

    // Architectural studio depth pillars with glowing LED accent strips (dark broadcast stages)
    const pillarCols: THREE.Mesh[] = [];
    const pillarStrips: THREE.Mesh[] = [];
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#141B26', roughness: 0.56, metalness: 0.42 });
    const stripGeo = new THREE.BoxGeometry(0.036, 3.4, 0.02);
    const pillarGeo = new THREE.BoxGeometry(0.16, 3.6, 0.16);
    const pillarCoords: Array<[number, number]> = [
      [-1.38, -1.18],
      [1.38, -1.18],
      [-2.15, -0.58],
      [2.15, -0.58],
    ];
    for (const [px, pz] of pillarCoords) {
      const col = new THREE.Mesh(pillarGeo, pillarMat);
      col.position.set(px, 1.8, pz);
      col.visible = !initialIsLight;
      pillarCols.push(col);
      scene.add(col);

      const stripMat = new THREE.MeshBasicMaterial({
        color: px < 0 ? initialStage.rimColor : stateRef.current.brand.accentColor,
        transparent: true,
        opacity: 0.65,
      });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(px * 0.96, 1.8, pz + 0.09);
      strip.visible = !initialIsLight;
      pillarStrips.push(strip);
      scene.add(strip);
    }

    // Subtle overhead studio truss softbox ring framing dark broadcast stages
    const overheadRingGeo = new THREE.TorusGeometry(1.55, 0.022, 10, 48);
    const overheadRingMat = new THREE.MeshBasicMaterial({
      color: '#E2E8F0',
      transparent: true,
      opacity: 0.35,
    });
    const overheadRing = new THREE.Mesh(overheadRingGeo, overheadRingMat);
    overheadRing.position.set(0, 2.75, -0.1);
    overheadRing.rotation.x = Math.PI / 2;
    overheadRing.visible = !initialIsLight;
    scene.add(overheadRing);

    // Floating cinematic bokeh light dust particles drifting through studio volume
    const particleCount = 64;
    const particlePositions = new Float32Array(particleCount * 3);
    const particleSeeds = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
      particlePositions[i * 3] = (Math.random() - 0.5) * 4.4;
      particlePositions[i * 3 + 1] = 0.2 + Math.random() * 2.2;
      particlePositions[i * 3 + 2] = -1.6 + Math.random() * 2.4;
      particleSeeds[i] = Math.random() * Math.PI * 2;
    }
    const bokehGeo = new THREE.BufferGeometry();
    bokehGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
    const bokehTex = createBokehParticleTexture();
    const bokehMat = new THREE.PointsMaterial({
      map: bokehTex,
      size: 0.075,
      transparent: true,
      opacity: initialIsLight ? 0.22 : 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const bokehPoints = new THREE.Points(bokehGeo, bokehMat);
    bokehPoints.userData = { seeds: particleSeeds, baseY: Float32Array.from(particlePositions.filter((_, idx) => idx % 3 === 1)) };
    bokehPoints.visible = stateRef.current.cinematicFx.particles;
    scene.add(bokehPoints);

    const initialEnvRig = buildStageEnvironment(initialStage.id, maxAniso);
    if (initialEnvRig) {
      scene.add(initialEnvRig.root);
      brightBackdropMesh.visible = false;
      backdropMesh.visible = false;
      haloMesh.visible = false;
      overheadRing.visible = false;
      pillarCols.forEach((col) => {
        col.visible = false;
      });
      pillarStrips.forEach((strip) => {
        strip.visible = false;
      });
    }

    // Build initial composite full-body 3D cartoon avatar rig
    const rig = buildAvatarRig(stateRef.current.avatar, maxAniso);
    scene.add(rig.root);

    sceneRefs.current = {
      renderer,
      scene,
      camera,
      controls,
      rig,
      secondaryRig: null,
      propRig: null,
      envRig: initialEnvRig,
      externalRig: null,
      maxAniso,
      hemiLight,
      keyLight,
      rimLight,
      hairLight,
      fillLight,
      keySoftbox,
      fillSoftbox,
      isSoftwareGl,
      floorMesh,
      shadowPlane,
      backdropMesh,
      brightBackdropMesh,
      haloMesh,
      overheadRing,
      pillarCols,
      pillarStrips,
      bokehPoints,
      userDragging: false,
      transitioningCamera: false,
      lastAvatarKey: JSON.stringify({
        id: stateRef.current.avatar.id,
        p: stateRef.current.avatar.primaryColor,
        a: stateRef.current.avatar.accentColor,
        s: stateRef.current.avatar.skinTone,
        h: stateRef.current.avatar.hairColor,
        e: stateRef.current.avatar.eyeColor,
        f: stateRef.current.avatar.facialHair,
        r: stateRef.current.avatar.realismMode || 'human',
      }),
      lastSecondaryKey: '',
      lastPropKey: '',
      lastStageKey: stateRef.current.avatar.stage,
      lastBrandKey: `${stateRef.current.brand.channelName}|${stateRef.current.brand.handle}|${stateRef.current.brand.accentColor}`,
      lastGradeKey: stateRef.current.cinematicFx.colorGrade,
      requestRenderFn: null,
      syncPropsFn: null,
      stepSceneAtFn: null,
      resetAnimClockFn: null,
      exportClockActive: false,
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let lastTimeMs = performance.now();
    let elapsed = 0;
    let primaryBlink = createBlinkState(0);
    let secondaryBlink = createBlinkState(1.35);
    let lastGaitSign = 0;

    sceneRefs.current.resetAnimClockFn = () => {
      primaryBlink = createBlinkState(0);
      secondaryBlink = createBlinkState(1.35);
      lastGaitSign = 0;
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 85);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    function syncDynamicProps() {
      const sr = sceneRefs.current;
      const st = stateRef.current;
      if (!sr.scene) return;

      const avatarKey = JSON.stringify({
        id: st.avatar.id,
        p: st.avatar.primaryColor,
        a: st.avatar.accentColor,
        s: st.avatar.skinTone,
        h: st.avatar.hairColor,
        e: st.avatar.eyeColor,
        f: st.avatar.facialHair,
        r: st.avatar.realismMode || 'human',
      });
      if (avatarKey !== sr.lastAvatarKey) {
        if (sr.rig) {
          sr.scene.remove(sr.rig.root);
          sr.rig.dispose();
        }
        sr.rig = buildAvatarRig(st.avatar, maxAniso);
        sr.rig.root.visible = !sr.externalRig;
        sr.scene.add(sr.rig.root);
        sr.lastAvatarKey = avatarKey;
      }
      if (sr.rig) {
        sr.rig.root.visible = !sr.externalRig;
        sr.rig.applyRealismParams?.(st.avatar);
      }

      // Phase 2: Two-character 3D dialogue staging (secondary listener rig)
      const shotType = st.movieScene?.shotType || 'solo';
      const wantsSecondary =
        !sr.externalRig &&
        shotType !== 'solo' &&
        Boolean(st.movieScene?.secondaryCharacterId) &&
        st.movieScene?.secondaryCharacterId !== st.avatar.id;
      const secondaryKey = wantsSecondary ? String(st.movieScene!.secondaryCharacterId) : '';
      if (secondaryKey !== sr.lastSecondaryKey) {
        if (sr.secondaryRig) {
          sr.scene.remove(sr.secondaryRig.root);
          sr.secondaryRig.dispose();
          sr.secondaryRig = null;
        }
        if (wantsSecondary && st.movieScene?.secondaryCharacterId) {
          const secPreset = AVATAR_PRESETS.find((p) => p.id === st.movieScene!.secondaryCharacterId);
          if (secPreset) {
            const secCfg: AvatarConfig = {
              ...secPreset.defaults,
              stage: st.avatar.stage,
              camera: st.avatar.camera,
              realismMode: st.avatar.realismMode || 'human',
            };
            sr.secondaryRig = buildAvatarRig(secCfg, maxAniso);
            sr.scene.add(sr.secondaryRig.root);
          }
        }
        sr.lastSecondaryKey = secondaryKey;
      }

      // Show/hide secondary rig cleanly without resetting animated walking root positions every frame
      if (sr.rig) {
        if (shotType !== 'solo' && sr.secondaryRig) {
          sr.secondaryRig.root.visible = true;
        } else {
          if (sr.secondaryRig) sr.secondaryRig.root.visible = false;
          if (!st.movieScene) {
            sr.rig.root.position.set(0, 0, 0);
            sr.rig.root.rotation.y = 0;
          }
        }
      }

      // Phase 2: Procedural 3D set props per scene
      const propPreset = st.movieScene?.propPreset || 'none';
      const propKey = `${propPreset}|${st.brand.accentColor || '#E5484D'}`;
      if (propKey !== sr.lastPropKey) {
        if (sr.propRig) {
          sr.scene.remove(sr.propRig.root);
          sr.propRig.dispose();
          sr.propRig = null;
        }
        if (propPreset !== 'none') {
          sr.propRig = buildSetPropGroup(propPreset, st.brand.accentColor || '#E5484D');
          if (sr.propRig) sr.scene.add(sr.propRig.root);
        }
        sr.lastPropKey = propKey;
      }

      if (st.avatar.stage !== sr.lastStageKey) {
        const preset = STAGE_PRESETS.find((p) => p.id === st.avatar.stage) || STAGE_PRESETS[0];
        const lightStage = isLightStageId(preset.id);
        const customEnv = isCustomEnvironmentStage(preset.id);

        if (sr.envRig) {
          sr.scene.remove(sr.envRig.root);
          sr.envRig.dispose();
          sr.envRig = null;
        }
        if (customEnv) {
          sr.envRig = buildStageEnvironment(preset.id, maxAniso);
          if (sr.envRig) sr.scene.add(sr.envRig.root);
        }

        sr.scene.background = new THREE.Color(preset.bgHex);
        sr.scene.fog = new THREE.FogExp2(preset.bgHex, lightStage ? 0.032 : customEnv ? 0.052 : 0.082);
        sr.scene.environmentIntensity = lightStage ? 0.56 : preset.id === 'cyber_neon' ? 0.52 : 0.44;
        if (sr.renderer) {
          sr.renderer.toneMappingExposure = lightStage ? 0.99 : preset.id === 'cyber_neon' ? 1.05 : 1.02;
        }
        if (sr.hemiLight) {
          sr.hemiLight.color.set(
            preset.id === 'cyber_neon'
              ? '#A5F3FC'
              : preset.id === 'zen_garden'
                ? '#F2F7EE'
                : lightStage
                  ? '#F0F6FF'
                  : '#C8DCFF'
          );
          sr.hemiLight.groundColor.set(
            preset.id === 'cyber_neon'
              ? '#3B0764'
              : preset.id === 'zen_garden'
                ? '#B4BFAD'
                : lightStage
                  ? '#C9CED6'
                  : '#3A261A'
          );
          sr.hemiLight.intensity = lightStage ? 0.92 : preset.id === 'cyber_neon' ? 0.62 : 0.48;
        }
        sr.keyLight?.color.set(preset.keyColor);
        if (sr.keyLight) sr.keyLight.intensity = lightStage ? 1.54 : 1.56;
        sr.rimLight?.color.set(preset.rimColor);
        if (sr.rimLight) sr.rimLight.intensity = preset.id === 'cyber_neon' ? 2.05 : lightStage ? 1.24 : 1.72;
        sr.hairLight?.color.set(lightStage ? '#FFF4DF' : preset.rimColor);
        if (sr.hairLight) sr.hairLight.intensity = lightStage ? 0.92 : 1.12;
        if (sr.fillLight) {
          sr.fillLight.color.set(preset.id === 'cyber_neon' ? '#67E8F9' : lightStage ? '#EBF3FF' : '#CBD9F4');
          sr.fillLight.intensity = lightStage ? 0.8 : preset.id === 'cyber_neon' ? 0.72 : 0.66;
        }
        sr.keySoftbox?.color.set(preset.keyColor);
        if (sr.keySoftbox) sr.keySoftbox.intensity = lightStage ? 1.9 : 2.1;
        if (sr.fillSoftbox) sr.fillSoftbox.intensity = lightStage ? 1.25 : 1.15;

        if (sr.floorMesh) {
          const mat = sr.floorMesh.material as THREE.MeshStandardMaterial;
          mat.map?.dispose();
          mat.map = createStudioFloorTexture(preset.floorHex, maxAniso);
          mat.roughness =
            preset.id === 'cyber_neon'
              ? 0.34
              : preset.id === 'obsidian_loft'
                ? 0.56
                : lightStage
                  ? 0.86
                  : 0.72;
          mat.metalness =
            preset.id === 'cyber_neon'
              ? 0.42
              : preset.id === 'obsidian_loft'
                ? 0.24
                : lightStage
                  ? 0.04
                  : 0.14;
          mat.needsUpdate = true;
        }
        if (sr.shadowPlane) {
          (sr.shadowPlane.material as THREE.MeshBasicMaterial).opacity = lightStage ? 0.42 : 0.55;
        }
        if (sr.brightBackdropMesh) {
          sr.brightBackdropMesh.visible = lightStage && !customEnv;
          if (lightStage && !customEnv) {
            const bm = sr.brightBackdropMesh.material as THREE.MeshBasicMaterial;
            bm.map?.dispose();
            bm.map =
              preset.id === 'editorial'
                ? createGoldenBokehBackdropTexture(maxAniso)
                : createBrightCycloramaTexture('#B9CADE', '#E2EBF4', maxAniso);
            bm.needsUpdate = true;
          }
        }
        const showBroadcast = !lightStage && !customEnv;
        if (sr.backdropMesh) sr.backdropMesh.visible = showBroadcast;
        if (sr.haloMesh) sr.haloMesh.visible = showBroadcast;
        if (sr.overheadRing) sr.overheadRing.visible = showBroadcast;
        sr.pillarCols.forEach((col) => {
          col.visible = showBroadcast;
        });
        sr.pillarStrips.forEach((strip) => {
          strip.visible = showBroadcast;
        });
        if (sr.bokehPoints) {
          const bm = sr.bokehPoints.material as THREE.PointsMaterial;
          bm.opacity = preset.id === 'zen_garden' ? 0.38 : lightStage ? 0.22 : preset.id === 'cyber_neon' ? 0.72 : 0.55;
          bm.color.set(
            preset.id === 'cyber_neon'
              ? '#67E8F9'
              : preset.id === 'zen_garden'
                ? '#FAD2E1'
                : preset.id === 'obsidian_loft'
                  ? '#FDE68A'
                  : '#FFE7B5'
          );
        }
        sr.lastStageKey = st.avatar.stage;
      }

      const brandKey = `${st.brand.channelName}|${st.brand.handle}|${st.brand.accentColor}`;
      if (brandKey !== sr.lastBrandKey && sr.backdropMesh) {
        const mat = sr.backdropMesh.material as THREE.MeshStandardMaterial;
        mat.map?.dispose();
        mat.map = createBackdropPanelTexture(st.brand, maxAniso);
        mat.needsUpdate = true;
        if (sr.haloMesh) {
          const hm = sr.haloMesh.material as THREE.MeshBasicMaterial;
          hm.map?.dispose();
          hm.map = createHaloGlowTexture(st.brand.accentColor || '#E5484D');
          hm.needsUpdate = true;
        }
        sr.pillarStrips.forEach((strip, idx) => {
          if (idx % 2 === 1) {
            (strip.material as THREE.MeshBasicMaterial).color.set(st.brand.accentColor || '#E5484D');
          }
        });
        sr.lastBrandKey = brandKey;
      }

      if (sr.bokehPoints) {
        sr.bokehPoints.visible = st.cinematicFx.particles;
      }

      const gradeKey = st.cinematicFx.colorGrade;
      if (gradeKey !== sr.lastGradeKey) {
        const grade = COLOR_GRADE_PRESETS.find((g) => g.id === gradeKey) || COLOR_GRADE_PRESETS[0];
        sr.keyLight?.color.set(grade.keyTint);
        sr.rimLight?.color.set(grade.rimTint);
        sr.keySoftbox?.color.set(grade.keyTint);
        sr.fillSoftbox?.color.set(grade.rimTint);
        sr.pillarStrips.forEach((strip, idx) => {
          if (idx % 2 === 0) {
            (strip.material as THREE.MeshBasicMaterial).color.set(grade.rimTint);
          }
        });
        sr.lastGradeKey = gradeKey;
      }
    }

    sceneRefs.current.syncPropsFn = syncDynamicProps;

    function stepSceneAt(dt: number, simElapsed: number) {
      const st = stateRef.current;
      const activeRig = sceneRefs.current.rig;
      const activeMovieScene = st.movieScene;

      // Smoothly transition camera preset OR apply live cinematic dolly/pan motion + actor follow in Movie Mode
      if (activeMovieScene && !sceneRefs.current.userDragging) {
        const preset = CAMERA_PRESETS[st.avatar.camera] || CAMERA_PRESETS.waist;
        const p = Math.max(0, Math.min(1, st.movieSceneProgress || 0));
        const eased = p * p * (3 - 2 * p);
        const activeAction =
          activeMovieScene.action ||
          inferActionFromDirection(
            `${activeMovieScene.stageDirection || ''} ${activeMovieScene.dialogue || ''}`,
            st.movieSceneIndex
          );
        const walkingPullback = isLocomotionAction(activeAction) ? 1.12 : 1.0;
        const cinemaDistMult =
          (st.aspectMode === 'cinema' ? 1.24 : 1.0) *
          (activeMovieScene.shotType === 'two_shot' ? 1.38 : activeMovieScene.shotType === 'over_shoulder' ? 1.12 : 1.0) *
          walkingPullback;
        let dx = 0;
        let dy = 0;
        let dz = 0;
        if (activeMovieScene.cameraMove === 'push_in') dz = -0.34 * eased;
        else if (activeMovieScene.cameraMove === 'pull_out') dz = -0.32 * (1 - eased);
        else if (activeMovieScene.cameraMove === 'pan_left') dx = 0.24 - 0.48 * eased;
        else if (activeMovieScene.cameraMove === 'pan_right') dx = -0.24 + 0.48 * eased;
        if (activeMovieScene.mood === 'dramatic') dy = -0.04 * eased;

        const actorX = activeRig ? activeRig.root.position.x : 0;
        const followX = actorX * 0.42;

        const isPov = st.avatar.camera === 'pov';
        const swayAmp = isPov ? 1.55 : 1.0;
        // Subtle organic Steadicam handheld breathing drift during cinematic playback
        const swayX = (st.isPlaying ? Math.sin(simElapsed * 0.85) * 0.018 : Math.sin(simElapsed * 0.4) * 0.008) * swayAmp;
        const swayY = (st.isPlaying ? Math.cos(simElapsed * 0.62) * 0.012 : Math.cos(simElapsed * 0.35) * 0.005) * swayAmp;

        const isSeamless =
          (activeMovieScene.transitionIn || st.cinematicFx.transition) === 'seamless_glide' ||
          (activeMovieScene.transitionIn || st.cinematicFx.transition) === 'crossfade';
        const camDamp = isSeamless ? 2.8 : 4.5;

        const targetFov = preset.fov ?? 32;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, camDamp, dt);
          camera.updateProjectionMatrix();
        }

        _targetPos.set(
          preset.pos[0] + dx + followX + swayX,
          preset.pos[1] + dy + swayY,
          Math.max(0.84, preset.pos[2] * cinemaDistMult + dz)
        );
        _targetLook.set(
          preset.target[0] + followX * 0.78 + swayX * 0.35,
          preset.target[1] + swayY * 0.25,
          preset.target[2]
        );
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, camDamp, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, camDamp, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, camDamp, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, camDamp, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, camDamp, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, camDamp, dt);
      } else if (sceneRefs.current.transitioningCamera && !sceneRefs.current.userDragging) {
        const preset = CAMERA_PRESETS[st.avatar.camera] || CAMERA_PRESETS.waist;
        const cinemaDistMult = st.aspectMode === 'cinema' ? 1.24 : 1.0;
        const targetFov = preset.fov ?? 32;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
          camera.updateProjectionMatrix();
        }
        _targetPos.set(preset.pos[0], preset.pos[1], preset.pos[2] * cinemaDistMult);
        _targetLook.set(...preset.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 6, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 6, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 6, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 6, dt);
        if (camera.position.distanceTo(_targetPos) < 0.015 && Math.abs(camera.fov - targetFov) < 0.1) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
          sceneRefs.current.transitioningCamera = false;
        }
      }

      const extRig = sceneRefs.current.externalRig;
      const secRig = sceneRefs.current.secondaryRig;
      const hasCoStar = Boolean(secRig && secRig.root.visible);

      if (extRig || activeRig) {
        const mood = activeMovieScene?.mood || 'confident';
        const moodMult =
          mood === 'excited' ? 1.28 : mood === 'dramatic' ? 1.18 : mood === 'thoughtful' ? 0.68 : mood === 'warm' ? 0.94 : 1.0;
        const g = st.avatar.gestureIntensity * moodMult;
        const speaking = st.isPlaying;
        const isSong = st.deliveryMode === 'song';
        const captionForExpr = activeMovieScene?.dialogue || st.activeCaption;
        const capStart = st.activeCaptionStartSec || 0;
        const capEnd = st.activeCaptionEndSec || 0;
        const lipClock =
          typeof st.captionTimeSec === 'number'
            ? st.captionTimeSec
            : st.currentTimeSec > 0
              ? st.currentTimeSec
              : simElapsed;

        const liveFormants = sceneRefs.current.exportClockActive
          ? exportFormantsRef.current
          : st.audioFormantRef?.current || EMPTY_FORMANTS;

        const visemeRig = evaluatePhoneticVisemeFrame({
          timeSec: lipClock,
          captionStartSec: capStart,
          captionEndSec: capEnd > capStart ? capEnd : capStart + 3.2,
          captionText: st.activeCaption || captionForExpr,
          isSpeaking: speaking,
          deliveryMode: st.deliveryMode,
          formants: liveFormants,
          audioEnergyFallback: st.audioEnergy,
          cuesCache: cuesCacheRef.current,
        });
        const viseme = {
          jawOpen: visemeRig.jawOpen,
          wide: visemeRig.lipWide,
          round: visemeRig.lipRound,
          closedPress: visemeRig.lipPress,
        };
        const lipOpen = visemeRig.jawOpen;

        const expr = computeHumanFacialExpression({
          elapsed: simElapsed,
          speaking,
          mood,
          captionText: captionForExpr,
          deliveryMode: st.deliveryMode,
          audioEnergy: liveFormants.active ? liveFormants.energy : st.audioEnergy,
          viseme,
          gestureIntensity: g,
          isSecondary: false,
          hasCoStar,
          language: st.avatar.language,
          expressionOverride: st.expressionOverride,
        });

        // Update crisp static DOM readout badge directly (zero React re-renders per frame)
        if (visemeHudRef.current) {
          const nextLabel = speaking
            ? `${visemeRig.activeViseme.toUpperCase()} · ${expr.activeExpression.toUpperCase()}`
            : expr.activeExpression !== 'neutral'
              ? expr.activeExpression.toUpperCase()
              : '';
          if (nextLabel !== lastHudLabelRef.current) {
            lastHudLabelRef.current = nextLabel;
            visemeHudRef.current.textContent = nextLabel;
            visemeHudRef.current.style.opacity = nextLabel ? '1' : '0';
          }
        }

        const primaryHeadYaw = activeRig ? activeRig.headPivot.rotation.y : 0;
        const blinkWeight = stepBlinkState(primaryBlink, dt, simElapsed, primaryHeadYaw, 1);

        if (extRig) {
          extRig.update({
            dt,
            elapsed: simElapsed,
            speaking,
            lipOpen,
            blinkWeight,
            gestureIntensity: g,
            isSong,
            expression: expr,
            visemeRig,
          });
        } else if (activeRig) {
          const moodTiltZ = mood === 'thoughtful' ? 0.045 : mood === 'warm' ? -0.025 : 0;
          const shotType = activeMovieScene?.shotType || 'solo';
          const baseX = shotType === 'two_shot' ? -0.42 : shotType === 'over_shoulder' ? 0.16 : 0;
          const baseZ = shotType === 'over_shoulder' ? -0.1 : 0;
          const baseYaw = shotType === 'two_shot' ? 0.28 : shotType === 'over_shoulder' ? -0.16 : 0;
          const action = activeMovieScene
            ? activeMovieScene.action ||
              inferActionFromDirection(
                `${activeMovieScene.stageDirection || ''} ${activeMovieScene.dialogue || ''}`,
                st.movieSceneIndex
              )
            : 'idle_talk';
          const walkDirection = activeMovieScene?.walkDirection || 'left_to_right';

          const poseResult = applyCharacterActionPose(activeRig, {
            dt,
            elapsed: simElapsed,
            sceneProgress: activeMovieScene ? st.movieSceneProgress || 0 : 0.5,
            action,
            walkDirection,
            baseX,
            baseZ,
            baseYaw,
            speaking,
            lipOpen,
            gestureIntensity: g,
            isSong,
            moodTiltZ,
            mood,
            headEmoteX: expr.headEmoteX,
            headEmoteY: expr.headEmoteY,
            headEmoteZ: expr.headEmoteZ,
            activeExpression: expr.activeExpression,
          });

          // Live subtle studio footstep foley synced to actual walking/jogging stride zero-crossings
          if (
            st.isPlaying &&
            st.autoSfx &&
            !sceneRefs.current.exportClockActive &&
            poseResult.walkingBlend > 0.38
          ) {
            const gaitSign = Math.sin(poseResult.gaitPhase) >= 0 ? 1 : -1;
            if (lastGaitSign !== 0 && gaitSign !== lastGaitSign) {
              playLiveFootstepSfx(action === 'jog', 0.04);
            }
            lastGaitSign = gaitSign;
          } else {
            lastGaitSign = 0;
          }

          // Lifelike gaze convergence & micro-saccades
          activeRig.eyePivots.forEach((ep) => {
            ep.rotation.y = THREE.MathUtils.damp(ep.rotation.y, expr.gazeX, 10, dt);
            ep.rotation.x = THREE.MathUtils.damp(ep.rotation.x, expr.gazeY, 10, dt);
          });

          // Articulated 15-viseme phonetic + emotional lip shapes (PP press, FF tuck, TH/DD/nn/RR tongue, SS/CH teeth, O/U purse)
          const mouthRestY = activeRig.mouthRestY ?? -0.095;
          const pressAmt = Math.max(expr.closedPress, speaking ? visemeRig.lipPress : 0);
          const tuckFF = speaking ? visemeRig.lipTuckFF : 0;
          const tongueLift = speaking ? visemeRig.tongueLift : 0;
          const teethShow = speaking ? visemeRig.teethShow : expr.smile > 0.5 ? 0.5 : 0;
          const openDrop = Math.max(0, expr.jawOpen * 0.022 - pressAmt * 0.011 - tuckFF * 0.004);
          const smileLift = (expr.smile - expr.frown * 0.95) * 0.0068;
          const lipWidthTarget = Math.max(
            0.7,
            Math.min(1.22, 1.0 + expr.lipWide * 0.16 + expr.smile * 0.1 - expr.lipRound * 0.25 - expr.frown * 0.06)
          );
          const smirkTilt = expr.smirk * 0.055 * (speaking ? 1 : 0.85);
          const puckerZ =
            Math.max(expr.lipRound * 0.0072, speaking ? visemeRig.puckerZ : 0) -
            pressAmt * 0.0022 -
            tuckFF * 0.0038;

          activeRig.mouthLower.position.y = THREE.MathUtils.damp(
            activeRig.mouthLower.position.y,
            -openDrop + smileLift * 0.42 + tuckFF * 0.0055 + pressAmt * 0.0045,
            24,
            dt
          );
          activeRig.mouthLower.position.z = THREE.MathUtils.damp(activeRig.mouthLower.position.z, puckerZ, 20, dt);
          activeRig.mouthLower.scale.x = THREE.MathUtils.damp(activeRig.mouthLower.scale.x, lipWidthTarget, 20, dt);
          activeRig.mouthLower.rotation.z = THREE.MathUtils.damp(activeRig.mouthLower.rotation.z, smirkTilt * 0.72, 14, dt);
          activeRig.mouthLower.position.x = mouthRestY * Math.sin(activeRig.mouthLower.rotation.z);

          activeRig.mouthUpper.position.y = THREE.MathUtils.damp(
            activeRig.mouthUpper.position.y,
            expr.jawOpen * 0.0052 + smileLift - pressAmt * 0.0042 + tuckFF * 0.002,
            24,
            dt
          );
          activeRig.mouthUpper.position.z = THREE.MathUtils.damp(
            activeRig.mouthUpper.position.z,
            Math.max(-0.001, puckerZ * 1.15 + tuckFF * 0.0025),
            20,
            dt
          );
          activeRig.mouthUpper.scale.x = THREE.MathUtils.damp(activeRig.mouthUpper.scale.x, lipWidthTarget, 20, dt);
          activeRig.mouthUpper.rotation.z = THREE.MathUtils.damp(activeRig.mouthUpper.rotation.z, smirkTilt, 14, dt);
          activeRig.mouthUpper.position.x = mouthRestY * Math.sin(activeRig.mouthUpper.rotation.z);

          activeRig.mouthCavity.visible = expr.jawOpen > 0.055 || (tuckFF > 0.2 && expr.jawOpen > 0.03);
          activeRig.mouthCavity.scale.y = THREE.MathUtils.damp(
            activeRig.mouthCavity.scale.y,
            0.04 + expr.jawOpen * 0.88,
            22,
            dt
          );
          activeRig.mouthCavity.scale.x = THREE.MathUtils.damp(
            activeRig.mouthCavity.scale.x,
            1.14 * lipWidthTarget,
            18,
            dt
          );
          activeRig.teethArc.visible = expr.jawOpen > 0.12 || teethShow > 0.24 || expr.smile > 0.54;
          if (activeRig.lowerTeethArc) {
            activeRig.lowerTeethArc.visible = expr.jawOpen > 0.2 || (teethShow > 0.52 && expr.jawOpen > 0.08);
            activeRig.lowerTeethArc.position.y = THREE.MathUtils.damp(
              activeRig.lowerTeethArc.position.y,
              mouthRestY - 0.015 - openDrop * 0.5 + teethShow * 0.0035,
              20,
              dt
            );
          }
          if (activeRig.tongueMesh) {
            activeRig.tongueMesh.visible = expr.jawOpen > 0.14 || tongueLift > 0.22;
            activeRig.tongueMesh.position.y = THREE.MathUtils.damp(
              activeRig.tongueMesh.position.y,
              mouthRestY - 0.015 - openDrop * 0.28 + tongueLift * 0.011 + Math.sin(simElapsed * 14) * 0.0015 * expr.jawOpen,
              22,
              dt
            );
          }

          // Glossy animated rolling teardrops during crying expression
          if (activeRig.tearDrops) {
            const showTears = expr.tearLevel > 0.12;
            activeRig.tearDrops.forEach((drop, idx) => {
              drop.visible = showTears;
              if (showTears) {
                const restY = typeof drop.userData.restY === 'number' ? drop.userData.restY : -0.025;
                const cycle = ((simElapsed * 0.55 + idx * 0.48) % 1);
                drop.position.y = restY - cycle * 0.072;
                const s = Math.sin(Math.min(1, cycle * 1.15) * Math.PI) * 0.9 + 0.18;
                drop.scale.set(0.68 * s, 1.4 * s, 0.68 * s);
              }
            });
          }

          // Upper eyelids combine blink + widen/squint expression; lower eyelids lift for Duchenne smile crinkle
          const upperOpenOffset = -expr.eyeWiden * 0.09 + expr.eyeSquint * 0.11;
          const lidAngle = -0.14 + upperOpenOffset * (1 - blinkWeight) + blinkWeight * 0.84;
          activeRig.eyelids.forEach((lid) => {
            lid.rotation.x = lidAngle;
          });
          if (activeRig.lowerEyelids) {
            const lowerLiftAngle = -expr.eyeSquint * 0.16 - expr.cheekLift * 0.06;
            activeRig.lowerEyelids.forEach((llid) => {
              llid.rotation.x = THREE.MathUtils.damp(llid.rotation.x, lowerLiftAngle, 12, dt);
            });
          }

          // Asymmetric expressive eyebrows pivoting cleanly around each brow's center
          activeRig.eyebrows.forEach((brow) => {
            const side = (brow.userData.side as number) || 1;
            const restY = typeof brow.userData.restY === 'number' ? brow.userData.restY : 0;
            const lift = side < 0 ? expr.browLeftLift : expr.browRightLift;
            const targetY = restY + lift * 0.012 - expr.browFurrow * 0.006;
            const tiltZ = side * (-expr.browFurrow * 0.18 + expr.browInnerLift * 0.16 + lift * 0.04);
            brow.position.y = THREE.MathUtils.damp(brow.position.y, targetY, 12, dt);
            brow.rotation.z = THREE.MathUtils.damp(brow.rotation.z, tiltZ, 12, dt);
          });

          // Subtle nostril breath/emotion flare
          if (activeRig.nostrilWings) {
            activeRig.nostrilWings.forEach((wing) => {
              const side = (wing.userData.side as number) || 1;
              const restX = (wing.userData.restX as number) || wing.position.x;
              wing.position.x = THREE.MathUtils.damp(
                wing.position.x,
                restX + side * expr.nostrilFlare * 0.0022,
                14,
                dt
              );
            });
          }

          // Authentic cheek-raise on smiles & joy
          if (activeRig.cheekNodes) {
            activeRig.cheekNodes.forEach((cheek) => {
              const restY = (cheek.userData.restY as number) || cheek.position.y;
              cheek.position.y = THREE.MathUtils.damp(cheek.position.y, restY + expr.cheekLift * 0.008, 10, dt);
            });
          }

          // Audio equalizer bars on front edge of studio desk
          activeRig.deskEqBars.forEach((bar, i) => {
            const phase = Math.sin(simElapsed * 9 + i * 0.9) * 0.5 + 0.5;
            const level = speaking ? 0.35 + (lipOpen * 1.9 + phase * 0.8) : 0.25 + phase * 0.18;
            bar.scale.y = THREE.MathUtils.damp(bar.scale.y, level, 14, dt);
          });

          // Optional floating data prop rotation (Rex persona)
          if (activeRig.floatingProp) {
            activeRig.floatingProp.position.y = 1.56 + Math.sin(simElapsed * 2.1) * 0.045;
            activeRig.floatingProp.rotation.y += dt * 0.9;
          }
        }

        // Animate secondary dialogue co-star with independent blinking, listening nods & warm mirroring
        if (secRig && secRig.root.visible) {
          const shotType = activeMovieScene?.shotType || 'two_shot';
          const secBaseX = shotType === 'over_shoulder' ? -0.46 : 0.42;
          const secBaseZ = shotType === 'over_shoulder' ? 0.56 : -0.04;
          const secBaseYaw = shotType === 'over_shoulder' ? 2.42 : -0.34;
          const secAction =
            activeMovieScene?.secondaryAction ||
            (activeMovieScene?.action === 'walk_across'
              ? 'walk_across'
              : activeMovieScene?.action === 'walk_in'
                ? 'walk_in'
                : 'idle_talk');

          const secExpr = computeHumanFacialExpression({
            elapsed: simElapsed,
            speaking: false,
            mood,
            captionText: captionForExpr,
            deliveryMode: 'talk',
            audioEnergy: st.audioEnergy * 0.4,
            viseme: { jawOpen: 0, wide: 0, round: 0, closedPress: 0 },
            gestureIntensity: 0.6,
            isSecondary: true,
            hasCoStar: true,
          });

          applyCharacterActionPose(secRig, {
            dt,
            elapsed: simElapsed,
            sceneProgress: activeMovieScene ? st.movieSceneProgress || 0 : 0.5,
            action: shotType === 'over_shoulder' ? 'idle_talk' : secAction,
            walkDirection: activeMovieScene?.walkDirection || 'left_to_right',
            baseX: secBaseX,
            baseZ: secBaseZ,
            baseYaw: secBaseYaw,
            speaking: false,
            lipOpen: 0,
            gestureIntensity: 0.5,
            isSong: false,
            moodTiltZ: 0.02,
            mood,
            headEmoteX: secExpr.headEmoteX,
            headEmoteY: secExpr.headEmoteY,
            headEmoteZ: secExpr.headEmoteZ,
            activeExpression: secExpr.activeExpression,
            isSecondary: true,
          });

          const secBlinkWeight = stepBlinkState(
            secondaryBlink,
            dt,
            simElapsed,
            secRig.headPivot.rotation.y,
            7
          );
          const secLid = -0.14 + secExpr.eyeSquint * 0.09 * (1 - secBlinkWeight) + secBlinkWeight * 0.82;
          secRig.eyelids.forEach((lid) => {
            lid.rotation.x = secLid;
          });
          if (secRig.lowerEyelids) {
            secRig.lowerEyelids.forEach((llid) => {
              llid.rotation.x = THREE.MathUtils.damp(llid.rotation.x, -secExpr.eyeSquint * 0.14, 10, dt);
            });
          }
          secRig.eyePivots.forEach((ep) => {
            ep.rotation.y = THREE.MathUtils.damp(ep.rotation.y, secExpr.gazeX, 8, dt);
            ep.rotation.x = THREE.MathUtils.damp(ep.rotation.x, secExpr.gazeY, 8, dt);
          });
          secRig.eyebrows.forEach((brow) => {
            const side = (brow.userData.side as number) || 1;
            const restY = typeof brow.userData.restY === 'number' ? brow.userData.restY : 0;
            const lift = side < 0 ? secExpr.browLeftLift : secExpr.browRightLift;
            brow.position.y = THREE.MathUtils.damp(brow.position.y, restY + lift * 0.009, 10, dt);
            brow.rotation.z = THREE.MathUtils.damp(brow.rotation.z, side * (-secExpr.browFurrow * 0.12), 10, dt);
          });
          const secMouthY = secRig.mouthRestY ?? -0.095;
          secRig.mouthUpper.position.y = THREE.MathUtils.damp(secRig.mouthUpper.position.y, secExpr.smile * 0.004, 10, dt);
          secRig.mouthUpper.position.x = secMouthY * Math.sin(secRig.mouthUpper.rotation.z);
          secRig.mouthCavity.visible = false;
          secRig.teethArc.visible = false;
          if (secRig.lowerTeethArc) secRig.lowerTeethArc.visible = false;
          if (secRig.tongueMesh) secRig.tongueMesh.visible = false;
        }

        // Update animated procedural set props & custom environment lights
        sceneRefs.current.propRig?.update(simElapsed, speaking);
        sceneRefs.current.envRig?.update(simElapsed);
      }

      // Drift bokeh dust motes smoothly across studio depth
      const bp = sceneRefs.current.bokehPoints;
      if (bp && bp.visible) {
        const attr = bp.geometry.getAttribute('position') as THREE.BufferAttribute;
        const seeds = bp.userData.seeds as Float32Array;
        for (let i = 0; i < attr.count; i++) {
          const y = attr.getY(i) + dt * 0.045;
          attr.setY(i, y > 3.25 ? 0.55 : y);
          attr.setX(i, attr.getX(i) + Math.sin(simElapsed * 0.6 + seeds[i]) * dt * 0.015);
        }
        attr.needsUpdate = true;
      }

      // Gently breathe backlight halo luminance
      if (sceneRefs.current.haloMesh) {
        const hm = sceneRefs.current.haloMesh.material as THREE.MeshBasicMaterial;
        hm.opacity = 0.44 + Math.sin(simElapsed * 1.4) * 0.05;
      }

      controls.update();
    }

    sceneRefs.current.stepSceneAtFn = stepSceneAt;

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.1, (nowMs - lastTimeMs) / 1000);
      lastTimeMs = nowMs;

      if (!sceneRefs.current.exportClockActive) {
        elapsed += dt;
        syncDynamicProps();
        stepSceneAt(dt, elapsed);
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    const ro = new ResizeObserver(() => {
      if (!container || disposed) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(180, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    if (isSoftwareGl) {
      // Draw first frame immediately then pace cleanly via afterDraw
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      if (sceneRefs.current.rig) {
        sceneRefs.current.rig.dispose();
      }
      if (sceneRefs.current.secondaryRig) {
        sceneRefs.current.secondaryRig.dispose();
        sceneRefs.current.secondaryRig = null;
      }
      if (sceneRefs.current.envRig) {
        sceneRefs.current.envRig.dispose();
        sceneRefs.current.envRig = null;
      }
      if (sceneRefs.current.propRig) {
        sceneRefs.current.propRig.dispose();
        sceneRefs.current.propRig = null;
      }
      if (sceneRefs.current.externalRig) {
        sceneRefs.current.externalRig.dispose();
        sceneRefs.current.externalRig = null;
      }
      floorTex.dispose();
      floorMat.dispose();
      floorGeo.dispose();
      shadowTex.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      if (sceneRefs.current.brightBackdropMesh) {
        (sceneRefs.current.brightBackdropMesh.material as THREE.MeshBasicMaterial).map?.dispose();
      }
      brightBackdropMat.dispose();
      brightBackdropGeo.dispose();
      backdropTex.dispose();
      backdropMat.dispose();
      backdropGeo.dispose();
      haloTex.dispose();
      haloMat.dispose();
      haloGeo.dispose();
      pillarGeo.dispose();
      pillarMat.dispose();
      stripGeo.dispose();
      pillarStrips.forEach((s) => (s.material as THREE.Material).dispose());
      overheadRingGeo.dispose();
      overheadRingMat.dispose();
      bokehGeo.dispose();
      bokehMat.dispose();
      bokehTex.dispose();
      envMap.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Trigger smooth damped camera transition when camera preset changes
  useEffect(() => {
    sceneRefs.current.transitioningCamera = true;
  }, [avatar.camera]);

  // Load/replace/clear client-side .glb / .gltf / .vrm custom 3D human character plugin
  useEffect(() => {
    let cancelled = false;
    const sr = sceneRefs.current;

    if (!externalAvatarFile) {
      if (sr.externalRig && sr.scene) {
        sr.scene.remove(sr.externalRig.root);
        sr.externalRig.dispose();
        sr.externalRig = null;
      }
      if (sr.rig) {
        sr.rig.root.visible = true;
      }
      stateRef.current.onExternalAvatarLoaded?.(null);
      return () => {
        cancelled = true;
      };
    }

    loadExternalAvatarFromFile(externalAvatarFile, sr.maxAniso || 8)
      .then((loaded) => {
        if (cancelled || !sceneRefs.current.scene) {
          loaded.dispose();
          return;
        }
        const cur = sceneRefs.current;
        if (cur.externalRig && cur.scene) {
          cur.scene.remove(cur.externalRig.root);
          cur.externalRig.dispose();
        }
        loaded.setFacingFlip(Boolean(stateRef.current.externalAvatarFlip));
        cur.externalRig = loaded;
        cur.scene?.add(loaded.root);
        if (cur.rig) {
          cur.rig.root.visible = false;
        }
        stateRef.current.onExternalAvatarLoaded?.(loaded.info);
      })
      .catch((err) => {
        if (cancelled) return;
        const cur = sceneRefs.current;
        if (cur.rig) {
          cur.rig.root.visible = !cur.externalRig;
        }
        const message =
          err instanceof Error
            ? err.message
            : 'Could not read that 3D model file. Please export a valid .glb, .gltf, or .vrm file.';
        stateRef.current.onExternalAvatarError?.(message);
      });

    return () => {
      cancelled = true;
    };
  }, [externalAvatarFile]);

  // Toggle 180-degree facing flip for VRM 0.x or backward-facing exports
  useEffect(() => {
    sceneRefs.current.externalRig?.setFacingFlip(Boolean(externalAvatarFlip));
  }, [externalAvatarFlip]);

  // Keep live viewport smooth and crisp while reserving full 4K UHD pixel density for exports
  useEffect(() => {
    const { renderer, keyLight, isSoftwareGl } = sceneRefs.current;
    if (!renderer) return;
    const targetRatio = isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio || 1, renderQuality === 'uhd_4k' ? 1.5 : 1.15);
    renderer.setPixelRatio(targetRatio);
    if (keyLight && !isSoftwareGl && keyLight.shadow.mapSize.x !== 2048) {
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
      keyLight.shadow.mapSize.set(2048, 2048);
    }
  }, [renderQuality]);

  // Trigger seamless interconnected scene transition effect + synced SFX on scene boundary cut
  useEffect(() => {
    if (movieSceneIndex !== lastSceneIdxRef.current) {
      lastSceneIdxRef.current = movieSceneIndex;
      const el = transitionOverlayRef.current;
      const style = movieScene?.transitionIn || cinematicFx.transition;
      if (isPlaying && autoSfx && movieScene && !sceneRefs.current.exportClockActive) {
        playLiveTransitionSfx(style, 0.11);
        playLiveMoodCueSfx(movieScene.mood, 0.075);
      }
      if (el && movieScene && style !== 'cut') {
        el.style.transition = 'none';
        el.style.transform = 'translateX(0) scale(1)';
        if (style === 'seamless_glide') {
          el.style.background =
            'radial-gradient(circle at 50% 50%, rgba(255,244,225,0.22) 0%, rgba(14,18,24,0.18) 100%)';
          el.style.opacity = '0.55';
        } else if (style === 'whip_pan') {
          el.style.background =
            'linear-gradient(90deg, rgba(10,13,18,0) 0%, rgba(255,242,218,0.42) 50%, rgba(10,13,18,0) 100%)';
          el.style.opacity = '0.88';
          el.style.transform = 'translateX(-45%) scale(1.15)';
        } else if (style === 'light_wipe') {
          el.style.background =
            'linear-gradient(105deg, rgba(255,205,130,0) 10%, rgba(255,232,186,0.72) 50%, rgba(255,205,130,0) 90%)';
          el.style.opacity = '0.9';
          el.style.transform = 'translateX(-60%)';
        } else if (style === 'zoom_through') {
          el.style.background =
            'radial-gradient(circle at 50% 45%, rgba(255,250,240,0.48) 0%, rgba(10,13,18,0.28) 65%, rgba(10,13,18,0.65) 100%)';
          el.style.opacity = '0.82';
          el.style.transform = 'scale(0.82)';
        } else if (style === 'flash') {
          el.style.background = '#FFF8EE';
          el.style.opacity = '0.76';
        } else if (style === 'crossfade') {
          el.style.background = 'rgba(18,22,30,0.42)';
          el.style.opacity = '0.68';
        } else {
          el.style.background = '#000000';
          el.style.opacity = '0.94';
        }
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            el.style.transition =
              style === 'whip_pan' || style === 'light_wipe'
                ? 'transform 420ms ease-out, opacity 520ms ease-out'
                : style === 'zoom_through'
                  ? 'transform 480ms ease-out, opacity 540ms ease-out'
                  : 'opacity 560ms ease-out';
            el.style.opacity = '0';
            if (style === 'whip_pan') el.style.transform = 'translateX(45%) scale(1.15)';
            else if (style === 'light_wipe') el.style.transform = 'translateX(60%)';
            else if (style === 'zoom_through') el.style.transform = 'scale(1.22)';
          });
        });
      }
    }
  }, [movieSceneIndex, movieScene, cinematicFx.transition, isPlaying, autoSfx]);

  const activeGrade =
    COLOR_GRADE_PRESETS.find((g) => g.id === cinematicFx.colorGrade) || COLOR_GRADE_PRESETS[0];
  const showLetterbox = cinematicFx.letterbox && aspectMode === 'cinema';

  return (
    <div
      className="relative w-full h-full overflow-hidden rounded-xl border border-white/10 bg-[#0E1218]"
      data-testid="reel-stage-3d"
    >
      {/* Dedicated isolated container for WebGL canvas with real-time film color grading */}
      <div
        ref={mountRef}
        className="w-full h-full transition-[filter] duration-300"
        style={{ filter: activeGrade.cssFilter }}
      />

      {/* Color grade atmospheric wash overlay */}
      {activeGrade.tintOverlay !== 'transparent' && (
        <div
          className="pointer-events-none absolute inset-0 mix-blend-screen opacity-80"
          style={{ background: activeGrade.tintOverlay }}
          aria-hidden="true"
        />
      )}

      {/* Subtle optical anamorphic lens flare streak */}
      {cinematicFx.lensFlare && (
        <div
          className="pointer-events-none absolute inset-x-0 top-[24%] h-12 opacity-45"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${brand.accentColor}22 25%, rgba(255,245,220,0.22) 50%, #38BDF824 75%, transparent 100%)`,
            filter: 'blur(8px)',
          }}
          aria-hidden="true"
        />
      )}

      {/* Subtle optical film vignette */}
      {cinematicFx.vignette && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 42%, rgba(0,0,0,0) 46%, rgba(0,0,0,0.58) 100%)',
          }}
          aria-hidden="true"
        />
      )}

      {/* Lightweight procedural film grain texture */}
      {cinematicFx.filmGrain && (
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06] mix-blend-overlay"
          style={{
            backgroundImage:
              "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 180 180' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E\")",
          }}
          aria-hidden="true"
        />
      )}

      {/* Static phonetic viseme & facial expression readout (zero React churn, no backdrop-filter) */}
      <div
        ref={visemeHudRef}
        aria-live="off"
        className="pointer-events-none absolute right-2.5 top-2.5 z-10 rounded border border-white/15 bg-[#0A0D12]/90 px-2 py-0.5 font-mono text-[10px] font-medium tracking-wider text-slate-200 transition-opacity duration-150"
        style={{ opacity: 0 }}
      />

      {/* Scene Cut Transition Overlay (Dip Black / Soft Fade / Cinema Flash) */}
      <div
        ref={transitionOverlayRef}
        className="pointer-events-none absolute inset-0 z-20"
        style={{ opacity: 0, backgroundColor: '#000000' }}
        aria-hidden="true"
      />

      {/* Anamorphic 2.39:1 Cinema Scope Letterbox Bars */}
      {showLetterbox && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-[7.5%] bg-black" aria-hidden="true" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[7.5%] bg-black" aria-hidden="true" />
        </>
      )}

      {/* Subtle top-bottom broadcast gradient scrim for caption legibility */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-0 ${
          isLightStageId(avatar.stage)
            ? 'bg-gradient-to-t from-slate-900/28 via-slate-900/8 to-transparent'
            : 'bg-gradient-to-t from-black/75 via-black/25 to-transparent'
        } ${aspectMode === 'cinema' ? 'h-24' : 'h-36'}`}
      />

      {/* Movie Scene Slate Indicator (top-left, visible when Movie Mode active) */}
      {movieScene && movieSceneTotal > 0 && (
        <div
          className={`pointer-events-none absolute left-3 z-10 flex items-center gap-2 rounded-md bg-[#0A0D12]/85 px-2.5 py-1 text-xs font-medium text-white border border-white/12 ${
            showLetterbox ? 'top-[9%]' : 'top-3'
          }`}
        >
          <span
            className="inline-block h-2.5 w-1 rounded-sm"
            style={{ backgroundColor: brand.accentColor }}
            aria-hidden="true"
          />
          <span className="font-mono text-[11px] text-slate-300">
            SC {String(movieSceneIndex + 1).padStart(2, '0')}/{String(movieSceneTotal).padStart(2, '0')}
          </span>
          <span className="max-w-[140px] truncate text-[11px] text-white">{movieScene.title}</span>
        </div>
      )}

      {/* Custom Brand Watermark Overlay (solid translucent rgba, no backdrop-blur) */}
      {brand.watermarkPosition !== 'hidden' && (
        <div
          className={`pointer-events-none absolute z-10 flex items-center gap-2 rounded-md bg-[#0A0D12]/80 px-2.5 py-1 text-xs font-medium text-white border border-white/10 ${
            brand.watermarkPosition === 'top-left' && !movieScene
              ? `${showLetterbox ? 'top-[9%]' : 'top-3'} left-3`
              : brand.watermarkPosition === 'top-right' || (brand.watermarkPosition === 'top-left' && movieScene)
                ? `${showLetterbox ? 'top-[9%]' : 'top-3'} right-3`
                : 'bottom-3 right-3'
          }`}
        >
          <span
            className="inline-block h-2.5 w-1 rounded-sm"
            style={{ backgroundColor: brand.accentColor }}
            aria-hidden="true"
          />
          <span className="font-mono tracking-tight">{brand.handle || '@zedcomai'}</span>
        </div>
      )}

      {/* Synchronized Karaoke Caption Overlay */}
      {brand.captionStyle !== 'off' && (activeCaption || hookText) && (() => {
        const displayText = activeCaption || hookText;
        const effectiveTime = typeof captionTimeSec === 'number' ? captionTimeSec : currentTimeSec;
        const karaoke = computeKaraokeWordTimings(
          displayText,
          activeCaptionStartSec,
          activeCaptionEndSec,
          effectiveTime
        );
        const isKaraoke = brand.captionStyle === 'karaoke';
        const isMinimal = brand.captionStyle === 'minimal';
        const isBold = brand.captionStyle === 'bold';
        const highlightStyle = brand.subtitleHighlight || 'pill';
        const hlColor = brand.subtitleHighlightColor || brand.accentColor || '#E5484D';
        const hlSecondary = getHighlightSecondaryColor(hlColor);
        const darkOnChip = isLightHighlightColor(hlColor);

        const activeAnimClass =
          highlightStyle === 'neon'
            ? 'subtitle-hl-neon px-1.5 py-0.5 text-white'
            : highlightStyle === 'bounce'
              ? 'subtitle-hl-bounce px-2 py-0.5'
              : highlightStyle === 'underline'
                ? 'subtitle-hl-underline relative px-0.5 pb-1 text-white'
                : highlightStyle === 'gradient'
                  ? 'subtitle-hl-gradient px-1.5 py-0.5'
                  : highlightStyle === 'glow_text'
                    ? 'subtitle-hl-glow-text px-0.5'
                    : 'karaoke-active-word px-1.5 py-0.5';

        return (
          <div
            className={`pointer-events-none absolute inset-x-3 z-10 flex justify-center ${
              aspectMode === 'cinema'
                ? brand.showLowerThird
                  ? showLetterbox
                    ? 'bottom-[18%]'
                    : 'bottom-11'
                  : showLetterbox
                    ? 'bottom-[10%]'
                    : 'bottom-3'
                : 'bottom-20'
            }`}
          >
            <div
              data-testid="karaoke-subtitle-overlay"
              data-highlight-style={highlightStyle}
              className={`max-w-[94%] flex flex-wrap items-center justify-center text-center leading-snug ${
                aspectMode === 'cinema'
                  ? 'gap-x-1 gap-y-0.5 rounded-md bg-[#0A0D12]/86 px-3 py-1.5 text-xs font-display font-bold border border-white/12'
                  : isKaraoke
                    ? 'gap-x-1.5 gap-y-1.5 rounded-xl bg-[#0A0D12]/82 px-3.5 py-2.5 text-[17px] font-display font-extrabold border border-white/15 shadow-lg'
                    : isBold
                      ? 'gap-x-1.5 gap-y-1 rounded-lg bg-[#0A0D12]/88 px-3.5 py-2 text-lg font-display font-bold border border-white/15'
                      : isMinimal
                        ? 'gap-x-1.5 gap-y-1 text-base font-bold'
                        : 'gap-x-1 gap-y-0.5 rounded-md bg-[#0A0D12]/85 px-3 py-1.5 text-sm font-display font-semibold border border-white/10'
              }`}
            >
              {karaoke.words.map((word, idx) => {
                const isActive = word.state === 'active';
                const isSpoken = word.state === 'spoken';
                const chipText = darkOnChip ? '#0A0D12' : '#FFFFFF';
                const activeStyle = isActive
                  ? highlightStyle === 'neon'
                    ? {
                        color: '#FFFFFF',
                        backgroundColor: 'rgba(10,13,18,0.72)',
                        border: `1px solid ${hlColor}`,
                        boxShadow: `0 0 12px ${hlColor}B3, inset 0 0 8px ${hlColor}44`,
                        textShadow: `0 0 8px ${hlColor}, 0 0 18px ${hlColor}AA`,
                      }
                    : highlightStyle === 'bounce'
                      ? {
                          color: chipText,
                          backgroundColor: hlColor,
                          boxShadow: `0 6px 18px ${hlColor}88`,
                          textShadow: darkOnChip ? 'none' : '0 1px 2px rgba(0,0,0,0.45)',
                        }
                      : highlightStyle === 'underline'
                        ? {
                            color: '#FFFFFF',
                            textShadow: '0 2px 6px rgba(0,0,0,0.9)',
                          }
                        : highlightStyle === 'gradient'
                          ? {
                              color: chipText,
                              backgroundImage: `linear-gradient(135deg, ${hlColor}, ${hlSecondary})`,
                              boxShadow: `0 3px 14px ${hlColor}66`,
                              textShadow: darkOnChip ? 'none' : '0 1px 2px rgba(0,0,0,0.4)',
                            }
                          : highlightStyle === 'glow_text'
                            ? {
                                color: hlColor,
                                textShadow: `0 0 10px ${hlColor}CC, 0 0 22px ${hlColor}88, 0 2px 4px rgba(0,0,0,0.92)`,
                              }
                            : {
                                color: chipText,
                                backgroundColor: isKaraoke ? hlColor : `${hlColor}D6`,
                                boxShadow: `0 2px 14px ${hlColor}77`,
                                textShadow: darkOnChip ? 'none' : '0 1px 2px rgba(0,0,0,0.45)',
                              }
                  : undefined;

                return (
                  <span
                    key={`${idx}-${word.text}`}
                    style={activeStyle}
                    className={`inline-block rounded-md transition-colors duration-100 ${
                      isActive
                        ? activeAnimClass
                        : isSpoken
                          ? 'px-0.5 text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)]'
                          : isMinimal
                            ? 'px-0.5 text-white/60 drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)]'
                            : 'px-0.5 text-white/55'
                    }`}
                  >
                    {word.text}
                    {isActive && highlightStyle === 'underline' && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 bottom-0 h-[3px] rounded-full transition-[width] duration-75"
                        style={{
                          width: `${Math.round(Math.max(0.32, word.progress) * 100)}%`,
                          backgroundImage: `linear-gradient(90deg, ${hlColor}, ${hlSecondary})`,
                          boxShadow: `0 0 8px ${hlColor}BB`,
                        }}
                      />
                    )}
                  </span>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Broadcast Lower-Third Banner (compact inline bar in 16:9 cinema mode) */}
      {brand.showLowerThird &&
        (aspectMode === 'cinema' ? (
          <div
            className={`pointer-events-none absolute left-3 z-10 flex max-w-[75%] items-center gap-2 rounded-md bg-[#0A0D12]/85 px-2.5 py-1 border border-white/10 ${
              showLetterbox ? 'bottom-[9%]' : 'bottom-2.5'
            }`}
          >
            <span
              className="h-3 w-0.5 shrink-0 rounded-full"
              style={{ backgroundColor: brand.accentColor }}
              aria-hidden="true"
            />
            <span className="truncate font-display text-[11px] font-semibold text-white">
              {brand.channelName}
            </span>
            <span className="hidden truncate text-[10px] text-slate-400 sm:inline">
              · {brand.tagline}
            </span>
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 rounded-lg bg-[#0A0D12]/88 px-3 py-2 border border-white/10">
            <div
              className="mb-1 h-0.5 w-10 rounded-full"
              style={{ backgroundColor: brand.accentColor }}
              aria-hidden="true"
            />
            <div className="truncate font-display text-xs font-semibold text-white">
              {brand.channelName}
            </div>
            <div className="truncate text-[11px] text-slate-300">
              {brand.tagline}
            </div>
          </div>
        ))}
    </div>
  );
});
