import type { DeliveryMode } from '../types/studio';

/**
 * Standard 15 Oculus / ARKit-compatible phonetic viseme identifiers.
 */
export type VisemeId =
  | 'sil' // Silence / relaxed rest
  | 'PP'  // Bilabial plosive/nasal: p, b, m, प, फ, ब, भ, म
  | 'FF'  // Labiodental fricative: f, v, फ़, व
  | 'TH'  // Dental fricative / retroflex soft: th, ध, थ, द
  | 'DD'  // Alveolar stop: t, d, ट, ड, त, द
  | 'kk'  // Velar stop: k, g, q, क, ख, ग, घ
  | 'CH'  // Postalveolar affricate: ch, j, sh, च, छ, ज, झ, श, ष
  | 'SS'  // Sibilant fricative: s, z, c, स, ज़
  | 'nn'  // Alveolar nasal/lateral: n, l, न, ल, ण
  | 'RR'  // Rhotic: r, र, ड़
  | 'aa'  // Open vowel: a, आ, ा
  | 'E'   // Mid front vowel: e, ए, ऐ, े, ै
  | 'I'   // Close front vowel: i, y, इ, ई, ि, ी
  | 'O'   // Mid back rounded vowel: o, ओ, औ, ो, ौ
  | 'U';  // Close back rounded vowel: u, w, उ, ऊ, ु, ू

export interface AudioFormantFeatures {
  /** Overall normalized RMS vocal loudness (0..1) */
  energy: number;
  /** Low voicing / nasal murmur band 80-320 Hz (0..1) */
  low: number;
  /** First formant F1 band 320-880 Hz (0..1) — correlates with jaw openness */
  f1: number;
  /** Lower F2 band 880-1600 Hz (0..1) — correlates with rounded back vowels O/U */
  f2Low: number;
  /** Upper F2 band 1600-2900 Hz (0..1) — correlates with spread front vowels E/I */
  f2High: number;
  /** High sibilant/fricative band 3100-7800 Hz (0..1) — S/SH/F/CH/T */
  sibilance: number;
  /** Rapid amplitude onset spike (0..1) — plosive bursts P/B/T/K */
  onset: number;
  /** True when live audio spectrum contains real speech energy */
  active: boolean;
}

export const EMPTY_FORMANTS: AudioFormantFeatures = {
  energy: 0,
  low: 0,
  f1: 0,
  f2Low: 0,
  f2High: 0,
  sibilance: 0,
  onset: 0,
  active: false,
};

export interface PhoneticCue {
  viseme: VisemeId;
  startSec: number;
  endSec: number;
  weight: number;
}

export interface VisemeRigWeights {
  activeViseme: VisemeId;
  jawOpen: number;
  lipWide: number;
  lipRound: number;
  lipPress: number;     // PP (M/B/P) inward lip closure
  lipTuckFF: number;    // FF (F/V) lower lip tucked gently up under upper teeth
  tongueLift: number;   // TH/DD/nn/RR tongue tip lift behind teeth
  teethShow: number;    // SS/CH/E/I/FF crisp teeth parting
  puckerZ: number;      // O/U/W forward funnel protrusion (0..1)
  weights: Record<VisemeId, number>;
}

const ALL_VISEMES: VisemeId[] = [
  'sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U',
];

function zeroVisemeMap(): Record<VisemeId, number> {
  return {
    sil: 0, PP: 0, FF: 0, TH: 0, DD: 0, kk: 0, CH: 0,
    SS: 0, nn: 0, RR: 0, aa: 0, E: 0, I: 0, O: 0, U: 0,
  };
}

/**
 * Target geometric articulation curve for each of the 15 Oculus/ARKit visemes.
 */
const VISEME_TARGETS: Record<
  VisemeId,
  { jaw: number; wide: number; round: number; press: number; tuck: number; tongue: number; teeth: number; pucker: number }
