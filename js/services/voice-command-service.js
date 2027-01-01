// A command only counts when it is the whole utterance, so ordinary sentences are kept as words.
const cut = {
  'backspace': t => t.slice(0, -1),
  'delete': t => t.replace(/\s*\S+\s*$/, ''),
  'delete last word': t => t.replace(/\s*\S+\s*$/, ''),
  'delete last sentence': t => t.replace(/\s*[^.!?\n]+[.!?]*\s*$/, ''),
  'delete last paragraph': t => { const parts = t.replace(/\s+$/, '').split(/\n\s*\n/); parts.pop(); return parts.join('\n\n'); },
  'new paragraph': t => t + '\n\n',
  'new line': t => t + '\n'
};
export function session() {
  let text = '', past = [], future = [];
  const set = v => { past.push(text); future = []; text = v; };
  return {
    get text() { return text; },
    run(c) {
      if (c === 'undo' && past.length) { future.push(text); text = past.pop(); }
      else if (c === 'redo' && future.length) { past.push(text); text = future.pop(); }
      else if (cut[c]) set(cut[c](text));
      return text;
    },
    hear(said) {
      // A command may follow a finished sentence in the same utterance.
      const mixed = said.trim().match(/^(.+[.!?])\s+([^.!?]+)[.!?]*$/);
      if (mixed && /^(done|save|undo|redo|new note|backspace|delete|new (line|paragraph)|delete last (word|sentence|paragraph))$/i.test(mixed[2])) { this.hear(mixed[1]); return this.hear(mixed[2]); }
      const s = said.trim(), c = s.toLowerCase().replace(/[.!?]+$/, '');
      if (!s) return '';
      if (['done', 'save', 'new note'].includes(c)) return c;
      if (c === 'undo' || c === 'redo') { this.run(c); return c; }
      if (c === 'delete' || c === 'delete last word' || c === 'delete last sentence' || c === 'delete last paragraph') return c;
      if (cut[c]) { set(cut[c](text)); return c; }
      set(text + (text && !text.endsWith('\n') ? ' ' : '') + s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.'));
      return '';
    }
  };
}
