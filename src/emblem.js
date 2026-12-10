// The Guild emblem book: a frame (31 shapes) with a symbol on it (112 symbols in 5 categories), each in 16 colours, drawn 17 x 17 pixels like the game's own
// guild emblem creator. Art: public/sprites/emblem/, the game's own pictures (scripts/extract-emblems.mjs). main.js calls into this file while the book is open; this file does not know about the character side.
import { assetUrl } from './assets.js';
const KEY = 'maple-layers:emblem-v2'; // v1 (until 2026-12-10) numbered frames and symbols as espy.world did, not as the game does: restore() converts it once
const OLD_KEY = 'maple-layers:emblem-v1';
// espy.world's number -> the game's number, found by comparing every picture (scripts/extract-emblems.mjs)
const FROM_ESPY = {
  frame: [0, 13, 1, 2, 14, 7, 8, 15, 16, 17, 18, 9, 4, 19, 6, 20, 21, 3, 5, 22, 23, 24, 25, 10, 11, 26, 27, 28, 12, 29, 30],
  animal: [12, 0, 1, 13, 14, 15, 16, 2, 3, 4, 5, 6, 7, 17, 18, 19, 20, 8, 9, 10, 11],
  plant: [0, 1, 2, 3, 6, 4, 5],
  pattern: [0, 1, 16, 2, 3, 4, 17, 18, 5, 6, 7, 8, 19, 9, 10, 11, 12, 20, 21, 13, 14, 15],
  etc: [0, 23, 1, 2, 24, 25, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 26, 20, 21],
};
// All of it is the game's own (UI/Guild.img/guildEmblem, scripts/extract-emblems.mjs) and numbered as the game lists it: frames 00-30 (ids 00001000+),
// symbols per category from 00 (ids 00002000+ animal, 3000+ plant, 4000+ pattern, 5000+ letter, 9000+ etc).
export const FRAMES = 31;
export const EMBLEMS = { animal: 21, plant: 7, pattern: 22, letter: 36, etc: 27 }; // category -> how many
const HIDDEN = new Set(['etc22']); // a blank see-through square the game holds in one colour only: not offered
export const COLOURS = ['orange', 'yellow', 'brown', 'dark-green', 'light-cyan', 'dark-blue', 'dark-purple', 'red', 'peach', 'olive', 'light-green', 'dark-cyan', 'light-blue', 'light-purple', 'white', 'black']; // the game's own order: the seven colours a player can pick, then the nine only random emblems give
// The colour of a swatch, the main colour of the art in it (a frame and an emblem are not tinted the same, so each has its own).
const SWATCH = {
  frame: { black: '#222222', white: '#eeeeee', peach: '#ddddaa', red: '#ff2222', orange: '#ee9944', yellow: '#eedd22', 'light-green': '#799955', 'dark-green': '#229966', 'light-cyan': '#22aacc', 'dark-cyan': '#449988', 'light-blue': '#5577aa', 'dark-blue': '#2244ff', 'light-purple': '#883388', 'dark-purple': '#7755aa', olive: '#445533', brown: '#996655' },
  emblem: { black: '#000000', white: '#ffffff', peach: '#ffffcc', red: '#ff0000', orange: '#ff8800', yellow: '#ffdd00', 'light-green': '#66cc00', 'dark-green': '#008844', 'light-cyan': '#00ddff', 'dark-cyan': '#00ccaa', 'light-blue': '#5588ee', 'dark-blue': '#0011ff', 'light-purple': '#ff55ee', 'dark-purple': '#7733ff', olive: '#445533', brown: '#884433' },
};
// What the game only gives through Randomise and cannot be picked by hand there (it can here; it is only marked; the owner's lists, 2026-12-10; the owner counted from 1, so every number here is one less).
// Frames are given as the ones that CAN be picked, colours too; emblems as the ones that cannot. Emblems are 'category' + number (e.g. 'animal03').
const PICKABLE_FRAMES = Array.from({ length: 13 }, (_, n) => n); // frames 00-12 (the owner's list, 2026-12-10, in espy.world's numbering, is exactly these in the game's); 30, the nearly empty frame (a see-through square), is randomise-only too
const PICKABLE_COLOURS = ['orange', 'yellow', 'dark-green', 'light-cyan', 'dark-blue', 'dark-purple', 'brown'];
export const RANDOM_ONLY = {
  frames: Array.from({ length: FRAMES }, (_, n) => n).filter(n => !PICKABLE_FRAMES.includes(n)),
  emblems: [...Array.from({ length: 9 }, (_, i) => `animal${12 + i}`), 'plant06', 'pattern16', 'pattern17', 'pattern18', 'pattern19', 'pattern20', 'pattern21', 'etc23', 'etc24', 'etc25', 'etc26'], // the owner's list, translated from espy.world's numbering to the game's
  colours: COLOURS.filter(c => !PICKABLE_COLOURS.includes(c)),
};