> = {
  sil: { jaw: 0.01, wide: 0.04, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.0, teeth: 0.02, pucker: 0.0 },
  PP:  { jaw: 0.0,  wide: 0.0,  round: 0.08, press: 1.0, tuck: 0.0, tongue: 0.0, teeth: 0.0, pucker: 0.14 },
  FF:  { jaw: 0.09, wide: 0.28, round: 0.0, press: 0.12, tuck: 1.0, tongue: 0.0, teeth: 0.68, pucker: 0.0 },
  TH:  { jaw: 0.22, wide: 0.24, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.92, teeth: 0.45, pucker: 0.0 },
  DD:  { jaw: 0.24, wide: 0.28, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.85, teeth: 0.56, pucker: 0.0 },
  kk:  { jaw: 0.36, wide: 0.16, round: 0.1, press: 0.0, tuck: 0.0, tongue: 0.35, teeth: 0.3, pucker: 0.0 },
  CH:  { jaw: 0.2,  wide: 0.14, round: 0.58, press: 0.0, tuck: 0.0, tongue: 0.48, teeth: 0.72, pucker: 0.48 },
  SS:  { jaw: 0.12, wide: 0.68, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.4, teeth: 0.92, pucker: 0.0 },
  nn:  { jaw: 0.2,  wide: 0.26, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.88, teeth: 0.42, pucker: 0.0 },
  RR:  { jaw: 0.24, wide: 0.08, round: 0.52, press: 0.0, tuck: 0.0, tongue: 0.72, teeth: 0.28, pucker: 0.42 },
  aa:  { jaw: 0.92, wide: 0.16, round: 0.06, press: 0.0, tuck: 0.0, tongue: 0.1, teeth: 0.62, pucker: 0.0 },
  E:   { jaw: 0.44, wide: 0.82, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.26, teeth: 0.74, pucker: 0.0 },
  I:   { jaw: 0.24, wide: 0.96, round: 0.0, press: 0.0, tuck: 0.0, tongue: 0.28, teeth: 0.82, pucker: 0.0 },
  O:   { jaw: 0.6,  wide: 0.0,  round: 0.92, press: 0.0, tuck: 0.0, tongue: 0.08, teeth: 0.18, pucker: 0.86 },
  U:   { jaw: 0.26, wide: 0.0,  round: 1.0,  press: 0.0, tuck: 0.0, tongue: 0.1, teeth: 0.05, pucker: 1.0 },
};

/**
 * Converts English, Hinglish, or Hindi Devanagari text into a sequence of
 * weighted phonetic visemes with relative duration ratios (vowels stay open longer
 * than plosives/stops just like natural human speech).
 */
