// The player's own order of the touch buttons: drag one to move it, make it bigger or smaller, put it away. What is saved lives in settings.touchLayout, see `layout` in touch.js.
import { el } from './dom.js';
import { layout, full } from './touch.js';

// show: the function of screens.js that changes the screen. back: where to go when it is done.
export function arrange(show, back) {
  let id = null, held = null; const btn = (text, onclick, cls = '') => el('button', { type: 'button', className: cls, onclick }, text), leave = keep => { mark(null); layout.close(keep); back(); };
  const title = el('h2'), size = el('input', { type: 'range', min: .6, max: 1.9, step: .05, ariaLabel: 'גודל הכפתור', oninput: () => { layout.change(id, { k: +size.value }); draw(); } }), percent = el('output'), warn = el('p', { className: 'note bad', role: 'status' }), away = btn('', () => { layout.change(id, { off: !layout.where(id).off }); draw(); });
  const mark = to => { if (id) layout.node(id).classList.remove('sel'); id = to; if (id) layout.node(id).classList.add('sel'); };
  const draw = () => {
    const p = id && layout.where(id); title.textContent = id ? layout.name(id) : 'גוררים כפתור למקום חדש'; size.disabled = !id; size.value = p?.k ?? 1; percent.textContent = id ? Math.round(p.k * 100) + '%' : ''; away.disabled = !id || layout.needed(id); away.textContent = p?.off ? 'להציג' : 'להסתיר'; const on = id ? layout.under(id) : []; warn.textContent = on.length ? `עולה על: ${on.map(layout.name).join(', ')}` : '';
  };
  const tools = el('div', { className: 'tools' }, title, el('label', { className: 'slider' }, el('span', {}, 'גודל'), size, percent), warn, el('div', { className: 'choices' }, away, btn('החלפת צדדים', () => { layout.flip(); draw(); }), btn('ברירת מחדל', () => { layout.reset(); draw(); })), el('div', { className: 'row' }, btn('שמירה', () => leave(true), 'go'), btn('ביטול', () => leave(false), 'quiet')));
  const face = el('div', { className: 'arrange' }, document.getElementById('hud').hidden && el('div', { className: 'ghost map' }, 'מפה'), document.getElementById('hud').hidden && el('div', { className: 'ghost life' }, 'חיים וכדורים'), tools, el('div', { className: 'upright' }, 'סובבו את המכשיר לרוחב', btn('חזרה', () => leave(false), 'quiet')));
  // The panel stands in the way of some places, so its title moves it. Everything else on the screen belongs to the buttons.
  let away0 = null, dx = 0, dy = 0; title.onpointerdown = e => { e.stopPropagation(); title.setPointerCapture(e.pointerId); away0 = [e.clientX - dx, e.clientY - dy]; }; title.onpointermove = e => { if (!away0) return; dx = e.clientX - away0[0]; dy = e.clientY - away0[1]; tools.style.setProperty('--dx', dx + 'px'); tools.style.setProperty('--dy', dy + 'px'); }; title.onpointerup = title.onpointercancel = () => { away0 = null; };
  face.onpointerdown = e => { if (held || tools.contains(e.target)) return; const to = layout.at(e.clientX, e.clientY); mark(to); draw(); if (!to) return; const b = layout.node(to).getBoundingClientRect(); held = { finger: e.pointerId, x: b.x + b.width / 2 - e.clientX, y: b.y + b.height / 2 - e.clientY, from: [e.clientX, e.clientY], moved: false }; face.setPointerCapture(e.pointerId); };
  face.onpointermove = e => { if (e.pointerId !== held?.finger) return; if (!held.moved && Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < 6) return; held.moved = true; face.classList.add('busy'); layout.move(id, e.clientX + held.x, e.clientY + held.y); }; // a tap only chooses
  face.onpointerup = face.onpointercancel = e => { if (e.pointerId !== held?.finger) return; held = null; face.classList.remove('busy'); draw(); };
  show('arrange', face); layout.open(); full(); draw();
}
