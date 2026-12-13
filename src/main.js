import { assetUrl, loadCors } from './assets.js';
import { passGate } from './gate.js';
import '@fontsource/noto-sans-kr/latin-700.css'; // bold, for the guild name tag in the Guild emblem book
import '@fontsource/noto-sans-kr/latin-500.css'; // the game's own text font (its client embeds Noto Sans KR Medium), for the text drawn on the Ink-and-Wash rings
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/600.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import { adjustColour, composite } from './compose.js';
import { LEGACY_IDS } from './legacy-ids.js';
import { drawNameTag, drawPlainTag, loadFont } from './ring.js';
import * as housing from './housing.js';
import * as emblem from './emblem.js';
import { fetchRank, lookFromRank } from './classicrank.js';

// Vercel Web Analytics (page views only). Only in the production build: during development and tests it would load a debug script
// from vercel-scripts.com and log to the console. On a deployment it needs Analytics switched on in the Vercel project settings.
// Loaded on the side and allowed to fail: an ad or tracker blocker that blocks anything called "analytics" must not stop the app
// (as a plain import it did: the whole page stayed empty).
if (import.meta.env.PROD && !location.hostname.endsWith('github.io')) import('@vercel/analytics').then(m => m.inject()).catch(() => {}); // Vercel's analytics only work on Vercel

const W = 160, H = 230;          // working canvas, in sprite pixels (tall: a chat bubble sits above the head, a name tag below the feet)
const OX = 60, OY = 112;          // where the skin's top-left sits on that canvas

// A slot named in DISABLED_SLOTS is hidden from the tabs, the Equipped panel, the preview, Random and saved defaults (code and data stay).
const narrowLayout = matchMedia('(max-width: 800px)'); // the one-column phone layout (see the media query in style.css)
// The possible-upcoming items (their cards and the Released | Upcoming switches) are hidden while this is false; code and data stay.
// The Upcoming tab itself always shows, holding only the note on why the next boxes can no longer be predicted.
const SHOW_UPCOMING = false;
// Datamined clothing, weapons and rings (their All · Datamine views, and in Search) are shown only in a build with VITE_DATAMINE=1: the
// GitHub Pages test site (henehoes.github.io) is built that way; the Vercel site is not (listing them all cost too many file requests on
// its free tier). Face and Hair keep their datamine views everywhere.
const SHOW_DATAMINE_WEARABLES = import.meta.env.VITE_DATAMINE === '1';
const datamineOn = () => SHOW_DATAMINE_WEARABLES; // datamined clothing in Search and in saved looks (the datamine views are open to everyone: the question lock was removed)
const DISABLED_SLOTS = new Set(); // a slot named here is hidden everywhere (the code and data stay); empty now that the rings are rebuilt from the game files
const WEAR_ORDER = ['cap', 'faceAcc', 'eyeAcc', 'earrings', 'longcoat', 'coat', 'pants', 'glove', 'shoes', 'cape', 'weapon', 'shield', 'nameTag', 'chatBalloon'];

// Sharpness: every sprite pixel is drawn as a whole number of DEVICE pixels, so on-screen pixels are all the same
// size. On a 2x display that allows scales such as 1.5x or 2.5x in CSS pixels.
const ART_H = 84;                                // card art height, CSS px
const VIEW = { scale: 1.5, focus: [OX + 20, OY + 15] };  // shared crop for every skin, face and hair card, in the catalogue and the Equipped panel: head and chest
// The Equipped panel's small preview tiles: the whole head and a little chest at 1 css px per sprite px (a whole-number zoom, so still crisp).
// The Body tab's cards show the whole body (undergarments, plus the worn face and hair) in a taller art box (`.art-box.tall`, 120px), at the same 1.5x.
const BODY_VIEW = { scale: 1.5, focus: [OX + 21, OY + 27], feet: OY + 66 }; // feet: the scene row kept at the bottom edge (here just under the feet: the skin name follows), so the feet always fit
const LOOK_VIEW = { scale: 1.5, focus: [OX + 21, OY + 27], body: true }; // body: centred on the bare body (head to feet), whatever is worn
const MINI_VIEW = { scale: 1, focus: [OX + 21, OY + 15], centre: true }; // centre: put whatever is drawn in the middle of the tile
const MINI_ART = 44;                              // art height of a small Equipped tile, CSS px
const SHORT_LABEL = { faceAcc: 'Face Acc.', eyeAcc: 'Eye' }; // category names shortened for the small tiles
// Sprite pixels the main preview aims to show across. 150 with a preview 25% taller than before (300 px, 235 px on a phone) keeps the
// character the same size as when it was 120 in 240 px, and leaves room above the head for a chat bubble up to about 64 px tall, so
// wearing most rings no longer makes the preview zoom out.
const PREVIEW_VIEW = 150;
const PREVIEW_FOCUS = [OX + 22, OY + 30];

// In-game skin names (MeowDB, MapleStory Classic skin tones). Ids not listed here are not in Classic, so they are hidden.
// The game's own names (String/Eqp.img ClassicWorld/Skin) are Dark, Blue Gray, Fair and Clay for 2, 4, 10 and 11; it numbers its tones differently
// (Ghostly 5, Fair 6, Alabaster 7, Clay 8, Green 9), checked pixel for pixel against these pictures. Tone 13 (GMS only, not in the game files) was removed.
const SKIN_NAMES = { 0: 'Light', 1: 'Tan', 2: 'Brown', 3: 'Pale', 4: 'Ashen', 5: 'Green', 9: 'Ghostly', 10: 'Pink', 11: 'Warm', 12: 'Alabaster' };

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k != null));
  return n;
};
const dpr = () => window.devicePixelRatio || 1;
// The preview stage is 330 CSS px tall, and taller when the browser is zoomed out (a pixel ratio below 1, where a sprite pixel is one device
// pixel at most): that is what lets the character be drawn at 2x, with the name tag and a chat bubble both in frame, instead of shrinking to 1x.
function setStageHeight() { document.documentElement.style.setProperty('--stage-h', `${Math.min(480, Math.ceil(330 / Math.min(1, dpr())))}px`); }
setStageHeight();

// ---------- images ----------
const imgCache = new Map();
// A picture that fails to load (a flaky connection, a deploy in progress) is tried twice more and then FORGOTTEN: it used to stay in the cache as a
// failed promise, so one hiccup broke every later draw that needed it (the preview stopped on an attack's last frame and never went back to standing).
function loadImg(file) {
  if (!imgCache.has(file)) {
    const once = () => new Promise((resolve, reject) => {
      const im = loadCors(new Image());
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.width; c.height = im.height;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(im, 0, 0);
        resolve(ctx.getImageData(0, 0, im.width, im.height));
      };
      im.onerror = () => reject(new Error(`failed to load ${file}`));
      im.src = assetUrl(file);
    });
    const p = (async () => { for (let n = 0; ; n++) { try { return await once(); } catch (e) { if (n >= 2) throw e; await new Promise(r => setTimeout(r, 500 * (n + 1))); } } })();
    imgCache.set(file, p);
    p.catch(() => imgCache.delete(file));
  }
  return imgCache.get(file);
}

const hsbCache = new Map();
async function tinted(file, h, c, b) {
  const base = await loadImg(file);
  if (!h && !c && !b) return base;
  const key = `${file}|${h}|${c}|${b}`;
  if (!hsbCache.has(key)) hsbCache.set(key, adjustColour(base, h, c, b));
  return hsbCache.get(key);
}

// Swatch colours for the colour bar above the Face/Hair catalogue, taken from the game's own colour pickers.
const HAIR_COLOURS = { Black: '#515356', Red: '#ea4448', Orange: '#ef8640', Blonde: '#fae255', Green: '#65d940', Blue: '#4898f7', Purple: '#8b40c5', Brown: '#a96d41' };
const EYE_COLOURS = { Black: '#515356', Blue: '#4898f7', Red: '#ea4448', Green: '#65d940', Hazel: '#a96d41', Sapphire: '#6eebdd', Violet: '#ae50f6', Amethyst: '#ef8aee', White: '#ffffff' };

// ---------- state ----------
let catalog;
const DEFAULT_NAME = 'henehoe'; // the placeholder name on a name tag (also what an emptied Name box falls back to)
// Two-handed pose: a weapon with no one-handed picture (the Toy Rifle) always puts the whole character in it. Every other weapon is shown
// in its default one-handed hold: there is no Hold choice (a cash weapon is drawn from the class of what is held, so the real hold varies).
function isTwoHanded(sel) {
  const item = catalog.wearables.weapon?.items.find(i => i.id === sel.wear.weapon.item);
  return !!item && item.pose === 'stand2';
}
const fresh = () => ({
  text: { name: DEFAULT_NAME }, // shown by a name tag ring (the name can be edited in the Equipped panel)
  sex: 'male', // the body's gender: decides which undergarments are worn when no top or bottom is
  skin: 0,
  face: { style: null, colour: 0 },
  hair: { style: null, colour: 0 },
  pet: { id: null, equip: null }, // a pet standing beside the character, and the piece of pet equipment it wears (both ids from the game files)
  wear: Object.fromEntries(WEAR_ORDER.map(k => [k, { item: null, h: 0, c: 0, b: 0, two: false }])), // the game's dye: tone 0..359 (h), chroma -99..99 (c), brightness -99..99 (b); all 0 = the item's own colours
});
// The starting look: a male body in the lowest-numbered skin, no face, no hair and nothing worn.
const initial = () => fresh();
// ---------- the Look Book: saved looks (kept in this browser, so they are still there when the page is reopened) ----------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const SAVE_KEY = 'maple-layers:default-v2'; // the single saved default from before the Look Book: it becomes the book's first look
const LOOKS_KEY = 'maple-layers:looks-v1'; // [{ id, saved (ISO time), look (pack()) }], oldest first
// Styles are stored by their key, not their list position, so a catalogue update cannot shift them.
const pack = () => ({
  gender, sex: state.sex, skin: state.skin, text: state.text,
  face: { key: styleOf('face')?.key ?? null, colour: state.face.colour },
  hair: { key: styleOf('hair')?.key ?? null, colour: state.hair.colour },
  pet: { ...state.pet },
  wear: Object.fromEntries(WEAR_ORDER.map(k => [k, { ...state.wear[k] }])),
});
// A packed look back as a state (anything no longer in the catalogue is left off), or null when it cannot be read.
function unpack(d) {
  try {
    if (!d) return null;
    const s = fresh();
    if (catalog.skins.some(x => x.tone === d.skin)) s.skin = d.skin;
    if (d.sex === 'male' || d.sex === 'female') s.sex = d.sex;
    for (const kind of ['face', 'hair']) {
      const key = kind === 'hair' && d.hair?.key < 10000 ? d.hair.key * 10 : d[kind]?.key; // hair keys were the game id / 10 before 2026-12-09
      const i = catalog[kind].findIndex(x => x.key === key);
      if (i >= 0) s[kind] = { style: i, colour: catalog[kind][i].variants.some(v => v.colour === d[kind].colour) ? d[kind].colour : catalog[kind][i].variants[0].colour };
    }
    for (const k of WEAR_ORDER) {
      if (DISABLED_SLOTS.has(k)) continue; // a ring saved before they were switched off is not brought back
      const w0 = d.wear?.[k], w = w0 && { ...w0, item: LEGACY_IDS[w0.item] ?? w0.item }; // a look saved with an old id keeps its clothes
      if (w && (w.item == null || catalog.wearables[k]?.items.some(i => i.id === w.item && (i.released !== false || datamineOn())))) s.wear[k] = { item: w.item, fx: w.fx !== false, two: !!w.two, h: clamp(Math.round(+w.h || 0), 0, 359), c: clamp(Math.round(+w.c || 0), -99, 99), b: clamp(Math.round(+w.b || 0), -99, 99) };
    }
    // The pet and its equipment, when they are still in the catalogue.
    const pets = catalog.pets, pet = pets?.pets.find(p => p.id === d.pet?.id);
    if (pet) { s.pet.id = pet.id; s.pet.equip = pets.equips.find(e => e.id === d.pet.equip && e.art[pet.id])?.id ?? null; }
    // A look saved before the placeholder became "henehoe" carries the old placeholder "Maple": show the new one instead.
    if (typeof d.text?.name === 'string') s.text = { name: d.text.name === 'Maple' ? DEFAULT_NAME : d.text.name.slice(0, 12) };
    return { state: s, gender: ['male', 'female'].includes(d.gender) ? d.gender : 'all' };
  } catch { return null; } // the saved data is damaged: start from the normal default
}
// The saved looks, oldest first. The first time, a default saved before the Look Book existed becomes its first look.
function readLooks() {
  try {
    const raw = localStorage.getItem(LOOKS_KEY);
    if (raw) return JSON.parse(raw).filter(x => x && x.id && x.look);
    const old = JSON.parse(localStorage.getItem(SAVE_KEY));
    const looks = old ? [{ id: 'look-1', saved: new Date().toISOString(), look: old }] : [];
    localStorage.setItem(LOOKS_KEY, JSON.stringify(looks));
    return looks;
  } catch { return []; } // storage blocked or damaged
}
const writeLooks = looks => localStorage.setItem(LOOKS_KEY, JSON.stringify(looks));
// The look last loaded from the book or saved into it: the stage's undo button goes back to it. null: a blank character.
let baseline = null; // { id, look }
// The character on the stage is kept too (with its baseline), so reopening the page shows what you had, whatever was deleted from
// the book since. Written whenever the preview is drawn, only when it changed.
const WORK_KEY = 'maple-layers:working-v1';
let workSeen = '';
function keepWorking() {
  syncStageTools();
  try { const v = JSON.stringify({ look: pack(), baseline }); if (v !== workSeen) { localStorage.setItem(WORK_KEY, v); workSeen = v; } } catch { /* storage blocked */ }
}
function readWorking() { try { return JSON.parse(localStorage.getItem(WORK_KEY)); } catch { return null; } }

let gender = 'all'; // which styles the Face and Hair tabs list: 'all' (the default), 'male' or 'female'
let state = fresh();
let activeTab = 'past'; // the page opens on the Released tab (on the box coming next, else its newest box: see openBox)
let mode = 'character'; // which book is open: 'character' (the dress-up catalogue), 'housing' (src/housing.js) or 'emblem' (the guild emblem creator, src/emblem.js)
const lastTab = { character: 'past', housing: 'homes', emblem: 'emblem' }; // the tab each book was on when it was left
let source = 'released'; // Face/Hair lists: 'released' (in the game now), 'rotation' (what the Mystery Style Coupon gives right now) or 'datamine' (everything found in the game files, released or not)
const forGender = s => gender === 'all' || s.gender === 'both' || s.gender === gender; // 'both': collab styles listed for both genders
const regular = slot => catalog.wearables[slot].items.filter(i => !i.upcoming && i.released !== false); // a slot's released items: possible upcoming and datamined ones are left out
// Category tabs that have possible upcoming items (the Next Crate tab's items, by slot) get a Released | Upcoming switch.
let crate = 'released'; // 'released' or 'upcoming': which items those tabs list (shared between them, like `source`)
const hasUpcoming = slot => SHOW_UPCOMING && !!catalog.wearables[slot]?.items.some(i => i.upcoming);
// While SHOW_UPCOMING is off, an upcoming item is just a datamined one (listed only in All · Datamine, by `listed`).
const inView = (slot, item) => !SHOW_UPCOMING || !!item.upcoming === (hasUpcoming(slot) && crate === 'upcoming');
const dyeOf = (item, w) => item.dyeable === false ? [0, 0, 0] : [w.h, w.c, w.b]; // the game does not let you dye some items: their colour settings do nothing
const listed = s => source === 'datamine' || s.released !== false;
const listedWear = i => i.released !== false || (SHOW_DATAMINE_WEARABLES && source === 'datamine'); // a clothing, weapon or ring item
let search = ''; // text typed in the catalogue's search box; cleared when the tab changes
// Hat tab filter ("Fit"): how a hat treats the worn hair, from the covered-slot codes (vslots) it carries, the same ones buildLayers
// acts on (H1 hides the hair over the top of the head, H2 hides the rest). The names are ours: the game has no player-facing term.
// A few hats are put in Helmet by hand (rules.json fitHelmet: Demon Goblin, Iljimae Mask): they hide the face or most of the head.
let hatFit = 'all'; // 'all', 'topper', 'cap' or 'helmet'
// A hood (it also hides the back-hair layers H3, H4, H6 and Hf, like the Iljimae Mask) is a Helmet too.
const hairEffectOf = item => item.fit ?? (item.vslots?.includes('H2') || ['H3', 'H4', 'H6', 'Hf'].every(v => item.vslots?.includes(v)) ? 'helmet' : item.vslots?.includes('H1') ? 'cap' : 'topper');
const HAT_FITS = [
  ['topper', 'Topper', 'Sits on your head without changing your hair'],
  ['cap', 'Cap', 'Flattens your hair but leaves most of it visible'],
  ['helmet', 'Helmet', 'Replaces your hair or hides most of your face (helmets, masks, and Hair (Hat) items, which bring their own hair)'],
];
// Weapon tab filter ("Works with"): which weapons a cash weapon can go over (its `worksWith`, from the game's item description; 'weapon' = any).
// One option per weapon type, plus Any (weapons that go over any weapon). Nothing is chosen at first, which lists every weapon; clicking the
// chosen option again clears it.
let weaponType = null; // null (every weapon), 'any' or a weapon type
const WEAPON_TYPES = [
  ['one-handed sword', '1H Sword'], ['one-handed axe', '1H Axe'], ['one-handed blunt weapon', '1H Blunt'], ['dagger', 'Dagger'], ['wand', 'Wand'], ['staff', 'Staff'],
  ['two-handed sword', '2H Sword'], ['two-handed axe', '2H Axe'], ['two-handed blunt weapon', '2H Blunt'], ['spear', 'Spear'], ['polearm', 'Polearm'], ['bow', 'Bow'], ['crossbow', 'Crossbow'], ['claw', 'Claw'],
];
const goesOver = (item, type) => item.worksWith?.some(t => t === 'weapon' || t === type) ?? false;
const worksWithShown = (item, type = weaponType) => !type || (type === 'any' ? !!item.worksWith?.includes('weapon') : goesOver(item, type));
const matches = name => name.toLowerCase().includes(search.trim().toLowerCase());
let configTarget = null; // which equipped item the Equipped panel (left) is editing: 'face', 'hair' or a wearable slot
// The colour the Face and Hair catalogues are shown in. Separate from the colour of the face/hair I am wearing.
const browse = { face: 0, hair: 0 };

