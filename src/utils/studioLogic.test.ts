import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoSpaceScheduleSlots,
  buildAnalyticsCsvReport,
  buildAutoPilotFilename,
  buildCaptionCues,
  buildLocalMovieStoryboard,
  buildMusicWaveformBars,
  buildYouTubeUploadMetadata,
  calculateMonetizationProgress,
  classifyCommentSentiment,
  classifyYouTubeCredentialShape,
  computeKaraokeWordTimings,
  computeMusicGainAtTime,
  computeProceduralLipSync,
  computeStoryPerformanceInsights,
  countSpokenSyllables,
  DEFAULT_AUDIO_MIX,
  detectScheduleSlotConflict,
  estimateScriptDurationSec,
  formatCompactNumber,
  formatCountdownMs,
  formatTimecode,
  getActiveMovieScene,
  getTotalMovieDuration,
  scoreTagsForReach,
} from './studioLogic';
import { SEED_REELS } from '../data/seedData';

test('buildCaptionCues chunks scripts into non-overlapping timed cues', () => {
  const script = 'Stop paying sixty dollars a month for tools that run free locally right now.';
  const cues = buildCaptionCues(script, 12);
  assert.ok(cues.length >= 2);
  assert.equal(cues[0].startSec, 0);
  assert.equal(cues[cues.length - 1].endSec, 12);
  for (let i = 1; i < cues.length; i++) {
    assert.ok(cues[i].startSec >= cues[i - 1].endSec - 0.02);
  }
});

test('estimateScriptDurationSec clamps minimum duration and handles Hindi cadence', () => {
  assert.equal(estimateScriptDurationSec(''), 0);
  assert.equal(estimateScriptDurationSec('Quick hook'), 5);
  assert.ok(estimateScriptDurationSec('word '.repeat(60), 'en-US') >= 20);
  assert.ok(
    estimateScriptDurationSec('शब्द '.repeat(48), 'hi-IN') >
      estimateScriptDurationSec('word '.repeat(48), 'en-US')
  );
});

test('countSpokenSyllables and computeProceduralLipSync handle Hindi Devanagari and song mode', () => {
  assert.equal(computeProceduralLipSync(1.5, false, 'नमस्ते दोस्तों'), 0.04);
  const hindiSyllables = countSpokenSyllables('नमस्ते दोस्तों आज की नई रील देखिए');
  assert.ok(hindiSyllables >= 8, `expected >= 8 Hindi syllables, got ${hindiSyllables}`);
  const talkVal = computeProceduralLipSync(1.23, true, 'नमस्ते दोस्तों आज की नई रील', 'talk');
  const songVal = computeProceduralLipSync(1.23, true, 'सुबह से शाम अब टेंशन छोड़ो', 'song');
  assert.ok(talkVal >= 0.08 && talkVal <= 1);
  assert.ok(songVal >= 0.18 && songVal <= 1);
});

test('scoreTagsForReach rewards shorts tags, count, Unicode Hindi keywords, and punchy hooks', () => {
  const strong = scoreTagsForReach(
    ['ai', 'shorts', 'tools', 'laptop', 'automation', 'creator'],
    'Local AI Tools on Your Laptop',
    'Stop paying monthly fees for AI tools that run offline.'
  );
  const hindi = scoreTagsForReach(
    ['hindishorts', 'टेक', 'reelsindia', 'ai', 'वायरल', 'shorts'],
    'हिंदी टेक वायरल टिप्स',
    'हर महीने पांच हजार रुपये देना बंद कीजिए, ये AI टूल्स फ्री हैं।'
  );
  const weak = scoreTagsForReach(['x'], 'Local AI Tools', 'Hi');
  assert.ok(strong.score > weak.score);
  assert.ok(strong.score >= 85);
  assert.ok(hindi.score >= 85, `expected hindi score >= 85, got ${hindi.score}`);
  assert.ok(weak.feedback.length >= 2);
});