const nn = n => String(n).padStart(2, '0');
const nameOf = c => c.replace(/-/g, ' ').replace(/^./, m => m.toUpperCase());
const emblemKey = (type, n) => `${type}${nn(n)}`;
export const frameUrl = (n, colour) => assetUrl(`sprites/emblem/bg/${colour}/bg${nn(n)}_${colour}.png`);
export const emblemUrl = (type, n, colour) => assetUrl(`sprites/emblem/fg/${type}/${colour}/${type}${nn(n)}_${colour}.png`);
const frameBlocked = n => RANDOM_ONLY.frames.includes(n);
const emblemBlocked = (type, n) => RANDOM_ONLY.emblems.includes(emblemKey(type, n));
const colourBlocked = c => RANDOM_ONLY.colours.includes(c);
const anyBlocked = () => RANDOM_ONLY.frames.length + RANDOM_ONLY.emblems.length + RANDOM_ONLY.colours.length > 0;

let h;              // helpers from main.js: { el, $, panelHeading, panelSection, flash, icon, refresh, goTab }
let canvas = null;
// Placeholders: load() fills them in (the choice saved on this device, or a random one); there is no default look. `name` is the guild's name, shown beside the emblem as in the game (up to 12 characters).
const st = { frame: { n: 0, colour: COLOURS[0] }, emblem: { type: 'animal', n: 0, colour: COLOURS[0] }, name: '' };
const browse = { frame: st.frame.colour, emblem: st.emblem.colour }; // the colour each list is drawn in (like the hair colour of the Hair list)

function save() { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} }
function restore() {
  try {
    let s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!s) { // a look saved with espy.world's numbering
      s = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null'); if (!s) return false;
      if (Number.isInteger(s.frame?.n)) s.frame.n = FROM_ESPY.frame[s.frame.n] ?? -1;
      if (Number.isInteger(s.emblem?.n) && FROM_ESPY[s.emblem.type]) s.emblem.n = FROM_ESPY[s.emblem.type][s.emblem.n] ?? -1;
    }
    const f = s.frame, e = s.emblem;
    const okF = Number.isInteger(f?.n) && f.n >= 0 && f.n < FRAMES && COLOURS.includes(f.colour);
    const okE = !!EMBLEMS[e?.type] && Number.isInteger(e.n) && e.n >= 0 && e.n < EMBLEMS[e.type] && !HIDDEN.has(emblemKey(e.type, e.n)) && COLOURS.includes(e.colour);
    if (!okF || !okE) return false;
    st.frame = { n: f.n, colour: f.colour }; st.emblem = { type: e.type, n: e.n, colour: e.colour };
    if (typeof s.name === 'string') st.name = s.name.slice(0, 12);
    browse.frame = st.frame.colour; browse.emblem = st.emblem.colour;
    return true;
  } catch { return false; }
}
// The first time the book opens: the choice saved on this device, or (the very first time) a random one, saved at once. After that the current choice is
// always kept, so there is never a return to a default.
let started = false;
export function load(helpers) { h = helpers; if (started) return; started = true; if (!restore()) { randomise(); st.emblem = { type: 'etc', n: 1, colour: 'light-purple' }; st.name = 'henehoes'; save(); } } // first time: a random frame, the default symbol and name (owner, 2026-12-10)

// ---------- what the book shows ----------
export const tabs = () => [{ key: 'emblem', label: 'Symbol' }, { key: 'frame', label: 'Frame' }];
export const chapterTitle = key => key === 'frame' ? 'Frame' : 'Symbol';
export const tabOf = key => key === 'frame' ? 'frame' : 'emblem'; // a tab key left over from another book opens the Symbol tab

