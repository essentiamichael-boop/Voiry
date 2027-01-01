// Press and hold a diary entry or note to select it, then rename, group or delete.
export function selection({ view, db, sheet, close, ask, render, toast, esc }) {
  const picked = new Set();
  let on = false, timer, start, held = false;
  const cards = () => [...view.querySelectorAll('[data-pick]')];
  const make = (id, html) => { const n = document.createElement('div'); n.id = id; n.hidden = true; n.innerHTML = html; document.body.append(n); return n; };
  const top = make('seltop', '<button id="selx">Cancel</button><strong aria-live="polite"></strong><button id="selall">Select all</button>');
  const bar = make('selbar', '<button id="selname">Rename</button><button id="selgroup">Group</button><button id="seldel" class="danger">Delete</button>');
  const nav = document.getElementById('nav');

  // Keeps ticks and buttons in step without redrawing the page.
  function paint() {
    const all = cards();
    for (const id of picked) if (!all.some(c => c.dataset.pick === id)) picked.delete(id);
    all.forEach(c => {
      if (on) { c.setAttribute('role', 'checkbox'); c.setAttribute('aria-checked', picked.has(c.dataset.pick)); }
      else { c.removeAttribute('role'); c.removeAttribute('aria-checked'); }
    });
    document.body.classList.toggle('selecting', on);
    top.hidden = bar.hidden = !on;
    if (on) nav.hidden = true;
    top.querySelector('strong').textContent = picked.size + ' selected';
    bar.querySelector('#selname').disabled = picked.size !== 1;
    bar.querySelector('#selgroup').disabled = bar.querySelector('#seldel').disabled = !picked.size;
  }
  function begin(id) {
    if (!on) { on = true; history.pushState({ select: true }, ''); } // so the phone's Back button cancels
    picked.add(id); paint();
  }
  function reset() { if (!on) return; on = false; picked.clear(); nav.hidden = false; paint(); }
  const end = () => { reset(); if (history.state?.select) history.back(); };
  const flip = id => { picked.has(id) ? picked.delete(id) : picked.add(id); paint(); };

  const cancel = () => clearTimeout(timer);
  view.addEventListener('pointerdown', e => {
    held = false; cancel();
    const card = e.target.closest('[data-pick]'); if (!card || e.button) return;
    start = [e.clientX, e.clientY];
    timer = setTimeout(() => { held = true; navigator.vibrate?.(25); begin(card.dataset.pick); }, 450);
  });
  view.addEventListener('pointermove', e => start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10 && cancel());
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => view.addEventListener(n, cancel));
  addEventListener('scroll', cancel, { passive: true });
  view.addEventListener('click', e => {
    const card = e.target.closest('[data-pick]'); if (!card || !(on || held)) return;
    e.preventDefault();
    if (held) held = false; else flip(card.dataset.pick);
  });
  // Stops the browser's own link menu; also lets a right click or the menu key start selecting.
  view.addEventListener('contextmenu', e => {
    const card = e.target.closest('[data-pick]'); if (!card) return;
    e.preventDefault(); cancel(); if (!on) begin(card.dataset.pick);
  });
  view.addEventListener('dragstart', e => e.target.closest('[data-pick]') && e.preventDefault());
  view.addEventListener('keydown', e => {
    const card = e.target.closest('[data-pick]'); if (on && card && e.key === ' ') { e.preventDefault(); flip(card.dataset.pick); }
  });
  addEventListener('popstate', reset);
  addEventListener('keydown', e => e.key === 'Escape' && on && !document.querySelector('#layer > *') && end());

  const chosen = async () => (await db.all()).filter(x => picked.has(x.id));
  const apply = async (items, change, message) => {
    try { for (const x of items) { change(x); await db.put(x); } }
    catch { return toast('Could not save'); }
    close(); end(); render(); toast(message);
  };

  top.querySelector('#selx').onclick = end;
  top.querySelector('#selall').onclick = () => { cards().forEach(c => picked.add(c.dataset.pick)); paint(); };
  bar.querySelector('#seldel').onclick = async () => {
    const items = await chosen(), n = items.length;
    if (await ask(`Move ${n} to Recently Deleted? You have 30 days to restore ${n === 1 ? 'it' : 'them'}.`, 'Delete')) apply(items, x => x.deletedAt = Date.now(), 'Moved to Recently Deleted');
  };
  bar.querySelector('#selname').onclick = async () => {
    const [x] = await chosen(); if (!x) return;
    const s = sheet(`<h2>Rename</h2><label>Title<input id="newname" value="${esc(x.title)}" maxlength="80"></label><button class="primary" id="ok">Save</button><button class="quiet" id="no">Cancel</button>`);
    s.querySelector('#no').onclick = close;
    s.querySelector('#ok').onclick = () => apply([x], i => i.title = s.querySelector('#newname').value.trim(), 'Renamed');
  };
  bar.querySelector('#selgroup').onclick = async () => {
    const items = await chosen(); if (!items.length) return;
    const names = [...new Set((await db.all()).filter(x => !x.deletedAt && x.type === items[0].type && x.group).map(x => x.group))];
    const s = sheet(`<h2>Group</h2><label>Group name<input id="gname" maxlength="40"></label><div class="row">${names.map(n => `<button class="existing">${esc(n)}</button>`).join('')}</div><button class="primary" id="ok">Save</button>${items.some(x => x.group) ? '<button id="ungroup">Remove from group</button>' : ''}<button class="quiet" id="no">Cancel</button>`);
    const input = s.querySelector('#gname');
    s.querySelectorAll('.existing').forEach(b => b.onclick = () => input.value = b.textContent);
    s.querySelector('#no').onclick = close;
    s.querySelector('#ok').onclick = () => { const name = input.value.trim(); if (!name) return toast('Enter a group name'); apply(items, x => x.group = name, 'Grouped'); };
    s.querySelector('#ungroup')?.addEventListener('click', () => apply(items, x => delete x.group, 'Removed from group'));
  };
  return { paint, reset };
}