const styleOf = kind => state[kind].style == null ? null : catalog[kind][state[kind].style];
const variantOf = kind => {
  const s = styleOf(kind);
  return s ? (s.variants.find(v => v.colour === state[kind].colour) ?? s.variants[0]) : null;
};

// ---------- rendering ----------
// The body's undergarments (catalog.base, by gender): the top unless a top or an overall is worn, the bottom unless a bottom or an overall is.
// They are not an equipped item: no tab, no Equipped tile, no colour settings.
function baseOf(sel) {
  const b = catalog.base[sel.sex], w = sel.wear, overall = w.longcoat.item != null;
  return [!overall && w.coat.item == null && b.coat, !overall && w.pants.item == null && b.pants].filter(Boolean);
}
// ---------- poses (the pose buttons on the stage) ----------
// Standing uses the catalogue's own pictures. The attacks, the two-handed stance and the ladder come from public/poses (scripts/extract-poses.mjs), fetched the
// first time they are needed: the body per action and frame (with the points everything hangs on), and each worn item's and hair
// colour's parts, already placed. A face is the standing one moved with the brow, and is left out when the frame turns the face away.
const poseFiles = new Map();
const fetchPose = path => { if (!poseFiles.has(path)) poseFiles.set(path, fetch(assetUrl(path)).then(r => r.ok ? r.json() : null).catch(() => null)); return poseFiles.get(path); };
let pose = { name: 'stand' }; // what the preview shows: { name, act, frame } while posing (act 'stand1' is the catalogue's standing picture)
const weaponWorn = sel => sel.wear.weapon.item != null && catalog.wearables.weapon?.items.find(i => i.id === sel.wear.weapon.item);
// What an attack motion (body.motions: one-handed swing, spear stab, ...) does with the worn weapon: the actions it plays in turn and the
// stance it rests in, or null when the weapon has none of them (a Teddy Bear never swings two-handed). With no weapon, every motion works.
async function motionFor(sel, name) {
  const body = await fetchPose('poses/body.json'), m = body?.motions[name], w = weaponWorn(sel);
  const wf = w && await fetchPose(`poses/w/${w.id}.json`);
  if (!m) return null;
  const has = list => wf ? list.filter(a => wf.actions[a]) : list;
  const acts = has(m.acts).length ? has(m.acts) : has(m.fallback ?? []); // two-handed: the polearm swings, for a weapon with only those
  return acts.length ? { acts, rest: m.rest === 'stand2' && (!wf || wf.actions.stand2) ? 'stand2' : 'stand1' } : null;
}
// The parts of one pose frame for `sel`, or null when the pose data cannot be had (the standing pictures are drawn instead).
async function posed(sel, act, i) {
  const body = await fetchPose('poses/body.json'), bf = body?.actions[act]?.[i];
  if (!bf) return null;
  const items = WEAR_ORDER.map(slot => catalog.wearables[slot]?.items.find(x => x.id === sel.wear[slot].item)).filter(Boolean);
  const hairV = sel.hair.style == null ? null : (catalog.hair[sel.hair.style]?.variants.find(x => x.colour === sel.hair.colour) ?? catalog.hair[sel.hair.style]?.variants[0]);
  const paths = [...items, ...baseOf(sel)].map(x => `poses/w/${x.id}.json`).concat(hairV && !hairV.live ? [`poses/hair/${hairV.id}.json`] : []);
  const files = new Map(await Promise.all(paths.map(async p => [p, await fetchPose(p)])));
  const shift = [bf.points.brow[0] - body.stand.brow[0], bf.points.brow[1] - body.stand.brow[1]];
  const moved = parts => parts.map(p => ({ ...p, x: p.x + shift[0], y: p.y + shift[1] }));
  // An item with pose data draws what this frame has of it (nothing, for a weapon on a ladder); one without is moved with the brow.
  const of = (path, fallback) => { const f = files.get(path); return f ? (f.actions[act]?.[i] ?? []).map(p => ({ ...p, file: p.f })) : moved(fallback ?? []); };
  return { face: bf.face, skin: bf.parts.filter(p => p.files[sel.skin]).map(p => ({ ...p, file: p.files[sel.skin] })), moved, of }; // a body part placed differently for another tone is its own entry
}

async function buildLayers(sel, view = null) {
  const P = view && view.act && view.act !== 'stand1' ? await posed(sel, view.act, view.frame) : null;
  // Every sprite file the look needs is requested at once (not one after another: on a phone each request waits for the network, so
  // a look of 25 parts took seconds). Layers keep the order they were added in, which decides how same-height parts stack.
  const jobs = [];
  // Worn items declare slot codes (e.g. a hat with H1, Ae); a part tied to a slot that ANOTHER worn item covers is hidden. An item never
  // hides its own parts (earrings declare Ae themselves), so each owner is told apart: 'body' for the skin, face and hair.
  const base = baseOf(sel);
  const covering = [...WEAR_ORDER.flatMap(slot => { const it = catalog.wearables[slot]?.items.find(i => i.id === sel.wear[slot].item); return it ? [{ owner: slot, codes: it.vslots ?? [] }] : []; }),
    ...base.map((it, n) => ({ owner: `base${n}`, codes: it.vslots ?? [] }))];
  const add = (parts, h = 0, c = 0, b = 0, owner = 'body') => {
    const covered = new Set(covering.filter(e => e.owner !== owner).flatMap(e => e.codes));
    for (const p of parts.filter(p => !(p.fx && sel.wear[owner]?.fx === false) && !covered.has(p.hiddenBy) && (!p.tones || (!sel.noShade && p.tones.includes(sel.skin))))) jobs.push(tinted(p.file, h, c, b).then(img => ({ img, x: OX + p.x, y: OY + p.y, z: p.z }))); // an item effect part (fx: Tania Cloak's wings) is dyed with the item, as in the game
  };
  // A weapon with no standing pose (Orange Toy Hammer) puts the whole body in the two-handed pose.
  const twoHanded = isTwoHanded(sel);
  const partsFor = x => (twoHanded && x.parts2) || x.parts;
  const skin = catalog.skins.find(s => s.tone === sel.skin);
  add(P ? P.skin : partsFor(skin));
  for (const kind of ['face', 'hair']) {
    const st = sel[kind].style == null ? null : catalog[kind][sel[kind].style];
    const v = st && (st.variants.find(x => x.colour === sel[kind].colour) ?? st.variants[0]);
    if (!v || !partsFor(v)) continue;
    if (!P) add(partsFor(v));
    else if (kind === 'face') { if (P.face) add(P.moved(v.parts)); }
    else add(v.live ? P.moved(v.parts) : P.of(`poses/hair/${v.id}.json`, v.parts));
  }
  base.forEach((item, n) => add(P ? P.of(`poses/w/${item.id}.json`, item.parts) : partsFor(item), 0, 0, 0, `base${n}`)); // the undergarments, drawn as part of the body
  for (const slot of WEAR_ORDER) {
    const w = sel.wear[slot];
    const item = catalog.wearables[slot]?.items.find(i => i.id === w.item);
    if (!item) continue;
    if (P && !P.face && (slot === 'faceAcc' || slot === 'eyeAcc')) continue; // the face is turned away (ladder)
    add(P ? P.of(`poses/w/${item.id}.json`, item.parts) : partsFor(item), ...dyeOf(item, w), slot);
  }
  for (const slot of RING_SLOTS) {
    if (DISABLED_SLOTS.has(slot)) continue;
    const item = catalog.wearables[slot]?.items.find(i => i.id === sel.wear[slot].item);
    if (item) jobs.push(ringLayer(item.effect, sel.text));
  }
  jobs.push(...petJobs(sel));
  return Promise.all(jobs);
}

// ---------- the pet beside the character ----------
// The pet's resting picture (stand0 frame 0) and its equipment share one anchor point, the pet's feet: each picture is drawn with its own
// origin on that point. The pet stands to the right of the character, on the same ground line, pulled in when it is wide so it never runs off the canvas.
const PET_DX = 46;
const petDx = (pet, equipArt) => Math.min(PET_DX, W - CENTRE_X - Math.max(pet.stand.w - pet.stand.ox, equipArt ? equipArt.w - equipArt.ox : 0) - 1);
// How far right of the character's centre the pet (and its gear) reaches. Fixed, so the frame does not change while the character moves.
function petRight(sel) {
  const pets = catalog.pets, pet = pets?.pets.find(p => p.id === sel.pet?.id);
  if (!pet) return 0;
  const equipArt = pets.equips.find(e => e.id === sel.pet.equip)?.art[pet.id];
  return CENTRE_X + petDx(pet, equipArt) + Math.max(pet.stand.w - pet.stand.ox, equipArt ? equipArt.w - equipArt.ox : 0) - PREVIEW_FOCUS[0];
}
function petJobs(sel) {
  const pets = catalog.pets, pet = pets?.pets.find(p => p.id === sel.pet?.id);
  if (!pet) return [];
  const equipArt = pets.equips.find(e => e.id === sel.pet.equip)?.art[pet.id];
  const dx = petDx(pet, equipArt);
  const at = (a, z) => loadImg(a.file).then(img => ({ img, x: CENTRE_X + dx - a.ox, y: FEET_Y - a.oy, z }));
  return [at(pet.stand, 9000), ...(equipArt ? [at(equipArt, 9001)] : [])];
}

// ---------- name tag and chat bubble rings ----------
const RING_SLOTS = ['nameTag', 'chatBalloon'];
const CENTRE_X = OX + 21, FEET_Y = OY + 68, HEAD_Y = OY - 6; // where a tag hangs under the feet and a bubble sits over the head

// A chat bubble is a finished picture (the ring item's own sample, from the game files), shown as it is just over the head. A name tag is
// built from pieces (or a plain box) with the name drawn in (src/ring.js), just under the feet. Both are centred on the character.
const canvasOf = im => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').putImageData(im, 0, 0); return c; };
async function tagPieces(effect) {
  const pieces = {};
  for (const [key, p] of Object.entries(effect.tag.pieces)) pieces[key] = { ...p, cv: canvasOf(await loadImg(`${effect.tag.dir}/${key}.png`)) };
  return pieces;
}
// The name tag for `name`: { canvas, ax, ay } as ring.js returns it.
async function drawTag(effect, name) {
  await loadFont(name); // canvas text needs the web font loaded first
  return effect.plain ? drawPlainTag(name, effect.plain) : drawNameTag(await tagPieces(effect), effect.tag.colour, name, effect.tag.pad);
}
const RING_FONT = '500 11px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
async function ringImage(effect) {
  const im = await loadImg(effect.file); // loadImg gives the picture as ImageData
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const ctx = c.getContext('2d');
  ctx.putImageData(im, 0, 0);
  if (effect.text) { // a sample with no text in it (Ink-and-Wash): the client draws white text on the ink
    await document.fonts.load(RING_FONT, effect.text.value).catch(() => {});
    ctx.font = RING_FONT; ctx.fillStyle = effect.text.colour; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(effect.text.value, effect.text.x, effect.text.y + 1);
  }
  return c;
}
async function ringLayer(effect, text) {
  if (effect.kind === 'nameTag' && (effect.tag || effect.plain)) {
    const { canvas, ax, ay } = await drawTag(effect, text.name.trim() || DEFAULT_NAME); // an emptied box shows the placeholder
    const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    // the tag's layout line sits just under the feet
    return { img, x: Math.round(CENTRE_X - ax), y: Math.round(FEET_Y + (effect.plain ? 3 : 5) - ay), z: 9999 };
  }
  // a chat bubble, or a name tag that only exists as a picture (a datamine ring): the picture as it is
  const canvas = await ringImage(effect);
  const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const y = effect.kind === 'nameTag' ? FEET_Y + 3 : HEAD_Y - canvas.height;
  return { img, x: Math.round(CENTRE_X - canvas.width / 2), y: Math.round(y), z: 9999 };
}
const ringWorn = sel => RING_SLOTS.some(slot => sel.wear[slot].item != null);
const petWorn = sel => sel.pet?.id != null;

// Composes `sel` into a canvas of its own and runs `paint(buf, source)` in the same step. Every call gets a fresh canvas on purpose:
// WebKit (the engine of every iPhone browser) reads a canvas late when it is drawn into another one, so with one shared canvas that
// the next card then overwrote, each thumbnail showed its neighbour's picture.
// `pad` sprite pixels are added on every side (the preview: a big weapon effect reaches far past the character); scene point (x, y)
// is at (x + pad, y + pad) in `buf` and `source`.
async function withScene(sel, paint, view = null, pad = 0) {
  const w = W + 2 * pad, h = H + 2 * pad;
  const buf = composite((await buildLayers(sel, view)).map(l => pad ? { ...l, x: l.x + pad, y: l.y + pad } : l), w, h);
  const source = document.createElement('canvas');
  source.width = w; source.height = h;
  source.getContext('2d').putImageData(new ImageData(buf.data, w, h), 0, 0);
  return paint(buf, source);
}

// Sizes `canvas` to cover a boxW x boxH CSS box, drawing each sprite pixel as `n` whole device pixels, then paints
// the part of the scene around `focus`. The canvas may overhang the box by under one sprite pixel; the box crops it.
// The Henesys backdrop (public/maps/henesys.webp: lossless WebP, 102KB against the old 248KB PNG). The map's ground line is lined up with
// the bottom of the character's feet, and it is drawn at the same whole-number zoom as the sprites so both share one pixel grid.
const FOOT_EDGE = OY + 66; // the sprite row just under the feet
let backdrop = null;
function drawBackdrop(ctx, n, startX, startY, canvasW, canvasH) {
  const { img, info } = backdrop;
  const w = info.width * n, h = info.height * n;
  const dx = (CENTRE_X - info.centreX - startX) * n, dy = (FOOT_EDGE - info.groundRow - startY) * n;
  ctx.fillStyle = info.skyColour; ctx.fillRect(0, 0, canvasW, canvasH); // beyond the picture's top edge: carry on in the meadow's colour
  // The picture is only 800 sprite pixels wide, so a wide stage (a big monitor, or a browser zoomed out, where a sprite pixel is one device
  // pixel or less) is wider than it. Carry the picture on to the left and right, and below the ground, as mirrored copies: the edges meet
  // seamlessly and the stage is always full. The copy at (0, 0) is the picture itself, drawn as before.
  const tile = (x, y, flipX, flipY) => {
    ctx.save(); ctx.translate(flipX ? x + w : x, flipY ? y + h : y); ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(img, 0, 0, w, h); ctx.restore();
  };
  const rows = Math.max(1, Math.ceil((canvasH - dy) / h)), first = Math.floor(-dx / w), last = Math.floor((canvasW - dx) / w);
  for (let iy = 0; iy < rows; iy++) for (let ix = first; ix <= last; ix++) tile(dx + ix * w, dy + iy * h, Math.abs(ix) % 2 === 1, iy % 2 === 1);
}
function paintFocus(canvas, boxW, boxH, n, focus, source, withBackdrop = false, pad = 0) {
  const d = dpr();
  const sw = Math.ceil(boxW * d / n), sh = Math.ceil(boxH * d / n);
  canvas.width = sw * n; canvas.height = sh * n;
  canvas.style.width = `${canvas.width / d}px`; canvas.style.height = `${canvas.height / d}px`;
  canvas.style.left = `${Math.floor((boxW * d - canvas.width) / 2) / d}px`;
  canvas.style.top = `${Math.floor((boxH * d - canvas.height) / 2) / d}px`;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const startX = Math.round(focus[0] - sw / 2), startY = Math.round(focus[1] - sh / 2);
  if (withBackdrop && backdrop) drawBackdrop(ctx, n, startX, startY, canvas.width, canvas.height);
  ctx.drawImage(source, startX + pad, startY + pad, sw, sh, 0, 0, canvas.width, canvas.height);
}