test('calculateMonetizationProgress tracks YPP eligibility accurately', () => {
  const pre = calculateMonetizationProgress({
    subscribers: 850,
    shortsViews90d: 4_000_000,
    watchHours365d: 1800,
  });
  assert.equal(pre.eligible, false);
  assert.equal(pre.subscriberPct, 85);
  assert.equal(pre.shortsViewsPct, 40);

  const post = calculateMonetizationProgress({
    subscribers: 1400,
    shortsViews90d: 11_000_000,
    watchHours365d: 1200,
  });
  assert.equal(post.eligible, true);
});

test('classifyCommentSentiment distinguishes English and Hindi/Hinglish comments', () => {
  assert.equal(classifyCommentSentiment('Which laptop works best for this?'), 'question');
  assert.equal(classifyCommentSentiment('This tutorial is awesome and clean!'), 'positive');
  assert.equal(classifyCommentSentiment('Total scam and boring clickbait'), 'negative');
  assert.equal(classifyCommentSentiment('भाई यह ऐप कैसे काम करता है'), 'question');
  assert.equal(classifyCommentSentiment('बहुत बढ़िया और शानदार वीडियो'), 'positive');
  assert.equal(classifyCommentSentiment('बिल्कुल बेकार है'), 'negative');
});

test('detectScheduleSlotConflict catches scheduled reels within minimum gap', () => {
  const scheduled = SEED_REELS.find((r) => r.status === 'scheduled');
  assert.ok(scheduled);
  const closeIso = new Date(new Date(scheduled.scheduledAt).getTime() + 30 * 60 * 1000).toISOString();
  const farIso = new Date(new Date(scheduled.scheduledAt).getTime() + 5 * 3600 * 1000).toISOString();
  assert.ok(detectScheduleSlotConflict(SEED_REELS, closeIso));
  assert.equal(detectScheduleSlotConflict(SEED_REELS, farIso), null);
});

test('formatCompactNumber and formatTimecode format values cleanly', () => {
  assert.equal(formatCompactNumber(184200), '184.2K');
  assert.equal(formatCompactNumber(2_500_000), '2.5M');
  assert.equal(formatTimecode(65), '01:05');
});

test('classifyYouTubeCredentialShape identifies misplaced YouTube secrets accurately', () => {
  assert.equal(classifyYouTubeCredentialShape(''), 'empty');
  assert.equal(classifyYouTubeCredentialShape('AIzaSyFakeKeyValueForUnitTest12345'), 'api_key');
  assert.equal(classifyYouTubeCredentialShape('ya29.a0AbcDefGhi'), 'oauth_access_token');
  assert.equal(
    classifyYouTubeCredentialShape('12345-abc.apps.googleusercontent.com'),
    'oauth_client_id'
  );
  assert.equal(classifyYouTubeCredentialShape('UC1234567890abcdefghij'), 'channel_id');
  assert.equal(classifyYouTubeCredentialShape('https://www.googleapis.com/youtube/v3'), 'https_url');
  assert.equal(classifyYouTubeCredentialShape('@zedcomai'), 'handle');
});

test('buildYouTubeUploadMetadata enforces title limits, #Shorts tag, and private publishAt', () => {
  const now = Date.UTC(2026, 11, 25, 16, 0, 0);
  const future = new Date(now + 4 * 3600 * 1000).toISOString();
  const meta = buildYouTubeUploadMetadata(
    {
      title: 'A'.repeat(120),
      description: 'Quick local AI stack breakdown.',
      tags: ['ai', 'automation', 'ai', 'creator'],
      scheduledAt: future,
    },
    'public',
    now
  );
  assert.ok(meta.snippet.title.length <= 100);
  assert.ok(meta.snippet.tags.includes('shorts'));
  assert.ok(meta.snippet.description.includes('#Shorts'));
  assert.equal(meta.status.privacyStatus, 'private');
  assert.equal(meta.status.publishAt, future);
});