export function tokenizeTextToVisemes(text: string): Array<{ viseme: VisemeId; relDur: number }> {
  const cleaned = (text || '').trim();
  if (!cleaned) return [{ viseme: 'sil', relDur: 1 }];

  const out: Array<{ viseme: VisemeId; relDur: number }> = [];
  const lower = cleaned.toLowerCase();
  let i = 0;

  while (i < lower.length) {
    const ch = lower[i];
    const two = lower.slice(i, i + 2);
    const three = lower.slice(i, i + 3);

    // Pause / punctuation
    if (/[.!?,;:।…—\-]/.test(ch)) {
      out.push({ viseme: 'sil', relDur: /[.,;।]/.test(ch) ? 1.55 : 1.1 });
      i += 1;
      continue;
    }
    if (/\s/.test(ch)) {
      if (out.length > 0 && out[out.length - 1].viseme !== 'sil') {
        out.push({ viseme: 'sil', relDur: 0.42 });
      }
      i += 1;
      continue;
    }

    // Hindi Devanagari phonetic mapping
    if (/[अआा]/.test(ch)) { out.push({ viseme: 'aa', relDur: ch === 'आ' || ch === 'ा' ? 1.35 : 1.05 }); i += 1; continue; }
    if (/[इईिी]/.test(ch)) { out.push({ viseme: 'I', relDur: ch === 'ई' || ch === 'ी' ? 1.3 : 1.0 }); i += 1; continue; }
    if (/[उऊुू]/.test(ch)) { out.push({ viseme: 'U', relDur: ch === 'ऊ' || ch === 'ू' ? 1.3 : 1.0 }); i += 1; continue; }
    if (/[एऐेै]/.test(ch)) { out.push({ viseme: 'E', relDur: 1.25 }); i += 1; continue; }
    if (/[ओऔोौ]/.test(ch)) { out.push({ viseme: 'O', relDur: 1.3 }); i += 1; continue; }
    if (/[पफबभम]/.test(ch)) { out.push({ viseme: 'PP', relDur: 0.68 }); i += 1; continue; }
    if (/[व]/.test(ch)) { out.push({ viseme: 'FF', relDur: 0.78 }); i += 1; continue; }
    if (/[थधद]/.test(ch)) { out.push({ viseme: 'TH', relDur: 0.72 }); i += 1; continue; }
    if (/[टठडढत]/.test(ch)) { out.push({ viseme: 'DD', relDur: 0.68 }); i += 1; continue; }
    if (/[कखगघ]/.test(ch)) { out.push({ viseme: 'kk', relDur: 0.72 }); i += 1; continue; }
    if (/[चछजझशष]/.test(ch)) { out.push({ viseme: 'CH', relDur: 0.85 }); i += 1; continue; }
    if (/[स]/.test(ch)) { out.push({ viseme: 'SS', relDur: 0.88 }); i += 1; continue; }
    if (/[नणल]/.test(ch)) { out.push({ viseme: 'nn', relDur: 0.72 }); i += 1; continue; }
    if (/[रड़ढ़]/.test(ch)) { out.push({ viseme: 'RR', relDur: 0.78 }); i += 1; continue; }
    if (/[ह]/.test(ch)) { out.push({ viseme: 'aa', relDur: 0.65 }); i += 1; continue; }
    if (/[य]/.test(ch)) { out.push({ viseme: 'I', relDur: 0.76 }); i += 1; continue; }
    if (ch === '्' || ch === 'ं' || ch === 'ँ' || ch === '़') {
      if (ch === 'ं' || ch === 'ँ') out.push({ viseme: 'nn', relDur: 0.5 });
      i += 1;
      continue;
    }

    // English / Hinglish multi-char digraphs & trigraphs
    if (three === 'tch' || three === 'sch') { out.push({ viseme: 'CH', relDur: 0.92 }); i += 3; continue; }
    if (two === 'th') { out.push({ viseme: 'TH', relDur: 0.8 }); i += 2; continue; }
    if (two === 'sh' || two === 'ch' || two === 'zh' || two === 'dj') { out.push({ viseme: 'CH', relDur: 0.88 }); i += 2; continue; }
    if (two === 'ph') { out.push({ viseme: 'FF', relDur: 0.82 }); i += 2; continue; }
    if (two === 'oo' || two === 'ou' || two === 'ow') { out.push({ viseme: two === 'oo' ? 'U' : 'O', relDur: 1.32 }); i += 2; continue; }
    if (two === 'ee' || two === 'ea' || two === 'ie') { out.push({ viseme: 'I', relDur: 1.3 }); i += 2; continue; }
    if (two === 'ai' || two === 'ay' || two === 'ei' || two === 'ey') { out.push({ viseme: 'E', relDur: 1.3 }); i += 2; continue; }
    if (two === 'au' || two === 'aw' || two === 'oa' || two === 'oi') { out.push({ viseme: 'O', relDur: 1.3 }); i += 2; continue; }
    if (two === 'ng' || two === 'nd' || two === 'nt') { out.push({ viseme: 'nn', relDur: 0.72 }); i += 2; continue; }
    if (two === 'wh') { out.push({ viseme: 'U', relDur: 0.8 }); i += 2; continue; }
    if (two === 'ck') { out.push({ viseme: 'kk', relDur: 0.68 }); i += 2; continue; }

    // Single Latin letters
    if (ch === 'p' || ch === 'b' || ch === 'm') { out.push({ viseme: 'PP', relDur: 0.65 }); }
    else if (ch === 'f' || ch === 'v') { out.push({ viseme: 'FF', relDur: 0.78 }); }
    else if (ch === 't' || ch === 'd') { out.push({ viseme: 'DD', relDur: 0.65 }); }
    else if (ch === 'k' || ch === 'g' || ch === 'q' || ch === 'c') { out.push({ viseme: 'kk', relDur: 0.7 }); }
    else if (ch === 'j') { out.push({ viseme: 'CH', relDur: 0.82 }); }
    else if (ch === 's' || ch === 'z' || ch === 'x') { out.push({ viseme: 'SS', relDur: 0.85 }); }
    else if (ch === 'n' || ch === 'l') { out.push({ viseme: 'nn', relDur: 0.68 }); }
    else if (ch === 'r') { out.push({ viseme: 'RR', relDur: 0.72 }); }
    else if (ch === 'w') { out.push({ viseme: 'U', relDur: 0.82 }); }
    else if (ch === 'a') { out.push({ viseme: 'aa', relDur: 1.2 }); }
    else if (ch === 'e') { out.push({ viseme: 'E', relDur: 1.15 }); }
    else if (ch === 'i' || ch === 'y') { out.push({ viseme: 'I', relDur: 1.1 }); }
    else if (ch === 'o') { out.push({ viseme: 'O', relDur: 1.22 }); }
    else if (ch === 'u') { out.push({ viseme: 'U', relDur: 1.12 }); }

    i += 1;
  }

  return out.length > 0 ? out : [{ viseme: 'sil', relDur: 1 }];
}

