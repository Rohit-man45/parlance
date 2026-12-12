import assert from 'node:assert/strict';
import { test } from 'node:test';
import { qualityOf, rankVoices, scoreVoice } from '../src/lib/voices.js';

const VOICES = [
  { name: 'espeak Spanish', lang: 'es-ES', localService: true, default: true },
  { name: 'Google español', lang: 'es-ES', localService: false, default: false },
  { name: 'Microsoft Elvira Online (Natural) - Spanish', lang: 'es-ES', localService: false, default: false },
  { name: 'Monica (Enhanced)', lang: 'es-ES', localService: true, default: false },
  { name: 'Google US English', lang: 'en-US', localService: false, default: false },
];

test('rankVoices ignores other languages and puts Natural/Neural voices first when online', () => {
  const ranked = rankVoices(VOICES, 'es-ES', true);
  assert.equal(ranked.length, 4);
  assert.match(ranked[0].voice.name, /Natural/);
  assert.equal(qualityOf(ranked[0].score), 'natural');
  assert.match(ranked.at(-1).voice.name, /espeak/);
  assert.equal(qualityOf(ranked.at(-1).score), 'basic');
});

test('offline ranking demotes network-only voices below local enhanced voices', () => {
  const ranked = rankVoices(VOICES, 'es-ES', false);
  assert.match(ranked[0].voice.name, /Enhanced/);
});

test('scoreVoice returns -Infinity for mismatched language families', () => {
  assert.equal(scoreVoice(VOICES[4], 'ja-JP', true), -Infinity);
});
