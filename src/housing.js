// The Housing book: pick a home, then place furniture in it (at most LIMITS per home: 48 decor pieces, plus 1 chest and 1 crafting station (50 in all), each counted on its own). Furniture can be dragged anywhere in the
// home; the selected piece carries a mirror button (top left) and a remove button (top right) right on it, and, if the piece has other
// states (a ceiling light that can be lit), a state button between them (the `states` list in the catalogue). Data:
// public/housing/catalog.json (made by scripts/extract-housing.mjs). main.js calls into this file while the Housing book is open;
// this file does not know about the character side.
import { assetUrl, loadCors } from './assets.js';
const KEY = 'maple-layers:housing-v2'; // v2: the home pictures are cropped to the house, so v1 positions would be off
// What one home holds, per group of furniture: chests and crafting stations count toward their own limit, not the decor limit.
export const LIMITS = { decor: 48, chests: 1, stations: 1 }; // 50 pieces in all (owner, 2026-12-13)
const NAMES = { decor: ['decor piece', 'decor pieces'], chests: ['chest', 'chests'], stations: ['crafting station', 'crafting stations'] };
let h;            // helpers from main.js: { el, $, iconBox, flash, refresh }
let data = null;  // the catalogue
let canvas = null, flipBtn = null, delBtn = null, stateBtn = null, countEl = null;
const st = { home: null, layouts: {}, selected: null }; // layouts: homeId -> [{ uid, id, x, y, flip, state }] (later = in front; state is a furniture state id such as 'on', or null for the default)
let uid = 1;
// Several pieces selected together (drag a box on empty space, or Shift-click): uids, only ever used while there are 2 or more (a lone piece is `selected`).
const group = new Set();
let marquee = null; // the box being dragged on empty space, in home coordinates: { x0, y0, x1, y1 }
const members = () => layout().filter(p => group.has(p.uid));

const furnitureOf = id => data.furniture.find(f => f.id === id);
const homeOf = () => data?.homes.find(x => x.id === st.home) ?? data?.homes[0];
const layout = () => (st.layouts[homeOf().id] ??= []);
const picked = () => layout().find(p => p.uid === st.selected);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// The picture a placed piece shows: its state's (own size and anchor), or the default.
const stateOf = (p, f = furnitureOf(p.id)) => (p.state && f.states?.find(s => s.id === p.state)) || null;
const artOf = (p, f = furnitureOf(p.id)) => stateOf(p, f)?.art ?? f.art;
// Switching goes default -> each state in turn -> default. The button says what pressing it does.
const VERBS = { on: ['Turn on', 'Turn off'] };
const nextState = (p, f = furnitureOf(p.id)) => { const l = f.states ?? [], i = p.state ? l.findIndex(s => s.id === p.state) : -1; return i + 1 < l.length ? l[i + 1].id : null; };
const stateVerb = (p, f = furnitureOf(p.id)) => { const n = nextState(p, f); return n ? (VERBS[n]?.[0] ?? `Switch to ${f.states.find(s => s.id === n).label}`) : (VERBS[p.state]?.[1] ?? 'Back to default'); };
const countOf = group => layout().filter(p => furnitureOf(p.id)?.group === group).length;
export const isFull = group => !!data && countOf(group) >= LIMITS[group];
// "3/48 decor · 1/1 chest · 0/1 crafting station", for the counter on the stage
const countLine = () => `${countOf('decor')}/${LIMITS.decor} decor · ${countOf('chests')}/${LIMITS.chests} chest · ${countOf('stations')}/${LIMITS.stations} crafting station`;

