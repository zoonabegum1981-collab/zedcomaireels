import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_REELS } from '../data/seedData';
import {
  buildProjectJsonArtifact,
  buildSeoPackArtifact,
  buildSrtArtifact,
  buildStoryboardArtifact,
  buildVttArtifact,
  formatArtifactBytes,
  generateFreeArtifactBundle,
} from './artifacts';

const sampleReel = {
  ...SEED_REELS[0],
  audioBase64: 'AAAABBBB',
  movieScenes: [
    {
      id: 'sc-1',
      title: 'Opening Hook',
      dialogue: 'Namaste dosto! Welcome to the Cyber Neon City.',
      stageDirection: 'Zoom in slightly',
      characterId: 'nova' as const,
      voice: 'Puck' as const,
      stage: 'cyber_neon' as const,
      camera: 'pov' as const,
      cameraMove: 'push_in' as const,
      mood: 'excited' as const,
      durationSec: 4,
      audioBase64: 'SCENE_AUDIO_PAYLOAD',
    },
  ],
};

test('buildSrtArtifact and buildVttArtifact generate valid timecoded caption files', () => {
  const srt = buildSrtArtifact(sampleReel);
  assert.equal(srt.kind, 'subtitles_srt');
  assert.equal(srt.plan, 'free');
  assert.match(srt.filename, /\.srt$/);
  assert.match(srt.content, /00:00:00,000 --> /);
  assert.match(srt.content, /Namaste dosto/);

  const vtt = buildVttArtifact(sampleReel);
  assert.equal(vtt.kind, 'subtitles_vtt');
  assert.match(vtt.content, /^WEBVTT\n\n/);
  assert.match(vtt.content, /00:00:00\.000 --> /);
});

test('buildStoryboardArtifact includes stage environment, camera angle, and character voice tone', () => {
  const md = buildStoryboardArtifact(sampleReel);
  assert.equal(md.kind, 'storyboard_md');
  assert.match(md.content, /Cyber Neon City|cyber_neon/);
  assert.match(md.content, /pov/);
  assert.match(md.content, /Pitch 1\.00×/);
  assert.match(md.content, /Free Local Artifacts/);
});

test('buildProjectJsonArtifact strips heavy inline audio payloads for free-plan portability', () => {
  const bundle = buildProjectJsonArtifact(sampleReel);
  const parsed = JSON.parse(bundle.content);
  assert.equal(parsed.plan, 'free');
  assert.equal(parsed.reel.audioBase64, undefined);
  assert.equal(parsed.reel.movieScenes[0].audioBase64, undefined);
});

test('generateFreeArtifactBundle and buildSeoPackArtifact produce complete zero-cost outputs', () => {
  const seo = buildSeoPackArtifact(sampleReel);
  assert.match(seo.content, /Hashtags:/);
  const all = generateFreeArtifactBundle(sampleReel, 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(all.length, 6);
  assert.equal(all[0].kind, 'thumbnail_png');
  assert.equal(formatArtifactBytes(1536), '1.5 KB');
});