const img = (src, label) => { const i = h.el('img', { src, alt: label, draggable: false, loading: 'lazy' }); i.width = i.height = 17; return i; };
const RANDOM_TIP = 'Only attainable via randomly generated emblems';

// One small tile: the art at 3x, pixel-sharp. `chosen` marks the selected one; one that only Randomise can give is shown but cannot be picked.
// `src` is one picture, or a list drawn on top of each other (the frame, then the emblem: the whole emblem as it will look).
const stack = (srcs, label) => h.el('span', { className: 'emb-stack' }, ...srcs.map(u => img(u, label)));
function tile({ src, label, chosen, blocked, onPick, full = false }) {
  const b = h.el('button', { className: 'emb', type: 'button', title: blocked ? `${label}: ${RANDOM_TIP}` : label }, Array.isArray(src) ? stack(src, label) : img(src, label));
  b.setAttribute('aria-label', blocked ? `${label}: ${RANDOM_TIP}` : label);
  b.setAttribute('aria-pressed', String(!!chosen));
  if (blocked) { b.classList.add('random-only'); b.append(randomTag(true, full)); } // the Datamine card colourway and an R badge; it can still be picked here
  b.onclick = onPick;
  return b;
}

function colourBar(part) {
  const row = h.el('div', { className: 'swatches', role: 'group', 'aria-label': `${part === 'frame' ? 'Frame' : 'Symbol'} colour of the list` });
  for (const c of COLOURS) {
    const dot = h.el('i'); dot.style.background = SWATCH[part][c];
    const blocked = colourBlocked(c);
    const b = h.el('button', { className: 'swatch' + (blocked ? ' random-only' : ''), type: 'button', title: blocked ? `${nameOf(c)}: ${RANDOM_TIP}` : nameOf(c) }, dot);
    b.setAttribute('aria-label', blocked ? `${nameOf(c)}: ${RANDOM_TIP}` : nameOf(c));
    b.setAttribute('aria-pressed', String(browse[part] === c));
    b.onclick = () => { browse[part] = c; h.refresh(); };
    row.append(b);
  }
  return h.el('div', { className: 'colour-bar' }, h.el('span', { className: 'bar-label', textContent: `${part === 'frame' ? 'Frame' : 'Symbol'} colour` }), row);
}

export function renderContent(c, tab) {
  const part = tabOf(tab), toolbar = h.$('toolbar');
  // the same notice box as the Upcoming tab's "speculative" note, above the colour selection
  if (anyBlocked()) toolbar.append(h.el('div', { className: 'empty-note unconfirmed emb-note', role: 'note' }, h.el('span', { className: 'empty-badge', textContent: 'R', 'aria-hidden': 'true' }),
    h.el('div', { className: 'note-main' }, h.el('p', { className: 'note-text' }, h.el('strong', { textContent: 'Colours, frames, and symbols labelled R ' }), 'are only attainable via randomly generated emblems.'))));
  toolbar.append(colourBar(part));
  if (part === 'frame') {
    c.append(h.el('h3', { className: 'group-title', textContent: `Frames · ${FRAMES}` }));
    const grid = h.el('div', { className: 'emb-grid' });
    for (let n = 0; n < FRAMES; n++) grid.append(tile({ src: frameUrl(n, browse.frame), label: `Frame ${nn(n)}`, chosen: st.frame.n === n && st.frame.colour === browse.frame, blocked: frameBlocked(n), onPick: () => { st.frame = { n, colour: browse.frame }; save(); h.refresh(); } }));
    return c.append(grid);
  }
  for (const [type, count] of Object.entries(EMBLEMS)) {
    c.append(h.el('h3', { className: 'group-title', textContent: `${nameOf(type)} · ${Array.from({ length: count }, (_, n) => n).filter(n => !HIDDEN.has(emblemKey(type, n))).length}` }));
    const grid = h.el('div', { className: 'emb-grid' });
    for (let n = 0; n < count; n++) if (!HIDDEN.has(emblemKey(type, n))) grid.append(tile({ src: emblemUrl(type, n, browse.emblem), label: `${nameOf(type)} ${nn(n)}`, chosen: st.emblem.type === type && st.emblem.n === n && st.emblem.colour === browse.emblem, blocked: emblemBlocked(type, n), onPick: () => { st.emblem = { type, n, colour: browse.emblem }; save(); h.refresh(); } }));
    c.append(grid);
  }
}