/**
 * Aligns tokenized phonetic visemes across an exact caption window [startSec, endSec].
 */
export function buildCaptionPhoneticCues(
  text: string,
  startSec: number,
  endSec: number
): PhoneticCue[] {
  const dur = Math.max(0.35, endSec - startSec);
  const tokens = tokenizeTextToVisemes(text);
  const totalRel = tokens.reduce((sum, t) => sum + t.relDur, 0) || 1;
  let cursor = startSec;
  return tokens.map((t) => {
    const segDur = (t.relDur / totalRel) * dur;
    const cue: PhoneticCue = {
      viseme: t.viseme,
      startSec: cursor,
      endSec: cursor + segDur,
      weight: 1,
    };
    cursor += segDur;
    return cue;
  });
}

/**
 * Extracts real-time human voice formant features from a Web Audio AnalyserNode
 * (recommended fftSize >= 512 or 1024 for ~43 Hz/bin speech resolution).
 */
export function extractAudioFormantFeatures(
  analyser: AnalyserNode,
  freqData: Uint8Array<ArrayBuffer>,
  prevEnergy = 0
): AudioFormantFeatures {
  analyser.getByteFrequencyData(freqData);
  const sampleRate = analyser.context.sampleRate || 44100;
  const nyquist = sampleRate / 2;
  const binCount = freqData.length;
  const hzPerBin = nyquist / Math.max(1, binCount);

  const avgBand = (minHz: number, maxHz: number): number => {
    const start = Math.max(0, Math.floor(minHz / hzPerBin));
    const end = Math.min(binCount - 1, Math.ceil(maxHz / hzPerBin));
    if (end < start) return 0;
    let sum = 0;
    let count = 0;
    for (let i = start; i <= end; i++) {
      sum += freqData[i];
      count += 1;
    }
    return count > 0 ? sum / (count * 255) : 0;
  };

  const low = Math.min(1, avgBand(85, 320) * 1.9);
  const f1 = Math.min(1, avgBand(320, 880) * 2.2);
  const f2Low = Math.min(1, avgBand(880, 1600) * 2.5);
  const f2High = Math.min(1, avgBand(1600, 2900) * 2.9);
  const sibilance = Math.min(1, avgBand(3100, 7800) * 3.8);

  const rawEnergy = low * 0.18 + f1 * 0.36 + f2Low * 0.22 + f2High * 0.14 + sibilance * 0.1;
  const energy = Math.min(1, rawEnergy * 1.35);
  const onset = Math.max(0, Math.min(1, (energy - prevEnergy) * 4.5));

  return {
    energy,
    low,
    f1,
    f2Low,
    f2High,
    sibilance,
    onset,
    active: energy > 0.045,
  };
}

