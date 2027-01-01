// Voice commands are recognised only when the whole spoken phrase is an instruction.
const cut = {
  backspace: t => t.slice(0, -1),
  delete: t => t.replace(/\s*\S+\s*$/, ''),
  'delete last word': t => t.replace(/\s*\S+\s*$/, ''),
  'delete last sentence': t => t.replace(/\s*[^.!?\n]+[.!?]*\s*$/, ''),
  'delete last paragraph': t => { const parts = t.replace(/\s+$/, '').split(/\n\s*\n/); parts.pop(); return parts.join('\n\n'); },
  'new paragraph': t => t + '\n\n',
  'new line': t => t + '\n'
};
const punctuation = {
  'full stop': ['full-stop', '.'], period: ['full-stop', '.'], dot: ['full-stop', '.'],
  comma: ['comma', ','], 'question mark': ['question-mark', '?'],
  'exclamation mark': ['exclamation-mark', '!'], colon: ['colon', ':'],
  semicolon: ['semicolon', ';'], apostrophe: ['apostrophe', "'"],
  'quotation mark': ['quotation-mark', '"'], 'quote mark': ['quotation-mark', '"'],
  dash: ['dash', '—'], hyphen: ['hyphen', '-'],
  'open bracket': ['open-bracket', '('], 'close bracket': ['close-bracket', ')']
};
const punctuationByKey = Object.fromEntries(Object.values(punctuation).map(([key, char]) => [key, char]));
const clean = value => value.trim().replace(/^[“"']|[”"']$/g, '').trim();
const locate = (text, target) => {
  const escaped = clean(target).split(/\s+/).map(w => w.replace(/[|\\{}()[\]^$+*?.]/g, '\\$&')).join('\\s+');
  if (!escaped) return [];
  return [...text.matchAll(new RegExp(escaped, 'gi'))].map(m => ({ start:m.index, end:m.index + m[0].length }));
};
// Whole-phrase yes / no, including natural replies such as "yes, delete it".
export function answerOf(said) {
  const s = said.toLowerCase().replace(/[“”".,!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(no|nope|nah|cancel|don't|do not|keep|keep it|leave it|that's wrong|that is wrong)( (no|thanks|thank you|please|keep it|leave it|cancel|don't|do not|delete it|remove it|delete|remove))*$/.test(s)) return 'no';
  if (/^(yes|yeah|yep|yup|confirm|confirmed|do it|okay|ok|correct|that's right|that is right)( (yes|yeah|please|confirm|do it|delete|remove|delete it|remove it))*$/.test(s)) return 'yes';
  return '';
}
// The speech service sometimes writes the mark itself: "remove ." or "delete ,"
const symbols = { '.':'full-stop', ',':'comma', '?':'question-mark', '!':'exclamation-mark', ':':'colon', ';':'semicolon' };
function naturalEdit(said) {
  const mark = said.trim().match(/^(?:please\s+)?(?:remove|delete)\s+(?:the\s+)?(?:last\s+)?([.,?!:;])$/i);
  if (mark) return 'remove-punctuation:' + symbols[mark[1]];
  const s = said.trim().replace(/[.!?]+$/, '').trim();
  const p = s.match(/^(?:please\s+)?(?:(?:let'?s|can you|could you)\s+)?(?:remove|delete|take out)\s+(?:the\s+)?(?:last\s+)?(full ?stop|period|dot|comma|question mark|exclamation mark|colon|semicolon|apostrophe|quotation mark|quote mark|dash|hyphen|open bracket|close bracket)$/i);
  if (p) return 'remove-punctuation:' + punctuation[p[1].toLowerCase().replace('fullstop', 'full stop')][0];
  const range = s.match(/^(?:please\s+)?(?:(?:let'?s|can you|could you)\s+)?(?:remove|delete|take out)\s+(?:everything|all the words?)\s+from\s+(.+?)\s+to\s+(.+)$/i);
  if (range) return 'remove-range:' + clean(range[1]) + '::' + clean(range[2]);
  const remove = s.match(/^(?:please\s+)?(?:(?:let'?s|can you|could you)\s+)?(?:remove|delete|take out|get rid of)\s+(.+)$/i)
    || s.match(/^(?:i want you to|i'd like you to)\s+(?:remove|delete|take out)\s+(.+)$/i);
  if (remove) return 'remove:' + clean(remove[1]);
  const replace = s.match(/^(?:please\s+)?(?:(?:let'?s|can you|could you)\s+)?(?:replace|change)\s+(.+?)\s+(?:with|to)\s+(.+)$/i);
  if (replace) return 'replace:' + clean(replace[1]) + '::' + clean(replace[2]);
  return '';
}
export function session() {
  let text = '', past = [], future = [];
  const set = v => { if (v === text) return; past.push(text); future = []; text = v; };
  const removeTarget = target => {
    const matches = locate(text, target);
    if (matches.length !== 1) return { ok:false, reason:matches.length ? 'multiple' : 'missing', count:matches.length };
    const {start,end}=matches[0];
    set((text.slice(0,start) + text.slice(end)).replace(/^\s*[,;:]\s*/, '').replace(/[ \t]{2,}/g,' ').replace(/ +([,.!?])/g,'$1').replace(/\n[ \t]+/g,'\n'));
    return {ok:true};
  };
  const removeRange = (first, last) => {
    const a = locate(text, first), b = locate(text, last);
    if (a.length !== 1 || b.length !== 1) return {ok:false,reason:(a.length > 1 || b.length > 1) ? 'multiple' : 'missing'};
    if (a[0].start > b[0].start) return {ok:false,reason:'missing'};
    set((text.slice(0,a[0].start) + text.slice(b[0].end)).replace(/^\s*[,;:]\s*/, '').replace(/[ \t]{2,}/g,' ').replace(/ +([,.!?])/g,'$1'));
    return {ok:true};
  };
  const replaceTarget = (target, replacement) => {
    const matches = locate(text, target);
    if (matches.length !== 1) return {ok:false, reason:matches.length ? 'multiple' : 'missing', count:matches.length};
    const {start,end}=matches[0];
    const insert = start === 0 && replacement ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
    set(text.slice(0,start) + insert + text.slice(end));
    return {ok:true};
  };
  const removePunctuation = key => {
    const char = punctuationByKey[key];
    if (!char) return {ok:false,reason:'unknown'};
    const index = text.lastIndexOf(char);
    if (index < 0) return {ok:false,reason:'missing'};
    set(text.slice(0,index) + text.slice(index + char.length));
    return {ok:true};
  };
  return {
    get text() { return text; },
    run(c) {
      if (c === 'undo' && past.length) { future.push(text); text = past.pop(); }
      else if (c === 'redo' && future.length) { past.push(text); text = future.pop(); }
      else if (c.startsWith('remove-punctuation:')) this.editResult(c);
      else if (c.startsWith('remove-range:')) { const [first,last]=c.slice(13).split('::'); removeRange(first,last); }
      else if (c.startsWith('remove:')) removeTarget(c.slice(7));
      else if (c.startsWith('replace:')) { const [target, replacement] = c.slice(8).split('::'); replaceTarget(target, replacement); }
      else if (cut[c]) set(cut[c](text));
      return text;
    },
    editResult(c) {
      if (c.startsWith('remove-punctuation:')) return removePunctuation(c.slice('remove-punctuation:'.length));
      if (c.startsWith('remove-range:')) { const [first,last]=c.slice(13).split('::'); return removeRange(first,last); }
      if (c.startsWith('remove:')) return removeTarget(c.slice(7));
      if (c.startsWith('replace:')) { const [target, replacement] = c.slice(8).split('::'); return replaceTarget(target, replacement); }
      return {ok:false,reason:'unknown'};
    },
    hear(said) {
      const mixed = said.trim().match(/^(.+[.!?])\s+([^.!?]+)[.!?]*$/);
      if (mixed && /^(done|save|undo|redo|go back|new note|backspace|delete|new (line|paragraph)|delete last (word|sentence|paragraph))$/i.test(mixed[2])) { this.hear(mixed[1]); return this.hear(mixed[2]); }
      const s = said.trim(), c = s.toLowerCase().replace(/[.!?]+$/, '');
      if (!s) return '';
      if (['done','save','new note'].includes(c)) return c;
      if (c === 'undo' || c === 'go back') { this.run('undo'); return 'undo'; }
      if (c === 'redo' || c === 'go forward') { this.run('redo'); return 'redo'; }
      if (c === 'delete' || c === 'delete last word' || c === 'delete last sentence' || c === 'delete last paragraph') return c;
      if (cut[c]) { set(cut[c](text)); return c; }
      const edit = naturalEdit(s);
      if (edit) return edit;
      set(text + (text && !text.endsWith('\n') ? ' ' : '') + s[0].toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.'));
      return '';
    }
  };
}