// ---------- the Selected panel (left): the chosen emblem and frame, then every colour of the one whose tab is open ----------
const frameName = () => `Frame ${nn(st.frame.n)}`;
const emblemName = () => `${nameOf(st.emblem.type)} ${nn(st.emblem.n)}`;
// The R badge at a tile's top-right corner (R = Random): the same badge as on the colour swatches, on every tile that only Randomise gives
// In the Selected panel (full) it reads RANDOM in full, the Character book's DATAMINE label; the small tiles of the catalogue carry just the R.
const randomTag = (blocked, full = false) => !blocked ? null : full ? h.el('span', { className: 'badge upcoming-badge', textContent: 'RANDOM' }) : h.el('span', { className: 'emb-r', textContent: 'R', 'aria-hidden': 'true' });
export function renderPanel(c, tab) {
  const part = tabOf(tab);
  const input = h.el('input', { type: 'text', maxLength: 12, value: st.name, placeholder: 'Guild name' });
  input.setAttribute('aria-label', 'Guild name');
  input.oninput = () => { st.name = input.value; save(); draw(); };
  c.append(h.el('div', { className: 'text-fields' }, h.el('label', { className: 'text-field' }, h.el('span', { textContent: 'Guild name' }), input)));
  c.append(h.el('h3', { textContent: 'Selected' }));
  const pick = (key, label, src, blocked) => {
    const b = h.el('button', { className: 'emb-selected', type: 'button', title: `${label}: show its colours` }, img(src, label), h.el('span', { textContent: key === 'frame' ? 'Frame' : 'Symbol' }), randomTag(blocked, true));
    if (blocked) b.classList.add('random-only');
    b.setAttribute('aria-pressed', String(part === key));
    b.onclick = () => h.goTab(key);
    return b;
  };
  c.append(h.el('div', { className: 'emb-selected-row' }, pick('emblem', emblemName(), emblemUrl(st.emblem.type, st.emblem.n, st.emblem.colour), emblemBlocked(st.emblem.type, st.emblem.n)), pick('frame', frameName(), frameUrl(st.frame.n, st.frame.colour), frameBlocked(st.frame.n))));
  const cur = part === 'frame' ? st.frame : st.emblem;
  const grid = h.el('div', { className: 'emb-grid colours' });
  for (const col of COLOURS) {
    const blocked = colourBlocked(col);
    // Each colour is shown on the whole emblem (frame and emblem together), changing only the part being edited.
    const b = tile({ src: part === 'frame' ? [frameUrl(st.frame.n, col), emblemUrl(st.emblem.type, st.emblem.n, st.emblem.colour)] : [frameUrl(st.frame.n, st.frame.colour), emblemUrl(st.emblem.type, st.emblem.n, col)], label: nameOf(col), chosen: cur.colour === col, blocked, full: true, onPick: () => { cur.colour = col; browse[part] = col; save(); h.refresh(); } });
    b.append(h.el('span', { className: 'emb-name', textContent: nameOf(col) }));
    grid.append(b);
  }
  c.append(h.panelHeading(part === 'frame' ? 'Frame' : 'Symbol', part === 'frame' ? frameName() : emblemName()), h.panelSection(part === 'frame' ? 'Frame colour' : 'Symbol colour', grid));
}

// ---------- randomise (the stage's button) ----------
const pick = list => list[Math.floor(Math.random() * list.length)];
export function randomise() { // anything, including what cannot be picked by hand
  const pool = Object.entries(EMBLEMS).flatMap(([type, n]) => Array.from({ length: n }, (_, i) => ({ type, n: i })).filter(x => !HIDDEN.has(emblemKey(x.type, x.n))));
  st.frame = { n: Math.floor(Math.random() * FRAMES), colour: pick(COLOURS) };
  st.emblem = { ...pick(pool), colour: pick(COLOURS) }; // the open tab and the colour being browsed stay as they are (like Randomise in the Character book)
  save();
}