test('autoSpaceScheduleSlots eliminates overlapping scheduled reels', () => {
  const now = Date.UTC(2026, 11, 25, 16, 0, 0);
  const baseIso = new Date(now + 3 * 3600 * 1000).toISOString();
  const clashIso = new Date(now + 3.25 * 3600 * 1000).toISOString();
  const sample = [
    { ...SEED_REELS[0], id: 'r1', status: 'scheduled' as const, scheduledAt: baseIso },
    { ...SEED_REELS[0], id: 'r2', status: 'scheduled' as const, scheduledAt: clashIso },
  ];
  const { updatedReels, adjustedCount } = autoSpaceScheduleSlots(sample, 120, now);
  assert.ok(adjustedCount >= 1);
  assert.equal(detectScheduleSlotConflict(updatedReels, updatedReels[0].scheduledAt, 'r1', 90), null);
});

test('buildLocalMovieStoryboard splits Hindi Devanagari script into directed scenes and supports multi-cast', () => {
  const script =
    'यह कहानी एक नए भारत की है। पहला दृश्य दिल्ली से शुरू होता है। दूसरा दृश्य बेंगलुरु की टेक लैब दिखाता है। अभी चैनल को सब्सक्राइब करें।';
  const solo = buildLocalMovieStoryboard(
    script,
    { id: 'nova', voice: 'Kore', stage: 'obsidian', camera: 'waist' },
    'hi-IN',
    false
  );
  assert.equal(solo.length, 4);
  assert.ok(solo.every((s) => s.characterId === 'nova'));
  assert.ok(getTotalMovieDuration(solo) >= 12);

  const cast = buildLocalMovieStoryboard(
    script,
    { id: 'nova', voice: 'Kore', stage: 'obsidian', camera: 'waist' },
    'hi-IN',
    true
  );
  assert.equal(new Set(cast.map((s) => s.characterId)).size, 4);

  const mid = getActiveMovieScene(cast, cast[0].durationSec + 0.5);
  assert.ok(mid);
  assert.equal(mid.index, 1);
  assert.equal(mid.scene.characterId, 'kai');
  assert.ok(mid.progress > 0 && mid.progress < 1);
});

test('computeKaraokeWordTimings tracks spoken, active, and upcoming words accurately', () => {
  const empty = computeKaraokeWordTimings('', 0, 2, 0.5);
  assert.equal(empty.words.length, 0);
  assert.equal(empty.activeIndex, -1);

  const en = computeKaraokeWordTimings('Stop scrolling right now!', 0, 4, 0.05);
  assert.equal(en.words.length, 4);
  assert.equal(en.activeIndex, 0);
  assert.equal(en.words[0].state, 'active');
  assert.equal(en.words[1].state, 'upcoming');

  const mid = computeKaraokeWordTimings('आज हर क्रिएटर यही बदल रहा है।', 2, 7, 5);
  assert.ok(mid.activeIndex >= 1 && mid.activeIndex < mid.words.length);
  assert.equal(mid.words[0].state, 'spoken');
  assert.equal(mid.words[mid.activeIndex].state, 'active');
  assert.ok(mid.words[mid.activeIndex].progress >= 0 && mid.words[mid.activeIndex].progress <= 1);

  const end = computeKaraokeWordTimings('Subscribe for more Shorts', 0, 3, 4);
  assert.equal(end.activeIndex, 3);
  assert.equal(end.words[0].state, 'spoken');
  assert.equal(end.words[3].state, 'active');
});

test('formatCountdownMs and buildAutoPilotFilename produce clean Auto-Pilot outputs', () => {
  assert.equal(formatCountdownMs(0), '00:00');
  assert.equal(formatCountdownMs(65_000), '01:05');
  assert.equal(formatCountdownMs(3_661_000), '01:01:01');
  assert.equal(
    buildAutoPilotFilename('Future of AI in India! #Shorts', 'hd_1080p'),
    'future-of-ai-in-india-shorts-1080p.webm'
  );
  assert.equal(buildAutoPilotFilename('!!!', 'uhd_4k'), 'zedcom-auto-movie-4k.webm');
});

