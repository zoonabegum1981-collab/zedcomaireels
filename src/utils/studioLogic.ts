import type {
  AnalyticsPoint,
  AudioMixConfig,
  AvatarConfig,
  AvatarId,
  CameraMove,
  CameraPreset,
  CaptionCue,
  CharacterAction,
  CommentItem,
  ContentLanguage,
  DeliveryMode,
  MovieScene,
  MovieShotType,
  ReelProject,
  SceneMood,
  SetPropPreset,
  SocialPlatform,
  StagePresetId,
  StoryPerformanceInsights,
  TransitionStyle,
  VoiceId,
  WalkDirection,
} from '../types/studio';

/**
 * Splits a spoken reel script into timed subtitle cues sized for vertical 9:16 Reels.
 */
export function buildCaptionCues(script: string, totalDurationSec?: number): CaptionCue[] {
  const cleaned = script.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const words = cleaned.split(' ');
  const wordsPerCue = 5;
  const groups: string[] = [];

  for (let i = 0; i < words.length; i += wordsPerCue) {
    groups.push(words.slice(i, i + wordsPerCue).join(' '));
  }

  // Standard creator Shorts pacing (~2.7 words/sec)
  const estimatedDuration = Math.max(4, Math.round((words.length / 2.7) * 10) / 10);
  const duration = totalDurationSec && totalDurationSec > 0 ? totalDurationSec : estimatedDuration;
  const totalWords = words.length;

  let cursor = 0;
  return groups.map((text, idx) => {
    const groupWordCount = text.split(' ').length;
    const share = groupWordCount / totalWords;
    const segDuration = idx === groups.length - 1 ? duration - cursor : duration * share;
    const startSec = Math.round(cursor * 100) / 100;
    const endSec = Math.round(Math.min(duration, cursor + segDuration) * 100) / 100;
    cursor += segDuration;
    return {
      id: `cue-${idx + 1}`,
      text,
      startSec,
      endSec,
    };
  });
}

export type KaraokeWordState = 'spoken' | 'active' | 'upcoming';

export interface KaraokeWordTiming {
  text: string;
  startSec: number;
  endSec: number;
  state: KaraokeWordState;
  progress: number; // 0..1 within this word's active span
}

/**
 * Computes syllable- and punctuation-weighted word timings for animated karaoke-style
 * Shorts subtitles. Works cleanly across English, Hinglish, and Hindi Devanagari.
 */
