import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LANGUAGES, SCENARIOS, SPOKEN } from '../shared/index.js';
import { getState, isComplete, isFoundationDone, markFoundation, markStep, resetEverything, saveCard, setProfile, suggested } from '../src/lib/store.js';

// There is no localStorage under Node, so the store simply keeps its state in memory here.

test('choosing to speak the language you are learning moves the course to another language', () => {
  setProfile({ speaks: 'en', learns: 'es', level: 'A1' });
  setProfile({ speaks: 'es' });
  const { speaks, learns } = getState().profile;
  assert.equal(speaks, 'es');
  assert.notEqual(learns, 'es');
  assert.ok(LANGUAGES.some((l) => l.code === learns));
});

test('choosing to learn the language you speak moves "I speak" out of the way', () => {
  setProfile({ speaks: 'en', learns: 'es' });
  setProfile({ learns: 'en' });
  const { speaks, learns } = getState().profile;
  assert.equal(learns, 'en');
  assert.notEqual(speaks, 'en');
  assert.ok(SPOKEN.some((l) => l.code === speaks));
});

test('a Hinglish speaker is not offered Hindi as the language to learn', () => {
  setProfile({ speaks: 'en', learns: 'hi' });
  setProfile({ speaks: 'hi-Latn' });
  assert.notEqual(getState().profile.learns, 'hi');
});

test('changing the level leaves both languages alone', () => {
  setProfile({ speaks: 'ja', learns: 'fr', level: 'A1' });
  setProfile({ level: 'B1' });
  assert.deepEqual(getState().profile, { speaks: 'ja', learns: 'fr', level: 'B1' });
});

test('a situation is complete once its role-play is done, and the next one is suggested', () => {
  setProfile({ speaks: 'en', learns: 'es' });
  resetEverything();
  const [first, second] = SCENARIOS;
  assert.equal(suggested(getState().progress, 'es', SCENARIOS), first);

  markStep(first.id, 'listen');
  markStep(first.id, 'speak');
  assert.equal(isComplete(getState().progress, 'es', first.id), false, 'preparing is not finishing');
  assert.equal(suggested(getState().progress, 'es', SCENARIOS), first);

  markStep(first.id, 'roleplay');
  assert.equal(isComplete(getState().progress, 'es', first.id), true);
  assert.equal(suggested(getState().progress, 'es', SCENARIOS), second);
});

test('progress belongs to the language being learned', () => {
  setProfile({ speaks: 'en', learns: 'es' });
  resetEverything();
  markStep(SCENARIOS[0].id, 'roleplay');
  assert.equal(isComplete(getState().progress, 'es', SCENARIOS[0].id), true);
  assert.equal(isComplete(getState().progress, 'fr', SCENARIOS[0].id), false);
});

test('when every situation is complete the first one is suggested again', () => {
  setProfile({ speaks: 'en', learns: 'es' });
  resetEverything();
  SCENARIOS.forEach((s) => markStep(s.id, 'roleplay'));
  assert.equal(suggested(getState().progress, 'es', SCENARIOS), SCENARIOS[0]);
});

test('saving a phrase twice keeps its schedule; a reset forgets cards and progress but not the languages', () => {
  setProfile({ speaks: 'hi', learns: 'ja', level: 'C1' });
  resetEverything();
  const phrase = { id: 'ja:cafe:1', lang: 'ja', locale: 'ja-JP', text: 'コーヒーをください。', meaning: 'एक कॉफ़ी दीजिए।', from: 'Café' };
  saveCard(phrase);
  const due = getState().cards[phrase.id].due;
  saveCard({ ...phrase, text: 'changed' });
  assert.equal(getState().cards[phrase.id].text, phrase.text);
  assert.equal(getState().cards[phrase.id].due, due);

  markStep('cafe', 'listen');
  resetEverything();
  assert.deepEqual(getState().cards, {});
  assert.deepEqual(getState().progress, {});
  assert.deepEqual(getState().profile, { speaks: 'hi', learns: 'ja', level: 'C1' });
});

test('foundation progress is tracked per target language', () => {
  setProfile({ speaks: 'en', learns: 'es', level: 'A1' });
  resetEverything();
  assert.equal(isFoundationDone(getState().progress, 'es', 'sounds'), false);
  markFoundation('sounds');
  assert.equal(isFoundationDone(getState().progress, 'es', 'sounds'), true);
  assert.equal(isFoundationDone(getState().progress, 'ja', 'sounds'), false);
});

test('setProfile ignores unknown language or level values', () => {
  setProfile({ speaks: 'en', learns: 'es', level: 'A1' });
  setProfile({ speaks: 'xx', learns: 'yy', level: 'Z9' });
  assert.deepEqual(getState().profile, { speaks: 'en', learns: 'es', level: 'A1' });
});