/**
 * Lightweight pre-computed formant timeline table extracted directly from a decoded
 * AudioBuffer so offline WebM exports get 100% sample-accurate phonetic lip-sync!
 */
export interface BakedFormantTrack {
  stepSec: number;
  startSec: number;
  durationSec: number;
  frames: AudioFormantFeatures[];
}

export function extractFormantTrackFromAudioBuffer(
  buffer: AudioBuffer,
  startSec: number,
  maxDurationSec: number,
  stepSec = 0.03
): BakedFormantTrack {
  const ch = buffer.getChannelData(0);
  const sr = buffer.sampleRate;
  const dur = Math.min(buffer.duration, maxDurationSec);
  const frameCount = Math.max(1, Math.ceil(dur / stepSec));
  const winSize = Math.max(128, Math.floor(sr * stepSec));
  const frames: AudioFormantFeatures[] = [];
  let prevEnergy = 0;

  for (let fi = 0; fi < frameCount; fi++) {
    const startIdx = Math.floor(fi * stepSec * sr);
    const endIdx = Math.min(ch.length, startIdx + winSize);
    if (endIdx <= startIdx) {
      frames.push(EMPTY_FORMANTS);
      continue;
    }

    let sumSq = 0;
    let zeroCross = 0;
    let prev = ch[startIdx];
    let diffSum = 0;
    for (let s = startIdx; s < endIdx; s++) {
      const sample = ch[s];
      sumSq += sample * sample;
      if ((sample >= 0 && prev < 0) || (sample < 0 && prev >= 0)) zeroCross += 1;
      diffSum += Math.abs(sample - prev);
      prev = sample;
    }
    const len = endIdx - startIdx;
    const rms = Math.sqrt(sumSq / len);
    const zcr = zeroCross / len; // Higher ZCR => sibilant / unvoiced fricative (S/SH/F/T)
    const energy = Math.min(1, rms * 4.4);
    const slope = Math.min(1, (diffSum / len) * 6.5);
    const sibilance = Math.min(1, Math.max(0, (zcr - 0.09) * 5.2) * (0.4 + energy));
    const f1 = Math.min(1, energy * (1 - Math.min(0.65, zcr * 2.2)));
    const f2High = Math.min(1, slope * 0.85 * energy + sibilance * 0.2);
    const f2Low = Math.min(1, energy * (1 - slope * 0.45));
    const low = Math.min(1, energy * 0.9);
    const onset = Math.max(0, Math.min(1, (energy - prevEnergy) * 4.2));
    prevEnergy = energy;

    frames.push({
      energy,
      low,
      f1,
      f2Low,
      f2High,
      sibilance,
      onset,
      active: energy > 0.04,
    });
  }

  return { stepSec, startSec, durationSec: dur, frames };
}

export function sampleBakedFormantTracks(
  tracks: BakedFormantTrack[],
  timeSec: number
): AudioFormantFeatures {
  for (const tr of tracks) {
    if (timeSec >= tr.startSec && timeSec <= tr.startSec + tr.durationSec) {
      const idx = Math.floor((timeSec - tr.startSec) / tr.stepSec);
      if (idx >= 0 && idx < tr.frames.length) {
        return tr.frames[idx];
      }
    }
  }
  return EMPTY_FORMANTS;
}

