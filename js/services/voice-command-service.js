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
// Spoken names of marks, including the ways the speech service commonly mishears them.
const NAMES = "full[ -]?stops?|fool stop|for stop|food stop|full top|comma|coma|question ?marks?|exclamation (?:mark|point)|semi[ -]?colon|colon|apostrophe|quotation mark|quote mark|dash|hyphen|open bracket|close bracket|period|dot|punctuation(?: mark)?";
const markKey = name => {
  const n = name.toLowerCase();
  if (/stop|top$|period|dot/.test(n)) return 'full-stop';
  if (/^com/.test(n)) return 'comma';
  if (/^question/.test(n)) return 'question-mark';
  if (/^exclamation/.test(n)) return 'exclamation-mark';
  if (/^semi/.test(n)) return 'semicolon';
  if (/^punctuation/.test(n)) return 'last';
  return punctuation[n]?.[0] || '';
};
const REMOVE = "(?:please\\s+)?(?:(?:let'?s|can you|could you)\\s+)?(?:remove|delete|erase|take out|take off)(?:\\s+(?:the|that|this|a))?(?:\\s+last)?\\s+(?:" + NAMES + ")";
const removeOnly = new RegExp('^' + REMOVE.replace('(?:' + NAMES + ')', '(' + NAMES + ')') + '$', 'i');
const removeAtEnd = new RegExp('^(.+?)[\\s,.;:!?]+(' + REMOVE + ')[.!?]*$', 'i');
export const isPunctuationCommand = said => removeOnly.test(said.trim().replace(/[.!?]+$/, ''));
// Saying a mark's name writes that mark.
const DICTATED = { 'full stop':'.', fullstop:'.', 'full-stop':'.', comma:',', 'question mark':'?', 'exclamation mark':'!', 'exclamation point':'!' };
const ALONE = { ...DICTATED, period:'.', colon:':', semicolon:';', dash:' —' };
const inline = s => s.replace(/(^|\s+)(full[ -]?stop|comma|question mark|exclamation (?:mark|point))\b/gi, (m, gap, name, at, all) =>
  /\b(the|a|an|this|that|my|your|no|of|missing)$/i.test(all.slice(0, at)) ? m : DICTATED[name.toLowerCase()]);