// ---------- saving ----------
function save() { try { localStorage.setItem(KEY, JSON.stringify({ home: st.home, layouts: Object.fromEntries(Object.entries(st.layouts).map(([k, l]) => [k, l.map(({ id, x, y, flip, state }) => ({ id, x, y, flip, ...(state && { state }) }))])) })); } catch {} }
// For loading a saved home: known furniture only, and no more of each group than a home holds.
function keepWithinLimits() { const seen = {}; return p => { const g = furnitureOf(p.id)?.group; return !!g && (seen[g] = (seen[g] ?? 0) + 1) <= LIMITS[g]; }; }
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (!s) return;
    if (data.homes.some(x => x.id === s.home)) st.home = s.home;
    for (const [k, l] of Object.entries(s.layouts ?? {})) {
      const home = data.homes.find(x => x.id === k); if (!home) continue;
      st.layouts[k] = (Array.isArray(l) ? l : []).filter(keepWithinLimits()).map(p => ({ uid: uid++, id: p.id, x: clamp(Math.round(+p.x || 0), home.left, home.left + home.width), y: clamp(Math.round(+p.y || 0), home.top, home.top + home.height), flip: !!p.flip, state: furnitureOf(p.id).states?.some(s => s.id === p.state) ? p.state : null }));
    }
  } catch {}
}

export async function load(helpers) {
  h = helpers;
  if (data) return;
  data = await (await fetch('/housing/catalog.json')).json();
  // A home's catalogue entry is the whole map picture (picW x picH) plus two rectangles in its pixels: `origin` (where a saved piece's 0,0 is: the
  // top-left of the very first published crop, never changed, so saved furniture never moves) and `crop` (the part shown, free to change).
  // Here a home is given the shape the rest of this file uses: width/height = the crop's size, left/top = where the crop starts in saved coordinates.
  for (const m of data.homes) { m.picW = m.width; m.picH = m.height; m.left = m.crop.x - m.origin.x; m.top = m.crop.y - m.origin.y; m.width = m.crop.w; m.height = m.crop.h; }
  st.home = data.homes[0].id;
  restore();
}
export const loaded = () => !!data;

// ---------- what the book shows ----------
export const tabs = () => data ? [{ key: 'homes', label: 'Homes', count: 0 }, ...data.groups.map(g => ({ key: g.id, label: g.label, count: layout().filter(p => furnitureOf(p.id)?.group === g.id).length }))] : [];
export const chapterTitle = key => key === 'homes' ? 'Homes' : data?.groups.find(g => g.id === key)?.label ?? '';

export function renderContent(c, tab, matches, changed) {
  if (tab === 'homes') {
    const grid = h.el('div', { className: 'grid homes' });
    for (const home of data.homes.filter(x => matches(x.name))) {
      const img = homeThumb(home); // the card shows just the crop, drawn the same way as the stage
      const b = h.el('button', { className: 'card home-card', type: 'button' }, h.el('span', { className: 'art-box' }, img), h.el('span', { className: 'label', textContent: home.name }));
      b.title = home.name;
      b.setAttribute('aria-pressed', String(homeOf().id === home.id));
      b.onclick = () => { st.home = home.id; st.selected = null; group.clear(); save(); changed(); };
      grid.append(b);
    }
    c.append(h.el('p', { className: 'hint', textContent: `Choose a home, then open Decor, Chests or Crafting stations and click furniture to put it in. A home holds up to ${LIMITS.decor} decor pieces, plus 1 chest and 1 crafting station.` }), grid);
    return;
  }
  const full = isFull(tab), [one, many] = NAMES[tab], max = LIMITS[tab], theMost = max === 1 ? `a ${one}` : `${max} ${many}`;
  c.append(h.el('p', { className: `hint${full ? ' full' : ''}`, textContent: full
    ? `This home already has ${theMost}, the most it holds. Remove ${max === 1 ? 'it' : 'one'} to add another.`
    : `${countOf(tab)} of ${max} ${max === 1 ? one : many} placed.${tab === 'decor' ? ' Chests and crafting stations have their own limit.' : ''}` }));
  const grid = h.el('div', { className: 'grid' });
  for (const f of data.furniture.filter(f => f.group === tab && matches(f.name))) {
    const b = h.el('button', { className: 'card', type: 'button' }, h.iconBox(f.icon), h.el('span', { className: 'label', textContent: f.name }));
    b.title = f.desc ? `${f.name}: ${f.desc}` : f.name;
    if (f.states) b.title += `\n(Has another state: select it once it is placed and press its ${f.states[0].label} button, or S)`;
    if (full) { b.disabled = true; b.title = `${b.title}\n(This home already has ${theMost})`; }
    b.onclick = () => { if (add(f.id)) changed(); };
    grid.append(b);
  }
  c.append(grid);
}