export function computeKaraokeWordTimings(
  text: string,
  cueStartSec: number,
  cueEndSec: number,
  timeSec: number
): { words: KaraokeWordTiming[]; activeIndex: number } {
  const tokens = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (tokens.length === 0) {
    return { words: [], activeIndex: -1 };
  }

  const start = Number.isFinite(cueStartSec) ? cueStartSec : 0;
  const fallbackDur = Math.max(0.8, tokens.length * 0.38);
  const duration = Number.isFinite(cueEndSec) && cueEndSec > start ? cueEndSec - start : fallbackDur;

  const weights = tokens.map((token) => {
    const syllables = countSpokenSyllables(token);
    const hasPausePunct = /[,.!?।;:]$/u.test(token) ? 0.55 : 0;
    return Math.max(0.65, syllables * 0.85 + hasPausePunct);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0);

  let cursor = start;
  const ranges = tokens.map((token, idx) => {
    const share = weights[idx] / totalWeight;
    const segDur = idx === tokens.length - 1 ? start + duration - cursor : duration * share;
    const wStart = cursor;
    const wEnd = cursor + segDur;
    cursor = wEnd;
    return { text: token, startSec: wStart, endSec: wEnd };
  });

  // Determine active word index cleanly across boundaries
  let activeIndex = 0;
  if (timeSec >= start + duration) {
    activeIndex = ranges.length - 1;
  } else if (timeSec > start) {
    const found = ranges.findIndex((r) => timeSec >= r.startSec && timeSec < r.endSec);
    activeIndex = found >= 0 ? found : ranges.length - 1;
  }

  const words: KaraokeWordTiming[] = ranges.map((r, idx) => {
    const wDur = Math.max(0.01, r.endSec - r.startSec);
    let state: KaraokeWordState = 'upcoming';
    let progress = 0;
    if (timeSec >= start + duration) {
      state = idx === ranges.length - 1 ? 'active' : 'spoken';
      progress = 1;
    } else if (idx < activeIndex) {
      state = 'spoken';
      progress = 1;
    } else if (idx === activeIndex) {
      state = 'active';
      progress = Math.max(0, Math.min(1, (timeSec - r.startSec) / wDur));
    }
    return {
      text: r.text,
      startSec: Math.round(r.startSec * 100) / 100,
      endSec: Math.round(r.endSec * 100) / 100,
      state,
      progress,
    };
  });

  return { words, activeIndex };
}

export function estimateScriptDurationSec(
  script: string,
  language: ContentLanguage = 'hi-IN'
): number {
  const words = script.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return 0;
  const wordsPerSec = language === 'en-US' ? 2.6 : 2.4;
  return Math.max(5, Math.min(180, Math.round(words / wordsPerSec)));
}

/**
 * Counts spoken vowel/syllable nuclei for both Hindi Devanagari (independent vowels + matras)
 * and English/Latin text so lip-sync stays responsive in Hindi, Hinglish, and English.
 */
export function countSpokenSyllables(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const devanagariMatches = trimmed.match(/[\u0904-\u0914\u093E-\u094C\u0960-\u0963]/g);
  const latinMatches = trimmed.match(/[aeiouy]+/gi);
  // Count base consonants without explicit halant/matra roughly for inherent Hindi 'a'
  const devanagariConsonants = trimmed.match(/[\u0915-\u0939](?![\u094D\u093E-\u094C\u0962\u0963])/g);
  const devCount = (devanagariMatches?.length ?? 0) + Math.floor((devanagariConsonants?.length ?? 0) * 0.45);
  const latCount = latinMatches?.length ?? 0;
  return Math.max(1, devCount + latCount);
}

/**
 * Deterministic mouth openness (0..1) from speech playback time when no live analyser
 * signal is active (e.g. during headless preview or silent scrubbing).
 * Supports Hindi Devanagari syllable pacing and expressive rhythmic 'song' delivery.
 */
export function computeProceduralLipSync(
  timeSec: number,
  isSpeaking: boolean,
  cueText = '',
  deliveryMode: DeliveryMode = 'talk'
): number {
  if (!isSpeaking) return 0.04;
  const syllables = Math.max(1, countSpokenSyllables(cueText));
  if (deliveryMode === 'song') {
    const tempoFreq = Math.min(8.5, Math.max(4.2, syllables * 0.65));
    const melodic =
      Math.abs(Math.sin(timeSec * tempoFreq * Math.PI * 0.45)) * 0.6 +
      Math.abs(Math.sin(timeSec * 6.4 + 0.5)) * 0.25 +
      0.18;
    return Math.min(1, Math.max(0.18, melodic));
  }
  const freq = Math.min(11, Math.max(5.2, syllables * 0.95));
  const wave =
    Math.abs(Math.sin(timeSec * freq * Math.PI * 0.5)) * 0.55 +
    Math.abs(Math.sin(timeSec * 13.7 + 0.8)) * 0.3 +
    Math.abs(Math.cos(timeSec * 7.3)) * 0.15;
  return Math.min(1, Math.max(0.08, wave));
}

/**
 * Evaluates SEO & tag reach score (0-100) with actionable breakdown.
 */
export function scoreTagsForReach(tags: string[], title: string, hook: string): {
  score: number;
  feedback: string[];
  normalizedTags: string[];
} {
  const normalizedTags = Array.from(
    new Set(
      tags
        .map((t) => t.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, ''))
        .filter((t) => t.length >= 2)
    )
  );

  const feedback: string[] = [];
  let score = 30;

  if (normalizedTags.length >= 5 && normalizedTags.length <= 12) {
    score += 28;
  } else if (normalizedTags.length >= 3) {
    score += 14;
    feedback.push('Aim for 5–12 focused hashtags for broader Shorts/Reels indexing.');
  } else {
    feedback.push('Add at least 5 relevant tags to improve discovery reach.');
  }

  const hasShortsTag = normalizedTags.some((t) =>
    [
      'shorts',
      'reels',
      'youtubeshorts',
      'viral',
      'trending',
      'hindishorts',
      'hindireels',
      'reelsindia',
      'ytshortsindia',
    ].includes(t)
  );
  if (hasShortsTag) {
    score += 12;
  } else {
    feedback.push('Include one format tag such as #hindishorts, #shorts, or #reels.');
  }

  const titleWords = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}\u0900-\u097F]+/u)
    .filter((w) => w.length >= 2);
  const keywordOverlap = titleWords.filter((w) =>
    normalizedTags.some((tag) => tag.includes(w) || w.includes(tag))
  );
  if (keywordOverlap.length > 0) {
    score += Math.min(15, keywordOverlap.length * 7);
  } else if (titleWords.length > 0) {
    feedback.push('Mirror 1–2 main keywords from your title in your tags.');
  }

  if (hook.trim().length >= 18 && hook.trim().length <= 110) {
    score += 15;
  } else {
    feedback.push('Keep your opening hook punchy (18–110 characters) for higher 3s retention.');
  }

  return {
    score: Math.min(100, score),
    feedback,
    normalizedTags,
  };
}

/**
 * YouTube Partner Program monetization progress (Shorts path + Watch Hours path).
 */