let renderToken = 0, frameKey = '', frameBox = null; // frameBox: the frame worked out while standing, kept for that look's poses (see renderPreview)
const PREVIEW_PAD = 256; // room around the preview's scene for a weapon effect, which is drawn whole even past the stage's edges
async function renderPreview() {
  if (mode === 'housing') return housing.renderStage();
  if (mode === 'emblem') return emblem.renderStage();
  poseButtons(); // the motions the worn weapon has
  keepWorking();
  const token = ++renderToken;
  await withScene(state, (buf, source) => {
    if (token !== renderToken) return; // a newer render has started
    const box = $('stage').getBoundingClientRect();
    // Normally a fixed frame on the character. With a tag or bubble worn, widen it to fit them.
    let viewW = PREVIEW_VIEW, viewH = PREVIEW_VIEW, focus = PREVIEW_FOCUS;
    if (petWorn(state) && !ringWorn(state)) {
      // A pet alone: the frame is the default one, widened (equally on both sides) to hold the pet. It is worked out from the pet, not from
      // what is drawn, so it stays put while the character attacks and the weapon swings.
      viewW = Math.max(PREVIEW_VIEW, 2 * petRight(state) + 8);
    } else if (ringWorn(state)) {
      let x0 = CENTRE_X - 28, x1 = CENTRE_X + 28, y0 = OY - 15, y1 = OY + 72;
      const bw = W + 2 * PREVIEW_PAD; // the frame fits what is in the unpadded scene, as before (an effect may run off the stage)
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf.data[((y + PREVIEW_PAD) * bw + x + PREVIEW_PAD) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      // The frame is worked out while standing and kept for the poses of that look (an attack must not move the character or the background):
      // a swing that reaches past it is cropped rather than moving the frame.
      const key = JSON.stringify({ ...state, text: undefined });
      if (pose.name === 'stand' || key !== frameKey || !frameBox) { frameKey = key; frameBox = [x0, x1, y0, y1]; }
      [x0, x1, y0, y1] = frameBox;
      viewH = Math.max(PREVIEW_VIEW, y1 - y0 + 8); viewW = Math.max(PREVIEW_VIEW, x1 - x0 + 8); // each axis on its own: a wide bubble must not shrink a stage that is wide anyway
      focus = [(x0 + x1) / 2, (y0 + y1) / 2];
    }
    // The biggest whole-number scale that fits both ways, allowing the edges to crop by up to 5%.
    const n = Math.max(1, Math.floor(Math.min((box.width - 2) / viewW, (box.height - 2) / viewH) * dpr() / 0.95));
    paintFocus($('preview'), box.width - 2, box.height - 2, n, focus, source, true, PREVIEW_PAD);
    $('preview').dataset.view = `${viewW}x${viewH}`; // the frame in sprite pixels (read by the tests)
    $('preview').dataset.focus = focus.join(); // the frame's centre in sprite pixels (read by the tests)
    $('preview').dataset.zoom = n; // device pixels per sprite pixel (read by the tests)
    $('preview').dataset.pose = pose.name === 'stand' ? 'stand' : `${pose.name}:${pose.act}:${pose.frame}`; // read by the tests
  }, pose, PREVIEW_PAD);
}

// The bare body (head to feet, side to side) in scene coordinates, measured once from a body wearing nothing: { middle, height }.
let bareBody = null;
async function bodyBox() {
  return bareBody ??= withScene(fresh(), buf => {
    let x0 = W, x1 = -1, y0 = H, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (buf.data[(y * W + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { middle: [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2], height: y1 - y0 + 1 };
  });
}
const BODY_MARGIN = 9; // sprite pixels above the head and below the feet on a Look Book card
async function drawThumb(canvas, boxEl, sel, view) {
  const body = view.body ? await bodyBox() : null;
  // A Look Book card is as tall as the body at this zoom, plus a margin: at any zoom the whole body fits, centred.
  if (body) boxEl.style.height = `${(body.height + 2 * BODY_MARGIN) * Math.max(1, Math.round(view.scale * dpr())) / dpr()}px`;
  // Cards leave out the hair shade: barely visible at card size, and one more file to fetch per hair card. The stage keeps it.
  await withScene({ ...sel, noShade: true }, (buf, source) => {
    const box = boxEl.getBoundingClientRect();
    let focus = view.focus;
    if (view.centre) {
      // Aim at the middle of what is drawn around the head (not the whole body), so the picture sits in the middle of its tile.
      let x0 = W, x1 = -1, y0 = H, y1 = -1;
      for (let y = OY - 30; y <= OY + 36; y++) for (let x = 0; x < W; x++) if (buf.data[(y * W + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 >= 0) focus = [(x0 + x1 + 1) / 2, (y0 + y1 + 1) / 2];
    }
    const n = Math.max(1, Math.round(view.scale * dpr()));
    if (view.feet) focus = [focus[0], view.feet - box.height * dpr() / n / 2];
    if (body) focus = body.middle;
    paintFocus(canvas, box.width, box.height, n, focus, source);
  });
}

// A selection that shows only the skin plus one thing.
function only(patch) {
  const sel = fresh();
  sel.skin = state.skin; sel.sex = state.sex;
  return patch(sel);
}

// ---------- UI ----------
const note = text => { $('ph-note').textContent = text; };

// Chapter tabs down the right edge of the book. Short names keep the rail narrow; the chapter title shows the full one.
// The ♥ About tab is hidden while its wording is being finalised; open the site with ?about to preview it.
const SHOW_ABOUT = new URLSearchParams(location.search).has('about');
const TAB_NAMES = { about: '♥', looks: 'Look Book', search: 'All', faceAcc: 'Face Acc.', eyeAcc: 'Eye Deco', longcoat: 'Overall', nameTag: 'Name Ring', chatBalloon: 'Chat Ring', upcoming: 'Upcoming', past: 'Releases' };
const CHAPTER_TITLES = { about: 'About henehoes ♥', pet: 'Pets', looks: 'Look Book', past: 'Released Crates & Styles', upcoming: 'Possible Upcoming Crates', search: 'Search Everything', body: 'Body', face: 'Faces', hair: 'Hairstyles', cap: 'Hats', faceAcc: 'Face Accessories', eyeAcc: 'Eye Decorations', earrings: 'Earrings', longcoat: 'Overalls', coat: 'Tops', pants: 'Bottoms', glove: 'Gloves', shoes: 'Shoes', cape: 'Capes', weapon: 'Weapons', shield: 'Shields', nameTag: 'Name Rings', chatBalloon: 'Chat Rings' };

// The category rail fits the book: when its tabs would run past the bottom (a short screen, or more tabs), they shrink together (their
// height, gaps and text) until every one is visible, down to a floor. Tall screens keep the normal size. The sprites and cards are not touched.
// The phone layout is a strip that scrolls sideways, so it is left alone.
const MIN_FIT = 0.6;
function fitRail() {
  const t = $('tabs'), last = t.lastElementChild;
  const set = f => { t.style.setProperty('--fit', String(f)); t.style.setProperty('--tab-font', `${Math.max(9, Math.round(13 * f))}px`); };
  set(1);
  if (!last || narrowLayout.matches) return;
  const room = t.clientHeight - 6; // the rail is as tall as the book
  const need = () => last.getBoundingClientRect().bottom - t.getBoundingClientRect().top;
  for (let f = 1; need() > room && f > MIN_FIT;) { f = Math.max(MIN_FIT, Math.round((f - 0.04) * 100) / 100); set(f); }
}
function renderTabs() {
  const tabs = $('tabs');
  const scrolled = tabs.scrollLeft; // on a phone the tabs scroll sideways: rebuilding them must not send the strip back to the start
  const needsFix = new Set([...WEAR_ORDER.filter(s => catalog.wearables[s]?.placeholders?.length), ...['face', 'hair'].filter(k => catalog.placeholders[k].some(p => p.released !== false))]); // datamine placeholders are expected, so only released ones are flagged
  tabs.replaceChildren();
  if (mode === 'emblem') {
    for (const [i, tb] of emblem.tabs().entries()) {
      const b = el('button', { className: i === 0 ? 'tab wearable first' : 'tab wearable', type: 'button', role: 'tab' }, el('span', { className: 'tab-name', textContent: tb.label }));
      b.setAttribute('aria-selected', String(activeTab === tb.key)); b.title = tb.label;
      b.onclick = () => goEmblemTab(tb.key);
      tabs.append(b);
    }
    tabs.scrollLeft = scrolled;
    $('chapter').textContent = emblem.chapterTitle(activeTab);
    fitRail();
    return;
  }
  if (mode === 'housing') {
    for (const tb of housing.tabs()) {
      const b = el('button', { className: `tab ${tb.key === 'homes' ? 'character' : 'wearable'}`, type: 'button', role: 'tab' }, el('span', { className: 'tab-name', textContent: tb.label }));
      b.setAttribute('aria-selected', String(activeTab === tb.key)); b.title = tb.label;
      if (tb.count) b.append(el('span', { className: 'tick', title: 'Placed' }));
      b.onclick = () => { activeTab = tb.key; lastTab.housing = tb.key; search = ''; note(''); renderTabs(); renderFilters(); renderContent(); };
      tabs.append(b);
    }
    tabs.scrollLeft = scrolled;
    $('chapter').textContent = housing.chapterTitle(activeTab);
    fitRail();
    return;
  }
  const add = (key, label, active, group) => {
    const t = el('button', { className: `tab ${group}`, type: 'button', role: 'tab' }, key === 'search' ? el('span', { className: 'glass tab-glass', 'aria-hidden': 'true' }) : null, el('span', { className: 'tab-name', textContent: TAB_NAMES[key] ?? label }));
    t.setAttribute('aria-selected', String(activeTab === key));
    t.title = label;
    if (active) t.append(el('span', { className: 'tick', title: 'Equipped' }));
    if (needsFix.has(key)) t.append(el('span', { className: 'fix', title: 'Has placeholders to fix', textContent: '!' }));
    t.onclick = () => { activeTab = key; if (key === 'past') { pastBox = openBox().id; pastDatamine = false; pillsOpen.clear(); } search = ''; note(''); renderTabs(); renderFilters(); renderContent(); };
    tabs.append(t);
  };
  add('search', 'Search', false, 'lookup');
  add('body', 'Body', false, 'character');
  add('face', 'Face', state.face.style != null, 'character');
  add('hair', 'Hair', state.hair.style != null, 'character');
  WEAR_ORDER.filter(s => catalog.wearables[s] && !DISABLED_SLOTS.has(s)).forEach((s, i) => add(s, catalog.wearables[s].label, state.wear[s].item != null, i === 0 ? 'wearable first' : 'wearable'));
  if (catalog.pets) { // pets and pet equipment: a section of their own above the Look Book, not part of WEAR_ORDER
    add('pet', 'Pet', state.pet.id != null, 'pets pets-first');
  }
  // The Look Book, then Releases (every crate and box so far, newest first), close the rail below Chat Ring.
  add('looks', 'Look Book: your saved looks', false, 'looks');
  add('past', 'Releases: crates and boxes, and what each held', false, 'wearable past');
  if (SHOW_DATAMINE_WEARABLES) add('upcoming', 'Possible items for the next Mystery Fashion Crates (unconfirmed)', false, 'wearable upcoming'); // pro build only: the items are datamined ones; never a checkmark
  if (SHOW_ABOUT) add('about', 'About & FAQ', false, 'about'); // the last tab: how it works, questions, and why there are no ads (a light blue sticky with a heart)
  tabs.scrollLeft = scrolled;
  $('chapter').textContent = CHAPTER_TITLES[activeTab] ?? catalog.wearables[activeTab]?.label ?? '';
  fitRail();
}

// The search box (every tab) and the All / Male / Female picker (Face and Hair), just above the cards.
let searchTimer;
function renderFilters() {
  const box = $('filters');
  box.replaceChildren();
  $('source').replaceChildren();
  if (mode === 'emblem') return; // the emblems are few and unnamed: no search
  if (activeTab === 'past' || activeTab === 'upcoming' || activeTab === 'looks' || activeTab === 'about') return; // browsed by category, box or date, so no search bar
  const everything = activeTab === 'search';
  const input = el('input', { type: 'search', className: 'search-input', placeholder: everything ? 'Search everything…' : 'Search entries…', value: search, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', everything ? 'Search body, faces, hairs and clothing' : 'Search this list');
  // The Search tab waits a moment after the last keystroke, so fast typing does not rebuild the results on every letter.
  input.oninput = () => { search = input.value; clearTimeout(searchTimer); if (everything) searchTimer = setTimeout(() => renderContent(false), 150); else renderContent(true); };
  box.append(el('label', { className: 'search' }, el('span', { className: 'glass', 'aria-hidden': 'true' }), input));
  if (everything) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  if (activeTab === 'body') return renderSexPicker();
  if (WEAR_ORDER.includes(activeTab) && hasUpcoming(activeTab)) renderCrateSwitch();
  if (activeTab === 'pet') return renderSourceSwitch('Which pets to list', 'Pets');
  if (RING_SLOTS.includes(activeTab)) return SHOW_DATAMINE_WEARABLES && renderSourceSwitch(activeTab === 'nameTag' ? 'Which name tags to list' : 'Which chat bubbles to list', 'Rings');
  if (WEAR_ORDER.includes(activeTab)) { // every clothing tab: Released | All · Datamine, then the Hat tab's Fit or the Weapon tab's Works with
    const what = CHAPTER_TITLES[activeTab] ?? catalog.wearables[activeTab].label;
    if (SHOW_DATAMINE_WEARABLES) renderSourceSwitch(`Which ${what.toLowerCase()} to list`, what);
    if (activeTab === 'cap') renderFit();
    if (activeTab === 'weapon') renderWeaponType();
    return;
  }
  if (activeTab !== 'face' && activeTab !== 'hair') return;
  const seg = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'Show styles for' });
  for (const [g, label] of [['all', 'All'], ['male', '♂ Male'], ['female', '♀ Female']]) {
    const btn = el('button', { type: 'button', role: 'radio', textContent: label });
    btn.setAttribute('aria-pressed', String(gender === g));
    btn.setAttribute('aria-checked', String(gender === g));
    btn.onclick = () => {
      gender = g;
      afterChangeKeep(false);
    };
    seg.append(btn);
  }
  box.append(seg);
  renderSourceSwitch('Which styles to list', 'Styles', true);
}

// The Released / All · Datamine switch (Face, Hair and every clothing and ring tab), in the row above the search box. `what` names the things listed.
function renderSourceSwitch(label, what, withRotation = false) {
  const src = $('source');
  const group = el('div', { className: 'source-group' }, el('span', { className: 'source-label', textContent: 'Show' }));
  const sw = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': label });
  const options = [['released', 'Released'], ...(withRotation ? [['rotation', 'Mystery Rotation']] : []), ['datamine', 'All · Datamine']];
  const shown = options.some(([s]) => s === source) ? source : 'released'; // the ring tabs have no rotation view
  const tips = { released: `${what} that are in the game now`, rotation: `${what} the Mystery Style Coupon can give right now`, datamine: `Everything found in the game files, including ${what.toLowerCase()} not released yet` };
  for (const [s, text] of options) {
    const btn = el('button', { type: 'button', role: 'radio', textContent: text, title: tips[s] });
    btn.setAttribute('aria-pressed', String(shown === s));
    btn.setAttribute('aria-checked', String(shown === s));
    btn.onclick = () => { source = s; renderFilters(); renderContent(true); };
    sw.append(btn);
  }
  group.append(sw); src.append(group);
}

// The Body tab's gender picker, in the row above the search box: it decides the undergarments the body wears.
function renderSexPicker() {
  const src = $('source');
  src.append(el('span', { className: 'source-label', textContent: 'Gender' }));
  const sw = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'Body gender' });
  for (const [g, label, tip] of [['male', '♂ Male', 'Blue striped undershirt and boxers'], ['female', '♀ Female', 'Pink tank top and cotton boxers']]) {
    const btn = el('button', { type: 'button', role: 'radio', textContent: label, title: `${tip} when no top or bottom is worn` });
    btn.setAttribute('aria-pressed', String(state.sex === g)); btn.setAttribute('aria-checked', String(state.sex === g));
    btn.onclick = () => { state.sex = g; afterChangeKeep(true); };
    sw.append(btn);
  }
  src.append(sw);
}

// The Released | Upcoming switch on a category tab that has possible upcoming items. The question-mark icon says "unconfirmed".
function renderCrateSwitch() {
  const src = $('source'), group = el('div', { className: 'source-group' });
  group.append(el('span', { className: 'source-label', textContent: 'Show' }));
  const sw = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'Released items or possible upcoming items' });
  for (const [v, text] of [['released', 'Released'], ['upcoming', 'Upcoming']]) {
    const btn = el('button', { type: 'button', role: 'radio', title: v === 'released' ? 'Items that are in the game now' : 'Possible items for the next Mystery Fashion Crates (unconfirmed)' }, text);
    if (v === 'upcoming') { btn.append(el('i', { className: 'q-icon', 'aria-hidden': 'true' })); btn.setAttribute('aria-label', 'Upcoming, unconfirmed'); }
    btn.setAttribute('aria-pressed', String(crate === v)); btn.setAttribute('aria-checked', String(crate === v));
    btn.onclick = () => { crate = v; renderFilters(); renderContent(true); };
    sw.append(btn);
  }
  group.append(sw); src.append(group);
}

// The Hat tab's "Fit" picker, in the row above the search box: All, Topper, Cap, Helmet, each with how many hats it holds.
function renderFit() {
  const hats = catalog.wearables.cap.items.filter(i => inView('cap', i) && listedWear(i)), src = $('source');
  const group = el('div', { className: 'source-group' }, el('span', { className: 'source-label', textContent: 'Fit' }));
  const sw = el('div', { className: 'seg', role: 'radiogroup', 'aria-label': 'How the hat treats your hair' });
  for (const [v, label, tip] of [['all', 'All', 'Every hat'], ...HAT_FITS]) {
    const n = v === 'all' ? hats.length : hats.filter(i => hairEffectOf(i) === v).length;
    const btn = el('button', { type: 'button', role: 'radio', textContent: `${label} (${n})`, title: tip });
    btn.setAttribute('aria-pressed', String(hatFit === v)); btn.setAttribute('aria-checked', String(hatFit === v));
    btn.onclick = () => { hatFit = v; renderFilters(); renderContent(true); };
    sw.append(btn);
  }
  group.append(sw); src.append(group);
}

// The Weapon tab's "Works with" picker, in the row above the search box: Any, then each weapon type, with how many weapons go over it.
function renderWeaponType() {
  const weapons = catalog.wearables.weapon.items.filter(i => inView('weapon', i) && listedWear(i)), src = $('source');
  const group = el('div', { className: 'source-group' }, el('span', { className: 'source-label', textContent: 'Works with' }));
  const sw = el('div', { className: 'seg', role: 'group', 'aria-label': 'Which weapon type the cash weapon goes over (click again to show every weapon)' });
  for (const [type, label] of [['any', 'Any'], ...WEAPON_TYPES]) {
    const n = weapons.filter(i => worksWithShown(i, type)).length;
    const btn = el('button', { type: 'button', textContent: `${label} (${n})`, title: type === 'any' ? 'Weapons you can wear over any weapon' : `Weapons you can wear over a ${type}` });
    btn.setAttribute('aria-pressed', String(weaponType === type));
    btn.onclick = () => { weaponType = weaponType === type ? null : type; renderFilters(); renderContent(true); };
    sw.append(btn);
  }
  group.append(sw); src.append(group);
}

// A card for something that is on the list but could not be drawn. Clicking it explains why.
function placeholderCard(p) {
  const b = el('button', { className: 'card placeholder', type: 'button' },
    el('span', { className: 'badge', textContent: 'PLACEHOLDER' }), el('span', { className: 'q', textContent: '?' }), el('span', { textContent: p.name }));
  b.setAttribute('aria-disabled', 'true');
  b.title = p.reason;
  b.onclick = () => note(`Placeholder, needs fixing: ${p.name}. ${p.reason}.`);
  return b;
}

// Wearables show the item's own inventory icon at a whole-number scale; hair and face show a drawn thumbnail.
function iconBox(file, size = ART_H) {
  const img = el('img', { className: 'icon', src: assetUrl(file), alt: '', loading: 'lazy' });
  img.onload = () => { const k = Math.max(1, Math.floor((size - 4) / Math.max(img.naturalWidth, img.naturalHeight))); img.style.width = `${img.naturalWidth * k}px`; };
  return el('span', { className: 'art-box' }, img);
}

// view: { scale, focus } for drawn thumbnails, or null when `icon` is given.
function optionCard(name, selected, view, selFor, onClick, check, icon, size) {
  let box, canvas;
  if (icon) box = iconBox(icon, size);
  else { canvas = el('canvas'); box = el('span', { className: 'art-box' }, canvas); }
  const b = el('button', { className: 'card', type: 'button' }, check && el('span', { className: 'badge check', textContent: 'CHECK' }), box, el('span', { className: 'label', textContent: name }));
  b.title = check ?? name; // the label is cut off after two lines, so the tooltip carries the full name
  b.setAttribute('aria-pressed', String(selected));
  b.onclick = onClick;
  if (canvas) {
    // Draw thumbnails as they scroll into view, so large lists stay quick.
    observer.observe(b);
    b._draw = () => drawThumb(canvas, box, selFor(), view);
  }
  return b;
}

const observer = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); e.target._draw?.(); }
}, { rootMargin: '120px', root: null });