// ---------- changing the layout ----------
function add(id) {
  const g = furnitureOf(id).group;
  if (isFull(g)) { h.flash(LIMITS[g] === 1 ? `This home already has a ${NAMES[g][0]}` : `This home is full: ${LIMITS[g]} ${NAMES[g][1]} is the most`); return false; }
  const home = homeOf(), n = layout().length;
  const p = { uid: uid++, id, x: Math.round(home.left + home.width * 0.5 + ((n % 5) - 2) * 40), y: Math.round(home.top + home.height * 0.6), flip: false, state: null };
  layout().push(p); group.clear(); st.selected = p.uid; save();
  return true;
}
export function removeItem(u = st.selected) { const l = layout(), i = l.findIndex(p => p.uid === u); if (i === -1) return; l.splice(i, 1); group.delete(u); if (group.size < 2) group.clear(); if (st.selected === u) st.selected = null; save(); }
export function flipSelected() { const p = picked(); if (p) { p.flip = !p.flip; save(); } }
export function switchSelected() { const p = picked(); if (p && furnitureOf(p.id).states) { p.state = nextState(p); save(); } }
export function clearAll() { st.layouts[homeOf().id] = []; st.selected = null; group.clear(); save(); }
export const placedCount = () => data ? layout().length : 0;

// ---------- the left panel: what is placed ----------
export function renderPanel(c, changed) {
  c.append(h.el('h3', { textContent: `Placed Furniture (${layout().length}/${LIMITS.decor + LIMITS.chests + LIMITS.stations})` }));
  const l = layout();
  if (!l.length) return c.append(h.el('div', { className: 'empty-note', role: 'note' }, h.el('span', { className: 'empty-badge', textContent: 'i', 'aria-hidden': 'true' }), h.el('p', {}, h.el('strong', { textContent: 'Nothing placed yet.' }), ` Pick furniture from the book to add it, then drag it into place. A home holds up to ${LIMITS.decor} decor pieces, plus 1 chest and 1 crafting station.`)));
  if (l.length > 1) c.append(h.el('p', { className: 'hint', textContent: 'Drag a box on empty space in the home to pick several pieces and move them together (arrow keys and Delete work on all of them). Shift-click adds or removes one.' }));
  const grid = h.el('div', { className: 'equipped grid' });
  [...l].reverse().forEach(p => { // front-most first
    const f = furnitureOf(p.id);
    const b = h.el('button', { className: 'card mini', type: 'button' }, h.iconBox(f.icon, 44), h.el('span', { className: 'label', textContent: f.name }));
    b.title = f.name; b.setAttribute('aria-label', f.name); b.setAttribute('aria-pressed', String(p.uid === st.selected || group.has(p.uid)));
    b.onclick = () => { group.clear(); st.selected = p.uid; changed(); };
    const x = h.el('button', { className: 'remove', type: 'button', title: `Remove ${f.name}` });
    x.setAttribute('aria-label', `Remove ${f.name}`); x.onclick = () => { removeItem(p.uid); changed(); };
    grid.append(h.el('div', { className: 'slot' }, b, x));
  });
  c.append(grid);
}

// ---------- the stage: the home with its furniture ----------
const pics = new Map();
function pic(file) {
  let i = pics.get(file);
  if (!i) { i = loadCors(new Image()); i.onload = () => { i._alpha = null; draw(); }; i.src = assetUrl(file); pics.set(file, i); }
  return i;
}
const alphaOf = img => { // the picture's alpha channel, for clicking only on the solid parts
  if (img._alpha) return img._alpha;
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data, a = new Uint8Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
  return (img._alpha = { w: c.width, a });
};
let view = { s: 1, ox: 0, oy: 0, W: 0, H: 0 };