// Punctuation worked out from the words themselves.
const QUESTION = /^(?:(?:so|and|but|okay|please)[, ]+)?(?:(?:why|how|what|when|where|who|which)(?:'s| is| are| was| were| do| does| did| can| could| will| would| should| have| has| am)\b|(?:is|are|am|was|were|can|could|will|would|should|shall|have|has) (?:i|you|we|they|he|she|it|this|that|there)\b|(?:do|does|did) (?:i|you|we|they|he|she|it)\b)/i;
const EXCLAIM = /^(wow|oh my god|oh my|what an? |congratulations|happy (birthday|new year|sunday|anniversary)|hallelujah|thank god|praise god|praise the lord)/i;
const endMark = s => {
  const last = s.split(/[.!?]\s+/).pop();
  if (EXCLAIM.test(last)) return '!';
  return QUESTION.test(last) || /(,? right|isn't it|is it not)$/i.test(last) ? '?' : '.';
};
const INTRO = /^(however|moreover|therefore|meanwhile|actually|honestly|for example|in fact|anyway|first of all|finally|unfortunately|fortunately|dear diary)\s+(?=\w)/i;
const DANGLING = /\b(and|or|but|because|the|a|an|to|of|with|my|our|their|his|very)\.$/i;
const COMMON = /^(and|or|but|so|because|which|although|though|while|unless|than|to|of|with|for|then|the|a|an|it|he|she|we|they|you|my|our|his|her|their|this|that|there|is|was|are|were|in|on|at|as|if|when|who|what|also|just|not|very)\b/i;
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
  const p = s.match(removeOnly);
  if (p) return 'remove-punctuation:' + markKey(p[1]);
  if (/^(?:please\s+)?remove(?: it| that)?$/i.test(s)) return 'remove-punctuation:last';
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
  let text = '', past = [], future = [], auto = false;
  // "auto" is true while the last full stop was our own guess and may still be revised.
  const set = v => { if (v === text) return; past.push(text); future = []; text = v; auto = false; };
  const setMark = mark => set(text.replace(/\s*[.,!?;:]?[ \t]*$/, '') + mark);
  const write = (said, gap) => {
    let s = inline(said).trim().replace(INTRO, '$1, ');
    if (!s) return;
    let head = text;
    if (auto && head.endsWith('.')) {
      const first = s.split(/[\s,]+/)[0].toLowerCase();
      if (gap < 6000 && (DANGLING.test(head) || (/^(and|or|than|to|of|with)$/.test(first) && gap < 4000))) head = head.slice(0, -1);
      else if (gap < 6000 && /^(but|because|so|which|although|though|while|unless)$/.test(first)) head = head.slice(0, -1) + ',';
      else if (gap < 1500) head = head.slice(0, -1) + ',';
    }
    const fresh = !head || /[.!?\n]$/.test(head);
    if (!fresh && COMMON.test(s)) s = s[0].toLowerCase() + s.slice(1);
    if (fresh) s = s[0].toUpperCase() + s.slice(1);
    s = s.replace(/([.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/\bi\b/g, 'I');
    if (/^[.,!?;:]/.test(s)) head = head.replace(/[.,!?;:]$/, '');
    const end = /[.!?,;:]$/.test(s) ? '' : endMark(s);
    set(head + (head && !head.endsWith('\n') && !/^[.,!?;:]/.test(s) ? ' ' : '') + s + end);
    auto = end === '.';
  };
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
    const from = punctuationByKey[markKey(target)], to = punctuationByKey[markKey(replacement)];
    if (from && to) {
      const at = text.lastIndexOf(from);
      if (at < 0) return {ok:false, reason:'missing'};
      set(text.slice(0, at) + to + text.slice(at + 1));
      return {ok:true};
    }
    const matches = locate(text, target);
    if (matches.length !== 1) return {ok:false, reason:matches.length ? 'multiple' : 'missing', count:matches.length};
    const {start,end}=matches[0];
    const insert = start === 0 && replacement ? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
    set(text.slice(0,start) + insert + text.slice(end));
    return {ok:true};
  };
  const removePunctuation = key => {
    const char = punctuationByKey[key];
    if (!char && key !== 'last') return {ok:false,reason:'unknown'};
    const index = char ? text.lastIndexOf(char) : Math.max(...[...'.,?!;:'].map(c => text.lastIndexOf(c)));
    if (index < 0) return {ok:false,reason:'missing'};
    set(text.slice(0,index) + text.slice(index + 1));
    return {ok:true};
  };
  return {
    get text() { return text; },
    run(c) {
      if (c === 'undo' || c === 'redo') auto = false;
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
    hear(said, { gap = Infinity } = {}) {
      const mixed = said.trim().match(/^(.+[.!?])\s+([^.!?]+)[.!?]*$/);
      if (mixed && /^(done|save|undo|redo|go back|new note|backspace|delete|new (line|paragraph)|delete last (word|sentence|paragraph))$/i.test(mixed[2])) { this.hear(mixed[1], { gap }); return this.hear(mixed[2]); }
      const s = said.trim(), c = s.toLowerCase().replace(/[.!?]+$/, '');
      if (!s) return '';
      const tail = s.match(removeAtEnd);
      // "I want to remove the comma" is a sentence; a command follows a finished thought.
      if (tail && !/\b(to|should|must|will|would|can|could|i|we|you|they|don't|didn't|not)$/i.test(tail[1])) { this.hear(tail[1], { gap }); return this.hear(tail[2]); }
      const mark = ALONE[c] || (/^[.,?!]$/.test(s) ? s : '');
      if (mark) { setMark(mark); return ''; }
      if (['done','save','new note'].includes(c)) return c;
      if (c === 'undo' || c === 'go back') { this.run('undo'); return 'undo'; }
      if (c === 'redo' || c === 'go forward') { this.run('redo'); return 'redo'; }
      if (c === 'delete' || c === 'delete last word' || c === 'delete last sentence' || c === 'delete last paragraph') return c;
      if (cut[c]) { set(cut[c](text)); return c; }
      const edit = naturalEdit(s);
      if (edit) return edit;
      write(s, gap);
      return '';
    }
  };
}