/**
 * Classifies live audio formant bands into a subtle phonetic bias so real voiceover
 * audio actively overrides/refines text timing in real time!
 */
function inferAudioVisemeBias(f: AudioFormantFeatures): { viseme: VisemeId; strength: number } {
  if (!f.active || f.energy < 0.045) return { viseme: 'sil', strength: 0.92 };
  if (f.sibilance > 0.34 && f.sibilance > f.f1 * 0.72) {
    return { viseme: f.f2High > 0.32 ? 'SS' : 'FF', strength: 0.72 };
  }
  if (f.onset > 0.45 && f.low > 0.22 && f.f1 < 0.3) {
    return { viseme: 'PP', strength: 0.6 };
  }
  if (f.f1 > 0.56 && f.f1 > f.f2High * 1.15) {
    return { viseme: 'aa', strength: 0.64 };
  }
  if (f.f2Low > f.f2High * 1.25 && f.f2Low > 0.28) {
    return { viseme: f.f1 > 0.38 ? 'O' : 'U', strength: 0.62 };
  }
  if (f.f2High > f.f2Low * 1.2 && f.f2High > 0.24) {
    return { viseme: f.f1 > 0.34 ? 'E' : 'I', strength: 0.62 };
  }
  return { viseme: 'aa', strength: 0.25 };
}

/**
 * Evaluates a smooth, coarticulated 15-viseme rig state combining:
 *  - Exact timeline-aligned phonetic cues from Hindi/English/Hinglish caption text
 *  - Real-time FFT vocal formants (when live or baked voiceover audio is playing)
 */