export function calculateMonetizationProgress(params: {
  subscribers: number;
  shortsViews90d: number;
  watchHours365d: number;
  estimatedRpmUsd?: number;
}) {
  const subTarget = 1000;
  const shortsViewTarget = 10_000_000;
  const watchHourTarget = 4000;

  const subscriberPct = Math.min(100, Math.round((params.subscribers / subTarget) * 1000) / 10);
  const shortsViewsPct = Math.min(100, Math.round((params.shortsViews90d / shortsViewTarget) * 1000) / 10);
  const watchHoursPct = Math.min(100, Math.round((params.watchHours365d / watchHourTarget) * 1000) / 10);

  const eligible =
    params.subscribers >= subTarget &&
    (params.shortsViews90d >= shortsViewTarget || params.watchHours365d >= watchHourTarget);

  const rpm = params.estimatedRpmUsd ?? 0.24; // Typical blended Shorts RPM
  const estMonthlyRevenueUsd = Math.round(((params.shortsViews90d / 3) / 1000) * rpm * 100) / 100;

  return {
    subTarget,
    shortsViewTarget,
    watchHourTarget,
    subscriberPct,
    shortsViewsPct,
    watchHoursPct,
    eligible,
    estMonthlyRevenueUsd,
  };
}

/**
 * Aggregates KPI metrics across reels and optional platform filter.
 */
export function aggregateChannelMetrics(
  reels: ReelProject[],
  history: AnalyticsPoint[],
  platformFilter: SocialPlatform | 'all'
) {
  const filteredReels =
    platformFilter === 'all'
      ? reels
      : reels.filter((r) => r.platforms.includes(platformFilter));

  const totalViews = history.reduce((acc, p) => {
    if (platformFilter === 'youtube') return acc + p.youtubeViews;
    if (platformFilter === 'instagram') return acc + p.instagramViews;
    if (platformFilter === 'facebook') return acc + p.facebookViews;
    return acc + p.views;
  }, 0);

  const totalSubscribersGained = history.reduce((acc, p) => acc + p.subscribers, 0);
  const totalLikes = history.reduce((acc, p) => acc + p.likes, 0);
  const totalComments = history.reduce((acc, p) => acc + p.comments, 0);
  const totalRevenueUsd = Math.round(history.reduce((acc, p) => acc + p.revenueUsd, 0) * 100) / 100;

  const publishedReels = filteredReels.filter((r) => r.status === 'published');
  const avgRetentionPct =
    publishedReels.length > 0
      ? Math.round(
          (publishedReels.reduce((acc, r) => acc + r.avgRetentionPct, 0) / publishedReels.length) *
            10
        ) / 10
      : 0;

  return {
    totalViews,
    totalSubscribersGained,
    totalLikes,
    totalComments,
    totalRevenueUsd,
    avgRetentionPct,
    publishedCount: publishedReels.length,
    scheduledCount: filteredReels.filter((r) => r.status === 'scheduled').length,
    draftCount: filteredReels.filter((r) => r.status === 'draft').length,
  };
}

export function classifyCommentSentiment(text: string): CommentItem['sentiment'] {
  const lower = text.toLowerCase();
  if (
    /[?]|\b(how|what|where|when|which|can you|link please|drop the link|kaise|kya|kab|kahan|kaun|link|btao|batao)\b/.test(
      lower
    ) ||
    /(कैसे|क्या|कब|कहां|कहाँ|कौन|कितना|लिंक|बताओ)/.test(text)
  ) {
    return 'question';
  }
  if (
    /terrible|worst|fake|scam|hate|boring|bad|spam|clickbait|unsubscribe|bekar|bakwas|ghatiya/.test(
      lower
    ) ||
    /(बेकार|बकवास|फेक|घटिया|गलत)/.test(text)
  ) {
    return 'negative';
  }
  if (
    /love|awesome|great|fire|amazing|insane|best|subbed|subscribed|clean|helpful|wow|mast|badhiya|zabardast|shandar|kamal|superb|🔥|❤️|👏/.test(
      lower
    ) ||
    /(बढ़िया|मस्त|शानदार|कमाल|अच्छा|जबरदस्त|धन्यवाद|सब्सक्राइब)/.test(text)
  ) {
    return 'positive';
  }
  return 'neutral';
}

export function detectScheduleSlotConflict(
  existing: ReelProject[],
  candidateIso: string,
  excludeId?: string,
  minGapMinutes = 90
): ReelProject | null {
  const targetMs = new Date(candidateIso).getTime();
  if (Number.isNaN(targetMs)) return null;
  for (const reel of existing) {
    if (reel.id === excludeId || reel.status !== 'scheduled') continue;
    const otherMs = new Date(reel.scheduledAt).getTime();
    if (Math.abs(targetMs - otherMs) < minGapMinutes * 60 * 1000) {
      return reel;
    }
  }
  return null;
}

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.round(num));
}