// The stage is sized to the home's own proportions (so the picture always fills it, with no empty space at the sides) and made as
// big as the left half allows: the left column is widened to suit, and the Placed panel under it fills the height the stage leaves.
const CATALOGUE_W = 480, MIN_PANEL = 200; // px: three 92px cards and their gaps, plus the book padding and its tab rail; the least height of the Placed Furniture panel
const narrow = matchMedia('(max-width: 800px)'); // the one-column phone layout
function sizeStage() {
  const stage = h.$('stage'), home = homeOf(), app = stage.closest('.app'), side = stage.parentElement;
  const aspect = home.width / home.height;
  let W, H;
  if (narrow.matches) {
    app.style.removeProperty('--left');
    W = Math.min(app.clientWidth - 20, Math.floor(window.innerHeight * 0.46 * aspect)); H = Math.round(W / aspect);
  } else {
    const cs = getComputedStyle(side), padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight), padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const gap = parseFloat(cs.rowGap) || 0, availH = side.clientHeight - padY - MIN_PANEL - gap; // the Placed Furniture panel takes whatever height the stage leaves, at least MIN_PANEL
    const idealW = Math.floor(availH * aspect), inner = app.clientWidth - 26;
    // the catalogue is as narrow as three cards across (CATALOGUE_W); the stage gets the rest, as wide as its height allows
    app.style.setProperty('--left', `${Math.round(Math.min(inner - CATALOGUE_W, Math.max(inner * 0.5, idealW + padX)))}px`);
    W = Math.min(side.clientWidth - padX, idealW); H = Math.round(W / aspect);
  }
  stage.style.width = `${W}px`; stage.style.height = `${H}px`;
}
const resetStageSize = () => { const stage = h.$('stage'); stage.style.width = stage.style.height = ''; stage.closest('.app').style.removeProperty('--left'); };
function fit() {
  sizeStage();
  const stage = h.$('stage'), home = homeOf();
  const W = stage.clientWidth - 2, H = stage.clientHeight - 2;
  const s = Math.max(W / home.width, H / home.height); // the same shape, so this fills the stage exactly
  view = { s, ox: (W - home.width * s) / 2 - home.left * s, oy: (H - home.height * s) / 2 - home.top * s, W, H }; // saved coordinates start at the first crop's corner, so the shown crop sits home.left/top in from there
}
const SVG = d => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export function renderStage() {
  if (!data) return;
  const stage = h.$('stage');
  if (!canvas) {
    canvas = h.el('canvas', { id: 'housing', tabIndex: 0 });
    canvas.setAttribute('aria-label', `Home. Drag furniture to move it, or drag a box on empty space to pick several. Arrow keys nudge the selected piece, F mirrors it, S switches it on or off if it can be, Delete removes it.`);
    canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move); canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('keydown', key);
    // Mirror (top left) and remove (top right) sit on the selected piece itself.
    flipBtn = h.el('button', { className: 'item-btn item-flip', type: 'button', title: 'Mirror this piece' }); flipBtn.setAttribute('aria-label', 'Mirror this piece');
    flipBtn.innerHTML = SVG('<path d="m3 7 5 5-5 5V7"/><path d="m21 7-5 5 5 5V7"/><path d="M12 20v2M12 14v2M12 8v2M12 2v2"/>'); // Lucide "flip-horizontal-2" (ISC licence)
    delBtn = h.el('button', { className: 'item-btn item-del', type: 'button', title: 'Take this piece out of the home' }); delBtn.setAttribute('aria-label', 'Remove this piece from the home');
    delBtn.innerHTML = SVG('<path d="M6 6l12 12M18 6L6 18"/>');
    stateBtn = h.el('button', { className: 'item-btn item-state', type: 'button' });
    stateBtn.innerHTML = SVG('<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>'); // Lucide "lightbulb" (ISC licence)
    for (const b of [flipBtn, delBtn, stateBtn]) b.addEventListener('pointerdown', e => e.stopPropagation());
    stateBtn.onclick = () => { switchSelected(); draw(); h.refresh(); canvas.focus(); };
    flipBtn.onclick = () => { flipSelected(); draw(); h.refresh(); canvas.focus(); };
    delBtn.onclick = () => { removeItem(); draw(); h.refresh(); canvas.focus(); };
    countEl = h.el('span', { className: 'house-count', role: 'status' });
    stage.append(canvas, flipBtn, stateBtn, delBtn, countEl);
  }
  draw();
}
export const hideStage = () => { for (const e of [canvas, flipBtn, stateBtn, delBtn, countEl]) if (e) e.style.display = 'none'; if (data) resetStageSize(); };
export const showStage = () => { for (const e of [canvas, flipBtn, stateBtn, delBtn, countEl]) if (e) e.style.display = ''; draw(); };