// Colour options as previews: the current style drawn in each of its colours, on my skin with the other of face/hair.
function colourGrid(kind) {
  const grid = el('div', { className: 'grid colour-options' });
  const st = styleOf(kind);
  for (const v of st.variants) {
    grid.append(optionCard(v.label, v.colour === variantOf(kind).colour, VIEW,
      () => only(sel => { sel.face = { ...state.face }; sel.hair = { ...state.hair }; sel[kind] = { style: state[kind].style, colour: v.colour }; return sel; }),
      () => { state[kind].colour = v.colour; afterChange(); }));
    if (kind === 'face' && v.label === NO_COUPON_EYES) { const card = grid.lastChild; card.title = NO_COUPON_TIP; card.append(el('span', { className: 'badge warn-badge', textContent: 'NOT SELECTABLE' })); }
  }
  return grid;
}

// A slider with a box beside it showing the number. Moving the slider updates the box; typing in the box (digits, + and -)
// moves the slider. The value is kept within min..max, and the box is tidied up (for example "+7") when you leave it.
function sliderRow(label, min, max, step, value, fmt, onInput) {
  const input = el('input', { type: 'range', min, max, step, value, id: `s-${label}` });
  const box = el('input', { type: 'text', className: 'num', value: fmt(value), inputMode: 'numeric', autocomplete: 'off', maxLength: 4 });
  box.setAttribute('aria-label', `${label} value`);
  const apply = n => { input.value = n; onInput(n); };
  input.oninput = () => { box.value = fmt(Number(input.value)); onInput(Number(input.value)); };
  box.oninput = () => {
    box.value = box.value.replace(/[^0-9+-]/g, '').replace(/(?!^)[+-]/g, ''); // only digits, and a sign at the start
    if (/^[+-]?\d+$/.test(box.value)) apply(clamp(parseInt(box.value, 10), min, max)); // "+" or "-" alone: wait for the digits
  };
  const tidy = () => { box.value = fmt(Number(input.value)); };
  box.onfocus = () => setTimeout(() => box.select(), 0); // typing replaces the old number
  box.onblur = tidy;
  box.onkeydown = e => { if (e.key === 'Enter') { tidy(); box.blur(); } };
  return el('div', { className: 'slider' }, el('label', { htmlFor: input.id, textContent: label }), input, box);
}

// One small preview tile in the Equipped panel: the face or hair on the skin, or the item's own sprite, with its category
// underneath. The full name (and the colour) is the tooltip.
// A worn item counts as dyed once any of its tone, chroma or brightness is off 0 (face and hair have no dye, only colour styles).
const isDyed = key => {
  const w = state.wear[key], item = w && catalog.wearables[key]?.items.find(i => i.id === w.item);
  return !!item && item.dyeable !== false && (w.h !== 0 || w.c !== 0 || w.b !== 0);
};
// Shows or hides the palette icon on the Equipped tiles without redrawing them (the sliders are being dragged).
const syncDyed = () => document.querySelectorAll('.equipped .card.mini[data-key]').forEach(b => b.classList.toggle('dyed', isDyed(b.dataset.key)));

function equippedCard(e) {
  let b;
  const choose = () => { configTarget = e.key; renderColour(); };
  if (e.key === 'face' || e.key === 'hair') {
    // The face alone on the skin, or the hair alone, so the two tiles look different.
    b = optionCard(e.label, false, MINI_VIEW, () => { const sel = fresh(); sel.skin = state.skin; sel.sex = state.sex; sel[e.key] = { ...state[e.key] }; return sel; }, choose);
  } else if (RING_SLOTS.includes(e.key)) {
    b = ringCard(e.item, false, e.key, true);
    b.querySelector('.label').textContent = e.label;
    b.onclick = choose;
  } else {
    b = optionCard(e.label, false, null, null, choose, undefined, e.item.icon, MINI_ART);
  }
  b.classList.add('mini');
  b.dataset.slot = e.slot;
  b.dataset.key = e.key;
  b.classList.toggle('dyed', isDyed(e.key));
  b.title = e.colour ? `${e.name} · ${e.colour}` : e.name;
  b.setAttribute('aria-label', b.title);
  b.setAttribute('aria-pressed', String(e.key === configTarget));
  if (e.key === 'face' && e.colour === NO_COUPON_EYES) { b.title += ` · ${NO_COUPON_TIP}`; b.setAttribute('aria-label', b.title); b.append(el('span', { className: 'fix', title: NO_COUPON_TIP, textContent: '!' })); }
  return b;
}

// Takes one worn thing off (the x on its Equipped tile).
function removeEquipped(e) {
  if (e.key === 'face' || e.key === 'hair') state[e.key] = { style: null, colour: state[e.key].colour };
  else if (e.key === 'pet') state.pet = { id: null, equip: null };
  else state.wear[e.key].item = null;
  afterChange();
}

// What I am wearing, in the order the Equipped panel lists it.
function equipped() {
  const out = [];
  for (const kind of ['face', 'hair']) {
    const st = styleOf(kind);
    if (st) out.push({ key: kind, slot: kind === 'face' ? 'Face' : 'Hair', label: kind === 'face' ? 'Face' : 'Hair', name: st.style, colour: variantOf(kind).label });
  }
  for (const slot of WEAR_ORDER) {
    if (DISABLED_SLOTS.has(slot)) continue;
    const id = state.wear[slot].item;
    const item = id != null && catalog.wearables[slot]?.items.find(i => i.id === id);
    if (item) out.push({ key: slot, slot: catalog.wearables[slot].label, label: SHORT_LABEL[slot] ?? catalog.wearables[slot].label, name: item.name, item });
  }
  const pet = catalog.pets?.pets.find(p => p.id === state.pet.id);
  if (pet) out.push({ key: 'pet', slot: 'Pet', label: 'Pet', name: pet.name, item: pet });
  return out;
}

// White eyes show in the game's preview, but the Signature eye colour coupon's description lists every colour except white, so you cannot
// actually change to it. Anything that shows or selects White eyes warns about it.
const NO_COUPON_EYES = 'White';
const NO_COUPON_TIP = "White can't be set with the Signature Eye Colour Coupon";
const whiteEyesWorn = () => state.face.style != null && variantOf('face')?.label === NO_COUPON_EYES;
const eyeWhiteNote = () => el('div', { className: 'dye-note warn-note', role: 'note' }, el('span', { className: 'dye-badge', textContent: '!', 'aria-hidden': 'true' }), el('p', {},
  el('strong', { textContent: "White eyes can't be set in the game. " }),
  "White eyes can be previewed in the cash shop, but cannot be selected with the Signature Eye Colour Coupon. The coupon allows you to select every eye colour aside from white."));

// The Equipped panel's headings: the category and the name of what is worn, then sections with small-caps subheadings.
const panelHeading = (label, name) => el('h3', {}, label, name ? el('span', { className: 'item-name', textContent: name }) : null);
const panelSection = (title, ...kids) => el('section', { className: 'panel-section' }, el('h4', { className: 'sub', textContent: title }), ...kids);