export function formatTimecode(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = Math.floor(clamped % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

/**
 * Classifies a credential or config string by format without exposing the raw value.
 */
export function classifyYouTubeCredentialShape(value?: string):
  | 'empty'
  | 'api_key'
  | 'oauth_access_token'
  | 'oauth_client_id'
  | 'channel_id'
  | 'https_url'
  | 'handle'
  | 'unknown' {
  const v = (value ?? '').trim();
  if (!v || v.startsWith('MY_')) return 'empty';
  if (/^AIza[0-9A-Za-z_-]{20,}$/.test(v)) return 'api_key';
  if (/^ya29\.[0-9A-Za-z._-]+$/.test(v)) return 'oauth_access_token';
  if (/\.apps\.googleusercontent\.com$/i.test(v)) return 'oauth_client_id';
  if (/^UC[0-9A-Za-z_-]{20,}$/.test(v)) return 'channel_id';
  if (/^https:\/\//i.test(v)) return 'https_url';
  if (/^@[0-9A-Za-z._-]{2,}$/.test(v)) return 'handle';
  return 'unknown';
}

/**
 * Formats reel details into YouTube Data API v3 Shorts snippet + status metadata.
 * Enforces YouTube's rule that scheduled publishAt requires privacyStatus: 'private'.
 */
export function buildYouTubeUploadMetadata(
  reel: Pick<ReelProject, 'title' | 'description' | 'tags' | 'scheduledAt'>,
  defaultVisibility: 'public' | 'unlisted' | 'private' = 'public',
  nowMs = Date.now()
) {
  const rawTitle = reel.title.trim() || 'Untitled Short';
  const title = rawTitle.length > 100 ? `${rawTitle.slice(0, 97).trimEnd()}...` : rawTitle;

  const normalizedTags: string[] = [];
  let tagChars = 0;
  for (const tag of reel.tags) {
    const clean = tag.replace(/^#+/, '').trim().toLowerCase().replace(/\s+/g, '');
    if (clean.length < 2 || normalizedTags.includes(clean)) continue;
    if (normalizedTags.length >= 15) break;
    if (tagChars + clean.length > 460) break;
    normalizedTags.push(clean);
    tagChars += clean.length;
  }
  if (!normalizedTags.includes('shorts') && normalizedTags.length < 15) {
    normalizedTags.push('shorts');
  }

  const baseDesc = (reel.description || '').trim();
  const hasShortsTag = /#shorts\b/i.test(baseDesc);
  const hashLine = normalizedTags.slice(0, 6).map((t) => `#${t}`).join(' ');
  const description = [baseDesc, hasShortsTag ? '' : '#Shorts', hashLine]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4900);

  const scheduledDate = new Date(reel.scheduledAt);
  const isFutureSchedule = !Number.isNaN(scheduledDate.getTime()) && scheduledDate.getTime() > nowMs + 60_000;

  return {
    snippet: {
      title,
      description,
      tags: normalizedTags,
      categoryId: '28', // Science & Technology
    },
    status: {
      privacyStatus: isFutureSchedule ? ('private' as const) : defaultVisibility,
      selfDeclaredMadeForKids: false,
      ...(isFutureSchedule ? { publishAt: scheduledDate.toISOString() } : {}),
    },
  };
}

/**
 * Re-spaces scheduled reels chronologically so consecutive uploads maintain at least minGapMinutes.
 */
export function autoSpaceScheduleSlots(
  reels: ReelProject[],
  minGapMinutes = 120,
  nowMs = Date.now()
): { updatedReels: ReelProject[]; adjustedCount: number } {
  const gapMs = Math.max(90, minGapMinutes) * 60 * 1000;
  const scheduled = reels
    .filter((r) => r.status === 'scheduled')
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

  const newSlotById = new Map<string, string>();
  let adjustedCount = 0;
  let lastSlotMs = 0;

  for (let i = 0; i < scheduled.length; i++) {
    const reel = scheduled[i];
    const parsedMs = new Date(reel.scheduledAt).getTime();
    let targetMs = Number.isNaN(parsedMs) || parsedMs < nowMs + 30 * 60 * 1000
      ? nowMs + (i + 1) * gapMs
      : parsedMs;

    if (i > 0 && targetMs < lastSlotMs + gapMs) {
      targetMs = lastSlotMs + gapMs;
    }

    const targetIso = new Date(targetMs).toISOString();
    if (Math.abs(targetMs - (Number.isNaN(parsedMs) ? 0 : parsedMs)) > 60_000) {
      adjustedCount += 1;
    }
    newSlotById.set(reel.id, targetIso);
    lastSlotMs = targetMs;
  }

  return {
    updatedReels: reels.map((r) =>
      newSlotById.has(r.id) ? { ...r, scheduledAt: newSlotById.get(r.id)! } : r
    ),
    adjustedCount,
  };
}

const CAST_ORDER: AvatarId[] = ['nova', 'kai', 'mina', 'rex'];
const VOICE_BY_CHARACTER: Record<AvatarId, VoiceId> = {
  nova: 'Kore',
  kai: 'Puck',
  mina: 'Zephyr',
  rex: 'Fenrir',
};
const SHOT_SEQUENCE: CameraPreset[] = ['waist', 'closeup', 'dynamic', 'portrait'];
const MOVE_SEQUENCE: CameraMove[] = ['push_in', 'pan_right', 'pan_left', 'pull_out'];
const STAGE_SEQUENCE: StagePresetId[] = ['obsidian', 'editorial', 'cyclorama', 'skyline'];
const MOOD_SEQUENCE: SceneMood[] = ['confident', 'excited', 'thoughtful', 'warm', 'dramatic'];

/**
 * Splits a spoken reel/movie script (Hindi Devanagari danda, ?, !, ., or newlines)
 * into sequential cinematic 3D movie scenes with varied camera shots, smooth camera
 * moves, stage moods, and character assignments.
 */
export function buildLocalMovieStoryboard(
  script: string,
  primaryAvatar: Pick<AvatarConfig, 'id' | 'voice' | 'stage' | 'camera'>,
  language: ContentLanguage = 'hi-IN',
  multiCast = false
): MovieScene[] {
  const cleaned = script.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Split on Hindi danda (।), sentence punctuation, or line breaks while keeping beats cohesive
  const rawChunks = cleaned
    .split(/(?<=[।?!.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);

  // Merge tiny trailing fragments and support up to 16 continuous scenes for 1+ minute movies
  const beats: string[] = [];
  for (const chunk of rawChunks) {
    if (beats.length > 0 && chunk.split(/\s+/).length < 4) {
      beats[beats.length - 1] = `${beats[beats.length - 1]} ${chunk}`.trim();
    } else if (beats.length >= 16) {
      beats[beats.length - 1] = `${beats[beats.length - 1]} ${chunk}`.trim();
    } else {
      beats.push(chunk);
    }
  }

  if (beats.length === 0) beats.push(cleaned);

  const stageLabelsHi = [
    'ओपनिंग वॉक',
    'मुख्य कहानी',
    'पहला मोड़',
    'खोज दृश्य',
    'आगे की राह',
    'संघर्ष',
    'रहस्य उजागर',
    'क्लाइमैक्स',
    'समापन संदेश',
  ];
  const stageLabelsEn = [
    'Opening Walk',
    'Setup Beat',
    'First Turn',
    'Discovery',
    'Moving On',
    'Rising Stakes',
    'Big Reveal',
    'Climax',
    'Closing Beat',
  ];
  const dirHi = [
    'किरदार चलते हुए फ्रेम में आता है और दमदार शुरुआत करता है',
    'बातचीत के साथ कदम बढ़ाते हुए स्पष्ट इशारे करता है',
    'आस-पास देखते हुए अगले सुराग की ओर बढ़ता है',
    'प्रॉप की ओर इशारा करते हुए रहस्य समझाता है',
    'सोचते हुए टहलता है और सवाल उठाता है',
    'तेज़ गति से काम करते हुए तनाव बढ़ाता है',
    'जश्न और आत्मविश्वास के साथ समाधान दिखाता है',
  ];
  const dirEn = [
    'Character walks smoothly into frame delivering the opening hook',
    'Explains the plot while gesturing naturally toward the scene prop',
    'Walks across the set seamlessly as the camera tracks alongside',
    'Scans the surroundings cautiously searching for the next clue',
    'Paces thoughtfully with hand to chin during the turning point',
    'Works actively with energized pacing as stakes rise',
    'Celebrates the breakthrough before gliding into the closing beat',
  ];

  const ACTION_SEQUENCE: CharacterAction[] = [
    'walk_in',
    'point_explain',
    'walk_across',
    'look_around',
    'think',
    'work_desk',
    'jog',
    'celebrate',
    'walk_out',
  ];
  const WALK_DIR_SEQUENCE: WalkDirection[] = ['left_to_right', 'right_to_left', 'to_camera', 'left_to_right'];
  const SEAMLESS_TX_SEQUENCE: TransitionStyle[] = [
    'seamless_glide',
    'whip_pan',
    'crossfade',
    'light_wipe',
    'zoom_through',
  ];

  const primaryIdx = Math.max(0, CAST_ORDER.indexOf(primaryAvatar.id));
  const primaryStageIdx = Math.max(0, STAGE_SEQUENCE.indexOf(primaryAvatar.stage));

  return beats.map((dialogue, idx) => {
    const characterId: AvatarId = multiCast
      ? CAST_ORDER[(primaryIdx + idx) % CAST_ORDER.length]
      : primaryAvatar.id;
    const voice: VoiceId = multiCast
      ? VOICE_BY_CHARACTER[characterId]
      : primaryAvatar.voice;
    const camera: CameraPreset =
      idx === 0
        ? 'waist'
        : idx === beats.length - 1
          ? 'portrait'
          : SHOT_SEQUENCE[idx % SHOT_SEQUENCE.length];
    const stage: StagePresetId = multiCast
      ? STAGE_SEQUENCE[(primaryStageIdx + idx) % STAGE_SEQUENCE.length]
      : idx % 2 === 0
        ? primaryAvatar.stage
        : STAGE_SEQUENCE[(primaryStageIdx + 1) % STAGE_SEQUENCE.length];
    const cameraMove: CameraMove = MOVE_SEQUENCE[idx % MOVE_SEQUENCE.length];
    const mood: SceneMood =
      idx === 0
        ? 'confident'
        : idx === beats.length - 1
          ? 'warm'
          : MOOD_SEQUENCE[idx % MOOD_SEQUENCE.length];
    const words = dialogue.split(/\s+/).filter(Boolean).length;
    const wps = language === 'en-US' ? 2.6 : 2.35;
    const durationSec = Math.max(4, Math.min(20, Math.round(words / wps)));
    const labels = language === 'en-US' ? stageLabelsEn : stageLabelsHi;
    const dirs = language === 'en-US' ? dirEn : dirHi;

    const PROP_SEQUENCE: SetPropPreset[] = ['desk_mic', 'holo_screen', 'neon_city', 'bookshelf'];
    const secondaryCharacterId: AvatarId | undefined =
      multiCast && beats.length > 1 && idx % 2 === 1
        ? CAST_ORDER[(CAST_ORDER.indexOf(characterId) + 1) % CAST_ORDER.length]
        : undefined;
    const shotType: MovieShotType =
      secondaryCharacterId ? (idx % 4 === 1 ? 'two_shot' : 'over_shoulder') : 'solo';
    const propPreset: SetPropPreset = PROP_SEQUENCE[idx % PROP_SEQUENCE.length];
    const action: CharacterAction =
      idx === 0
        ? 'walk_in'
        : idx === beats.length - 1
          ? 'wave'
          : ACTION_SEQUENCE[idx % ACTION_SEQUENCE.length];
    const walkDirection: WalkDirection = WALK_DIR_SEQUENCE[idx % WALK_DIR_SEQUENCE.length];
    const transitionIn: TransitionStyle =
      idx === 0 ? 'seamless_glide' : SEAMLESS_TX_SEQUENCE[idx % SEAMLESS_TX_SEQUENCE.length];
    const continuityNote =
      idx === 0
        ? 'Opening continuous establishing walk'
        : `Flows seamlessly from Scene ${idx} via ${transitionIn.replace('_', ' ')}`;

    return {
      id: `scene-${idx + 1}`,
      title: labels[Math.min(idx, labels.length - 1)],
      dialogue,
      stageDirection: dirs[Math.min(idx, dirs.length - 1)],
      characterId,
      secondaryCharacterId,
      shotType,
      propPreset,
      action,
      secondaryAction: secondaryCharacterId && (action === 'walk_in' || action === 'walk_across') ? action : 'idle_talk',
      walkDirection,
      transitionIn,
      continuityNote,
      voice,
      stage,
      camera,
      cameraMove,
      mood,
      durationSec,
    };
  });
}

export function getTotalMovieDuration(scenes: MovieScene[]): number {
  if (!scenes || scenes.length === 0) return 0;
  return scenes.reduce((sum, s) => sum + Math.max(2, s.durationSec || 4), 0);
}

export function getActiveMovieScene(
  scenes: MovieScene[],
  timeSec: number
): {
  scene: MovieScene;
  index: number;
  startSec: number;
  endSec: number;
  localTimeSec: number;
  progress: number;
} | null {
  if (!scenes || scenes.length === 0) return null;
  let cursor = 0;
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const dur = Math.max(2, scene.durationSec || 4);
    const startSec = cursor;
    const endSec = cursor + dur;
    if (timeSec < endSec || i === scenes.length - 1) {
      const clampedLocal = Math.max(0, Math.min(dur, timeSec - startSec));
      return {
        scene,
        index: i,
        startSec,
        endSec,
        localTimeSec: clampedLocal,
        progress: dur > 0 ? clampedLocal / dur : 0,
      };
    }
    cursor = endSec;
  }
  return null;
}

/**
 * Formats milliseconds into a compact HH:MM:SS or MM:SS countdown string.
 */
export function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Produces a clean safe .webm download filename for rendered Auto-Pilot movies.
 */
export function buildAutoPilotFilename(title: string, quality: 'hd_1080p' | 'uhd_4k'): string {
  const slug = (title || 'zedcom-auto-movie')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 44);
  const q = quality === 'uhd_4k' ? '4k' : '1080p';
  return `${slug || 'zedcom-auto-movie'}-${q}.webm`;
}

/**
 * Converts a browser Blob into a raw base64 string (without data URI prefix).
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to encode rendered video for upload.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * Computes data-driven story recommendations from tracked reel metrics so Auto-Pilot
 * improves future genres, languages, and hooks automatically.
 */
export function computeStoryPerformanceInsights(reels: ReelProject[]): StoryPerformanceInsights {
  const tracked = reels.filter((r) => r.views > 0 || r.status === 'published');
  if (tracked.length === 0) {
    return {
      analyzedCount: 0,
      topGenre: null,
      topLanguage: null,
      avgRetentionPct: 0,
      avgEngagementPct: 0,
      genreRankings: [],
      winningHookTip: 'Open with a surprising visual tension or question inside the first 2.5 seconds.',
      recommendationSummary: 'No published performance history yet — prioritize high-curiosity 3-second hooks.',
    };
  }

  const byGenre = new Map<string, { count: number; totalViews: number; totalScore: number }>();
  const byLang = new Map<ContentLanguage, number>();
  let retentionSum = 0;
  let engagementSum = 0;
  let topReel = tracked[0];
  let bestReelScore = -1;

  for (const r of tracked) {
    const genreKey = (r.storyPlot?.genre || r.niche || 'general').toLowerCase().trim();
    const engPct = r.views > 0 ? ((r.likes + r.comments * 2 + r.shares * 3) / r.views) * 100 : 0;
    const ret = r.avgRetentionPct || 0;
    const score = Math.round(ret * 0.55 + Math.min(100, engPct * 4) * 0.3 + Math.min(100, Math.log10(Math.max(10, r.views)) * 18) * 0.15);

    retentionSum += ret;
    engagementSum += engPct;

    const bucket = byGenre.get(genreKey) || { count: 0, totalViews: 0, totalScore: 0 };
    bucket.count += 1;
    bucket.totalViews += r.views;
    bucket.totalScore += score;
    byGenre.set(genreKey, bucket);

    const langKey: ContentLanguage = r.language || r.avatar.language || 'hi-IN';
    byLang.set(langKey, (byLang.get(langKey) || 0) + score);

    if (score > bestReelScore) {
      bestReelScore = score;
      topReel = r;
    }
  }

  const genreRankings = [...byGenre.entries()]
    .map(([genre, v]) => ({
      genre,
      count: v.count,
      avgScore: Math.round(v.totalScore / v.count),
      avgViews: Math.round(v.totalViews / v.count),
    }))
    .sort((a, b) => b.avgScore - a.avgScore);

  const topLangEntry = [...byLang.entries()].sort((a, b) => b[1] - a[1])[0];
  const topGenre = genreRankings[0]?.genre || null;
  const avgRetentionPct = Math.round((retentionSum / tracked.length) * 10) / 10;
  const avgEngagementPct = Math.round((engagementSum / tracked.length) * 10) / 10;
  const hookWords = (topReel.hook || topReel.title || '').split(/\s+/).filter(Boolean).length;
  const winningHookTip =
    hookWords <= 14
      ? `Short punchy hooks (~${Math.max(6, hookWords)} words) like "${topReel.title.slice(0, 40)}" perform best on your channel.`
      : `Mirror the curiosity framing of your top performer "${topReel.title.slice(0, 40)}" in fewer than 14 words.`;

  const recommendationSummary = `Top performing genre: ${topGenre || 'mixed'} (avg retention ${avgRetentionPct}%, avg engagement ${avgEngagementPct}%). ${winningHookTip}`;

  return {
    analyzedCount: tracked.length,
    topGenre,
    topLanguage: topLangEntry ? topLangEntry[0] : null,
    avgRetentionPct,
    avgEngagementPct,
    genreRankings: genreRankings.slice(0, 4),
    winningHookTip,
    recommendationSummary,
  };
}

/**
 * Escapes a single CSV cell per RFC 4180 and neutralizes spreadsheet formula injection.
 */
function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface AnalyticsCsvInput {
  platform: 'all' | SocialPlatform;
  summary: {
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    totalSubscribersGained: number;
    totalRevenueUsd: number;
    avgRetentionPct: number;
  };
  monetization: {
    subscribers: number;
    shortsViews90d: number;
    watchHours365d: number;
    subTarget: number;
    shortsViewTarget: number;
    watchHourTarget: number;
    subscriberPct: number;
    shortsViewsPct: number;
    watchHoursPct: number;
    eligible: boolean;
    estMonthlyRevenueUsd: number;
  };
  history: AnalyticsPoint[];
  reels: ReelProject[];
  generatedAtIso?: string;
}

/**
 * Builds a UTF-8 CSV report containing channel analytics KPIs, YPP monetization
 * milestones, daily views/revenue trajectory, and published reel performance.
 */
export function buildAnalyticsCsvReport(input: AnalyticsCsvInput): string {
  const { platform, summary, monetization, history, reels } = input;
  const generatedAt = input.generatedAtIso || new Date().toISOString();
  const channelLabel =
    platform === 'all'
      ? 'All Channels'
      : platform.charAt(0).toUpperCase() + platform.slice(1);

  const row = (cells: Array<string | number | boolean | null | undefined>) =>
    cells.map(escapeCsvCell).join(',');

  const lines: string[] = [];

  lines.push(row(['ZEDCOM VideoAgent AI - Channel Analytics & Monetization Report']));
  lines.push(row(['Channel Filter', channelLabel]));
  lines.push(row(['Generated At (UTC)', generatedAt]));
  lines.push('');

  lines.push(row(['SECTION 1: CHANNEL SUMMARY (14D)']));
  lines.push(row(['Metric', 'Value', 'Notes']));
  lines.push(row(['Total Views (14d)', summary.totalViews, `${summary.avgRetentionPct}% avg retention`]));
  lines.push(row(['New Subscribers', summary.totalSubscribersGained, 'Cross-channel net growth']));
  lines.push(row(['Likes', summary.totalLikes, '']));
  lines.push(row(['Comments', summary.totalComments, '']));
  lines.push(row(['Average Retention (%)', summary.avgRetentionPct, '']));
  lines.push(row(['Estimated Ad Revenue (USD)', summary.totalRevenueUsd.toFixed(2), '$0.24 blended Shorts RPM']));
  lines.push('');

  lines.push(row(['SECTION 2: MONETIZATION READINESS (YOUTUBE PARTNER PROGRAM)']));
  lines.push(row(['Milestone', 'Current', 'Target', 'Progress (%)']));
  lines.push(row(['Subscribers', monetization.subscribers, monetization.subTarget, monetization.subscriberPct]));
  lines.push(row(['Shorts Views (90d)', monetization.shortsViews90d, monetization.shortsViewTarget, monetization.shortsViewsPct]));
  lines.push(row(['Watch Hours (365d)', monetization.watchHours365d, monetization.watchHourTarget, monetization.watchHoursPct]));
  lines.push(row(['YPP Eligible', monetization.eligible, '', '']));
  lines.push(row(['Projected Monthly Shorts Payout (USD)', monetization.estMonthlyRevenueUsd.toFixed(2), '', '']));
  lines.push('');

  lines.push(row(['SECTION 3: DAILY TRAJECTORY']));
  lines.push(
    row([
      'Date',
      `${channelLabel} Views`,
      'All Channels Views',
      'YouTube Views',
      'Instagram Views',
      'Facebook Views',
      'Subscribers',
      'Likes',
      'Comments',
      'Revenue (USD)',
    ])
  );
  for (const pt of history) {
    const filteredViews =
      platform === 'youtube'
        ? pt.youtubeViews
        : platform === 'instagram'
          ? pt.instagramViews
          : platform === 'facebook'
            ? pt.facebookViews
            : pt.views;
    lines.push(
      row([
        pt.date,
        filteredViews,
        pt.views,
        pt.youtubeViews,
        pt.instagramViews,
        pt.facebookViews,
        pt.subscribers,
        pt.likes,
        pt.comments,
        pt.revenueUsd.toFixed(2),
      ])
    );
  }
  lines.push('');

  lines.push(row(['SECTION 4: PUBLISHED REEL PERFORMANCE']));
  lines.push(
    row([
      'Reel Title',
      'Channels',
      'Status',
      'Views',
      'Likes',
      'Comments',
      'Shares',
      'Subscribers Gained',
      'Retention (%)',
      'Viral Score',
    ])
  );
  for (const r of reels) {
    lines.push(
      row([
        r.title,
        r.platforms.join(', '),
        r.status,
        r.views,
        r.likes,
        r.comments,
        r.shares,
        r.subscribersGained,
        r.avgRetentionPct.toFixed(1),
        r.viralScore,
      ])
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export const DEFAULT_AUDIO_MIX: AudioMixConfig = {
  trackId: 'none',
  musicVolume: 0.28,
  voiceVolume: 1.0,
  autoDuck: true,
  muted: false,
  fadeInSec: 1.0,
  fadeOutSec: 1.8,
};

/**
 * Computes effective background instrumental gain at timeSec (0..1),
 * applying master volume, mute, smooth fade-in/out ramps, and voiceover auto-ducking.
 */
export function computeMusicGainAtTime(
  mix: AudioMixConfig,
  timeSec: number,
  durationSec: number,
  isVoiceActive: boolean
): number {
  if (mix.muted || mix.trackId === 'none') return 0;
  const base = Math.max(0, Math.min(1, mix.musicVolume));
  if (base <= 0) return 0;
  const dur = Math.max(0.1, durationSec);
  const t = Math.max(0, Math.min(dur, timeSec));

  let env = 1;
  const fadeIn = Math.max(0, Math.min(dur * 0.45, mix.fadeInSec));
  if (fadeIn > 0 && t < fadeIn) {
    env = Math.min(env, t / fadeIn);
  }
  const fadeOut = Math.max(0, Math.min(dur * 0.45, mix.fadeOutSec));
  if (fadeOut > 0 && t > dur - fadeOut) {
    env = Math.min(env, (dur - t) / fadeOut);
  }

  const duckFactor = mix.autoDuck && isVoiceActive ? 0.38 : 1.0;
  return Math.max(0, Math.min(1, base * env * duckFactor));
}

/**
 * Generates deterministic pseudo-waveform bar heights (0.12..1.0) reflecting
 * an instrumental preset's groove and the configured fade-in/fade-out envelope.
 */
export function buildMusicWaveformBars(
  seedKey: string,
  count: number,
  fadeInSec: number,
  fadeOutSec: number,
  durationSec: number
): number[] {
  const n = Math.max(8, Math.min(96, Math.round(count)));
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i++) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const dur = Math.max(1, durationSec);
  const bars: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n) * dur;
    hash = Math.imul(hash ^ (i + 17), 16777619);
    const rand = ((hash >>> 0) % 1000) / 1000;
    const pulse = 0.55 + 0.45 * Math.abs(Math.sin((i / n) * Math.PI * 6));
    let amp = (0.35 + rand * 0.65) * pulse;
    if (fadeInSec > 0 && t < fadeInSec) {
      amp *= Math.max(0.18, t / fadeInSec);
    }
    if (fadeOutSec > 0 && t > dur - fadeOutSec) {
      amp *= Math.max(0.18, (dur - t) / fadeOutSec);
    }
    bars.push(Math.max(0.12, Math.min(1, Number(amp.toFixed(3)))));
  }
  return bars;
}