// A home is two pictures of the whole map: `back` (the sky and hills) and the scene on top of it (transparent where the sky shows). The sky and hills
// are drawn home.backShift map pixels lower than the map has them (so, say, only the upper part of the hill shows). If that leaves a gap above them, it is
// filled with the sky's own top edge carried upward (a soft horizontal gradient of its first rows). g is already set so saved coordinates are its units.
const ready = i => !!i && i.complete && i.naturalWidth > 0;
function skyEdge(img) { // the picture's top rows, averaged into 24 colours across (cached on the picture)
  if (img._edge) return img._edge;
  const c = document.createElement('canvas'); c.width = 24; c.height = 1; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, img.naturalWidth, 4, 0, 0, 24, 1);
  const d = x.getImageData(0, 0, 24, 1).data; return (img._edge = Array.from({ length: 24 }, (_, i) => `rgb(${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]})`));
}
function paintHome(g, home, back, front) {
  const { crop } = home, shift = home.backShift ?? 0;
  if (ready(back)) {
    const sy = crop.y - shift, gap = Math.max(0, -sy);
    if (gap) { const grd = g.createLinearGradient(home.left, 0, home.left + home.width, 0); skyEdge(back).forEach((c, i, a) => grd.addColorStop(i / (a.length - 1), c)); g.fillStyle = grd; g.fillRect(home.left, home.top, home.width, gap + 1); }
    g.drawImage(back, crop.x, Math.max(sy, 0), crop.w, crop.h - gap, home.left, home.top + gap, home.width, home.height - gap);
  }
  if (ready(front)) g.drawImage(front, crop.x, crop.y, crop.w, crop.h, home.left, home.top, home.width, home.height);
}
function homeThumb(home) { // a canvas the width of the card (drawn at twice the size so it stays sharp)
  const c = document.createElement('canvas'); c.className = 'home-thumb'; c.setAttribute('role', 'img'); c.setAttribute('aria-label', home.name);
  const W = 330, k = W / home.width; c.width = W; c.height = Math.round(home.height * k); c.style.aspectRatio = `${home.width} / ${home.height}`;
  const load = f => { const i = loadCors(new Image()); i.onload = go; i.src = assetUrl(f); return i; };
  const go = () => { if (!ready(back) || !ready(front)) return; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.setTransform(k, 0, 0, k, -home.left * k, -home.top * k); paintHome(g, home, back, front); c.dataset.ready = '1'; };
  const back = load(home.back), front = load(home.file);
  return c;
}
const bounds = (p, f) => { const a = artOf(p, f); return { left: p.flip ? p.x - (a.w - a.ox) : p.x - a.ox, top: p.y - a.oy, w: a.w, h: a.h }; };
export function draw() {
  if (!canvas || !data) return;
  fit();
  const d = window.devicePixelRatio || 1, home = homeOf();
  canvas.width = Math.round(view.W * d); canvas.height = Math.round(view.H * d);
  canvas.style.width = `${view.W}px`; canvas.style.height = `${view.H}px`;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.setTransform(d * view.s, 0, 0, d * view.s, d * view.ox, d * view.oy);
  paintHome(g, home, pic(home.back), pic(home.file));
  for (const p of layout()) {
    const a = artOf(p), img = pic(a.file); if (!img.complete || !img.naturalWidth) continue;
    g.save(); g.translate(p.x, p.y); if (p.flip) g.scale(-1, 1); g.drawImage(img, -a.ox, -a.oy); g.restore();
  }
  const p = picked();
  const frame = (q, colour) => { const b = bounds(q, furnitureOf(q.id)); g.lineWidth = 2 / view.s; g.setLineDash([6 / view.s, 4 / view.s]); g.strokeStyle = colour; g.strokeRect(b.left - 2, b.top - 2, b.w + 4, b.h + 4); g.setLineDash([]); };
  if (p) frame(p, '#ff8a1c'); // a dashed frame around the selected piece
  for (const q of members()) frame(q, '#ff8a1c'); // and around each piece picked with a box
  if (marquee) { // the box being dragged
    const x = Math.min(marquee.x0, marquee.x1), y = Math.min(marquee.y0, marquee.y1), w = Math.abs(marquee.x1 - marquee.x0), hh = Math.abs(marquee.y1 - marquee.y0);
    g.fillStyle = 'rgba(40, 110, 200, 0.18)'; g.fillRect(x, y, w, hh); g.lineWidth = 1.5 / view.s; g.setLineDash([5 / view.s, 3 / view.s]); g.strokeStyle = '#2a6ec8'; g.strokeRect(x, y, w, hh); g.setLineDash([]);
  }
  countEl.textContent = countLine(); countEl.classList.toggle('full', isFull('decor'));
  placeButtons(p);
}

