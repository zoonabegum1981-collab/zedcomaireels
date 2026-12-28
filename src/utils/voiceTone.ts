import type { AvatarConfig, AvatarId, VoiceToneSettings } from '../types/studio';

export const VOICE_PITCH_MIN = 0.6;
export const VOICE_PITCH_MAX = 1.5;
export const VOICE_SPEED_MIN = 0.6;
export const VOICE_SPEED_MAX = 1.6;

export const DEFAULT_VOICE_TONE: VoiceToneSettings = {
  pitch: 1.0,
  speed: 1.0,
};

export function clampVoicePitch(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1.0;
  return Math.max(VOICE_PITCH_MIN, Math.min(VOICE_PITCH_MAX, Math.round(value * 100) / 100));
}

export function clampVoiceSpeed(value: number | undefined | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 1.0;
  return Math.max(VOICE_SPEED_MIN, Math.min(VOICE_SPEED_MAX, Math.round(value * 100) / 100));
}

export function voicePitchToSemitones(pitch: number): number {
  const safe = clampVoicePitch(pitch);
  return Math.round(12 * Math.log2(safe));
}

export function formatVoicePitchLabel(pitch: number): string {
  const safe = clampVoicePitch(pitch);
  const st = voicePitchToSemitones(safe);
  const stStr = st > 0 ? `+${st} st` : `${st} st`;
  return `${safe.toFixed(2)}× (${stStr})`;
}

export function formatVoiceSpeedLabel(speed: number): string {
  return `${clampVoiceSpeed(speed).toFixed(2)}×`;
}

/**
 * Resolves the effective vocal pitch & speed for a specific character ID,
 * checking per-character overrides first and falling back to the active avatar config.
 */
export function resolveCharacterVoiceTone(
  avatar: Pick<AvatarConfig, 'id' | 'voicePitch' | 'voiceSpeed' | 'characterVoiceTones'>,
  characterId: AvatarId = avatar.id
): VoiceToneSettings {
  const perChar = avatar.characterVoiceTones?.[characterId];
  if (perChar) {
    return {
      pitch: clampVoicePitch(perChar.pitch),
      speed: clampVoiceSpeed(perChar.speed),
    };
  }
  if (characterId === avatar.id) {
    return {
      pitch: clampVoicePitch(avatar.voicePitch),
      speed: clampVoiceSpeed(avatar.voiceSpeed),
    };
  }
  return { ...DEFAULT_VOICE_TONE };
}

/**
 * Appends subtle vocal tone and delivery tempo guidance to the TTS style prompt
 * when synthesizing fresh studio audio away from neutral 1.0× settings.
 */
export function buildVoiceToneStyleHint(baseStyle: string, tone: VoiceToneSettings): string {
  const parts: string[] = [];
  const trimmed = baseStyle.trim();
  if (trimmed) parts.push(trimmed);

  const pitch = clampVoicePitch(tone.pitch);
  const speed = clampVoiceSpeed(tone.speed);

  if (pitch <= 0.78) parts.push('very deep resonant low-pitched voice');
  else if (pitch <= 0.9) parts.push('slightly deeper warm lower vocal tone');
  else if (pitch >= 1.28) parts.push('bright high-pitched youthful vocal tone');
  else if (pitch >= 1.12) parts.push('slightly higher bright expressive vocal tone');

  if (speed <= 0.78) parts.push('slow deliberate calm delivery tempo');
  else if (speed <= 0.9) parts.push('measured relaxed pacing');
  else if (speed >= 1.3) parts.push('brisk rapid energetic delivery tempo');
  else if (speed >= 1.14) parts.push('slightly faster lively pacing');

  return parts.join(', ').slice(0, 140);
}

export interface PitchShifterHandle {
  input: GainNode;
  output: GainNode;
  setPitch: (nextPitch: number) => void;
  dispose: () => void;
}

/**
 * Zero-dependency Web Audio dual-tap Hann-windowed delay-line pitch shifter.
 * Shifts vocal pitch independently of delivery tempo for both live preview
 * and offline/realtime WebM exports. Completely bypassed at 1.0× for pristine audio.
 */
