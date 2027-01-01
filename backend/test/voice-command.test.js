import test from 'node:test';
import assert from 'node:assert/strict';
import { session } from '../../js/services/voice-command-service.js';

test('ordinary mentions of voice commands remain diary text', () => {
  const voice = session();
  assert.equal(voice.hear('I need to remember to say save when I finish'), '');
  assert.match(voice.text, /say save when I finish/);
  assert.equal(voice.hear('I want to delete last paragraph from the instructions'), '');
  assert.match(voice.text, /delete last paragraph from the instructions/);
});

test('standalone save and done are recognised as commands, not added as text', () => {
  const voice = session();
  voice.hear('Today was a good day');
  const before = voice.text;
  assert.equal(voice.hear('save'), 'save');
  assert.equal(voice.hear('done'), 'done');
  assert.equal(voice.text, before);
});

test('undo and redo restore transcript edits', () => {
  const voice = session();
  voice.hear('First thought');
  const first = voice.text;
  voice.hear('Second thought');
  assert.match(voice.text, /Second thought/);
  assert.equal(voice.hear('undo'), 'undo');
  assert.equal(voice.text, first);
  assert.equal(voice.hear('redo'), 'redo');
  assert.match(voice.text, /Second thought/);
});

test('new paragraph is a standalone formatting command', () => {
  const voice = session();
  voice.hear('First paragraph');
  voice.hear('new paragraph');
  voice.hear('Second paragraph');
  assert.match(voice.text, /First paragraph\.\n\nSecond paragraph/);
});