// The buttons ride on the selected piece's top corners (mirror left, remove right, and the state button after the mirror one when the
// piece has states), kept inside the stage and apart from each other.
function placeButtons(p) {
  const on = !!p && !!flipBtn;
  if (!flipBtn) return;
  const f = on && furnitureOf(p.id), hasState = on && !!f.states;
  flipBtn.hidden = delBtn.hidden = !on; stateBtn.hidden = !hasState;
  if (!on) return;
  if (hasState) { const v = stateVerb(p, f); stateBtn.title = v; stateBtn.setAttribute('aria-label', v); stateBtn.setAttribute('aria-pressed', String(!!p.state)); }
  const b = bounds(p, f), S = 22, n = hasState ? 3 : 2;
  const left = 1 + view.ox + b.left * view.s, right = 1 + view.ox + (b.left + b.w) * view.s, top = 1 + view.oy + b.top * view.s;
  const lx = clamp(left, S / 2 + 2, view.W - S * (n - 0.5) - 2 * n), rx = clamp(Math.max(right, lx + (S + 2) * (n - 1)), S * (n - 0.5) + 2 * n, view.W - S / 2 - 2), ty = clamp(top, S / 2 + 2, view.H);
  flipBtn.style.left = `${Math.round(lx - S / 2)}px`; flipBtn.style.top = `${Math.round(ty - S / 2)}px`;
  if (hasState) { stateBtn.style.left = `${Math.round(lx + S / 2 + 2)}px`; stateBtn.style.top = `${Math.round(ty - S / 2)}px`; }
  delBtn.style.left = `${Math.round(rx - S / 2)}px`; delBtn.style.top = `${Math.round(ty - S / 2)}px`;
}