export function createPitchShifterNode(
  ctx: BaseAudioContext,
  initialPitch = 1.0
): PitchShifterHandle {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dryGain = ctx.createGain();
  const wetGain = ctx.createGain();

  // Keep dry path connected for instant bypass at neutral pitch
  input.connect(dryGain);
  dryGain.connect(output);
  wetGain.connect(output);

  let currentPitch = clampVoicePitch(initialPitch);
  let activeNodes: {
    delayA: DelayNode;
    delayB: DelayNode;
    gainA: GainNode;
    gainB: GainNode;
    modA: AudioBufferSourceNode;
    modB: AudioBufferSourceNode;
    envA: AudioBufferSourceNode;
    envB: AudioBufferSourceNode;
    modScaleA: GainNode;
    modScaleB: GainNode;
  } | null = null;

  const stopWet = () => {
    if (!activeNodes) return;
    const n = activeNodes;
    activeNodes = null;
    [n.modA, n.modB, n.envA, n.envB].forEach((src) => {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    });
    [n.delayA, n.delayB, n.gainA, n.gainB, n.modScaleA, n.modScaleB].forEach((node) => {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    });
  };

  const applyPitch = (rawPitch: number) => {
    currentPitch = clampVoicePitch(rawPitch);
    const now = ctx.currentTime;
    const isNeutral = Math.abs(currentPitch - 1.0) < 0.015;

    if (isNeutral) {
      dryGain.gain.setTargetAtTime(1, now, 0.015);
      wetGain.gain.setTargetAtTime(0, now, 0.015);
      stopWet();
      return;
    }

    stopWet();

    const windowSec = 0.055; // 55ms Hann grain for natural speech pitch shift
    const shiftRate = Math.abs(currentPitch - 1.0);
    const cycleSamples = Math.max(256, Math.floor(ctx.sampleRate * 1.0));
    const sampleRate = ctx.sampleRate;

    // Normalized linear ramp buffer (0..1) and complementary sin^2 crossfade buffer
    const rampBuf = ctx.createBuffer(1, cycleSamples, sampleRate);
    const envBuf = ctx.createBuffer(1, cycleSamples, sampleRate);
    const rampData = rampBuf.getChannelData(0);
    const envData = envBuf.getChannelData(0);

    const pitchUp = currentPitch > 1.0;
    for (let i = 0; i < cycleSamples; i++) {
      const ph = i / cycleSamples;
      rampData[i] = pitchUp ? 1.0 - ph : ph;
      const s = Math.sin(Math.PI * ph);
      envData[i] = s * s;
    }

    const freqHz = shiftRate / windowSec; // playbackRate for 1-second loop buffer

    const delayA = ctx.createDelay(0.2);
    const delayB = ctx.createDelay(0.2);
    delayA.delayTime.value = 0.004;
    delayB.delayTime.value = 0.004;

    const gainA = ctx.createGain();
    const gainB = ctx.createGain();
    gainA.gain.value = 0;
    gainB.gain.value = 0;

    const modScaleA = ctx.createGain();
    const modScaleB = ctx.createGain();
    modScaleA.gain.value = windowSec;
    modScaleB.gain.value = windowSec;

    const modA = ctx.createBufferSource();
    modA.buffer = rampBuf;
    modA.loop = true;
    modA.playbackRate.value = freqHz;

    const modB = ctx.createBufferSource();
    modB.buffer = rampBuf;
    modB.loop = true;
    modB.playbackRate.value = freqHz;

    const envA = ctx.createBufferSource();
    envA.buffer = envBuf;
    envA.loop = true;
    envA.playbackRate.value = freqHz;

    const envB = ctx.createBufferSource();
    envB.buffer = envBuf;
    envB.loop = true;
    envB.playbackRate.value = freqHz;

    // Wire audio taps
    input.connect(delayA);
    input.connect(delayB);
    delayA.connect(gainA);
    delayB.connect(gainB);
    gainA.connect(wetGain);
    gainB.connect(wetGain);

    // Wire modulation
    modA.connect(modScaleA);
    modB.connect(modScaleB);
    modScaleA.connect(delayA.delayTime);
    modScaleB.connect(delayB.delayTime);

    envA.connect(gainA.gain);
    envB.connect(gainB.gain);

    // Phase-offset tap B by 0.5 cycle for seamless constant-power crossfade
    modA.start(now, 0);
    envA.start(now, 0);
    modB.start(now, 0.5);
    envB.start(now, 0.5);

    activeNodes = {
      delayA,
      delayB,
      gainA,
      gainB,
      modA,
      modB,
      envA,
      envB,
      modScaleA,
      modScaleB,
    };

    dryGain.gain.setTargetAtTime(0, now, 0.015);
    wetGain.gain.setTargetAtTime(1, now, 0.015);
  };

  applyPitch(currentPitch);

  return {
    input,
    output,
    setPitch: (nextPitch: number) => {
      const clamped = clampVoicePitch(nextPitch);
      if (Math.abs(clamped - currentPitch) < 0.005) return;
      applyPitch(clamped);
    },
    dispose: () => {
      stopWet();
      try {
        input.disconnect();
        dryGain.disconnect();
        wetGain.disconnect();
        output.disconnect();
      } catch {
        // Already disconnected
      }
    },
  };
}