// The Equipped panel (left): what I am wearing as sprites, and the colour settings of the one I select.
// Face and hair show every colour of the chosen style; a wearable shows hue, chroma and brightness.
// The Availability section of a worn item's panel: whether it is in a box on sale now, or when it was last available, from the boxes in data/boxes.json.
// A face or hair that can be had at any time (`src`, from data/always-available.json) says where. The box's group names what it was ("Mystery Face", "Mystery Hair", "Mystery Fashion Crate"). An item in no box we know of says so, and one that is not released says that.
const BOX_NOUN = { 'mystery-crates': () => 'Mystery Fashion Crate', aurora: () => 'Aurora Stamp Shop', 'mystery-styles': kind => kind === 'face' ? 'Mystery Face' : 'Mystery Hair' };
function availability(target) {
  const kind = target === 'face' || target === 'hair' ? target : 'wearable';
  const item = kind === 'wearable' ? catalog.wearables[target]?.items.find(i => i.id === state.wear[target].item) : styleOf(kind);
  if (!item) return null;
  const same = it => kind === 'wearable' ? it.kind === 'wearable' && it.id === item.id : it.kind === kind && it.key === item.key && it.gender === item.gender;
  const found = catalog.boxes.flatMap(g => g.boxes.filter(b => b.items.some(same)).map(b => ({ b, noun: BOX_NOUN[g.id]?.(kind) ?? g.title })));
  const line = (dot, text) => el('p', { className: `ends-line avail${dot === 'upcoming' ? ' upcoming' : dot ? '' : ' ended'}` }, el('i', { className: 'ends-dot', 'aria-hidden': 'true' }), el('span', { textContent: text }));
  const now = found.find(f => onSale(f.b));
  if (now) return line(true, `Available now${now.b.end ? ` · ${leftText(saleEnd(now.b) - Date.now(), isDay(now.b.end))}` : ''} · ${now.noun}`);
  if (item.src) return line(true, `Available now · ${item.src.join(' · ')}`); // character creation and the Signature Face / Hair coupons: always on, so they beat "Coming" and "Last available"
  const soon = found.filter(f => isUpcoming(f.b)).sort((x, y) => startMs(x.b) - startMs(y.b))[0];
  if (soon) return line('upcoming', `Coming ${startsText(startMs(soon.b)).replace(/^Starts /, '')} · ${soon.noun}`);
  const last = found.filter(f => !isUpcoming(f.b)).sort((x, y) => saleEnd(y.b) - saleEnd(x.b))[0];
  if (last) return line(false, `Last available ${agoText(Date.now() - saleEnd(last.b), isDay(last.b.end))} · ${last.noun}`);
  // Frieren collab items and Founder's items (the FOUNDER'S-tagged datamine ones and the two Founder rings) are simply not available
  if (item.collab || item.tag === "FOUNDER'S" || /^Founder's (Label|Chat) Ring$/.test(item.name)) return line(false, 'Not available');
  return line(false, item.released === false || item.upcoming ? 'Not released yet' : 'Not in any Mystery box on record');
}
function renderColour() {
  renderColourPanel();
  const c = $('colour'), target = mode !== 'character' ? null : equipped().find(e => e.key === configTarget)?.key, avail = target && !/^pet/.test(target) && availability(target);
  if (avail) c.append(panelSection('Availability', avail));
}
// The special-effects switch of a worn item: On shows its effect picture (the default), Off hides it. The effect is its own layer (`fx`), not the item's art.
function effectSwitch(w) {
  const row = el('div', { className: 'fx-row', role: 'radiogroup', 'aria-label': 'Special effects' });
  for (const [on, text] of [[true, 'On'], [false, 'Off']]) {
    const b = el('button', { className: 'small-btn', type: 'button', role: 'radio', textContent: text, title: on ? 'Show the special effect' : 'Hide the special effect' });
    b.setAttribute('aria-pressed', String((w.fx !== false) === on)); b.setAttribute('aria-checked', String((w.fx !== false) === on));
    b.onclick = () => { w.fx = on; renderColour(); renderPreview(); };
    row.append(b);
  }
  return row;
}
function renderColourPanel() {
  const c = $('colour');
  c.replaceChildren();
  if (mode === 'emblem') return emblem.renderPanel(c, activeTab);
  if (mode === 'housing') return housing.renderPanel(c, () => { renderTabs(); renderColour(); housing.draw(); });
  const list = equipped();
  if (!list.some(e => e.key === configTarget)) configTarget = list[0]?.key ?? null;
  c.append(el('h3', { textContent: 'Equipped' }));
  if (!list.length) return c.append(infoNote(el('strong', { textContent: 'Nothing equipped yet.' }), ` Pick your face, hair and clothing items ${narrowLayout.matches ? 'above' : 'on the right'}. You can select them here to change their colour.`));
  const grid = el('div', { className: 'equipped grid' });
  for (const e of list) {
    // Hovering (or tabbing to) a tile shows an x that takes the item off.
    const x = el('button', { className: 'remove', type: 'button', title: `Remove ${e.name}` });
    x.setAttribute('aria-label', `Remove ${e.name}`);
    x.onclick = () => removeEquipped(e);
    grid.append(el('div', { className: 'slot' }, equippedCard(e), x));
  }
  c.append(grid);
  if (configTarget === 'face' || configTarget === 'hair') return c.append(panelHeading(configTarget === 'face' ? 'Face' : 'Hair', styleOf(configTarget)?.style), ...(configTarget === 'face' && whiteEyesWorn() ? [eyeWhiteNote()] : []), panelSection(configTarget === 'face' ? 'Eye colour' : 'Hair colour', colourGrid(configTarget)));
  if (configTarget === 'pet') { // pets have no colour settings; their equipment is chosen here, as a setting of the pet
    const it = equipped().find(e => e.key === 'pet');
    return c.append(panelHeading('Pet', it?.name), panelSection('Pet equipment', petGearGrid(it.item)));
  }
  const data = catalog.wearables[configTarget], w = state.wear[configTarget];
  // Every worn item's panel starts with its category and name; then sections with small-caps subheadings.
  const worn = data.items.find(i => i.id === w.item), isWeapon = configTarget === 'weapon' && !!worn;
  const section = panelSection, heading = panelHeading(data.label, worn?.name);
  if (RING_SLOTS.includes(configTarget)) {
    const fx = worn?.effect, editable = configTarget === 'nameTag' && !!(fx?.tag || fx?.plain);
    return c.append(heading, ...(editable ? [textFields()] : []), el('p', { className: 'hint', textContent: editable ? 'This ring has no colour settings. Type the name it shows.' : 'This ring has no colour settings: it is shown as it looks in the game (its text cannot be changed).' }));
  }
  // Items with a special effect (Silent Sea of Clouds, Tania Cloak: pictures that are not part of the item itself) get an On | Off switch for it.
  const effects = worn?.parts?.some(p => p.fx) ? [section('Special effects', effectSwitch(w))] : [];
  // A weapon also says which weapon types it goes over (the game's own description).
  const types = worn?.worksWith?.[0] === 'weapon' ? ['any weapon'] : worn?.worksWith ?? [];
  const worksWith = isWeapon && types.length ? [section('Works with', el('div', { className: 'chips' }, ...types.map(t => el('span', { className: 'chip', textContent: t[0].toUpperCase() + t.slice(1) }))))] : [];
  // The game does not let you dye some items (no dye flag in its files): no sliders, just a note.
  if (worn?.dyeable === false) { const hint = el('p', { className: 'hint', textContent: "This item can't be dyed in the game." }); return c.append(heading, hint, ...effects, ...worksWith); }
  // The game's own numbers, all starting at 0 (the item's own colours): Tone 0 to 359, Chroma and Brightness -99 to +99.
  const signed = v => `${v > 0 ? '+' : ''}${v}`;
  const slider = (label, key, min, max) => sliderRow(label, min, max, 1, w[key], signed, v => { w[key] = v; syncDyed(); renderPreview(); });
  const sliders = el('div', { className: 'sliders' }, slider('Tone', 'h', 0, 359), slider('Chroma', 'c', -99, 99), slider('Brightness', 'b', -99, 99));
  const reset = el('button', { className: 'small-btn', type: 'button', textContent: 'Reset colour' });
  reset.onclick = () => { Object.assign(w, { h: 0, c: 0, b: 0 }); renderColour(); renderPreview(); };
  // Random dye: the full range of all three sliders.
  const random = el('button', { className: 'small-btn', type: 'button', textContent: 'Random dye' });
  random.onclick = () => {
    const between = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
    Object.assign(w, { h: between(0, 359), c: between(-99, 99), b: between(-99, 99) });
    renderColour(); renderPreview();
  };
  const buttons = el('div', { className: 'btn-row' }, random, reset);
  // The dye sits right under the item's name, unlabelled (a weapon then has its Works with section).
  c.append(heading, sliders, buttons, ...effects, ...worksWith);
}

// keepScroll: redraw in place (after a selection or colour change) instead of jumping back to the top of the list.
function renderContent(keepScroll = false) {
  const c = $('content');
  const top = c.scrollTop;
  // On a phone the whole page scrolls, not #content. The Released tab measures its pills while the list is half built, which shrinks the page and makes the
  // browser throw the scroll position to the top; so the list keeps its old height until it is drawn again (owner, 2026-12-10).
  const held = keepScroll ? c.offsetHeight : 0;
  if (held) c.style.minHeight = held + 'px';
  c.replaceChildren();
  $('toolbar').replaceChildren();
  if (mode === 'emblem') { emblem.renderContent(c, activeTab); c.scrollTop = keepScroll ? top : 0; c.style.minHeight = ''; return; }
  if (mode === 'housing') { housing.renderContent(c, activeTab, matches, () => afterChangeKeep(true)); c.scrollTop = keepScroll ? top : 0; c.style.minHeight = ''; return; }
  if (activeTab === 'search') renderSearch(c);
  else if (activeTab === 'looks') renderLooks(c);
  else if (activeTab === 'body') renderBody(c)
  else if (activeTab === 'upcoming') renderUpcoming(c)
  else if (activeTab === 'about') renderAbout(c);
  else if (activeTab === 'past') renderPast(c);
  else if (activeTab === 'face' || activeTab === 'hair') renderStyles(c, activeTab);
  else if (activeTab === 'pet') renderPets(c);
  else renderWearable(c, activeTab);
  if (activeTab !== 'search' && search && !c.querySelector('.card')) c.append(el('p', { className: 'empty', textContent: 'No entries match. Try another word.' }));
  c.scrollTop = keepScroll ? top : 0;
  c.style.minHeight = '';
}

// Colour options above the Face/Hair catalogue: picking one redraws every card in that colour. It does not touch
// what I am wearing; that is changed in the Equipped panel.
function renderColourBar(kind) {
  const colours = [...new Map(catalog[kind].flatMap(s => s.variants).map(v => [v.colour, v])).values()].sort((a, b) => a.colour - b.colour);
  const row = el('div', { className: 'swatches', role: 'group', 'aria-label': `${kind === 'face' ? 'Eye' : 'Hair'} colour of the list` });
  for (const v of colours) {
    const dot = el('i');
    const b = el('button', { className: 'swatch', type: 'button', title: v.label, 'aria-label': v.label }, dot);
    b.setAttribute('aria-pressed', String(browse[kind] === v.colour));
    b.onclick = () => { browse[kind] = v.colour; renderContent(true); };
    dot.style.background = (kind === 'face' ? EYE_COLOURS : HAIR_COLOURS)[v.label] ?? '#888';
    if (kind === 'face' && v.label === NO_COUPON_EYES) { b.classList.add('warn'); b.title = NO_COUPON_TIP; b.setAttribute('aria-label', `${v.label}: ${NO_COUPON_TIP}`); }
    row.append(b);
  }
  $('toolbar').append(el('div', { className: 'colour-bar' }, el('span', { className: 'bar-label', textContent: kind === 'face' ? 'Eye colour' : 'Hair colour' }), row));
}

// The card builders below are shared by the catalogue tabs and the Search tab, so a card behaves the same wherever it appears.
function skinCard(s) {
  // The whole body in this skin with its undergarments (the body's gender), plus the face and hair I wear; no other clothing.
  const card = optionCard(SKIN_NAMES[s.tone], s.tone === state.skin, BODY_VIEW,
    () => { const sel = fresh(); sel.skin = s.tone; sel.sex = state.sex; sel.face = { ...state.face }; sel.hair = { ...state.hair }; return sel; },
    () => { state.skin = s.tone; afterChange(); });
  card.querySelector('.art-box').classList.add('tall');
  return card;
}

// The label on an item that is not released: DATAMINE, or its own where it belongs to a group (FOUNDER'S for Founder's Package items, EXPIRING NX for 10-day equips).
const NEW_TAG = 'DATAMINE · NEW'; // the label on what the newest game version added (data/mined-versions.json); its cards get their own frame colour (teal)
const groupBadge = item => { const b = el('span', { className: 'badge group-badge', textContent: item.tag }); b.dataset.tag = item.tag; return b; }; // the label of a released item that belongs to a group (not a DATAMINE label)
const unreleasedBadge = item => { const b = el('span', { className: 'badge unreleased-badge', textContent: item.tag ?? 'DATAMINE' }); if (item.tag) b.dataset.tag = item.tag; return b; };
function styleCard(kind, s, i) {
  const first = s.variants.find(v => v.colour === browse[kind]) ?? s.variants[0];
  const worn = () => state[kind].style === i && state[kind].colour === first.colour; // this style in the colour the card shows
  const card = optionCard(s.style, worn(), VIEW,
    // Preview the style on my current skin, with my current face (or hair) alongside.
    () => only(sel => { sel.face = { ...state.face }; sel.hair = { ...state.hair }; sel[kind] = { style: i, colour: first.colour }; return sel; }),
    // Clicking the style in the colour I wear takes it off again; the same style in another colour puts that colour on.
    () => {
      const on = worn();
      state[kind] = { style: on ? null : i, colour: on ? state[kind].colour : first.colour };
      if (!on) configTarget = kind;
      afterChange();
    }, s.check);
  if (s.classicId) card.title = `${card.title} · Classic ${s.classicId}`;
  if (s.collab) card.append(el('span', { className: 'badge collab-badge', textContent: `${s.collab.toUpperCase()} COLLAB` }));
  if (s.released === false) { card.classList.add('unreleased'); if (s.tag === NEW_TAG) card.classList.add('datamine-new'); card.append(unreleasedBadge(s)); }
  return card;
}

function wearableCard(slot, item) {
  const selected = state.wear[slot].item === item.id;
  const card = item.effect ? ringCard(item, selected, slot) : optionCard(item.name, selected, null, null, () => select(slot, item.id), item.check, item.icon);
  if (item.classicId) card.title = `${card.title} · Classic ${item.classicId}`;
  if (item.collab) card.append(el('span', { className: 'badge collab-badge', textContent: `${item.collab.toUpperCase()} COLLAB` }));
  // One label per item: UPCOMING (marked dyeable in the game files but in no shop yet, or a possible crate item) beats every other one, so an item that is
  // also DATAMINE · NEW is just UPCOMING; otherwise DATAMINE · NEW (the newest version only), FOUNDER'S, EXPIRING NX or DATAMINE.
  const upcoming = (item.upcoming && SHOW_UPCOMING) || !!item.dyeVersion;
  if (item.released === false) { card.classList.add('unreleased'); if (!upcoming) { if (item.tag === NEW_TAG) card.classList.add('datamine-new'); card.append(unreleasedBadge(item)); } }
  else if (item.tag && item.tag !== NEW_TAG) card.append(groupBadge(item)); // a released Founder's or 10-day item keeps its FOUNDER'S / EXPIRING NX label
  // A possible upcoming item has its own violet look (the Next Crate tab's colour), apart from the blue DATAMINE one, so a card can carry both.
  // The Upcoming tab's cards (unreleased dyeable items) carry the same violet UPCOMING label; the version (whose update newly marked the item dyeable) is in the hover text and the tabs.
  if (upcoming) { card.classList.add('upcoming-card'); card.append(el('span', { className: 'badge upcoming-badge', title: item.dyeVersion ? `Not in the shop yet (unconfirmed) · ${item.dyeVersion}` : 'Possible item for a coming Mystery Fashion Crate (unconfirmed)' }, 'UPCOMING', el('i', { className: 'q-icon', 'aria-hidden': 'true' }))); }
  return card;
}

function renderBody(c) {
  const grid = el('div', { className: 'grid' });
  for (const s of catalog.skins) if (SKIN_NAMES[s.tone] && matches(SKIN_NAMES[s.tone])) grid.append(skinCard(s));
  c.append(grid);
}

// Mystery Styles boxes (hair and faces from the coupon) on rotation now, by the start and end in data/boxes.json (UTC). The end is the last minute sold, so it runs
// to the end of that minute; a start with no time is a date only.
const DAY = 864e5;
// An `end` with no time ("2026-11-18") is a whole UTC day: the box is on sale to the end of that day, and its line gives the date and the days left, never an hour.
const isDay = end => typeof end === 'string' && end.length <= 10;
const endMs = b => b.end ? Date.parse(b.end) + (isDay(b.end) ? DAY : 6e4) : Infinity;
const liveStyleBoxes = () => {
  const now = Date.now();
  return (catalog.boxes.find(g => g.id === 'mystery-styles')?.boxes ?? []).filter(b => b.end && now >= Date.parse(b.start ?? b.end) && now < endMs(b));
};
// The Mystery Styles boxes that start later (the Mystery Rotation view lists these too, marked UPCOMING).
const upcomingStyleBoxes = () => (catalog.boxes.find(g => g.id === 'mystery-styles')?.boxes ?? []).filter(b => b.end && b.start && Date.parse(b.start) > Date.now());
const rotationKey = () => liveStyleBoxes().map(b => b.id).join() + '|' + upcomingStyleBoxes().map(b => b.id).join();
// "Ends Wed 4 Nov · 4:00 PM GMT+8 · 21 hours left": when the soonest of these boxes ends, in the viewer's timezone on a 12-hour clock, and the time left. A box's end
// is the last minute it is sold, so it runs to the end of that minute. Null when every box has already ended.
const leftText = (left, day) => { if (day) { const days = Math.max(1, Math.ceil(left / DAY)); return `${days} day${days === 1 ? '' : 's'} left`; } const hours = Math.ceil(left / 36e5); return left <= DAY ? (hours <= 1 ? 'less than an hour left' : `${hours} hours left`) : `${Math.ceil(left / DAY)} days left`; };
function endsText(ends, day = false) {
  const left = ends - Date.now();
  if (left <= 0) return endedText(ends, day);
  if (day) return `Ends ${dayName(ends)} · ${leftText(left, true)}`;
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(ends).replace(',', '');
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).format(ends).replace(/\b([ap])m\b/i, (_, x) => `${x.toUpperCase()}M`);
  return `Ends ${date} · ${time} · ${leftText(left)}`;
}
// "Ended Wed 28 Oct · 3 days ago": the same line for a box that is over, in grey (the date only, no time).
const dayName = ends => new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(ends - 1).replace(',', ''); // the last UTC day
const agoText = (ago, day = false) => { if (day) { const days = Math.floor(ago / DAY); return days < 1 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`; } const hours = Math.floor(ago / 36e5), days = Math.floor(ago / DAY); return ago < 36e5 ? 'less than an hour ago' : ago < DAY ? `${hours} hour${hours === 1 ? '' : 's'} ago` : `${days} day${days === 1 ? '' : 's'} ago`; };
function endedText(ends, day = false) {
  const when = agoText(Date.now() - ends, day);
  if (day) return `Ended ${dayName(ends)} · ${when}`;
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(ends).replace(',', '');
  return `Ended ${date} · ${when}`;
}
const nextAgoChange = (ends, day = false) => { const ago = Date.now() - ends, unit = day || ago >= DAY ? DAY : 36e5; return ends + (Math.floor(ago / unit) + 1) * unit; };
// The Released tab's line for a box that is over: "Ended 1 day ago" (grey). (One still on sale gives its full end, endsText.)
const shortText = (ends, day = false) => { const left = ends - Date.now(); return left > 0 ? `Ends in ${leftText(left, day).replace(/ left$/, '')}` : `Ended ${agoText(-left, day)}`; };
// "Starts Wed 11 Nov · 4:00 PM GMT+8 · in 7 hours": the Mystery Rotation view's yellow line for a box that has not started.
function startsFull(starts) {
  const date = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(starts).replace(',', '');
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).format(starts).replace(/\b([ap])m\b/i, (_, x) => `${x.toUpperCase()}M`);
  return `Starts ${date} · ${time} · ${startsText(starts).replace(/^Starts /, '')}`;
}
function startsLine(box) {
  const starts = startMs(box), line = el('p', { className: 'ends-line rotation-line upcoming' }, el('i', { className: 'ends-dot', 'aria-hidden': 'true' }), el('span', { textContent: startsFull(starts) }));
  line.dataset.starts = starts; line.dataset.full = '1'; wakeAt(nextChange(starts));
  return line;
}
const startsText = starts => `Starts in ${leftText(starts - Date.now()).replace(/ left$/, '')}`;
function boxWhen(box) {
  if (!box.end) return null;
  if (isUpcoming(box)) { // not started yet: a yellow line that counts down to the start
    const starts = startMs(box), line = el('p', { className: 'ends-line past-when upcoming' }, el('i', { className: 'ends-dot', 'aria-hidden': 'true' }), el('span', { textContent: startsFull(starts) }));
    line.dataset.starts = starts; line.dataset.full = '1'; wakeAt(nextChange(starts));
    return line;
  }
  const ends = endMs(box), day = isDay(box.end), over = ends <= Date.now();
  const when = el('p', { className: `ends-line past-when${over ? ' ended' : ''}` }, el('i', { className: 'ends-dot', 'aria-hidden': 'true' }), el('span', { textContent: over ? shortText(ends, day) : endsText(ends, day) }));
  // A box still on sale gives its end in full ("Ends Wed 25 Nov · 4:00 PM GMT+8 · 14 days left", the date only when the page prints no time); one that is over says how long ago
  when.dataset[over ? 'ended' : 'ends'] = ends; if (over) when.dataset.short = '1'; if (day) when.dataset.day = '1';
  wakeAt(over ? nextAgoChange(ends, day) : nextChange(ends, day));
  return when;
}
function endsLine(boxes, className = '') {
  const next = boxes.filter(b => b.end && endMs(b) > Date.now()).sort((x, y) => endMs(x) - endMs(y))[0];
  if (!next) return null;
  const ends = endMs(next), day = isDay(next.end);
  const line = el('p', { className: `ends-line ${className}`.trim() }, el('i', { className: 'ends-dot', 'aria-hidden': 'true' }), el('span', { textContent: endsText(ends, day) }));
  line.dataset.ends = ends; if (day) line.dataset.day = '1';
  wakeAt(nextChange(ends, day));
  return line;
}
// Keeps the countdown current without a refresh. It wakes only when the words would change (on the hour when under a day is left, on the day otherwise, at the
// end of the box), and again as soon as the page is shown (a sleeping laptop, a background tab). A line whose box has ended, or a Mystery Rotation list whose boxes
// have changed, redraws the page instead.
let rotationSeen = ''; // the live Mystery Styles boxes the rotation view was drawn for
let tickTimer = null, tickAt = Infinity;
const nextChange = (ends, day = false) => { const left = ends - Date.now(), unit = day || left > DAY ? DAY : 36e5; return ends - (Math.ceil(left / unit) - 1) * unit; };
function wakeAt(ms) {
  ms = Math.max(ms + 500, Date.now() + 1000); // a moment past the change; the timer is capped (6 h) and simply sets itself again
  if (ms >= tickAt) return;
  clearTimeout(tickTimer); tickAt = ms;
  tickTimer = setTimeout(() => { tickAt = Infinity; tickEnds(); }, Math.min(ms - Date.now(), 216e5));
}
const mysteryBoundary = () => Math.min(...(catalog.boxes.find(g => g.id === 'mystery-styles')?.boxes ?? []).flatMap(b => [b.start && Date.parse(b.start), b.end && endMs(b)]).filter(x => x > Date.now()));
// A box is upcoming (yellow) before its start, on sale (green) from the start to the end, and off sale (grey) after.
const startMs = b => b.start ? Date.parse(b.start) : 0;
const isUpcoming = b => startMs(b) > Date.now();
const saleState = box => isUpcoming(box) ? 'upcoming' : onSale(box) ? 'on' : 'off';
function paintSaleDot(dot, state) {
  dot.classList.toggle('on', state === 'on');
  dot.classList.toggle('upcoming', state === 'upcoming');
  dot.closest('.pill').title = dot.closest('.pill').title.replace(/ · (on sale|off sale|upcoming)$/, '') + (state === 'on' ? ' · on sale' : state === 'upcoming' ? ' · upcoming' : ' · off sale');
}
function tickEnds() {
  clearTimeout(tickTimer); tickAt = Infinity; // set again below from what is on the page now, so an old wake-up can never block a new one
  if (mode !== 'character') return;
  let redraw = false;
  for (const line of document.querySelectorAll('.ends-line[data-ends], .ends-line[data-ended], .ends-line[data-starts]')) { // not the Availability line in the Equipped panel, which is drawn once
    const day = !!line.dataset.day, text = line.querySelector('span');
    if (line.dataset.starts) { const starts = +line.dataset.starts; if (starts <= Date.now()) redraw = true; else { text.textContent = line.dataset.full ? startsFull(starts) : startsText(starts); wakeAt(nextChange(starts)); } continue; }
    if (line.dataset.ended) { const ended = +line.dataset.ended; text.textContent = line.dataset.short ? shortText(ended, day) : endedText(ended, day); wakeAt(nextAgoChange(ended, day)); continue; }
    const ends = +line.dataset.ends;
    if (ends <= Date.now()) redraw = true; else { text.textContent = line.dataset.short ? shortText(ends, day) : endsText(ends, day); wakeAt(nextChange(ends, day)); }
  }
  for (const dot of document.querySelectorAll('.sale-dot')) {
    const st = +dot.dataset.start, en = +dot.dataset.end, state = st > Date.now() ? 'upcoming' : en <= Date.now() ? 'off' : 'on';
    if ((state === 'on') !== dot.classList.contains('on') || (state === 'upcoming') !== dot.classList.contains('upcoming')) paintSaleDot(dot, state);
    if (state === 'upcoming') wakeAt(st); else if (state === 'on') wakeAt(en);
  }
  const rotating = source === 'rotation' && (activeTab === 'hair' || activeTab === 'face');
  if (rotating && rotationKey() !== rotationSeen) redraw = true;
  if (redraw) renderContent(true);
  else if (rotating && Number.isFinite(mysteryBoundary())) wakeAt(mysteryBoundary());
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) tickEnds(); });
// The Pet and Pet Equip tabs: every pet in the game files, and the pieces of pet equipment the chosen pet can wear. Released ones are listed
// first; the datamined ones (badged DATAMINE) appear under All · Datamine. Each is the game's own picture.
function petCard(x, selected, onClick, title) {
  const b = optionCard(x.name, selected, null, null, onClick, undefined, x.icon);
  b.title = x.released === false ? `${title} · datamine` : title;
  if (x.released === false) { b.classList.add('unreleased'); if (x.tag === NEW_TAG) b.classList.add('datamine-new'); b.append(unreleasedBadge(x)); }
  return b;
}
function petNote(c) {
}
const petListed = x => x.released !== false || source === 'datamine';
function renderPets(c) {
  const data = catalog.pets;
  if (!data) return;
  petNote(c);
  const pets = data.pets.filter(p => petListed(p) && matches(p.name));
  const grid = el('div', { className: 'grid' });
  for (const p of pets) grid.append(petCard(p, state.pet.id === p.id, () => {
    const on = state.pet.id === p.id;
    state.pet = on ? { id: null, equip: null } : { id: p.id, equip: data.equips.find(e => e.id === state.pet.equip)?.art[p.id] ? state.pet.equip : null }; // equipment that does not fit the new pet comes off
    if (!on) configTarget = 'pet';
    afterChange();
  }, `${p.name} · Classic ${p.id}`));
  c.append(grid);
  if (!pets.length) c.append(el('p', { className: 'empty', textContent: source === 'released' && !search.trim() ? 'No pets are listed as released yet. Open All · Datamine to see them all.' : 'No pets match. Try another word.' }));
}
// The equipment the chosen pet can wear, as options in the Equipped panel: None first, then each piece that fits.
function petGearGrid(pet) {
  const data = catalog.pets, grid = el('div', { className: 'grid pet-gear' });
  const none = el('button', { className: 'card', type: 'button', title: 'No pet equipment' }, el('span', { className: 'art-box' }, el('i', { className: 'none-icon', 'aria-hidden': 'true' })), el('span', { className: 'label', textContent: 'None' }));
  none.setAttribute('aria-pressed', String(state.pet.equip == null));
  none.onclick = () => { state.pet.equip = null; afterChange(); };
  grid.append(none);
  for (const e of data.equips.filter(e => e.art[pet.id]).sort((a, b) => (a.released === false) - (b.released === false))) grid.append(petCard(e, state.pet.equip === e.id, () => { state.pet.equip = e.id; afterChange(); }, `${e.name} · Classic ${e.id}`));
  return grid;
}

function renderStyles(c, kind) {
  renderColourBar(kind);
  if (kind === 'face' && catalog.face.some(s => s.variants.some(v => v.colour === browse.face && v.label === NO_COUPON_EYES))) c.append(eyeWhiteNote()); // the list is shown in White
  // Mystery Rotation view: the whole history of the Mystery Styles box, newest first, each rotation under its own dated heading: the upcoming one (yellow, with
  // when it starts), the one on now (green, with when it ends), then every older one.
  const live = source === 'rotation' ? liveStyleBoxes() : [], soon = source === 'rotation' ? upcomingStyleBoxes() : [];
  rotationSeen = rotationKey();
  if (source === 'rotation' && Number.isFinite(mysteryBoundary())) wakeAt(mysteryBoundary());
  const holds = (box, st) => box.items.some(it => it.kind === kind && it.key === st.key && it.gender === st.gender);
  if (source === 'rotation') {
    if (!live.length && !soon.length) c.append(el('p', { className: 'hint rotation-line', textContent: 'No Mystery Style Coupon rotation is running right now.' }));
    const boxes = [...(catalog.boxes.find(g => g.id === 'mystery-styles')?.boxes ?? [])].sort((x, y) => startMs(y) - startMs(x));
    let any = false;
    for (const box of boxes) {
      const cards = [];
      catalog[kind].forEach((st, i) => { if (forGender(st) && matches(st.style) && holds(box, st)) cards.push(styleCard(kind, st, i)); });
      if (!cards.length) continue;
      any = true;
      const state = isUpcoming(box) ? 'upcoming' : live.includes(box) ? 'live' : '';
      c.append(el('h3', { className: `group-title rotation-box ${state}`.trim(), textContent: `${box.dates ?? box.name} · ${state === 'upcoming' ? 'Upcoming' : state === 'live' ? 'On rotation' : 'Ended'}` }));
      const line = state === 'upcoming' ? startsLine(box) : state === 'live' ? endsLine([box], 'rotation-line') : null;
      if (line) c.append(line);
      c.append(el('div', { className: 'grid' }, ...cards));
    }
    if (!any) c.append(el('p', { className: 'empty', textContent: search.trim() ? 'No styles match. Try another word.' : 'No Mystery Style rotations on record.' }));
    return;
  }
  const grid = el('div', { className: 'grid' });
  catalog[kind].forEach((st, i) => { if (forGender(st) && listed(st) && matches(st.style)) grid.append(styleCard(kind, st, i)); });
  for (const p of catalog.placeholders[kind].filter(p => (gender === 'all' || p.gender === 'both' || p.gender === gender) && (p.released !== false || source === 'datamine') && matches(p.name))) grid.append(placeholderCard(p));
  c.append(grid);
}

// The Upcoming tab: equipment the game files mark as dyeable that is not in the shop yet. UNCONFIRMED, and the page says so (the old explanation, without the seasons).
const unconfirmedNote = () => // one short paragraph, no line breaks and no Read more
  el('div', { className: 'empty-note unconfirmed', role: 'note' }, el('span', { className: 'empty-badge', textContent: '?', 'aria-hidden': 'true' }),
    el('div', { className: 'note-main' }, el('p', { className: 'note-text' }, el('strong', { textContent: 'Upcoming items are speculative and based on datamined info. ' }), 'Up to 50 items are expected to be in the upcoming box. Datamines have been historically accurate, but there is no guarantee.')));
// ---------- Past tab: every past crate and box and what it held ----------
const pct = r => `${+r.toFixed(2)}%`; // 2 -> "2%", 2.5 -> "2.5%", 16.67 -> "16.67%"
function boxCards(box) {
  // The box's items as the usual cards, grouped like the Next Crate tab: by slot, then hairs, then faces. `matches` filters by name.
  const groups = new Map(); // title -> [card builders]
  const put = (title, name, build) => { if (matches(name)) (groups.get(title) ?? groups.set(title, []).get(title)).push(build); };
  const rated = (card, it) => { if (it.rate != null) card.title += ` · ${pct(it.rate)}`; return card; }; // the rate is in the hover text only: as a badge it was too small to read
  for (const slot of WEAR_ORDER) for (const it of box.items.filter(x => x.kind === 'wearable' && x.slot === slot)) {
    const item = catalog.wearables[slot].items.find(i => i.id === it.id);
    if (item) put(CHAPTER_TITLES[slot] ?? catalog.wearables[slot].label, item.name, () => rated(wearableCard(slot, item), it));
  }
  // Hair and faces come out as sections (Hairstyles, Faces), each split by the gender list the box puts them in (Male, Female).
  const styles = [];
  for (const [kind, title] of [['hair', 'Hairstyles'], ['face', 'Faces']]) {
    const subs = [];
    for (const [sex, label] of [['male', 'Male'], ['female', 'Female']]) {
      const builders = [];
      for (const it of box.items.filter(x => x.kind === kind && (x.sex ?? x.gender) === sex)) {
        const i = catalog[kind].findIndex(x => x.key === it.key && x.gender === it.gender);
        if (i >= 0 && matches(catalog[kind][i].style)) builders.push(() => rated(styleCard(kind, catalog[kind][i], i), it));
      }
      if (builders.length) subs.push({ title: label, builders });
    }
    if (subs.length) styles.push({ kind, title, subs });
  }
  return { groups, styles };
}
let pastBox = null; // the box shown below the pills; set to the box coming next (else the latest) whenever the Released tab is opened
let pastDatamine = false; // pro build: the Releases tab's Datamine category is open (the items each game version added) instead of a box
let datamineVersion = null; // the version open in the Datamine category (catalog.versions, newest first; the newest opens first)
const versionDate = (iso, month = 'long') => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' }); // '18 November 2026'
const pillLabel = b => b.pill && b.dates ? `${b.dates} · ${b.pill}` : (b.dates ?? b.pill); // date first, then the name where there is one
const allBoxes = () => catalog.boxes.flatMap(g => g.boxes);
const latestBox = () => allBoxes().filter(b => !isUpcoming(b)).sort((a, b) => startMs(b) - startMs(a))[0] ?? allBoxes().find(b => b.latest) ?? releaseOrder(catalog.boxes[0].boxes)[0]; // the newest box to have started, across crates and styles (owner, 2026-12-10)
// The Released tab opens on the box coming next (the soonest start), or on the newest box when none is coming (owner, 2026-12-09: open on the upcoming one).
const openBox = () => allBoxes().filter(isUpcoming).sort((a, b) => startMs(a) - startMs(b))[0] ?? latestBox();
const groupOf = box => catalog.boxes.find(g => g.boxes.some(x => x.id === box.id));
// Release pills (crates, styles, game versions) grow with every release, so they run newest first: what is coming, then what is on sale, then the past
// (each by start, latest first). Fixed lists (weapon types, tabs) keep their own order and do not use any of this.
const releaseBand = b => isUpcoming(b) ? 0 : onSale(b) ? 1 : 2;
const releaseOrder = boxes => [...boxes].sort((x, y) => releaseBand(x) - releaseBand(y) || startMs(y) - startMs(x));
const PILL_ROWS = 2; // a release list shows this many rows of pills, the last slot being "View N more"
const pillsOpen = new Set(); // release lists (by key) whose rest is showing; cleared whenever a tab or category is opened, so each opens on two rows
// Draws the radio pills into c as a wrapped row; when they run past PILL_ROWS rows, the ones that do not fit hide behind a "View N more" pill ("Show fewer" once open).
// The selected pill never hides. The cut is measured (it depends on the window), so it is redone when the width changes or the fonts arrive.
function releasePills(c, key, label, pills) {
  const group = el('div', { className: 'pill-group', role: 'radiogroup', 'aria-label': label }, ...pills);
  const more = el('button', { className: 'pill-more', type: 'button' });
  const row = el('div', { className: 'pills' }, group, more);
  const rows = () => new Set([...pills, more].filter(e => !e.hidden).map(e => e.offsetTop)).size;
  const fit = () => {
    for (const p of pills) p.hidden = false;
    more.hidden = true;
    if (rows() <= PILL_ROWS) return; // everything fits: no toggle
    const open = pillsOpen.has(key);
    more.hidden = false; more.setAttribute('aria-expanded', String(open));
    if (open) { more.textContent = 'Show fewer'; return; }
    const hideable = pills.filter(p => p.getAttribute('aria-pressed') !== 'true').reverse(); // from the oldest
    for (let n = 1; n <= hideable.length; n++) {
      hideable[n - 1].hidden = true;
      more.textContent = `View ${n} more`;
      if (rows() <= PILL_ROWS) break;
    }
  };
  more.onclick = () => { if (!pillsOpen.delete(key)) pillsOpen.add(key); fit(); };
  c.append(row); fit();
  let width = row.clientWidth;
  new ResizeObserver(() => { if (row.clientWidth !== width) { width = row.clientWidth; fit(); } }).observe(row);
  document.fonts?.ready.then(() => row.isConnected && fit());
}
// A box is on sale from its start until the end of its last minute; no `end` means it has not been given one, so it still is.
const saleEnd = endMs;
const onSale = box => Date.now() >= Date.parse(box.start ?? 0) && Date.now() < saleEnd(box);
// The Releases tab's Datamine category (pro build only): a pill per game version (data/mined-versions.json), each with the date it was released. A version lists
// everything its update added to the game files: a note, then a heading per slot with its count and a grid of the usual cards (clothing and weapons by slot, then
// pets and pet equipment, then faces and hairs split Male and Female). The newest version's unreleased items carry the DATAMINE · NEW badge; a released one is a normal card.
function renderNewMine(c) {
  const versions = catalog.versions ?? [];
  if (!versions.some(v => v.name === datamineVersion)) datamineVersion = versions[0]?.name;
  const ver = versions.find(v => v.name === datamineVersion);
  if (!ver) return;
  const mined = [];
  for (const slot of WEAR_ORDER) {
    const items = (catalog.wearables[slot]?.items ?? []).filter(i => i.mined === ver.name);
    if (items.length) mined.push([TAB_NAMES[slot] ?? catalog.wearables[slot].label, items.map(i => wearableCard(slot, i))]);
  }
  const pets = (catalog.pets?.pets ?? []).filter(p => p.mined === ver.name), gear = (catalog.pets?.equips ?? []).filter(e => e.mined === ver.name);
  const choosePet = p => () => { const on = state.pet.id === p.id; state.pet = on ? { id: null, equip: null } : { id: p.id, equip: null }; if (!on) configTarget = 'pet'; afterChange(); };
  const chooseGear = e => () => { const id = state.pet.id != null && e.art[state.pet.id] ? state.pet.id : +Object.keys(e.art)[0]; state.pet = { id, equip: e.id }; configTarget = 'pet'; afterChange(); };
  if (pets.length || gear.length) mined.push(['Pets', [...pets.map(p => petCard(p, state.pet.id === p.id, choosePet(p), `${p.name} · Classic ${p.id}`)), ...gear.map(e => petCard(e, state.pet.equip === e.id, chooseGear(e), `${e.name} · Classic ${e.id}`))]]);
  // Hairstyles and faces come out as sections like a Mystery Styles box does (a big heading, the colour bar, then the Male and Female lists).
  const styleSecs = [];
  for (const [kind, title] of [['hair', 'Hairstyles'], ['face', 'Faces']]) {
    const subs = [];
    for (const [sex, label] of [['male', 'Male'], ['female', 'Female']]) {
      const cards = []; catalog[kind].forEach((st, i) => { if (st.mined === ver.name && (st.gender === sex || st.gender === 'both')) cards.push(() => styleCard(kind, st, i)); }); // drawn after the colour bar, as in a box
      if (cards.length) subs.push({ title: label, cards });
    }
    if (subs.length) styleSecs.push({ kind, title, subs });
  }
  const total = mined.reduce((n, [, l]) => n + l.length, 0) + catalog.hair.filter(s => s.mined === ver.name).length + catalog.face.filter(s => s.mined === ver.name).length;
  // Like a box in the other categories: a pill per version (with its release date), then the title with the date and size, then the groups.
  const pills = [];
  for (const v of versions) {
    const pill = el('button', { className: 'pill', type: 'button', role: 'radio', title: `${v.name}, released ${versionDate(v.released)}` }, `${v.name} · ${versionDate(v.released, 'short')}`);
    pill.setAttribute('aria-pressed', String(v.name === ver.name)); pill.setAttribute('aria-checked', String(v.name === ver.name));
    pill.onclick = () => { datamineVersion = v.name; renderContent(true); };
    pills.push(pill);
  }
  releasePills(c, 'datamine', 'Game versions', pills);
  c.append(el('div', { className: 'past-title' }, el('h2', { textContent: `${ver.name} Datamine` }),
    el('p', { className: 'past-meta' }, `Released ${versionDate(ver.released)}`, el('span', { className: 'dot', textContent: '·', 'aria-hidden': 'true' }), `${total} item${total === 1 ? '' : 's'}`)));
  c.append(infoNote(el('strong', { textContent: 'Newly mined: ' }), 'what the game files gained with this version.'));
  for (const [title, cards] of mined) c.append(el('h3', { className: 'group-title', textContent: `${title} · ${cards.length}` }), el('div', { className: 'grid' }, ...cards));
  for (const sec of styleSecs) {
    c.append(el('h3', { className: 'past-section', textContent: sec.title }));
    renderColourBar(sec.kind);
    c.append(...$('toolbar').children); // the colour bar draws into the toolbar above the list: move it down under its heading
    if (sec.kind === 'face' && catalog.face.some(st => st.variants.some(v => v.colour === browse.face && v.label === NO_COUPON_EYES))) c.append(eyeWhiteNote());
    for (const sub of sec.subs) c.append(el('h4', { className: 'group-title sub', textContent: `${sub.title} · ${sub.cards.length}` }), el('div', { className: 'grid' }, ...sub.cards.map(build => build())));
  }
}
function renderPast(c) {
  // A tab per category (Mystery Fashion Crates, Mystery Styles, Aurora Stamp Shop); the selected category's boxes are pills, newest first (releaseOrder),
  // and the selected box's title and items are drawn below. Picking a category opens its newest box (the first pill).
  const all = allBoxes();
  if (!all.some(b => b.id === pastBox)) pastBox = openBox().id;
  const current = groupOf(all.find(b => b.id === pastBox));
  const tabs = el('div', { className: 'past-tabs', role: 'tablist' });
  for (const g of catalog.boxes) {
    const t = el('button', { className: 'past-tab', type: 'button', role: 'tab', textContent: g.tab ?? g.title, title: g.title });
    t.setAttribute('aria-selected', String(!pastDatamine && g.id === current.id));
    t.onclick = () => { pastDatamine = false; pillsOpen.clear(); pastBox = (g.boxes.find(b => b.latest) ?? releaseOrder(g.boxes)[0]).id; renderContent(true); };
    tabs.append(t);
  }
  if (SHOW_DATAMINE_WEARABLES) { // henehoes pro: a last category, Datamine, lists everything the latest patch's files newly added
    const t = el('button', { className: 'past-tab', type: 'button', role: 'tab', textContent: 'Datamine', title: 'Datamine: what each game version added to the game files' });
    t.setAttribute('aria-selected', String(pastDatamine));
    t.onclick = () => { pastDatamine = true; datamineVersion = null; pillsOpen.clear(); renderContent(true); }; // opens on the newest version
    tabs.append(t);
  }
  c.append(tabs);
  if (pastDatamine && SHOW_DATAMINE_WEARABLES) return renderNewMine(c);
  const pills = [];
  for (const box of releaseOrder(current.boxes)) {
    const btn = el('button', { className: 'pill', type: 'button', role: 'radio', title: box.name + (box.dates ? ` (${box.dates})` : '') }, el('span', { className: 'sale-dot', 'aria-hidden': 'true' }), pillLabel(box));
    const dot = btn.firstChild; dot.dataset.end = saleEnd(box); dot.dataset.start = startMs(box); paintSaleDot(dot, saleState(box)); // yellow before the start, green while on sale, grey once off sale
    if (isUpcoming(box)) wakeAt(startMs(box)); else if (saleEnd(box) > Date.now()) wakeAt(saleEnd(box));
    btn.setAttribute('aria-pressed', String(box.id === pastBox)); btn.setAttribute('aria-checked', String(box.id === pastBox));
    btn.onclick = () => { pastBox = box.id; renderContent(true); };
    pills.push(btn);
  }
  releasePills(c, current.id, current.title, pills);
  const box = all.find(b => b.id === pastBox), { groups, styles } = boxCards(box);
  const count = [...groups.values()].reduce((n, l) => n + l.length, 0) + styles.reduce((n, sec) => n + sec.subs.reduce((m, sub) => m + sub.builders.length, 0), 0);
  // The selected box's title: the name large, then its dates and size. Not an alert box.
  c.append(el('div', { className: 'past-title' }, el('h2', { textContent: box.name }),
    el('p', { className: 'past-meta' }, ...[box.dates ?? box.range, box.pending ? 'contents not added yet' : `${count} item${count === 1 ? '' : 's'}`].filter(Boolean).flatMap((t, i) => i ? [el('span', { className: 'dot', textContent: '·', 'aria-hidden': 'true' }), t] : [t]))));
  const when = boxWhen(box);
  if (when) c.append(when);
  if (box.pending) c.append(infoNote('The contents of this one have not been added yet.'));
  if (box.note) c.append(el('p', { className: 'hint', textContent: box.note }));
  for (const [title, builders] of groups) {
    c.append(el('h3', { className: 'group-title', textContent: `${title} · ${builders.length}` }));
    const grid = el('div', { className: 'grid' });
    for (const build of builders) grid.append(build());
    c.append(grid);
  }
  // Hairs and faces (Mystery Styles): a big heading per kind, its colour options right under it (renderColourBar draws into the toolbar above
  // the list, so the bar is moved down into the content), then the Male and Female lists. The cards are drawn in the chosen colour.
  for (const sec of styles) {
    c.append(el('h3', { className: 'past-section', textContent: sec.title }));
    renderColourBar(sec.kind);
    c.append(...$('toolbar').children);
    if (sec.kind === 'face' && catalog.face.some(st => st.variants.some(v => v.colour === browse.face && v.label === NO_COUPON_EYES))) c.append(eyeWhiteNote());
    for (const sub of sec.subs) {
      c.append(el('h4', { className: 'group-title sub', textContent: `${sub.title} · ${sub.builders.length}` }));
      const grid = el('div', { className: 'grid' });
      for (const build of sub.builders) grid.append(build());
      c.append(grid);
    }
  }
}

// ---------- the ♥ tab: about the site, how to use it, questions, and why there are no ads ----------
// Plain text from the owner; the only place support (a cash shop gift to hernz) is mentioned.
const ABOUT = [
  [null, [
    "Hi! henehoes is a fan-made simulator for MapleStory Classic World. You can try on faces, hair, clothes and pets, play with dyes, plan your home, and save your favourite looks. Everything you see is datamined straight from the game files, and all MapleStory artwork belongs to Nexon."]],
  ['How to use it', { list: [
    ['Pick things on the right.', ' The tabs run from Body, Face and Hair through clothing to Pets, and Search finds anything across all categories.'],
    ["Manage what you're wearing on the left.", ' Select an item to dye it with Tone, Chroma and Brightness. Reset colour takes it back to normal, and the × takes the item off.'],
    ['Pose buttons', ' in the preview show your character attacking or climbing.'],
    ['The copy button', ' copies your character, on a transparent background, to your clipboard.'],
    ['The save button', ' keeps your look in the Look Book so you can come back to it later.'],
    ['Housing', ' lets you try out a home with up to 20 decor items, plus 1 chest and 1 crafting station.']] }],
  ['Questions', { qa: [
    ['Is this website monetized?', [
    "henehoes will always be ad-free. I originally made this for my friends and myself, but word of mouth took it much further than expected. Friends have suggested putting up ads to cover hosting costs, but ads are neither pretty nor enjoyable, and making this a pretty and enjoyable website is my singular goal."]],
    ['How can I support henehoes?', [
    "If you'd like to say thanks, feel free to say hi in-game or send a Cash Shop gift to player hernz. Something small like a Defense Charm would make my day, or a Mystery Box if you're feeling extra generous :)"]],
    ['Where does the data come from, and how quickly is it updated?', "Sprites are mined directly from the game's files. I update the site whenever new boxes or Mystery Styles are announced, usually before they go on sale. If life gets in the way, it might be up to a day late."],
    ['Are the dye colours exact?', "As far as I can tell, yes! Though I can't take any credit for it: the dye behaviour comes from meaegi.com, a simulator made by a KMS player. I'm not sure how they reverse-engineered it, but from what I've seen, the in-game dye values match theirs exactly. A big thank you to them."]
] }],
];
// Text for the page: meaegi.com becomes a link (it opens in a new tab, like the one in the page footer).
const aboutText = t => t.split(/(meaegi\.com|hernz|henehoes)/).map(x => x === 'meaegi.com' ? el('a', { href: 'https://meaegi.com', target: '_blank', rel: 'noopener', textContent: x }) : (x === 'hernz' || x === 'henehoes') ? el('strong', { textContent: x }) : x);
function renderAbout(c) {
  const page = el('div', { className: 'about-page' });
  for (const [title, body] of ABOUT) {
    if (title) page.append(el('h3', { className: 'group-title', textContent: title }));
    if (Array.isArray(body)) for (const t of body) page.append(el('p', {}, ...aboutText(t)));
    else if (body.list) page.append(el('ul', {}, ...body.list.map(([b, t]) => el('li', {}, el('strong', { textContent: b }), t))));
    else for (const [q, a] of body.qa) page.append(el('h4', { className: 'about-q' }, ...aboutText(q)), ...[].concat(a).map(t => el('p', {}, ...aboutText(t))));
  }
  c.append(page);
}

// The Upcoming tab (henehoes pro only), laid out like the old one: every unreleased item the game files mark as dyeable, with the unconfirmed note, a heading per slot and its count.
// A pill per version (as in the other tabs) filters by the version whose update newly marked an item dyeable (v.1.0.0 = marked before the first version listed in
// data/newly-dyeable.json); it opens on the newest version.
let upcomingVersion = null;
function renderUpcoming(c) {
  const versions = catalog.dyeVersions ?? [];
  if (!versions.includes(upcomingVersion)) upcomingVersion = versions[versions.length - 1] ?? null;
  const sections = [];
  for (const slot of WEAR_ORDER) {
    const items = (catalog.wearables[slot]?.items ?? []).filter(i => i.dyeVersion && (upcomingVersion == null || i.dyeVersion === upcomingVersion));
    if (items.length) sections.push([slot, items]);
  }
  const total = sections.reduce((n, [, l]) => n + l.length, 0);
  c.append(el('p', { className: 'upcoming-total', textContent: `${total} item${total === 1 ? '' : 's'}${upcomingVersion ? ` in ${upcomingVersion}` : ''}` })); // the overall count, under the title
  const row = el('div', { className: 'pills', role: 'radiogroup', 'aria-label': 'Version' });
  for (const v of versions) {
    const pill = el('button', { className: 'pill', type: 'button', role: 'radio', title: `${v} (unconfirmed)` }, v);
    pill.setAttribute('aria-pressed', String(upcomingVersion === v)); pill.setAttribute('aria-checked', String(upcomingVersion === v));
    pill.onclick = () => { upcomingVersion = v; renderContent(true); };
    row.append(pill);
  }
  c.append(row, unconfirmedNote());
  for (const [slot, items] of sections) c.append(el('h3', { className: 'group-title', textContent: `${CHAPTER_TITLES[slot] ?? catalog.wearables[slot].label} · ${items.length}` }), el('div', { className: 'grid' }, ...items.map(i => wearableCard(slot, i))));
  if (!sections.length) c.append(el('p', { className: 'empty', textContent: 'Nothing here.' }));
}

const relMs = item => item.rel ? Date.parse(item.rel) : 0; // an item's release date (the start of its box); 0 for one with no known date
function renderWearable(c, slot) {
  const data = catalog.wearables[slot];
  const grid = el('div', { className: 'grid' });
  if (hasUpcoming(slot) && crate === 'upcoming') c.append(unconfirmedNote());
  // One list in the game's own id order: in All · Datamine the released and datamined items are mixed as they come, so patterns in what was released show.
  const shown = data.items.filter(i => inView(slot, i) && matches(i.name) && listedWear(i) && (slot !== 'cap' || hatFit === 'all' || hairEffectOf(i) === hatFit) && (slot !== 'weapon' || worksWithShown(i)));
  // The Released view runs newest release first, then by id (an item with no date, `rel`, last); All · Datamine keeps the id order.
  if (!(SHOW_DATAMINE_WEARABLES && source === 'datamine')) shown.sort((a, b) => relMs(b) - relMs(a) || a.id - b.id);
  for (const item of shown) grid.append(wearableCard(slot, item));
  for (const p of (data.placeholders ?? []).filter(p => matches(p.name))) grid.append(placeholderCard(p));
  c.append(grid);
}

// ---------- Search tab: one box for everything ----------
const MIN_SEARCH = 3, MAX_RESULTS = 60;
const flat = s => s.toLowerCase().replace(/[^a-z0-9]/g, ''); // case, spaces and punctuation do not matter
// A framed information note (the same box as the Equipped panel's empty state).
const infoNote = (...content) => el('div', { className: 'empty-note', role: 'note' }, el('span', { className: 'empty-badge', textContent: 'i', 'aria-hidden': 'true' }), el('p', {}, ...content));

function renderSearch(c) {
  const q = flat(search);
  if (q.length < MIN_SEARCH) return c.append(infoNote(`Type at least ${MIN_SEARCH} letters to search body, faces, hairs and clothing.`));
  // Collect the matches first, grouped in tab order; cards are only built for the first MAX_RESULTS.
  const groups = [];
  const add = (title, entries) => { if (entries.length) groups.push({ title, entries }); };
  add('Body', catalog.skins.filter(s => SKIN_NAMES[s.tone] && flat(SKIN_NAMES[s.tone]).includes(q)).map(s => () => skinCard(s)));
  for (const [kind, title] of [['face', 'Faces'], ['hair', 'Hairstyles']])
    add(title, catalog[kind].flatMap((s, i) => flat(s.style).includes(q) ? [() => styleCard(kind, s, i)] : []));
  for (const slot of WEAR_ORDER) {
    if (DISABLED_SLOTS.has(slot) || !catalog.wearables[slot]) continue;
    // datamined items too while SHOW_DATAMINE_WEARABLES is on (badged DATAMINE), after the released ones
    const found = catalog.wearables[slot].items.filter(it => !it.effect && (!SHOW_UPCOMING || !it.upcoming) && (datamineOn() || it.released !== false) && flat(it.name).includes(q));
    add(CHAPTER_TITLES[slot] ?? catalog.wearables[slot].label, [...found.filter(it => it.released !== false), ...found.filter(it => it.released === false)].map(it => () => wearableCard(slot, it)));
  }
  const total = groups.reduce((n, g) => n + g.entries.length, 0);
  if (!total) return c.append(el('p', { className: 'empty', textContent: 'No entries match. Try another word.' }));
  let left = MAX_RESULTS;
  for (const g of groups) {
    if (left <= 0) break;
    c.append(el('h3', { className: 'group-title', textContent: `${g.title} · ${g.entries.length}` }));
    const grid = el('div', { className: 'grid' });
    for (const build of g.entries.slice(0, left)) grid.append(build());
    left -= Math.min(left, g.entries.length);
    c.append(grid);
  }
  if (total > MAX_RESULTS) c.append(infoNote(`Showing the first ${MAX_RESULTS} of ${total} matches. Type more letters to narrow it down.`));
}

// A name tag or chat bubble ring: the card shows the tag or bubble itself with sample text (the real text is set in the text fields).
function ringCard(item, selected, slot, compact = false) {
  const canvas = el('canvas', { className: 'ring-sample' });
  const box = el('span', { className: 'art-box' }, canvas);
  const b = el('button', { className: 'card', type: 'button' }, item.check && el('span', { className: 'badge check', textContent: 'CHECK' }), box, el('span', { className: 'label', textContent: item.name }));
  b.title = item.check ?? item.name;
  b.setAttribute('aria-pressed', String(selected));
  b.onclick = () => select(slot, item.id);
  ringImage(item.effect).then(art => { // the card shows the game's own preview picture as it is; the name only shows once the ring is worn
    // Whole-number scale so the pixels stay crisp; shrink to fit the card.
    const k = compact ? 1 : Math.max(1, Math.min(3, Math.floor(76 / art.height), Math.floor(98 / art.width)));
    canvas.width = art.width * k; canvas.height = art.height * k;
    canvas.style.width = `${canvas.width}px`; canvas.style.height = 'auto';
    canvas.style.maxWidth = 'calc(100% - 6px)'; // a wide bubble may shrink a little to fit the card
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(art, 0, 0, canvas.width, canvas.height);
  });
  return b;
}

// The name box for the name tag ring (the chat bubble is not editable).
function textFields() {
  const input = el('input', { type: 'text', maxLength: 12, value: state.text.name, placeholder: DEFAULT_NAME });
  input.setAttribute('aria-label', 'Name on the tag');
  input.oninput = () => { state.text.name = input.value; renderPreview(); };
  return el('div', { className: 'text-fields' }, el('label', { className: 'text-field' }, el('span', { textContent: 'Name' }), input));
}

// Equipping an overall removes the top and bottom, and the reverse, as in the game.
function select(slot, id) {
  state.wear[slot].item = state.wear[slot].item === id ? null : id; // clicking the worn item takes it off
  state.wear[slot].fx = true; // a newly worn item has its special effect on
  if (state.wear[slot].item != null) configTarget = slot;
  if (slot === 'longcoat' && state.wear[slot].item != null) { state.wear.coat.item = null; state.wear.pants.item = null; }
  if ((slot === 'coat' || slot === 'pants') && state.wear[slot].item != null) state.wear.longcoat.item = null;
  afterChange();
}

function afterChangeKeep(keepScroll = true) { renderTabs(); renderFilters(); renderContent(keepScroll); renderColour(); renderPreview(); }
function afterChange() { afterChangeKeep(); }

// ---------- copy the character as a picture ----------
// The character alone (no name tag or chat bubble, no backdrop), in the pose on show, cropped to its opaque box, on a transparent
// background, each sprite pixel drawn as 4 whole pixels. It goes to the clipboard as a PNG; where the browser will not allow that
// (no clipboard image support, or an insecure page) the same picture is downloaded instead.
async function characterPng() {
  const wear = { ...state.wear };
  for (const slot of RING_SLOTS) wear[slot] = { ...wear[slot], item: null };
  const out = await withScene({ ...state, wear, pet: { id: null, equip: null } }, (buf, source) => {
    const w = buf.width ?? source.width, h = source.height;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (buf.data[(y * w + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (x1 < 0) return null;
    const pad = 4, cw = x1 - x0 + 1 + pad * 2, ch = y1 - y0 + 1 + pad * 2;
    const c = el('canvas', { width: cw * 4, height: ch * 4 });
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, x0 - pad, y0 - pad, cw, ch, 0, 0, cw * 4, ch * 4);
    return c;
  }, pose, PREVIEW_PAD);
  return out && new Promise(res => out.toBlob(res, 'image/png'));
}
async function copyCharacter() {
  try {
    const made = characterPng();
    if (!(await made)) return flash('Nothing to copy');
    try {
      // The blob is handed over as a promise so Safari still counts this as part of the click.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': made })]);
      flash('Character copied');
    } catch {
      const a = el('a', { href: URL.createObjectURL(await made), download: 'maple-character.png' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      flash('Saved as a picture');
    }
  } catch { flash('Could not copy'); }
}

// ---------- preview buttons: randomise, save as default, back to default ----------
const pick = list => list[Math.floor(Math.random() * list.length)];
function randomise() {
  const s = fresh();
  s.text = state.text;
  s.sex = state.sex; // the body's gender is kept
  s.skin = pick(catalog.skins).tone;
  for (const kind of ['face', 'hair']) {
    const options = catalog[kind].map((x, i) => [x, i]).filter(([x]) => forGender(x) && listed(x));
    const [style, i] = pick(options);
    s[kind] = { style: i, colour: pick(style.variants).colour };
  }
  // Each wearable has an even chance of being worn; an overall replaces the top and bottom. Rings are left alone.
  for (const k of WEAR_ORDER) {
    if (DISABLED_SLOTS.has(k) || RING_SLOTS.includes(k) || !regular(k).length || Math.random() < 0.5) continue;
    s.wear[k].item = pick(regular(k)).id;
  }
  if (s.wear.longcoat.item != null) { if (Math.random() < 0.5) { s.wear.coat.item = null; s.wear.pants.item = null; } else s.wear.longcoat.item = null; }
  state = s;
  afterChange();
}
// Loads a packed look into the stage (and remembers it for the undo button).
function wearLook(entry) {
  const saved = entry && unpack(entry.look);
  if (saved) { state = saved.state; gender = saved.gender; } else state = initial();
  baseline = saved ? { id: entry.id, look: entry.look } : null;
  configTarget = null;
}
// The undo button: back to the look last loaded or saved, dropping the changes since.
function undoChanges() { wearLook(baseline); afterChangeKeep(true); }
function flash(message) {
  const note = $('stage-note');
  note.replaceChildren(...[message].flat()); note.classList.add('show'); // a string, or parts (strings and elements) so a name can be bold
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => note.classList.remove('show'), 1600);
}
// Saving always adds a new look to the book; it never overwrites the one you started from.
function saveLook() {
  try {
    const looks = readLooks(), n = Math.max(0, ...looks.map(x => Number(x.id.split('-')[1]) || 0)) + 1;
    const entry = { id: `look-${n}`, saved: new Date().toISOString(), look: pack() };
    writeLooks([...looks, entry]);
    baseline = { id: entry.id, look: entry.look };
    syncStageTools();
    flash('Saved to your Look Book');
    if (activeTab === 'looks') renderContent(true);
    renderTabs();
  } catch { flash('Could not save: browser storage is blocked'); }
}
// The Look Book tab: every saved look, newest first, as a whole-body card. Opening it changes nothing; clicking a card wears that look.
// Hovering (or tabbing to) a card shows an x that deletes it, as on the Equipped tiles.
const lookDate = iso => { const d = new Date(iso); return isNaN(d) ? 'Saved look' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
function renderLooks(c) {
  const looks = readLooks().reverse();
  if (!looks.length) return c.append(infoNote(el('strong', { textContent: 'No saved looks yet.' }), ' Press the save button in the character preview to save your look here.'));
  const grid = el('div', { className: 'grid looks' });
  for (const entry of looks) {
    const label = `Look ${entry.id.split('-')[1]} · ${lookDate(entry.saved)}`; // numbered, so two looks saved in one minute stay apart
    const card = optionCard(label, baseline?.id === entry.id, LOOK_VIEW, () => unpack(entry.look)?.state ?? initial(), () => { wearLook(entry); afterChangeKeep(true); });
    card.querySelector('.art-box').classList.add('tall');
    card.querySelector('.label').remove(); // pictures only: the number and date are the tooltip
    card.title = `${label}: click to wear this look`; card.setAttribute('aria-label', label);
    const x = el('button', { className: 'remove', type: 'button', title: `Delete ${label}` });
    x.setAttribute('aria-label', x.title);
    x.onclick = () => { try { writeLooks(readLooks().filter(l => l.id !== entry.id)); } catch { flash('Could not delete: browser storage is blocked'); } renderContent(true); syncStageTools(); };
    grid.append(el('div', { className: 'slot' }, card, x));
  }
  c.append(grid);
}
// Plays a pose. An attack motion plays its next action once (each click the next: swing 1, 2, 3, 1, ...) and then rests in the motion's
// stance; the ladder climbs twice and goes back to the stance it left (`resting`). Every frame is built once before it starts (fetching
// its pictures), so the motion does not stutter.
let poseRun = 0, motionStep = -1, resting = { name: 'stand' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function playPose(name) {
  const run = ++poseRun;
  const body = await fetchPose('poses/body.json');
  if (!body) { flash('Could not load the poses'); return; }
  const motion = body.motions[name] && await motionFor(state, name);
  if (body.motions[name] && !motion) return;
  if (motion) motionStep = (pose.name === name ? motionStep + 1 : 0) % motion.acts.length; // a ladder in between keeps the count
  const act = motion ? motion.acts[motionStep] : name, frames = body.actions[act];
  const back = motion ? { name, act: motion.rest, frame: 0 } : resting;
  // The stance it goes back to is built too, so the last step does not wait for the network
  try { await Promise.all([...frames.map((_, frame) => buildLayers(state, { name, act, frame })), buildLayers(state, back)]); } catch { if (run === poseRun) flash('Could not load the pictures for this pose'); return; }
  if (run !== poseRun) return;
  if (motion) resting = back;
  try {
    for (let round = 0; round < (motion ? 1 : 2); round++) for (let i = 0; i < frames.length; i++) {
      pose = { name, act, frame: i }; poseButtons();
      await renderPreview();
      await sleep(frames[i].delay);
      if (run !== poseRun) return;
    }
  } catch { /* a picture failed mid-pose: fall through to the stance below */ }
  if (run !== poseRun) return;
  pose = back; poseButtons();
  try { return await renderPreview(); } catch { stopPose(); poseButtons(); return renderPreview().catch(() => {}); } // the stance cannot be drawn: plain standing, never a frozen last frame
}
const stopPose = () => { poseRun++; pose = resting = { name: 'stand' }; };
// The pose buttons' icons: 16 x 16 pixel drawings of each weapon (designed by the user) and a ladder, in the button's ink. A letter is a
// pixel: o outline; w, r, d the darker fills (wood, gem, dark steel); g, s the lighter ones (gold, steel). Each is drawn cropped to its
// own size, so a small drawing fills the button as well as a big one.
const POSE_ICONS = {
  oneHanded: ["", "............oo", ".......oo..owo", ".......oggowo", "........ogro", "........odggo", ".......odsoogo", "......odso..oo", ".....odso", "....odso", "...osso", "..osso", "..ooo", "", "", ""], // a sword
  twoHanded: ["........o", ".......owo.o", ".......owooso", ".......owossdo", "......oowosssdo", ".....osowossssdo", "....ossowossssdo", ".....osowossssdo", "......oowosssdo", ".......owossdo", ".......owooso", ".......owo.o", ".......owo", ".......owo", "......ogggo", ".......ooo"], // a two-handed axe
  spear: ["...............o", "............ooo", "..........oosso", ".........osssdo", ".........ossdo", ".........osddo", "........ooooo", ".......ogo", "......owo", ".....owo", "....owo", "...owo", "..owo", ".owo", "owo", "wo"], // a spear: a leaf-shaped head, the same on both sides of the diagonal
  stab: ["", "", "", "", "", ".....oo", "....ogo.ooooo", "..ooogoosssssoo", ".owwwrosssssssso", "..ooogoodddddoo", "....ogo.ooooo", ".....oo", "", "", "", ""], // a dagger thrust
  crossbow: ["", ".....oo", ".....oso", "......oso", "......odo", ".oooooodoooo", "owwwwwogowwwo..o", "owwwwwogooooosso", "ooooowogowwwo..o", "....owodoooo", "....ooodo", "......oso", ".....oso", ".....oo", "", ""], // a crossbow
  bow: ["..oo", "..owo", "..o.owo", "..o..owo", "..o...owo", "..o....owo", "..o.....owo", "ggoooooooogwooso", "..o.....owo", "..o....owo", "..o...owo", "..o..owo", "..o.owo", "..owo", "..oo", ""], // a bow and arrow
  ladder: ["...owo....owo", "...owo....owo", "...owoooooowo", "...owwwwwwwwo", "...owoooooowo", "...owo....owo", "...owoooooowo", "...owwwwwwwwo", "...owoooooowo", "...owo....owo", "...owoooooowo", "...owwwwwwwwo", "...owoooooowo", "...owo....owo", "...owo....owo", "...ooo....ooo"],
};
const ICON_SHADE = { o: 1, w: .6, r: .6, d: .6, g: .3, s: .2 };
// The attack motions (each click the next swing), then the ladder.
const MOTION_BUTTONS = [['oneHanded', 'One-handed swing'], ['twoHanded', 'Two-handed swing'], ['spear', 'Spear stab'], ['stab', 'Dagger stab'], ['crossbow', 'Crossbow shot'], ['bow', 'Bow shot']];
const POSES = [['ladder', 'Climb on ladder']];
function poseSvg(rows) {
  const px = rows.flatMap((r, y) => [...r].flatMap((c, x) => ICON_SHADE[c] ? [{ x, y, c }] : []));
  const x0 = Math.min(...px.map(p => p.x)), x1 = Math.max(...px.map(p => p.x)) + 1, y0 = Math.min(...px.map(p => p.y)), y1 = Math.max(...px.map(p => p.y)) + 1;
  const side = Math.max(x1 - x0, y1 - y0), box = `${(x0 + x1 - side) / 2} ${(y0 + y1 - side) / 2} ${side} ${side}`; // a square around the drawing
  return `<svg viewBox="${box}" width="22" height="22" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${px.map(({ x, y, c }) => `<rect x="${x}" y="${y}" width="1" height="1"${ICON_SHADE[c] < 1 ? ` fill-opacity="${ICON_SHADE[c]}"` : ''}/>`).join('')}</svg>`;
}
function poseButtons() {
  const box = $('pose-tools');
  if (!box) return;
  if (mode !== 'character') return box.replaceChildren();
  const button = ([name, label]) => {
    const b = el('button', { className: 'tool pose', type: 'button', title: label });
    b.setAttribute('aria-label', label); b.dataset.pose = name; b.dataset.label = label;
    b.innerHTML = poseSvg(POSE_ICONS[name]);
    b.onclick = () => playPose(name);
    return b;
  };
  if (!box.children.length) box.append(el('div', { className: 'pose-row' }, ...MOTION_BUTTONS.map(button), ...POSES.map(button)));
  const all = [...box.querySelectorAll('.tool')];
  for (const b of all) b.setAttribute('aria-pressed', String(b.dataset.pose === pose.name));
  // A motion the worn weapon cannot do is greyed out (and a pose resting in one goes back to standing when the weapon changes).
  const w = weaponWorn(state);
  Promise.all(MOTION_BUTTONS.map(([name]) => motionFor(state, name))).then(ok => {
    if (weaponWorn(state) !== w) return;
    MOTION_BUTTONS.forEach(([name], i) => {
      const b = all.find(x => x.dataset.pose === name);
      b.disabled = !ok[i];
      b.title = ok[i] ? b.dataset.label : `${b.dataset.label}: not a motion the ${w.name} has`;
    });
    if (MOTION_BUTTONS.some(([name], i) => name === pose.name && !ok[i])) { stopPose(); poseButtons(); renderPreview(); }
  });
}
const ICONS = {
  random: '<rect width="12" height="12" x="2" y="10" rx="2" ry="2"/><path d="m17.92 14 3.5-3.5a2.24 2.24 0 0 0 0-3l-5-4.92a2.24 2.24 0 0 0-3 0L10 6"/><path stroke-width="3" d="M6 18h.01M10 14h.01M15 6h.01M18 9h.01"/>', // two dice (the Lucide "dices" icon, ISC licence, as in the mockup)
  save: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>', // a bookmark (the Lucide "bookmark" icon, ISC licence): saves the look to the Look Book
  reset: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5"/>',
  import: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>', // a tray with a down arrow (the Lucide "download" icon, ISC licence): nothing else in the app uses it
  copy: '<rect width="13" height="13" x="8" y="8" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>', // Lucide "trash-2" (ISC licence)
};
// Import from ClassicRank: a small panel over the stage with a name box. It asks our own function (api/classicrank.js) for the character's skin,
// face, hair and Cash Shop items with their dyes, and replaces everything on the stage with them. Anything the app does not have is listed.
const IMPORT_ERRORS = {
  bad_name: "That doesn't look like a character name. Names are 3 to 12 letters and numbers.",
  not_found: "ClassicRank doesn't have a character with that name.",
  busy: 'ClassicRank is busy. Try again in a moment.',
  not_set_up: "Import isn't switched on here yet.",
  offline: "Couldn't reach ClassicRank. Try again in a moment.",
};
function closeImport() { setImportOpen(false); }
function buildImport() {
  let pop = $('import-pop');
  if (pop) return pop;
  const input = el('input', { id: 'import-name', type: 'text', maxLength: 12, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, placeholder: 'Character name' });
  const go = el('button', { className: 'small-btn', type: 'submit', textContent: 'Import' });
  const status = el('p', { className: 'import-status', id: 'import-status', role: 'status' });
  input.setAttribute('aria-label', 'Character name'); // no visible label: the placeholder says it
  const form = el('form', { className: 'import-form' }, el('div', { className: 'import-row' }, input, go));
  form.onsubmit = async e => {
    e.preventDefault();
    const name = input.value.trim();
    status.className = 'import-status';
    if (!name) { status.textContent = 'Type a character name first.'; status.classList.add('bad'); return; }
    go.disabled = true; status.textContent = 'Looking up the character…';
    try {
      const data = await fetchRank(name);
      const r = lookFromRank(data, catalog, fresh(), i => i.released !== false || datamineOn());
      state = r.state; gender = r.gender; baseline = null; configTarget = null;
      afterChangeKeep(true);
      // The character's name and each item that could not be imported are bold.
      const bold = t => el('strong', { textContent: t }), names = r.missing.flatMap((t, i) => i ? [', ', bold(t)] : [bold(t)]);
      const lacks = r.noLook.length > 1 ? `${r.noLook.slice(0, -1).join(', ')} and ${r.noLook.at(-1)}` : r.noLook[0]; // "skin, face and hair"
      const notes = [...r.noLook.length ? [` ClassicRank has no ${lacks} on record for this character.`] : [], ...r.missing.length ? [" Couldn't import: ", ...names, `. The app doesn't have ${r.missing.length === 1 ? 'it' : 'them'}.`] : [], ...r.ranges ? [" Some dyes use a colour range, which the app doesn't have. Those were applied to the whole item."] : []];
      status.replaceChildren('Imported ', bold(data.name), '.', ...notes);
      if (notes.length) status.classList.add('warn'); else { closeImport(); flash(['Imported ', bold(data.name)]); }
    } catch (err) { status.textContent = IMPORT_ERRORS[err.code] ?? IMPORT_ERRORS.offline; status.classList.add('bad'); }
    go.disabled = false;
  };
  // ClassicRank asks for a visible link wherever its data is shown: the word in the subtext is that link.
  const sub = el('p', { className: 'import-sub' }, 'Based on your latest ', el('a', { href: 'https://classicrank.com', target: '_blank', rel: 'noopener', textContent: 'ClassicRank' }), ' scan.');
  pop = el('div', { className: 'import-pop', id: 'import-pop', role: 'dialog', hidden: true }, el('h3', { className: 'import-title', textContent: 'Import your character' }), form, status, sub);
  pop.setAttribute('aria-label', 'Import your character');
  $('stage').append(pop);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { setImportOpen(false); document.querySelector('.tool[title^="Import"]')?.focus(); } });
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('.tool[title^="Import"]')) setImportOpen(false); });
  return pop;
}
function toggleImport() {
  const pop = buildImport();
  setImportOpen(pop.hidden);
  if (!pop.hidden) $('import-name').focus();
}
// A naked character (the first visit, or an emptied stage) opens the panel by itself, without taking the keyboard focus (a phone would pop its keyboard up).
const isNaked = () => state.face.style == null && state.hair.style == null && !state.pet.id && WEAR_ORDER.every(k => state.wear[k].item == null);
// Two stage buttons show a state. Import is pressed (as the pose buttons are) while its panel is open. Save is filled when the look on the stage is the
// saved look it started from (the one last loaded from the Look Book or saved into it, still in the book, with nothing changed since).
const lookKey = st => JSON.stringify([st.sex, st.skin, st.text.name, catalog.face[st.face.style]?.key ?? null, st.face.colour, catalog.hair[st.hair.style]?.key ?? null, st.hair.colour, st.pet.id, st.pet.equip, WEAR_ORDER.map(k => [st.wear[k].item, st.wear[k].h, st.wear[k].c, st.wear[k].b, st.wear[k].fx === false])]);
function lookIsSaved() {
  if (!baseline || !readLooks().some(l => l.id === baseline.id)) return false;
  const was = unpack(baseline.look)?.state;
  return !!was && lookKey(was) === lookKey(state);
}
function syncStageTools() {
  const tool = name => document.querySelector(`#stage-tools [data-tool="${name}"]`), pop = $('import-pop');
  tool('save')?.classList.toggle('saved', lookIsSaved());
  tool('import')?.setAttribute('aria-pressed', String(!!pop && !pop.hidden));
}
function setImportOpen(open) { const pop = open ? buildImport() : $('import-pop'); if (pop) { pop.hidden = !open; syncStageTools(); } }
function stageTools() {
  const make = (icon, label, onClick) => {
    const b = el('button', { className: 'tool', type: 'button', title: label });
    b.setAttribute('aria-label', label); b.dataset.tool = icon;
    b.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon]}</svg>`;
    b.onclick = onClick;
    return b;
  };
  $('stage-tools').replaceChildren(...(mode === 'emblem' ? [
    make('random', 'Randomise the symbol and frame, colours included', () => { emblem.randomise(); afterChangeKeep(true); })]
  : mode === 'housing' ? [
    make('trash', 'Clear all furniture from this home', () => { housing.clearAll(); afterChangeKeep(true); })]
  : [
    make('import', 'Import a character from ClassicRank', toggleImport),
    make('random', 'Randomise look', randomise),
    make('save', 'Save to the Look Book', saveLook),
    make('copy', 'Copy character to clipboard', copyCharacter),
    make('reset', 'Undo changes since the look was loaded or saved', undoChanges)]));  poseButtons();
  syncStageTools();
}

// The two books, as tabs along the top of the page: dressing up a character, and decorating a home.
function renderBooks() {
  $('books').replaceChildren(...[['character', 'Character'], ['housing', 'Housing'], ['emblem', 'Guild Emblem']].map(([m, label]) => {
    const b = el('button', { className: 'bk', type: 'button', role: 'tab', textContent: label });
    b.setAttribute('aria-selected', String(mode === m)); b.title = `${label} book`;
    b.onclick = () => setMode(m);
    return b;
  }));
}

// The Guild emblem book's own tabs (Symbol, Frame): opening one redraws the list, the Selected panel and the title.
function goEmblemTab(key) { activeTab = key; lastTab.emblem = key; search = ''; note(''); renderTabs(); renderFilters(); renderContent(); renderColour(); }

// Opens the Character, Housing or Guild emblem book. The Housing data is fetched the first time.
async function setMode(m) {
  if (m === mode) return;
  if (m === 'housing') {
    try { await housing.load({ el, $, iconBox, flash, refresh: () => { renderTabs(); renderContent(true); renderColour(); } }); }
    catch { flash('Could not load the housing data'); return; }
  }
  if (m === 'emblem') emblem.load({ el, $, panelHeading, panelSection, flash, icon: name => ICONS[name], refresh: () => afterChangeKeep(true), goTab: goEmblemTab, backdrop: () => !!backdrop, drawBackdrop, centreX: CENTRE_X, footEdge: FOOT_EDGE });
  stopPose(); closeImport();
  lastTab[mode] = activeTab; mode = m; activeTab = lastTab[m]; search = ''; note('');
  document.querySelector('.app').classList.toggle('housing', m === 'housing');
  renderBooks();
  $('preview').style.display = m === 'character' ? '' : 'none';
  $('stage').classList.toggle('emblem', m === 'emblem'); // a shorter stage for the guild tag
  if (m === 'housing') housing.showStage(); else housing.hideStage();
  if (m === 'emblem') emblem.renderStage(); else emblem.hideStage();
  stageTools();
  afterChangeKeep(false);
}

// Loads the map picture, then redraws the preview. If it is missing the preview just has no backdrop.
async function loadBackdrop() {
  try {
    const info = await (await fetch(assetUrl('maps/henesys.json'))).json();
    const img = loadCors(new Image());
    img.src = assetUrl('maps/henesys.webp');
    await img.decode();
    // Colours to continue the picture with: its top row (meadow) and bottom row (cobblestone).
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const avg = y => { const d = x.getImageData(0, y, img.width, 1).data; let r = 0, g = 0, b = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; } const n = d.length / 4; return `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`; };
    backdrop = { img, info: { ...info, skyColour: avg(0), groundColour: avg(img.height - 1) } };
    renderPreview();
  } catch { backdrop = null; }
}

// On a phone the catalogue sits above the Equipped panel instead of beside it, so the empty-state text points the right way.
narrowLayout.addEventListener?.('change', () => { if (catalog) renderColour(); });

// ---------- start ----------
async function init() {
  const res = await fetch('/catalog.json');
  catalog = await res.json();
  // Datamined clothing, weapons and rings are a file of their own, fetched only in a build that shows them (scripts/lib-catalog.mjs merges the same way)
  if (SHOW_DATAMINE_WEARABLES) {
    const extra = await fetch('/catalog-datamine.json').then(r => r.json()).catch(() => null);
    for (const [slot, items] of Object.entries(extra?.wearables ?? {})) { const g = (catalog.wearables[slot] ??= { label: extra.labels?.[slot] ?? slot, items: [] }); g.items = [...g.items, ...items].sort((a, b) => a.id - b.id); }
  }
  stageTools();
  renderBooks();
  loadBackdrop();
  // The page opens on the character you last had on the stage; the first time, on the newest saved look (blank when there is none).
  const work = readWorking(), had = work && unpack(work.look);
  if (had) { state = had.state; gender = had.gender; baseline = work.baseline?.look ? work.baseline : null; } else wearLook(readLooks().at(-1));
  afterChangeKeep();
  if (isNaked()) setImportOpen(true);
  // Redraw at the right pixel sizes when the window changes size or moves to another display.
  let timer;
  const redraw = () => { clearTimeout(timer); timer = setTimeout(() => { setStageHeight(); fitRail(); renderContent(true); renderColour(); renderPreview(); }, 150); };
  window.addEventListener('resize', redraw);
  // Zooming the page (or dragging it to a screen with another pixel density) changes the device pixel ratio, and not every browser sends a
  // resize for that. Check the ratio itself twice a second, so the thumbnails and the preview are redrawn and re-centred either way.
  let seenRatio = dpr();
  setInterval(() => { if (dpr() !== seenRatio) { seenRatio = dpr(); redraw(); } }, 500);
}
passGate().then(init).catch(err => { $('content').textContent = `Could not load the catalogue: ${err.message}`; }); // the pro site's pass-code screen first (a no-op unless VITE_GATE_URL is set)