// ---------- mouse, touch and keys ----------
let drag = null;
const toHome = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - view.ox) / view.s, (e.clientY - r.top - view.oy) / view.s]; };
function hit(hx, hy) { // front-most piece with a solid pixel under the point
  const l = layout();
  for (let i = l.length - 1; i >= 0; i--) {
    const p = l[i], a = artOf(p), img = pic(a.file); if (!img.complete || !img.naturalWidth) continue;
    const col = Math.floor(p.flip ? p.x - hx + a.ox : hx - p.x + a.ox), row = Math.floor(hy - p.y + a.oy);
    if (col < 0 || row < 0 || col >= a.w || row >= a.h) continue;
    if (alphaOf(img).a[row * a.w + col] > 12) return p;
  }
  return null;
}
// Moving a group: the same shift for every piece, limited so none of them leaves the home.
const shiftBox = ms => { const home = homeOf(); return { minX: home.left - Math.min(...ms.map(m => m.x0)), maxX: home.left + home.width - Math.max(...ms.map(m => m.x0)), minY: home.top - Math.min(...ms.map(m => m.y0)), maxY: home.top + home.height - Math.max(...ms.map(m => m.y0)) }; };
function down(e) {
  canvas.focus();
  const [hx, hy] = toHome(e), p = hit(hx, hy);
  if (!p) { // empty space: start a selection box (a plain click with no drag just clears the selection)
    const had = st.selected != null || group.size > 0;
    st.selected = null; group.clear(); marquee = { x0: hx, y0: hy, x1: hx, y1: hy, moved: false, had };
    canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'crosshair'; draw(); h.refresh(); return;
  }
  if (e.shiftKey) { // add or remove one piece from the group
    if (!group.size && st.selected != null && st.selected !== p.uid) group.add(st.selected);
    if (group.has(p.uid)) group.delete(p.uid); else group.add(p.uid);
    if (group.size < 2) { st.selected = group.size ? [...group][0] : null; group.clear(); } else st.selected = null;
    draw(); h.refresh(); return;
  }
  if (group.size > 1 && group.has(p.uid)) { // pick up the whole group
    const ms = members().map(m => ({ p: m, x0: m.x, y0: m.y }));
    drag = { group: ms, hx, hy, box: shiftBox(ms) };
    canvas.setPointerCapture(e.pointerId); canvas.classList.add('dragging'); draw(); return;
  }
  group.clear(); st.selected = p.uid;
  const l = layout(); l.push(l.splice(l.indexOf(p), 1)[0]); // the piece you pick up comes to the front
  drag = { p, dx: p.x - hx, dy: p.y - hy };
  canvas.setPointerCapture(e.pointerId); canvas.classList.add('dragging'); draw();
}
function move(e) {
  if (marquee) {
    const [hx, hy] = toHome(e); marquee.x1 = hx; marquee.y1 = hy;
    if (Math.abs(hx - marquee.x0) * view.s > 3 || Math.abs(hy - marquee.y0) * view.s > 3) marquee.moved = true;
    draw(); return;
  }
  if (!drag) { const [hx, hy] = toHome(e); canvas.style.cursor = hit(hx, hy) ? 'grab' : 'default'; return; }
  const [hx, hy] = toHome(e), home = homeOf();
  if (drag.group) {
    const dx = clamp(hx - drag.hx, drag.box.minX, drag.box.maxX), dy = clamp(hy - drag.hy, drag.box.minY, drag.box.maxY);
    for (const m of drag.group) { m.p.x = Math.round(m.x0 + dx); m.p.y = Math.round(m.y0 + dy); }
    draw(); return;
  }
  drag.p.x = Math.round(clamp(hx + drag.dx, home.left, home.left + home.width)); drag.p.y = Math.round(clamp(hy + drag.dy, home.top, home.top + home.height)); draw();
}
function up() {
  if (marquee) { // the box picks every piece it touches: none keeps nothing, one is an ordinary selection, several become the group
    const m = marquee; marquee = null; canvas.style.cursor = 'default';
    if (m.moved) {
      const x0 = Math.min(m.x0, m.x1), x1 = Math.max(m.x0, m.x1), y0 = Math.min(m.y0, m.y1), y1 = Math.max(m.y0, m.y1);
      const hits = layout().filter(p => { const b = bounds(p, furnitureOf(p.id)); return b.left < x1 && b.left + b.w > x0 && b.top < y1 && b.top + b.h > y0; });
      if (hits.length === 1) st.selected = hits[0].uid; else if (hits.length > 1) hits.forEach(q => group.add(q.uid));
    }
    draw(); h.refresh(); return;
  }
  if (!drag) return; drag = null; canvas.classList.remove('dragging'); save(); h.refresh();
}
function key(e) {
  const step = e.shiftKey ? 10 : 1, home = homeOf();
  if (group.size > 1) { // arrows and Delete act on every picked piece
    const ms = members().map(m => ({ p: m, x0: m.x, y0: m.y })), box = shiftBox(ms);
    const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (dir) { const dx = clamp(dir[0], box.minX, box.maxX), dy = clamp(dir[1], box.minY, box.maxY); for (const m of ms) { m.p.x += dx; m.p.y += dy; } }
    else if (e.key === 'Delete' || e.key === 'Backspace') ms.forEach(m => removeItem(m.p.uid));
    else return;
    e.preventDefault(); save(); draw(); h.refresh(); return;
  }
  const p = picked(); if (!p) return;
  const nudge = (dx, dy) => { p.x = clamp(p.x + dx, home.left, home.left + home.width); p.y = clamp(p.y + dy, home.top, home.top + home.height); };
  if (e.key === 'ArrowLeft') nudge(-step, 0); else if (e.key === 'ArrowRight') nudge(step, 0); else if (e.key === 'ArrowUp') nudge(0, -step); else if (e.key === 'ArrowDown') nudge(0, step);
  else if (e.key === 'f' || e.key === 'F') flipSelected();
  else if (e.key === 's' || e.key === 'S') switchSelected();
  else if (e.key === 'Delete' || e.key === 'Backspace') removeItem();
  else return;
  e.preventDefault(); save(); draw(); h.refresh();
}
