import * as db from './store.js';
import { selection } from './select.js';
import { record, listenForAnswer } from './recorder.js';
import { detect, status, send, connect as connectRemindTransport } from './services/reminders-service.js';
import { initialiseRemind, connectRemind, isRemindConnected, sendReminder } from './services/remind-bridge.js';

const $ = (s, r = document) => r.querySelector(s);
const view = $('#view'), nav = $('#nav'), layer = $('#layer');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const uid = () => crypto.randomUUID();
const day = t => new Date(t).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const time = t => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const key = t => new Date(t).toLocaleDateString('en-CA');
let cfg = {}, locked = true, recording = null, urls = [], mode = 'list', picked = '';
const bars = '<span class="bars" aria-hidden="true">' + '<i></i>'.repeat(21) + '</span>';
let tap = null, shown = null;
addEventListener('pointerdown', e => tap = { x: e.clientX, y: e.clientY }, true);
addEventListener('keydown', () => tap = null, true);
const toast = m => { const t = $('#toast'); t.textContent = m; t.className = 'on'; clearTimeout(t.t); t.t = setTimeout(() => t.className = '', 2500); };
const save = () => db.setKV('cfg', cfg);
const theme = () => { const d = document.documentElement; d.dataset.theme = cfg.theme === 'dark' || (cfg.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'; d.dataset.accent = cfg.accent || ''; $('meta[name=theme-color]').content = d.dataset.theme === 'dark' ? '#0F0F1C' : '#F4F4FA'; };
const toggle = () => '<button type="button" class="icon-btn theme" aria-label="Theme">' + icon('M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z') + icon('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z') + '</button>';
addEventListener('click', e => {
  if (!e.target.closest('.theme')) return;
  cfg.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; save(); theme();
});
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cfg.salt + s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const icon = d => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const mic = icon('M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3');
const tabs = [['home', 'M4 11l8-7 8 7v9h-5v-6H9v6H4z'], ['diary', 'M6 3h13v18H6a2 2 0 0 1 0-4h13M9 7h6'], ['notes', 'M4 4h16v10l-6 6H4zM14 20v-6h6'], ['settings', 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4']];

// Onboarding, PIN gate and recovery
let opener, activeAskCancel = null;
function sheet(html) {
  if (!layer.firstChild) opener = document.activeElement;
  layer.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  view.inert = nav.inert = true;
  const panel = layer.firstChild; panel.tabIndex = -1;
  if (tap) { panel.style.setProperty('--x', tap.x + 'px'); panel.style.setProperty('--y', tap.y + 'px'); }
  queueMicrotask(() => (panel.querySelector('.pad,.diary') ? panel : panel.querySelector('input,select,textarea,button:not(.theme),[tabindex="0"]') || panel).focus());
  return panel;
}
// A lifeless copy of the closing screen fades away over the next one.
const leave = () => {
  const old = layer.firstChild; if (!old) return;
  const ghost = old.cloneNode(true); ghost.classList.add('leaving'); ghost.inert = true; ghost.setAttribute('aria-hidden', 'true');
  ghost.removeAttribute('role'); ghost.querySelectorAll('[id]').forEach(n => n.removeAttribute('id'));
  document.body.append(ghost); ghost.scrollTop = old.scrollTop; setTimeout(() => ghost.remove(), 330);
};
const close = (resolveAsk = true) => {
  if (resolveAsk && activeAskCancel) { const cancel = activeAskCancel; activeAskCancel = null; cancel(false); }
  leave(); layer.innerHTML = ''; view.inert = nav.inert = false; opener?.focus?.();
};
addEventListener('keydown', e => {
  if (!layer.firstChild) return;
  if (e.key === 'Escape' && !locked && !recording && !starting) { e.preventDefault(); close(); return; }
  if (e.key === 'Tab') {
    const panel = layer.firstChild;
    const nodes = [...panel.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')].filter(n => n.offsetParent !== null);
    if (!nodes.length) { e.preventDefault(); panel.focus(); return; }
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
});
document.addEventListener('visibilitychange', () => document.hidden && recording?.checkpoint?.());
const ask = (msg, yes) => new Promise(ok => {
  let settled = false, unlisten; const finish = value => { if (settled) return; settled = true; unlisten?.(); activeAskCancel = null; close(false); ok(value); };
  const s = sheet(`<h2>${msg}</h2><p><button class="primary" id="y">${yes}</button></p><p><button id="n">Cancel</button></p><p class="muted" id="say" hidden>Or say “yes” or “no”</p>`);
  activeAskCancel = finish; $('#y', s).onclick = () => finish(true); $('#n', s).onclick = () => finish(false);
  unlisten = listenForAnswer(finish); $('#say', s).hidden = !unlisten;
});
function pin(title, done, extra = '') {
  let v = '';
  const s = sheet(`<p class="brand">Voiry</p><h1>${title}</h1><p id="dots" aria-live="polite">○ ○ ○ ○</p><p id="err" class="warn" role="alert"></p><div class="pad">${[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map(n => n === '' ? '<span></span>' : `<button aria-label="${n === '⌫' ? 'Delete' : n}">${n}</button>`).join('')}</div>${extra}`);
  const draw = () => $('#dots', s).textContent = [0,1,2,3].map(i => i < v.length ? '●' : '○').join(' ');
  const press = async n => {
    if (v.length === 4) return;
    v = n === '⌫' ? v.slice(0, -1) : v + n; draw();
    if (v.length === 4) { const e = await done(v); if (e) { v = ''; draw(); $('#err', s).textContent = e; } }
  };
  s.querySelectorAll('.pad button').forEach(b => b.onclick = () => press(b.textContent));
  s.tabIndex = -1; s.focus(); s.onkeydown = e => /^\d$/.test(e.key) ? press(e.key) : e.key === 'Backspace' && press('⌫');
  return s;
}
function intro(i = 0) {
  const p = [['Your thoughts deserve a place.', 'Speak naturally. Voiry turns your speech into written entries.'], ['A diary that listens', 'Voiry writes down your words and spots reminders, ready to hand over to Remind.'], ['A private space', 'A PIN guards the app. Device pairing and secure sync arrive with the Voiry service.']][i];
  const write = (t, from) => t.split(' ').map((w, n) => `<span style="--d:${from + n}">${w}</span>`).join(' ');
  const s = sheet(`<div class="top"><p class="brand">Voiry</p>${toggle()}</div><div class="diary"><div class="diary-page"><p class="diary-date">${day(Date.now())}</p><h1 aria-label="${p[0]}">${write(p[0], 0)}</h1><p class="hand">${write(p[1], p[0].split(' ').length + 2)}</p><div class="diary-mic" aria-hidden="true">${mic}</div><div class="diary-wave" aria-hidden="true">${bars}</div></div></div><p class="steps" aria-hidden="true">${[0, 1, 2].map(n => `<i class="${n === i ? 'on' : ''}"></i>`).join('')}</p><p><button class="primary" id="next">${i ? 'Continue' : 'Get started'}</button></p><button class="quiet" id="skip">Skip</button>`);
  $('#next', s).onclick = () => i < 2 ? intro(i + 1) : askName();
  $('#skip', s).onclick = askName;
}
function askName() {
  const s = sheet(`<h1>What should we call you?</h1><label>Display name (optional)<input id="name" autocomplete="nickname"></label><button class="primary">Continue</button>`);
  $('button', s).onclick = () => { cfg.name = $('#name', s).value.trim(); newPin(); };
}
function newPin(next = recovery) {
  pin('Create a 4-digit PIN', a => { pin('Confirm your PIN', async b => { if (a !== b) return 'PINs don’t match. Try again.'; cfg.salt ||= uid(); cfg.pin = await hash(b); await next(); }); });
}
function recovery() {
  const s = sheet(`<h1>Recovery question</h1><p class="muted">This is weaker than verified account recovery. Choose an answer others can’t guess.</p><label>Question<select id="q">${['Childhood nickname','First school','Childhood best friend','First city travelled to','First pet','Favourite childhood meal','Street where you grew up'].map(q => `<option>${q}</option>`).join('')}</select></label><label>Answer<input id="a" type="password" autocomplete="off"></label><button id="show">Show or hide answer</button><button class="primary">Finish setup</button>`);
  $('#show', s).onclick = () => { const i = $('#a', s); i.type = i.type === 'password' ? 'text' : 'password'; };
  $('.primary', s).onclick = async () => { const a = $('#a', s).value.trim().toLowerCase(); if (!a) return toast('Enter an answer'); cfg.q = $('#q', s).value; cfg.a = await hash(a); cfg.done = true; await save(); unlock(); };
}
const wait = () => Math.ceil(((cfg.until || 0) - Date.now()) / 1000);
async function attempt(ok) {
  if (wait() > 0) return `Too many tries. Wait ${wait()} seconds.`;
  if (ok) { cfg.fails = 0; await save(); return ''; }
  cfg.fails = (cfg.fails || 0) + 1; if (cfg.fails >= 5) cfg.until = Date.now() + 30000 * (cfg.fails - 4);
  await save(); return 'That’s not right.';
}
function verify(next) {
  if (!cfg.pin) return next();
  const s = pin('Enter your current PIN', async v => { const e = await attempt(await hash(v) === cfg.pin); if (e) return e; next(); }, '<p><button id="x">Cancel</button></p>');
  $('#x', s).onclick = close;
}
function lock() {
  if (!cfg.pin) return toast('Set a PIN first');
  select.reset(); locked = true; view.innerHTML = ''; nav.hidden = true; shown = null; document.querySelectorAll('.leaving').forEach(n => n.remove()); layer.innerHTML = ''; urls.forEach(URL.revokeObjectURL); urls = [];
  const s = pin('Enter your PIN', async v => { const e = await attempt(await hash(v) === cfg.pin); if (e) return e; unlock(); }, '<p><button id="forgot">Forgot PIN?</button></p>');
  $('#forgot', s).onclick = () => {
    const f = sheet(`<h1>${esc(cfg.q)}</h1><label>Your answer<input id="a"></label><p id="err" role="alert"></p><button class="primary" id="go">Reset PIN</button> <p><button id="back">Back</button></p>`);
    $('#back', f).onclick = lock;
    $('#go', f).onclick = async () => { const e = await attempt(await hash($('#a', f).value.trim().toLowerCase()) === cfg.a); if (e) $('#err', f).textContent = e; else newPin(); };
  };
}
const unlock = () => { locked = false; close(); nav.hidden = false; render(); recover().catch(() => toast('A draft still needs recovery.')); };

// Saving
const fresh = type => ({ id: uid(), type, createdAt: Date.now(), title: '', parts: [] });
function titleFrom(text) {
  const t = text.split(/[.!?\n]/)[0].replace(/^(so|well|okay|um+|today)[, ]+/i, '').replace(/^(i have|i've got|i had|i need to|i want to|this is|remind me to)\s+/i, '')
    .trim();
  return t.split(/\s+/).slice(0, 6).map(w => w.slice(0, 1).toUpperCase() + w.slice(1)).join(' ');
}
async function savePart(item, text, meta = {}) {
  const at = Date.now() - (meta.duration || 0);
  const partId = meta.id || uid();
  const previous = item.parts.find(p => p.id === partId);
  const used = new Set();
  const reminders = detect(text, at).map(r => {
    const match = previous?.reminders?.find(old => old.phrase === r.phrase && !used.has(old.id));
    if (match) { used.add(match.id); return { ...r, id: match.id, state: match.state, receiptId: match.receiptId }; }
    if (r.date && r.time && (!isRemindConnected() || !navigator.onLine)) r.state = 'pending';
    return r;
  });
  const next = { ...item, title: item.title || titleFrom(text), parts: [...item.parts.filter(p => p.id !== partId), { id: partId, at, text, ...meta, reminders }] };
  await db.put(next); Object.assign(item, next);
}
async function syncPendingReminders() {
  if (!isRemindConnected() || !navigator.onLine) return 0;
  let sent = 0;
  for (const item of await db.all()) {
    if (item.deletedAt) continue;
    let changed = false;
    for (const part of item.parts || []) {
      for (const reminder of part.reminders || []) {
        if (reminder.cancelled || reminder.receiptId || !(reminder.task && reminder.date && reminder.time)) continue;
        await send(reminder);
        changed = true;
        if (reminder.receiptId) sent++;
      }
    }
    if (changed) await db.put(item);
  }
  return sent;
}

async function addPart(item, ...args) {
  await savePart(item, ...args);
  const sent = await syncPendingReminders();
  location.hash = 'item/' + item.id; render();
  toast(sent ? `Saved. ${sent} reminder${sent === 1 ? '' : 's'} sent to Remind` : 'Saved on this device');
}
let starting = false;
async function speak(item) {
  if (recording || starting) return; starting = true;
  const s = sheet(`<div class="note-live-head"><div><p class="eyebrow">LIVE NOTE</p><h2 id="note-title">${esc(item.title || (item.type === 'diary' ? 'Today’s diary' : 'Untitled note'))}</h2></div><span class="live-indicator" id="state">● Listening</span></div><div class="note-paper"><textarea id="live-note" class="live-note" aria-label="Your note as you speak" placeholder="Your words will appear here as you speak…" readonly></textarea></div><div class="note-live-tools"><div class="wave" aria-hidden="true">${bars}</div><p id="clock">00:00:00</p></div><p class="muted note-privacy">Live text may be processed by your browser’s speech service.</p><p class="warn" id="note" role="status"></p><div id="confirm" class="card" hidden><p></p><button id="yes">Yes</button> <button id="no">No</button></div><div class="note-bar"><div class="row note-actions"><button id="undo">Undo</button><button id="redo">Redo</button><button id="keep">Save</button></div><button class="primary" id="done" disabled>Done</button></div>`);
  const partId = uid(); let interrupted = false;
  const checkpoint = () => db.setKV('draft', { item, partId, ...recording.r.snapshot() }).catch(() => toast('Storage is full. Tap Done now.'));
  let after;
  const finish = async () => {
    if (!recording || recording.busy) return; recording.busy = true; $('#state', s).textContent = 'Saving';
    clearInterval(recording.t); await recording.writing?.catch(() => {});
    const { text, duration } = recording.result ||= await recording.r.stop();
    if (!text && !item.parts.some(p => p.id === partId)) { await db.setKV('draft', null); recording = null; close(); toast('Nothing heard'); return; }
    try {
      await addPart(item, text, { id: partId, duration, interrupted }); await db.setKV('draft', null); recording = null; close();
      if (after) speak(fresh('note'));
    } catch { $('#state', s).textContent = 'Could not save. Free some storage, then tap Done.'; recording.busy = false; }
  };
  let pendingVoiceConfirmation = null;
  const command = async c => {
    if (c === 'confirmation-yes' || c === 'confirmation-no') { const resolve = pendingVoiceConfirmation; if (resolve) resolve(c === 'confirmation-yes'); return; }
    if (c === 'speech-listening') { $('#state', s).textContent = '● Listening'; $('#note', s).textContent = ''; return; }
    if (c === 'confirmation-listening') { $('#state', s).textContent = '● Say yes or no'; return; }
    if (c === 'done') return finish();
    if (c === 'new note') { after = true; return finish(); }
    if (c === 'save') {
      if (recording.saving || recording.busy) return; recording.saving = true;
      const { text, duration } = recording.r.snapshot();
      try { await (recording.writing = savePart(item, text, { id: partId, duration })); await checkpoint(); toast('Saved. Still recording'); }
      catch { toast('Could not save. Still recording'); }
      recording.saving = false; return;
    }
    if (c.startsWith('delete') || c.startsWith('remove:') || c.startsWith('remove-range:') || c.startsWith('remove-punctuation:') || c.startsWith('replace:')) {
      if (pendingVoiceConfirmation) return;
      const box = $('#confirm', s); box.hidden = false;
      const punctuationNames = { 'full-stop':'full stop', comma:'comma', 'question-mark':'question mark', 'exclamation-mark':'exclamation mark', colon:'colon', semicolon:'semicolon', apostrophe:'apostrophe', 'quotation-mark':'quotation mark', dash:'dash', hyphen:'hyphen', 'open-bracket':'open bracket', 'close-bracket':'close bracket' };
      const arg = c.slice(c.indexOf(':') + 1), [first, second] = arg.split('::');
      const question = c.startsWith('remove-punctuation:') ? `Remove the ${punctuationNames[arg] || 'punctuation mark'}?`
        : c.startsWith('remove-range:') ? `Remove everything from “${first}” to “${second}”?`
        : c.startsWith('remove:') ? `Remove “${arg}”?`
        : c.startsWith('replace:') ? `Replace “${first}” with “${second}”?`
        : `Delete the ${c === 'delete' ? 'last word' : c.replace('delete ', '')}?`;
      $('p', box).textContent = question + ' Say “yes” or “no”.';
      const settle = accepted => {
        if (!pendingVoiceConfirmation) return;
        pendingVoiceConfirmation = null;
        recording.r.setConfirmationMode(false);
        if (!accepted) { box.hidden = true; $('#state', s).textContent = '● Listening'; toast('Cancelled. Nothing changed'); return; }
        const result = c.startsWith('remove:') || c.startsWith('remove-range:') || c.startsWith('remove-punctuation:') || c.startsWith('replace:') ? recording.r.editResult(c) : (recording.r.run(c), {ok:true});
        const note = $('#live-note', s);
        if (!result.ok) { box.hidden = true; $('#state', s).textContent = '● Listening'; toast(result.reason === 'multiple' ? 'Found more than once. Say a little more' : 'Not found. Nothing was removed'); return; }
        note.value = recording.r.snapshot().text; note.scrollTop = note.scrollHeight; box.hidden = true; toast(c.startsWith('replace:') ? 'Text replaced. Undo is available' : 'Removed. Undo is available');
      };
      pendingVoiceConfirmation = settle;
      recording.r.setConfirmationMode(true);
      $('#yes', s).onclick = () => settle(true);
      $('#no', s).onclick = () => settle(false);
      return;
    }
    if (c.startsWith('no-text')) { $('#state', s).textContent = '● Transcription unavailable'; const reason = c.split(':')[1]?.trim(); const messages = { unsupported: 'This browser does not provide live speech recognition.', 'not-allowed': 'Microphone or speech recognition permission was denied. Allow microphone access in Chrome site settings.', 'service-not-allowed': 'Chrome speech recognition service is blocked on this device.', 'language-not-supported': 'The selected speech language is not supported.', network: 'Chrome could not connect to its speech recognition service. Live text is unavailable in this session.', 'audio-capture': 'The microphone could not be accessed by speech recognition.', 'start-failed': 'Chrome could not start speech recognition.' }; $('#note', s).textContent = messages[reason] || ('Live speech recognition stopped' + (reason ? ' (' + reason + ').' : '.')); return; }
    const feedback = {
      backspace: 'Removed the last character',
      undo: 'Undone',
      redo: 'Redone',
      redo: 'Redone',
      'new line': 'Started a new line',
      'new paragraph': 'Started a new paragraph'
    };
    toast(feedback[c] || (c[0].toUpperCase() + c.slice(1)));
  };
  try {
    const r = await record(t => { const note = $('#live-note', s); note.value = t; note.scrollTop = note.scrollHeight; }, v => { const w = $('.wave', s); if (!w) return; w.style.setProperty('--v', v); clearTimeout(w.quiet); w.quiet = setTimeout(() => w.style.setProperty('--v', 0), 350); }, () => { interrupted = true; finish(); }, command, text => {
      if (!recording || recording.busy || !text.trim()) return;
      recording.writing = (recording.writing || Promise.resolve()).then(async () => {
        await savePart(item, text, { id: partId, duration: Date.now() - (recording.startedAt || Date.now()), interrupted });
        const sent = await syncPendingReminders();
        if (sent) toast(`${sent} reminder${sent === 1 ? '' : 's'} sent to Remind`);
      }).catch(() => toast('Could not transfer a reminder yet. Voiry will retry when possible.'));
    });
    const start = Date.now(); let n = 0;
    recording = { r, startedAt: Date.now(), t: setInterval(() => { $('#clock', s).textContent = new Date(Date.now() - start).toISOString().slice(11, 19); if (++n % 10 === 0) checkpoint(); }, 500) };
    $('#state', s).textContent = '● Connecting speech service';
    if (!r.supported) { $('#live-note', s).placeholder = 'Live transcription is not supported here. Please type your entry instead.'; $('#note', s).textContent = 'This browser does not support live speech recognition. No audio is being recorded.'; }
    $('#done', s).disabled = false; $('#done', s).onclick = finish;
    recording.checkpoint = checkpoint; $('#keep', s).onclick = () => command('save');
    for (const c of ['undo', 'redo']) $('#' + c, s).onclick = () => (() => { const note = $('#live-note', s); note.value = r.run(c); note.scrollTop = note.scrollHeight; })();
  } catch {
    s.innerHTML = '<h1>Microphone unavailable</h1><p>Allow the microphone in your browser’s site settings, or type instead.</p><button class="primary" id="type">Type instead</button> <p><button id="x">Back</button></p>';
    $('#x', s).onclick = close; $('#type', s).onclick = () => { close(); type(item); };
  } finally { starting = false; }
}
async function recover() {
  const d = await db.getKV('draft'); if (!d) return;
  const item = await db.get(d.item.id) || d.item;
  await addPart(item, d.text, { id: d.partId, duration: d.duration, interrupted: true });
  await db.setKV('draft', null); toast('Recovered an interrupted draft');
}
async function type(item) {
  const slot = 'typed:' + (item.parts.length ? item.id : item.type), old = await db.getKV(slot) || '';
  const s = sheet(`<h2>Write</h2><div class="note-paper"><textarea class="live-note" aria-label="Your words" autofocus>${esc(old)}</textarea></div><button class="primary" id="ok">Save</button><button class="quiet" id="x">Cancel</button>`);
  $('textarea', s).oninput = e => db.setKV(slot, e.target.value);
  $('#x', s).onclick = () => { close(); if ($('textarea', s).value) toast('Draft kept'); };
  $('#ok', s).onclick = async e => { const t = $('textarea', s).value.trim(); if (!t) return; e.target.disabled = true; await addPart(item, t); await db.setKV(slot, ''); close(); };
}

// Screens
const head = (t, extra = '') => `<div class="row between"><h1>${t}</h1>${extra}</div>`;
const find = '<a class="btn" href="#search">Search</a>';
const preview = x => esc(x.parts.map(p => p.text).join(' ').slice(0, 110) || 'No text yet');
const sound = () => '';
let limit = 30;
const more = l => l.length > limit ? '<button id="older">Show more</button>' : '';
const stack = l => `<div class="stack">${l.slice(0, limit).map(x => `<a href="#item/${x.id}" data-pick="${x.id}"><span class="date" aria-hidden="true"><b>${new Date(x.createdAt).getDate()}</b>${new Date(x.createdAt).toLocaleDateString(undefined, { month: 'short' })}</span><span class="text"><strong>${esc(x.title || 'Untitled')}</strong><span class="line">${preview(x)}</span><small>${day(x.createdAt)}, ${time(x.createdAt)}${sound(x)}</small></span></a>`).join('')}</div>`;
const sticky = l => `<div class="notes">${l.slice(0, limit).map(x => `<a href="#item/${x.id}" data-pick="${x.id}"><b>${esc(x.title || 'Untitled')}</b><p>${preview(x)}</p><small>${day(x.createdAt)}${sound(x)}</small></a>`).join('')}</div>`;

// Loose entries first, then each group under its name.
const grouped = (l, show) => {
  const part = l.slice(0, limit), names = [...new Set(part.map(x => x.group).filter(Boolean))].sort(), loose = part.filter(x => !x.group);
  return (loose.length ? show(loose) : '') + names.map(n => `<h2>${esc(n)}</h2>${show(part.filter(x => x.group === n))}`).join('') + more(l);
};
const select = selection({ view, db, sheet, close, ask, render: () => render(), toast, esc });

async function draw() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  const [route, id] = location.hash.slice(1).split('/'), items = (await db.all()).sort((a, b) => b.createdAt - a.createdAt);
  const live = items.filter(x => !x.deletedAt), diary = live.filter(x => x.type === 'diary'), notes = live.filter(x => x.type === 'note');
  const todays = diary.filter(x => key(x.createdAt) === key(Date.now()));
  const reminders = live.flatMap(x => x.parts.flatMap(p => (p.reminders || []).map(r => ({ r, x }))));
  const on = (sel, fn) => view.querySelectorAll(sel).forEach(b => b.onclick = () => fn(b.dataset.id, b));
  const current = route === 'today' ? 'home' : route || 'home';
  if (!nav.firstChild) nav.innerHTML = tabs.map(([t, d]) => `<a href="#${t}">${icon(d)}<span>${t[0].toUpperCase() + t.slice(1)}</span></a>`).join('');
  [...nav.children].forEach((a, i) => {
    if (tabs[i][0] === current) { a.setAttribute('aria-current', 'page'); nav.style.setProperty('--i', i); } else a.removeAttribute('aria-current');
  });
  nav.classList.toggle('away', !tabs.some(([t]) => t === current));
  view.dataset.screen = route || 'home';

  if (route === 'today') {
    view.innerHTML = `<div class="top"><a class="btn" href="#home">Back</a>${toggle()}</div><h1>Today’s diary</h1><p class="muted">${day(Date.now())}</p><div class="page"><p class="hand">What stayed with you today?</p></div><div class="actions"><button class="primary" id="speak">${mic}Start speaking</button><button id="type">Type instead</button></div><h2>Earlier today</h2>${todays.length ? stack(todays) + more(todays) : '<p class="muted">Nothing yet. Start wherever you like.</p>'}`;
    const target = () => todays[0] || fresh('diary');
    $('#speak').onclick = () => speak(target()); $('#type').onclick = () => type(target());
  } else if (route === 'diary') {
    const dates = new Set(diary.map(x => key(x.createdAt))), now = new Date(), y = now.getFullYear(), m = now.getMonth();
    const cal = `<h2>${now.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2><div class="cal">${'<span></span>'.repeat(new Date(y, m, 1).getDay())}${Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, i) => { const k = key(new Date(y, m, i + 1)); return `<button data-id="${k}" class="${dates.has(k) ? 'has' : ''}" aria-pressed="${k === picked}" aria-label="${day(new Date(y, m, i + 1))}${dates.has(k) ? ', has entries' : ''}">${i + 1}</button>`; }).join('')}</div>`;
    const list = mode === 'cal' && picked ? diary.filter(x => key(x.createdAt) === picked) : diary;
    view.innerHTML = head('Diary', find) + `<div class="row"><button id="list" class="${mode === 'list' ? 'primary' : ''}">List</button><button id="cal" class="${mode === 'cal' ? 'primary' : ''}">Calendar</button><button id="new">New entry</button></div>${mode === 'cal' ? cal : ''}<br>${list.length ? grouped(list, stack) : '<p>No entries here yet. Your words will gather on this page.</p><a class="btn primary" href="#today">Start today’s diary</a>'}`;
    $('#list').onclick = () => { mode = 'list'; render(); }; $('#cal').onclick = () => { mode = 'cal'; render(); };
    $('#new').onclick = () => speak(fresh('diary'));
    on('.cal button', k => { picked = k; render(); });
  } else if (route === 'notes') {
    view.innerHTML = head('Notes', find) + `<div class="row"><button class="primary" id="voice">New voice note</button><button id="typed">Type a note</button></div>${notes.length ? grouped(notes, sticky) : '<p>Ideas and lists live here, apart from your diary. Add your first note.</p>'}`;
    $('#voice').onclick = () => speak(fresh('note')); $('#typed').onclick = () => type(fresh('note'));
  } else if (route === 'item') {
    const x = live.find(i => i.id === id); if (!x) return location.hash = 'home';
    view.innerHTML = `<div class="top"><a class="btn" href="#${x.type === 'note' ? 'notes' : 'diary'}">Back</a>${toggle()}</div><label class="title">Title<input id="title" value="${esc(x.title)}"></label><small>${navigator.onLine ? '' : 'Offline · '}Saved on this device · sync pending</small>` +
      x.parts.map((p, i) => `<section class="card"><small>${day(p.at)}, ${time(p.at)}</small>${p.interrupted ? '<p class="warn">Interrupted dictation. It may be incomplete.</p>' : ''}<textarea data-i="${i}" aria-label="Text">${esc(p.text)}</textarea>` +
        (p.reminders || []).map(r => `<div class="card" data-r="${r.id}"><b class="warn">${status(r)}</b><label>Task<input name="task" value="${esc(r.task)}"></label><label>Date<input type="date" name="date" value="${r.date}"></label><label>Time<input type="time" name="time" value="${r.time}"></label><button class="send">Send to Remind</button> <button class="cancel">${r.cancelled ? 'Restore reminder' : 'Cancel reminder'}</button></div>`).join('') + '</section>').join('') +
      `<div class="row"><button class="primary" id="more">Speak more</button><button id="write">Type more</button><button class="danger" id="del">Delete</button></div>`;
    $('#title').onchange = e => { x.title = e.target.value; db.put(x); };
    view.querySelectorAll('textarea').forEach(t => { const fit = () => { t.style.height = 'auto'; t.style.height = Math.max(192, t.scrollHeight) + 'px'; }; requestAnimationFrame(fit); });
    view.querySelectorAll('textarea').forEach(t => t.oninput = () => { x.parts[t.dataset.i].text = t.value; t.style.height = 'auto'; t.style.height = Math.max(192, t.scrollHeight) + 'px'; db.put(x).catch(() => toast('Could not save')); });
    view.querySelectorAll('[data-r] input').forEach(f => f.onchange = async () => { const card = f.closest('[data-r]'), r = x.parts.flatMap(p => p.reminders || []).find(r => r.id === card.dataset.r); r[f.name] = f.value; $('b', card).textContent = status(r); await db.put(x); });
    on('.send', async (_, b) => { const r = x.parts.flatMap(p => p.reminders || []).find(r => r.id === b.closest('[data-r]').dataset.r); b.disabled = true; await send(r); await db.put(x); toast(status(r)); render(); });
    on('.cancel', async (_, b) => { const r = x.parts.flatMap(p => p.reminders || []).find(r => r.id === b.closest('[data-r]').dataset.r); r.cancelled = !r.cancelled; await db.put(x); render(); });
    $('#more').onclick = () => speak(x); $('#write').onclick = () => type(x);
    $('#del').onclick = async () => { if (await ask('Move to Recently Deleted? You have 30 days to restore it.', 'Delete')) { x.deletedAt = Date.now(); await db.put(x); location.hash = x.type === 'note' ? 'notes' : 'diary'; } };
  } else if (route === 'search') {
    view.innerHTML = head('Search') + '<input type="search" id="q" aria-label="Search diary and notes" placeholder="Search diary and notes"><div id="res"></div>';
    $('#q').oninput = e => {
      const query = e.target.value.trim(); const q = query.toLowerCase();
      const hits = q ? live.filter(x => (x.title + ' ' + x.parts.map(p => p.text).join(' ')).toLowerCase().includes(q)) : [];
      const marked = value => { const safe = esc(value); if (!query) return safe; const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return safe.replace(new RegExp('(' + escaped + ')', 'ig'), '<mark>$1</mark>'); };
      $('#res').innerHTML = hits.map(x => { const all = x.parts.map(p => p.text).join(' '), source = all || x.title, at = Math.max(0, source.toLowerCase().indexOf(q) - 30); return `<a class="card" style="display:block" href="#item/${x.id}"><small>${x.type === 'note' ? 'Note' : 'Diary entry'} · ${day(x.createdAt)}</small><br><b>${marked(x.title || 'Untitled')}</b><p>${marked(source.slice(at, at + 120))}</p></a>`; }).join('') || (q ? '<p>No results. Try another word.</p>' : '');
    };
    $('#q').focus();
  } else if (route === 'settings') {
    const opt = (k, list) => `<select id="${k}">${list.map(([v, n]) => `<option value="${v}" ${String(cfg[k] ?? '') === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    view.innerHTML = head('Settings') + `<section class="group"><h2>Personalisation</h2><label>Display name<input id="name" value="${esc(cfg.name)}"></label><label>Theme${opt('theme', [['', 'System'], ['light', 'Light'], ['dark', 'Dark']])}</label><label>Accent${opt('accent', [['', 'Amber'], ['plum', 'Plum'], ['forest', 'Forest'], ['ocean', 'Ocean']])}</label></section><section class="group"><h2>Privacy and security</h2><label>Lock after${opt('idle', [['1', '1 minute'], ['', '5 minutes'], ['15', '15 minutes']])}</label><div class="row"><button id="lock">Lock now</button><button id="change">${cfg.pin ? 'Change PIN' : 'Set PIN'}</button>${cfg.pin ? '<button id="recq">Recovery question</button><button id="off">Turn off PIN</button>' : ''}</div></section><section class="group"><h2>Connect to Remind</h2><p class="card" id="remindConnectionStatus">${isRemindConnected() ? 'Connected. Complete voice reminders will be sent to your Remind account.' : 'Voiry first checks for your existing Remind session automatically. If needed, open Remind in this browser once. For another browser or device, generate a 12-character linking code in Remind Settings and enter it here.'}</p><a class="btn" href="https://essentiamichael-boop.github.io/remind-app/#settings" target="_blank" rel="noopener">Open Remind settings</a><label>12-character linking code<input id="remindCode" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Enter code from Remind" ${isRemindConnected() ? 'disabled' : ''}></label><button class="primary" id="connectRemind" ${isRemindConnected() ? 'disabled' : ''}>${isRemindConnected() ? 'Remind connected' : 'Connect Remind'}</button></section><section class="group"><h2>Storage</h2><a class="btn" href="#deleted">Recently Deleted</a></section><section class="group"><h2>About</h2><p>Voiry 0.4, development build</p></section>`;
    view.querySelectorAll('input:not(#remindCode),select').forEach(f => f.onchange = () => { cfg[f.id] = f.value; save(); theme(); toast('Saved'); });
    $('#lock').onclick = lock;
    const saved = async m => { await save(); close(); render(); toast(m); };
    $('#change').onclick = () => verify(() => newPin(cfg.a ? () => saved('PIN saved') : recovery));
    if (cfg.pin) { $('#recq').onclick = () => verify(recovery); $('#off').onclick = () => verify(async () => { delete cfg.pin; await saved('PIN turned off'); }); }
    $('#connectRemind')?.addEventListener('click', async () => {
      const button = $('#connectRemind'), code = $('#remindCode').value.trim();
      button.disabled = true; button.textContent = 'Connecting…';
      try {
        await connectRemind(code);
        connectRemindTransport(sendReminder);
        $('#remindCode').value = '';
        const sent = await syncPendingReminders();
        toast(sent ? `Remind connected. ${sent} pending reminder${sent === 1 ? '' : 's'} sent.` : 'Voiry is now connected to Remind');
        render();
      } catch (error) {
        $('#remindConnectionStatus').textContent = error.message || 'Could not connect to Remind. Check the code and try again.';
        button.disabled = false; button.textContent = 'Connect Remind';
      }
    });
  } else if (route === 'deleted') {
    const gone = items.filter(x => x.deletedAt);
    view.innerHTML = '<a class="btn" href="#settings">Back</a><h1>Recently Deleted</h1>' + (gone.map(x => { const remaining = Math.max(0, 30 - Math.floor((Date.now() - x.deletedAt) / 864e5)); return `<div class="card"><b>${esc(x.title || 'Untitled')}</b><p>${preview(x)}</p><small>Deleted ${day(x.deletedAt)} · ${remaining} day${remaining === 1 ? '' : 's'} remaining</small><p><button class="back" data-id="${x.id}">Restore</button> <button class="danger kill" data-id="${x.id}">Delete forever</button></p></div>`; }).join('') || '<p>Nothing here.</p>');
    on('.back', async i => { const x = await db.get(i); delete x.deletedAt; await db.put(x); toast('Restored'); render(); });
    on('.kill', async i => { if (await ask('Delete forever? This can’t be undone.', 'Delete forever')) { await db.remove(i); render(); } });
  } else {
    const h = new Date().getHours();
    view.innerHTML = `<div class="top"><p class="brand">Voiry</p>${toggle()}</div><p class="muted">${day(Date.now())}</p><h1>Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${cfg.name ? ', ' + esc(cfg.name) : ''}</h1>${navigator.onLine ? '' : '<p class="warn">Offline. You can still write and record.</p>'}<a class="today-page" href="#today"><span class="num" aria-hidden="true">${new Date().getDate()}</span><span class="start">Start today’s diary</span><span class="pen" aria-hidden="true">${mic}</span></a><h2>Recently</h2>${diary.length ? stack(diary.slice(0, 3)) : '<p class="muted">Your first memory starts with a few spoken words.</p>'}${reminders.length ? `<h2>Remind</h2><div class="card">${isRemindConnected() ? 'Connected to Remind. Your reminders are transferred automatically.' : 'Connect Remind in Settings to transfer your reminders.'}${reminders.map(({ r, x }) => `<p><a href="#item/${x.id}">${esc(r.task)}<br><small class="warn">${status(r)}</small></a></p>`).join('')}</div>` : ''}`;
  }
  on('#older', () => { limit += 30; render(); });
  select.paint();
  const where = location.hash.slice(1) || 'home';
  view.classList.toggle('enter', where !== shown); shown = where;
  [...view.children].forEach((c, n) => c.style.setProperty('--n', n));
}
function render() {
  if (locked) return;
  if (document.startViewTransition) document.startViewTransition(draw); else draw();
}
addEventListener('hashchange', () => { select.reset(); if (!recording) { if (!locked) close(); render(); scrollTo(0, 0); } });
addEventListener('beforeunload', e => recording && e.preventDefault());
let seen = Date.now();
const idle = () => { if (!locked && !recording && Date.now() - seen > (cfg.idle || 5) * 60000) lock(); };
['pointerdown', 'keydown'].forEach(n => addEventListener(n, () => { idle(); seen = Date.now(); }, true));
setInterval(idle, 10000); document.addEventListener('visibilitychange', idle);

// Remove legacy audio blobs from older builds. New entries store transcript text only.
async function removeLegacyAudio() {
  for (const item of await db.all()) {
    let changed = false;
    for (const part of item.parts || []) {
      for (const field of ['audio', 'mime', 'size', 'raw']) {
        if (field in part) { delete part[field]; changed = true; }
      }
    }
    if (changed) await db.put(item);
  }
  const draft = await db.getKV('draft');
  if (draft) {
    delete draft.audio; delete draft.raw;
    for (const part of draft.item?.parts || []) {
      delete part.audio; delete part.mime; delete part.size; delete part.raw;
    }
    await db.setKV('draft', draft);
  }
}
cfg = await db.getKV('cfg') || {}; theme();
await removeLegacyAudio();
try { if (await initialiseRemind()) { connectRemindTransport(sendReminder); await syncPendingReminders(); } } catch (error) { console.warn('Remind connection will retry later', error); }
addEventListener('online', () => syncPendingReminders());
for (const x of await db.all()) if (x.deletedAt < Date.now() - 30 * 864e5) await db.remove(x.id);
cfg.pin ? lock() : cfg.done ? unlock() : intro();
navigator.serviceWorker?.register('service-worker.js').then(reg => reg.addEventListener('updatefound', () => {
  const w = reg.installing; w.addEventListener('statechange', () => w.state === 'installed' && navigator.serviceWorker.controller && toast('Update ready. Close and reopen Voiry.'));
}));
