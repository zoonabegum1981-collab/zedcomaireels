import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVoiceToneStyleHint,
  clampVoicePitch,
  clampVoiceSpeed,
  formatVoicePitchLabel,
  formatVoiceSpeedLabel,
  resolveCharacterVoiceTone,
  voicePitchToSemitones,
} from './voiceTone';

test('clampVoicePitch and clampVoiceSpeed bound values cleanly and fall back to 1.0', () => {
  assert.equal(clampVoicePitch(undefined), 1.0);
  assert.equal(clampVoicePitch(Number.NaN), 1.0);
  assert.equal(clampVoicePitch(0.2), 0.6);
  assert.equal(clampVoicePitch(2.4), 1.5);
  assert.equal(clampVoicePitch(1.126), 1.13);

  assert.equal(clampVoiceSpeed(undefined), 1.0);
  assert.equal(clampVoiceSpeed(0.1), 0.6);
  assert.equal(clampVoiceSpeed(3.0), 1.6);
  assert.equal(clampVoiceSpeed(1.254), 1.25);
});

test('voicePitchToSemitones and label formatters produce accurate musical readouts', () => {
  assert.equal(voicePitchToSemitones(1.0), 0);
  assert.equal(voicePitchToSemitones(1.26), 4);
  assert.equal(voicePitchToSemitones(0.75), -5);
  assert.equal(formatVoicePitchLabel(1.0), '1.00× (0 st)');
  assert.equal(formatVoicePitchLabel(1.26), '1.26× (+4 st)');
  assert.equal(formatVoiceSpeedLabel(1.35), '1.35×');
});

test('resolveCharacterVoiceTone prefers per-character overrides and keeps isolation', () => {
  const avatar = {
    id: 'nova' as const,
    voicePitch: 1.12,
    voiceSpeed: 0.95,
    characterVoiceTones: {
      kai: { pitch: 0.84, speed: 1.28 },
      mina: { pitch: 1.32, speed: 1.08 },
    },
  };

  assert.deepEqual(resolveCharacterVoiceTone(avatar, 'kai'), { pitch: 0.84, speed: 1.28 });
  assert.deepEqual(resolveCharacterVoiceTone(avatar, 'mina'), { pitch: 1.32, speed: 1.08 });
  assert.deepEqual(resolveCharacterVoiceTone(avatar, 'nova'), { pitch: 1.12, speed: 0.95 });
  assert.deepEqual(resolveCharacterVoiceTone(avatar, 'rex'), { pitch: 1.0, speed: 1.0 });
});

test('buildVoiceToneStyleHint adds vocal tone and tempo descriptors only when away from neutral', () => {
  assert.equal(buildVoiceToneStyleHint('Friendly narrator', { pitch: 1.0, speed: 1.0 }), 'Friendly narrator');
  const deepSlow = buildVoiceToneStyleHint('Hero voice', { pitch: 0.72, speed: 0.75 });
  assert.match(deepSlow, /very deep resonant low-pitched voice/);
  assert.match(deepSlow, /slow deliberate calm delivery tempo/);

  const brightFast = buildVoiceToneStyleHint('Shorts host', { pitch: 1.35, speed: 1.4 });
  assert.match(brightFast, /bright high-pitched youthful vocal tone/);
  assert.match(brightFast, /brisk rapid energetic delivery tempo/);
});
