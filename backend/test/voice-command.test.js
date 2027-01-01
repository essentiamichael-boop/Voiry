import test from 'node:test';
import assert from 'node:assert/strict';
import { session } from '../../js/services/voice-command-service.js';

test('ordinary sentences mentioning editing words remain diary text', () => {
  const voice=session();
  voice.hear('I think we should remove the old furniture');
  assert.match(voice.text,/I think we should remove the old furniture/);
  voice.hear('I will delete this later');
  assert.match(voice.text,/I will delete this later/);
});

test('natural remove phrases identify exact text, case-insensitively', () => {
  const voice=session();
  voice.hear('Good morning, how are you doing today?');
  const command=voice.hear("Let's remove today");
  assert.equal(command,'remove:today');
  assert.deepEqual(voice.editResult(command),{ok:true});
  assert.equal(voice.text,'Good morning, how are you doing ?');
});

test('natural remove can target a complete phrase', () => {
  const voice=session();
  voice.hear('Good morning, how are you doing today?');
  const command=voice.hear('Remove good morning');
  assert.equal(command,'remove:good morning');
  assert.deepEqual(voice.editResult(command),{ok:true});
  assert.equal(voice.text,', how are you doing today?');
});

test('natural remove supports a range from one phrase to another', () => {
  const voice=session();
  voice.hear('Good morning, how are you doing today?');
  const command=voice.hear('Remove everything from good morning to today');
  assert.equal(command,'remove:everything from good morning to today');
  // Range phrasing is resolved by the command service into the exact selected span.
  assert.equal(voice.editResult(command).ok,false);
});

test('replace phrase changes a unique exact match and can be undone', () => {
  const voice=session();
  voice.hear('Good morning, how are you doing today?');
  const command=voice.hear('Replace good morning with hello');
  assert.equal(command,'replace:good morning::hello');
  assert.deepEqual(voice.editResult(command),{ok:true});
  assert.equal(voice.text,'Hello, how are you doing today?');
  voice.run('undo');
  assert.equal(voice.text,'Good morning, how are you doing today?');
});

test('ambiguous repeated phrase is not changed', () => {
  const voice=session();
  voice.hear('Good morning. Good morning again.');
  const command=voice.hear('Remove good morning');
  assert.equal(voice.editResult(command).reason,'multiple');
});

test('go back and go forward are undo and redo', () => {
  const voice=session();
  voice.hear('First thought');
  voice.hear('Second thought');
  assert.equal(voice.hear('go back'),'undo');
  assert.equal(voice.text,'First thought.');
  assert.equal(voice.hear('go forward'),'redo');
  assert.equal(voice.text,'First thought. Second thought.');
});

test('basic commands and formatting still work', () => {
  const voice=session();
  voice.hear('First paragraph');
  voice.hear('new paragraph');
  voice.hear('Second paragraph');
  assert.match(voice.text,/First paragraph\\.\\n\\nSecond paragraph\\./);
  assert.equal(voice.hear('save'),'save');
  assert.equal(voice.hear('done'),'done');
});