test('multi-cast storyboard assigns two-character dialogue shots and set props', () => {
  const script =
    'Kai notices a hidden glowing wire beneath the city. Nova warns him that it could shut down every tower. Together they flip the amber switch. Overnight ten million windows turn warm gold.';
  const scenes = buildLocalMovieStoryboard(
    script,
    { id: 'kai', voice: 'Puck', stage: 'obsidian', camera: 'waist' },
    'en-US',
    true
  );
  assert.equal(scenes.length, 4);
  const twoChar = scenes.find((s) => s.shotType === 'two_shot' || s.shotType === 'over_shoulder');
  assert.ok(twoChar);
  assert.ok(twoChar.secondaryCharacterId && twoChar.secondaryCharacterId !== twoChar.characterId);
  assert.ok(scenes.every((s) => Boolean(s.propPreset)));
});

test('computeStoryPerformanceInsights ranks genres and extracts winning hook tips', () => {
  const empty = computeStoryPerformanceInsights([
    { ...SEED_REELS[0], status: 'draft', views: 0 },
  ]);
  assert.equal(empty.analyzedCount, 0);

  const sample = [
    {
      ...SEED_REELS[0],
      id: 'p1',
      status: 'published' as const,
      title: 'The Amber Clip Mystery',
      hook: 'One tiny amber clip woke an entire city.',
      niche: 'sci-fi',
      views: 42000,
      likes: 4100,
      comments: 320,
      shares: 480,
      avgRetentionPct: 86,
    },
    {
      ...SEED_REELS[0],
      id: 'p2',
      status: 'published' as const,
      title: 'Quick Desk Tip',
      hook: 'Try changing this small desk setting for better sound quality today.',
      niche: 'tech',
      views: 1500,
      likes: 40,
      comments: 5,
      shares: 4,
      avgRetentionPct: 48,
    },
  ];
  const insights = computeStoryPerformanceInsights(sample);
  assert.equal(insights.analyzedCount, 2);
  assert.equal(insights.topGenre, 'sci-fi');
  assert.ok(insights.avgRetentionPct > 60);
  assert.ok(insights.genreRankings.length === 2);
  assert.ok(insights.recommendationSummary.includes('sci-fi'));
});

test('long-form storyboard builds 8+ interconnected scenes with actions, walk paths, and seamless transitions', () => {
  const longScript = [
    'Kai walks into the quiet midnight lab searching for a mysterious blue signal.',
    'Nova points at the floating holo screen humming softly in the corner.',
    'Together they walk across the skyline terrace watching tiny drones circle overhead.',
    'Kai stops and thinks carefully about the message flashing inside the drone light.',
    'Mina runs up carrying a glowing bronze key found near the old clock tower.',
    'They work quickly at the desk console decoding the encrypted coordinates.',
    'Every streetlight outside shifts warm gold as the secret bridge powers on.',
    'Rex waves from across the glowing corridor urging the team to hurry.',
    'With a final twist of the key the entire city network awakens in harmony.',
    'The friends celebrate their discovery and welcome viewers to the next chapter.',
  ].join(' ');

  const scenes = buildLocalMovieStoryboard(
    longScript,
    { id: 'kai', voice: 'Puck', stage: 'obsidian', camera: 'waist' },
    'en-US',
    true
  );

  assert.ok(scenes.length >= 8, `expected >= 8 scenes, got ${scenes.length}`);
  assert.equal(scenes[0].action, 'walk_in');
  assert.ok(scenes.every((s) => Boolean(s.action)));
  assert.ok(scenes.every((s) => Boolean(s.walkDirection)));
  assert.ok(scenes.every((s) => Boolean(s.transitionIn)));
  assert.ok(scenes.every((s) => Boolean(s.continuityNote)));
  assert.ok(scenes.some((s) => s.transitionIn !== 'cut' && s.transitionIn !== 'dip_black'));
  assert.ok(getTotalMovieDuration(scenes) >= 40);
});

