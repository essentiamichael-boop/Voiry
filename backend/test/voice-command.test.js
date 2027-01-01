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

test('backspace removes one character and delete removes the last word', () => {
  const voice = session();
  voice.hear('Hello world');
  const before = voice.text;
  assert.equal(voice.hear('backspace'), 'backspace');
  assert.equal(voice.text, before.slice(0, -1));
  const deletion = voice.hear('delete');
  assert.equal(deletion, 'delete');
  voice.run(deletion); // App asks for confirmation before applying destructive commands.
  assert.equal(voice.text, 'Hello');
});

test('delete last word, sentence and paragraph execute only as standalone commands', () => {
  const voice = session();
  voice.hear('First sentence. Second sentence.');
  const sentence = voice.hear('delete last sentence');
  assert.equal(sentence, 'delete last sentence');
  voice.run(sentence);
  assert.equal(voice.text, 'First sentence.');
  voice.hear('new paragraph');
  voice.hear('Second paragraph');
  const paragraph = voice.hear('delete last paragraph');
  assert.equal(paragraph, 'delete last paragraph');
  voice.run(paragraph);
  assert.equal(voice.text, 'First sentence.');
  const word = voice.hear('delete last word');
  assert.equal(word, 'delete last word');
  voice.run(word);
  assert.equal(voice.text, 'First');
});

test('new line and new paragraph create formatting breaks', () => {
  const voice = session();
  voice.hear('First line');
  voice.hear('new line');
  voice.hear('Second line');
  assert.ok(voice.text.includes('First line.\\nSecond line.'));
  voice.hear('new paragraph');
  voice.hear('Third paragraph');
  assert.ok(voice.text.includes('Second line.\\n\\nThird paragraph.'));
});