export function evaluatePhoneticVisemeFrame(params: {
  timeSec: number;
  captionStartSec: number;
  captionEndSec: number;
  captionText: string;
  isSpeaking: boolean;
  deliveryMode: DeliveryMode;
  formants: AudioFormantFeatures;
  audioEnergyFallback: number;
  cuesCache?: { key: string; cues: PhoneticCue[] };
}): VisemeRigWeights {
  const {
    timeSec,
    captionStartSec,
    captionEndSec,
    captionText,
    isSpeaking,
    deliveryMode,
    formants,
    audioEnergyFallback,
    cuesCache,
  } = params;

  const weights = zeroVisemeMap();
  if (!isSpeaking) {
    weights.sil = 1;
    return {
      activeViseme: 'sil',
      jawOpen: 0.01,
      lipWide: 0.04,
      lipRound: 0,
      lipPress: 0,
      lipTuckFF: 0,
      tongueLift: 0,
      teethShow: 0.02,
      puckerZ: 0,
      weights,
    };
  }

  const isSong = deliveryMode === 'song';
  const hasRealAudio = formants.active || audioEnergyFallback > 0.04;
  const effEnergy = formants.active
    ? formants.energy
    : audioEnergyFallback > 0.04
      ? Math.min(1, audioEnergyFallback * (isSong ? 1.45 : 1.32))
      : Math.min(1, Math.abs(Math.sin(timeSec * (isSong ? 6.2 : 10.6))) * 0.56 + 0.34);

  // Build or reuse aligned phonetic cues for current caption window
  const cacheKey = `${captionText}|${captionStartSec.toFixed(2)}|${captionEndSec.toFixed(2)}`;
  let cues: PhoneticCue[];
  if (cuesCache && cuesCache.key === cacheKey) {
    cues = cuesCache.cues;
  } else {
    const safeEnd = captionEndSec > captionStartSec + 0.3 ? captionEndSec : captionStartSec + Math.max(1.8, captionText.length * 0.068);
    cues = buildCaptionPhoneticCues(captionText, captionStartSec, safeEnd);
    if (cuesCache) {
      cuesCache.key = cacheKey;
      cuesCache.cues = cues;
    }
  }

  // Find active & neighboring cue for smooth human coarticulation
  let idx = cues.findIndex((c) => timeSec >= c.startSec && timeSec < c.endSec);
  if (idx === -1) {
    idx = cues.length > 0 ? Math.floor(timeSec * 8) % cues.length : 0;
  }
  const curCue = cues[idx] || { viseme: 'sil' as VisemeId, startSec: timeSec, endSec: timeSec + 0.15, weight: 1 };
  const prevCue = cues[Math.max(0, idx - 1)] || curCue;
  const nextCue = cues[Math.min(cues.length - 1, idx + 1)] || curCue;

  const cueDur = Math.max(0.04, curCue.endSec - curCue.startSec);
  const localT = Math.max(0, Math.min(1, (timeSec - curCue.startSec) / cueDur));

  // Coarticulation blend window: smoothly carry in from prev cue & anticipate next cue
  const prevBlend = localT < 0.24 ? (1 - localT / 0.24) * 0.38 : 0;
  const nextBlend = localT > 0.72 ? ((localT - 0.72) / 0.28) * 0.34 : 0;
  const curBlend = Math.max(0, 1 - prevBlend - nextBlend);

  weights[prevCue.viseme] += prevBlend;
  weights[curCue.viseme] += curBlend;
  weights[nextCue.viseme] += nextBlend;

  // Fuse real-time FFT formant bias when voiceover audio is actively playing
  if (formants.active) {
    const audioHint = inferAudioVisemeBias(formants);
    const blend = audioHint.viseme === 'sil' ? 0.68 : audioHint.strength * 0.42;
    for (const v of ALL_VISEMES) weights[v] *= 1 - blend;
    weights[audioHint.viseme] += blend;
  } else if (hasRealAudio && audioEnergyFallback < 0.06) {
    for (const v of ALL_VISEMES) weights[v] *= 0.35;
    weights.sil += 0.65;
  }

  // Compute blended rig target channels + dominant active viseme id
  let jaw = 0;
  let wide = 0;
  let round = 0;
  let press = 0;
  let tuck = 0;
  let tongue = 0;
  let teeth = 0;
  let pucker = 0;
  let activeViseme: VisemeId = 'sil';
  let maxW = -1;

  for (const v of ALL_VISEMES) {
    const w = weights[v];
    if (w > maxW) {
      maxW = w;
      activeViseme = v;
    }
    if (w <= 0.001) continue;
    const t = VISEME_TARGETS[v];
    jaw += t.jaw * w;
    wide += t.wide * w;
    round += t.round * w;
    press += t.press * w;
    tuck += t.tuck * w;
    tongue += t.tongue * w;
    teeth += t.teeth * w;
    pucker += t.pucker * w;
  }

  // Scale jaw & articulation energy dynamically by real audio loudness
  const ampScale = formants.active
    ? Math.max(0.12, Math.min(1.22, effEnergy * (isSong ? 1.55 : 1.38) + 0.16))
    : Math.max(0.28, Math.min(1.05, effEnergy * (isSong ? 1.2 : 1.0) + 0.18));

  const finalJaw = Math.max(0, Math.min(1, jaw * ampScale * (1 - press * 0.92)));
  const finalWide = Math.max(0, Math.min(1, wide * (0.45 + ampScale * 0.55)));
  const finalRound = Math.max(0, Math.min(1, round * (0.48 + ampScale * 0.52)));
  const finalPress = Math.max(0, Math.min(1, press * (formants.active && formants.f1 > 0.5 ? 0.35 : 1.0)));

  return {
    activeViseme,
    jawOpen: finalJaw,
    lipWide: finalWide,
    lipRound: finalRound,
    lipPress: finalPress,
    lipTuckFF: Math.max(0, Math.min(1, tuck * (0.55 + ampScale * 0.45))),
    tongueLift: Math.max(0, Math.min(1, tongue)),
    teethShow: Math.max(0, Math.min(1, teeth)),
    puckerZ: Math.max(0, Math.min(1, pucker * (0.5 + ampScale * 0.5))),
    weights,
  };
}