test('buildAnalyticsCsvReport formats sections, quotes commas, and guards formula cells', () => {
  const csv = buildAnalyticsCsvReport({
    platform: 'youtube',
    summary: {
      totalViews: 50000,
      totalLikes: 3200,
      totalComments: 180,
      totalSubscribersGained: 420,
      totalRevenueUsd: 12.5,
      avgRetentionPct: 74.2,
    },
    monetization: {
      subscribers: 8525,
      shortsViews90d: 200000,
      watchHours365d: 3180,
      subTarget: 1000,
      shortsViewTarget: 10_000_000,
      watchHourTarget: 4000,
      subscriberPct: 100,
      shortsViewsPct: 2,
      watchHoursPct: 79.5,
      eligible: false,
      estMonthlyRevenueUsd: 16,
    },
    history: [
      {
        date: 'Dec 28',
        views: 5000,
        subscribers: 40,
        likes: 320,
        comments: 18,
        revenueUsd: 1.2,
        youtubeViews: 3000,
        instagramViews: 1500,
        facebookViews: 500,
      },
    ],
    reels: [
      {
        ...SEED_REELS[0],
        title: '=SUM(1,2), "AI" Short',
        platforms: ['youtube'],
        status: 'published',
        views: 12000,
        likes: 900,
        comments: 45,
        shares: 30,
        subscribersGained: 85,
        avgRetentionPct: 81.4,
        viralScore: 91,
      },
    ],
    generatedAtIso: '2026-12-28T06:50:00.000Z',
  });

  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Channel Filter,Youtube'));
  assert.ok(csv.includes('SECTION 1: CHANNEL SUMMARY (14D)'));
  assert.ok(csv.includes('SECTION 2: MONETIZATION READINESS (YOUTUBE PARTNER PROGRAM)'));
  assert.ok(csv.includes('SECTION 3: DAILY TRAJECTORY'));
  assert.ok(csv.includes('Dec 28,3000,5000,3000,1500,500,40,320,18,1.20'));
  assert.ok(csv.includes('SECTION 4: PUBLISHED REEL PERFORMANCE'));
  assert.ok(csv.includes('"\'=SUM(1,2), ""AI"" Short"'));
});

test('computeMusicGainAtTime applies mute, fade ramps, and voiceover auto-ducking', () => {
  const mix = {
    ...DEFAULT_AUDIO_MIX,
    trackId: 'tech_pulse' as const,
    musicVolume: 0.5,
    fadeInSec: 2,
    fadeOutSec: 2,
    autoDuck: true,
    muted: false,
  };
  assert.equal(computeMusicGainAtTime({ ...mix, muted: true }, 5, 20, false), 0);
  assert.equal(computeMusicGainAtTime({ ...mix, trackId: 'none' }, 5, 20, false), 0);
  assert.equal(computeMusicGainAtTime(mix, 0, 20, false), 0);
  assert.ok(Math.abs(computeMusicGainAtTime(mix, 1, 20, false) - 0.25) < 0.001);
  assert.ok(Math.abs(computeMusicGainAtTime(mix, 10, 20, false) - 0.5) < 0.001);
  assert.ok(Math.abs(computeMusicGainAtTime(mix, 10, 20, true) - 0.19) < 0.001);
  assert.ok(Math.abs(computeMusicGainAtTime(mix, 19, 20, false) - 0.25) < 0.001);
  assert.equal(computeMusicGainAtTime(mix, 20, 20, false), 0);
});

test('buildMusicWaveformBars returns deterministic normalized envelope bars', () => {
  const a = buildMusicWaveformBars('tech_pulse-118', 32, 2, 2, 20);
  const b = buildMusicWaveformBars('tech_pulse-118', 32, 2, 2, 20);
  assert.equal(a.length, 32);
  assert.deepEqual(a, b);
  assert.ok(a.every((v) => v >= 0.12 && v <= 1));
  assert.ok(a[0] <= a[15]);
});