// ---------- the stage: the Henesys backdrop with the guild tag under the ground line, as the game draws it under a character's name ----------
// Everything is drawn at the game's own size (one art pixel = n screen pixels): the name is plain 11px bold text, and the whole tag is then scaled up
// without smoothing, so the text is as small and blocky as in the game (the font size is not raised).
const TAG_H = 15, TAG_GAP = 2, TAG_PAD = 3;
const FONT = '700 11px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
const loaded = new Map();
const picture = src => loaded.get(src) ?? loaded.set(src, new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; })).get(src);
// The tag at 1x: the emblem on its frame, then (if the guild has a name) the name on a translucent dark label. -> a canvas
function tagImage(f, e) {
  const name = st.name.trim(), m = document.createElement('canvas').getContext('2d');
  m.font = FONT;
  const textW = name ? Math.ceil(m.measureText(name).width) : 0, labelW = name ? textW + 2 * TAG_PAD : 0;
  const cv = document.createElement('canvas'); cv.width = 17 + (name ? TAG_GAP + labelW : 0); cv.height = 17;
  const x = cv.getContext('2d'); x.imageSmoothingEnabled = false;
  x.drawImage(f, 0, 0); x.drawImage(e, 0, 0);
  if (name) {
    const lx = 17 + TAG_GAP, ly = (17 - TAG_H) / 2;
    x.fillStyle = 'rgba(0, 0, 0, 0.6)'; x.fillRect(lx, ly, labelW, TAG_H);
    x.clearRect(lx, ly, 1, 1); x.clearRect(lx + labelW - 1, ly, 1, 1); x.clearRect(lx, ly + TAG_H - 1, 1, 1); x.clearRect(lx + labelW - 1, ly + TAG_H - 1, 1, 1); // the corners cut by a pixel
    x.font = FONT; x.fillStyle = '#fff'; x.textBaseline = 'alphabetic'; x.fillText(name, lx + TAG_PAD, ly + TAG_H - 4); // the font's own small size, as the browser draws it; the zoom below only enlarges it
  }
  return cv;
}
let drawToken = 0;
export async function draw() {
  if (!canvas) return;
  const token = ++drawToken;
  let f, e;
  try {
    [f, e] = await Promise.all([picture(frameUrl(st.frame.n, st.frame.colour)), picture(emblemUrl(st.emblem.type, st.emblem.n, st.emblem.colour)), document.fonts.load(FONT, st.name || 'Ag').catch(() => {})]);
  } catch { return; } // a missing picture leaves the stage as it was
  if (token !== drawToken) return;
  const stage = h.$('stage'), W = stage.clientWidth - 2, H = stage.clientHeight - 2, d = window.devicePixelRatio || 1;
  const tag = tagImage(f, e);
  let css = 3; while (css > 1 && tag.width * css > W * 0.94) css--; // the biggest whole-number zoom the tag fits at
  const n = Math.max(1, Math.round(css * d)), sw = Math.ceil(W * d / n), sh = Math.ceil(H * d / n);
  canvas.width = sw * n; canvas.height = sh * n;
  canvas.style.width = `${canvas.width / d}px`; canvas.style.height = `${canvas.height / d}px`;
  const x = canvas.getContext('2d'); x.imageSmoothingEnabled = false; x.clearRect(0, 0, canvas.width, canvas.height);
  const ground = Math.max(4, Math.min(Math.round(sh * 0.36), sh - 15 - 17 - 3)); // the ground line sits a third of the way down; the tag hangs under it, where the game puts a name
  if (h.backdrop()) h.drawBackdrop(x, n, Math.round(h.centreX - sw / 2), h.footEdge - ground, canvas.width, canvas.height);
  else { x.fillStyle = '#9bd0ee'; x.fillRect(0, 0, canvas.width, canvas.height); }
  x.drawImage(tag, Math.round((sw - tag.width) / 2) * n, (ground + 15) * n, tag.width * n, tag.height * n);
  canvas.setAttribute('aria-label', `Guild emblem: symbol ${emblemName()} in ${nameOf(st.emblem.colour)} on ${frameName()} in ${nameOf(st.frame.colour)}${st.name.trim() ? `, guild ${st.name.trim()}` : ''}`);
}
export function renderStage() {
  if (!canvas) {
    canvas = h.el('canvas', { id: 'emblem-canvas', role: 'img' });
    h.$('stage').append(canvas);
  }
  canvas.style.display = '';
  draw();
}
export const hideStage = () => { if (canvas) canvas.style.display = 'none'; };
