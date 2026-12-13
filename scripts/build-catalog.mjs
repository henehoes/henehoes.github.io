// Turns downloaded sprites into public/catalog.json, the only file the web app reads.
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';

// Attachment points in skin-PNG pixels, calibrated against API renders (see calibrate-anchors.mjs).
const ANCHORS = { brow: [17, 14], navel: [17, 45], hand: [29, 51] };
// The two-handed pose (stand2): the same points computed from its skin parts (anchor = part position + origin + map offset).
const ANCHORS2 = { brow: [17, 14], navel: [17, 45], hand: [22, 45] };
const ANCHOR_PRIORITY = ['brow', 'hand', 'navel'];

const SLOTS = [
  [100, 'cap', 'Hat'], [101, 'faceAcc', 'Face accessory'], [102, 'eyeAcc', 'Eye decoration'], [103, 'earrings', 'Earrings'],
  [104, 'coat', 'Top'], [105, 'longcoat', 'Overall'], [106, 'pants', 'Bottom'], [107, 'shoes', 'Shoes'],
  [108, 'glove', 'Gloves'], [109, 'shield', 'Shield'], [110, 'cape', 'Cape'], [137, 'weapon', 'Weapon'], [170, 'weapon', 'Weapon'],
];
const COLOUR_NAMES = {
  hair: ['Black', 'Red', 'Orange', 'Blonde', 'Green', 'Blue', 'Purple', 'Brown'],
  face: ['Black', 'Blue', 'Red', 'Green', 'Hazel', 'Sapphire', 'Violet', 'Amethyst', 'White'],
};
const slotOf = id => { const g = Math.floor(id / 10000); return SLOTS.find(([n]) => n === g) ?? (g >= 130 && g < 180 ? [g, 'weapon', 'Weapon'] : null); };

const read = p => JSON.parse(readFileSync(p, 'utf8'));
const zmap = read('data/zmap.json');
const rules = read('data/rules.json');
// henesys.gg is the single source for Classic names and ids (data/henesys-salon.json, data/henesys-cashshop.json, fetched by
// scripts/fetch-henesys.mjs). Sprite ids come from the sprite API; the Classic id is stored beside them as classicId.
const cashShop = read('data/henesys-cashshop.json').items;
const norm = n => n.toLowerCase().replace(/ (hair|face)$/, '').replace(/[^a-z0-9]/g, '');
const shopIds = new Map(); for (const i of cashShop) { const k = norm(i.name); if (!shopIds.has(k)) shopIds.set(k, []); shopIds.get(k).push(i.id); }
const warnings = { unknownAnchor: [], noParts: [], unknownSlot: [], unknownLayer: [] };
const zOf = layer => {
  const i = zmap.indexOf(rules.zFallback[layer] ?? layer);
  if (i === -1) warnings.unknownLayer.push(layer);
  return i === -1 ? 74.6 : i;
};

function partsOf(meta, dir, priority = ANCHOR_PRIORITY, pose2 = false) {
  const out = [], anchors = pose2 ? ANCHORS2 : ANCHORS;
  for (const p of meta.parts) {
    const map = priority.find(m => p.maps?.[m]);
    if (!map) { warnings.unknownAnchor.push(`${meta.name}:${p.key}:${Object.keys(p.maps ?? {})}`); continue; }
    const v = p.maps[map];
    out.push({
      file: `${dir}/${p.key}${pose2 && !p.shared ? '.2' : ''}.png`, layer: p.position,
      x: anchors[map][0] - p.origin.x - v.x, y: anchors[map][1] - p.origin.y - v.y,
      z: zOf(p.position), ...(rules.partHiddenBy[p.position] && { hiddenBy: rules.partHiddenBy[p.position] }),
      ...(p.tones && { tones: p.tones }), // the hair shade: only drawn on these skin tones
      ...(p.fx && { fx: true }), // an item effect (Tania Cloak's wings): marks it for the checks; it is dyed with the item
    });
  }
  return out;
}

// The two-handed pose of an item, if it was downloaded; otherwise the app falls back to the standing pose.
const parts2Of = (dir, name) => existsSync(`public/${dir}/meta2.json`) ? partsOf({ ...read(`public/${dir}/meta2.json`), name }, dir, ANCHOR_PRIORITY, true) : undefined;

const { wearables, styles: gameStyles } = read('data/items.json');
// Stand-in styles (data/provisional-styles.json, scripts/add-provisional-styles.mjs): announced, not in the game files yet, art from the sprite API's GMS data. A style the game files have since added is dropped from it by hand.
const provisional = existsSync('data/provisional-styles.json') ? read('data/provisional-styles.json').styles : [];
const styles = [...gameStyles, ...provisional];
const report = read('data/report.json');

// Items that could not be drawn. Shown in the app as flagged placeholders so they get fixed by hand.
const placeholders = { wearables: {}, hair: [], face: [] };
// Items the latest scrape found that were not there before (labelled DATAMINE · NEW in the datamine views) and the items the game newly marked dyeable that are in no box yet (the Upcoming tab): see data/mined-versions.json and data/newly-dyeable.json.
// minedIn(kind, id): the version (data/mined-versions.json, newest first) whose update added the item to the game files; only the newest version's items get the DATAMINE · NEW label.
const minedVersions = read('data/mined-versions.json').versions, newestMined = minedVersions[0]?.name;
const minedOf = new Map(minedVersions.flatMap(v => [...v.wearables.map(i => [`w${i}`, v.name]), ...v.pets.map(i => [`p${i}`, v.name]), ...v.styles.map(i => [`s${i}`, v.name])]));
const minedIn = (kind, id) => minedOf.get(`${kind}${id}`);
// dyeVersionOf: the version whose update newly marked an item dyeable (data/newly-dyeable.json); any other unreleased dyeable item is of the baseline version.
const newlyDyeable = read('data/newly-dyeable.json'), dyeVersionOf = new Map(Object.entries(newlyDyeable.versions).flatMap(([v, ids]) => ids.map(i => [i, v])));
const slotLabel = key => SLOTS.find(([, k]) => k === key)[2];
const addWearablePlaceholder = (slotKey, name, reason) => {
  const list = (placeholders.wearables[slotKey] ??= []);
  if (!list.some(p => p.name === name)) list.push({ name, reason });
};
for (const p of read('data/placeholders.json').wearables) addWearablePlaceholder(p.slot, p.name, p.reason);
// Skin parts are placed by where they sit in the API's skin render (scripts/place-skins.mjs).
const skins = read('data/skins.json').map(s => ({
  tone: s.tone,
  parts: s.parts.map(p => ({ file: `sprites/skin/${s.tone}/${p.key}.png`, layer: p.position, x: p.pos.x, y: p.pos.y, z: zOf(p.position), ...(rules.partHiddenBy[p.position] && { hiddenBy: rules.partHiddenBy[p.position] }) })),
}));
// Skin parts for the two-handed pose. The ear is not visible in the API's render, so it is left out.
const skins2 = existsSync('data/skins2.json') ? read('data/skins2.json') : [];
for (const s of skins) {
  const s2 = skins2.find(x => x.tone === s.tone);
  if (s2) s.parts2 = s2.parts.filter(p => p.key !== 'ear').map(p => ({ file: `sprites/skin2/${s.tone}/${p.key}.png`, layer: p.position, x: p.pos.x, y: p.pos.y, z: zOf(p.position), ...(rules.partHiddenBy[p.position] && { hiddenBy: rules.partHiddenBy[p.position] }) }));
}
const catalog = { skins, face: [], hair: [], wearables: {} };

// The Classic id of a wearable: the henesys.gg cash shop id for its name. Where the name appears more than once, the id nearest
// the sprite's own id in the same equipment group is used. Items henesys.gg does not list get none.
const classicIdOf = w => {
  const ids = shopIds.get(norm(w.name)); if (!ids) return null;
  const group = Math.floor(w.id / 10000);
  return ids.find(i => Math.floor(i / 10000) === group) ?? ids[0];
};
// The primary id is the game's own (owner's rule, 2026-12-09): the Classic id when there is one. The sprite folder keeps the id the pictures were saved under.
const gameIdOf = w => w.classicId ?? classicIdOf(w) ?? w.id;
for (const w of wearables) {
  const dir = `sprites/wearable/${w.id}`;
  const slot = slotOf(w.id);
  if (!slot) { warnings.unknownSlot.push(`${w.name}:${w.id}`); continue; }
  if (!existsSync(`public/${dir}/meta.json`)) { addWearablePlaceholder(slot[1], w.name, `Found (id ${w.id}) but the API returned no item data`); continue; }
  const meta = read(`public/${dir}/meta.json`);
  const parts = partsOf(meta, dir);
  if (!parts.length) { warnings.noParts.push(`${w.name} (${slot[2]})`); addWearablePlaceholder(slot[1], w.name, `Found (id ${w.id}) but it has no sprite in the standing pose`); continue; }
  (catalog.wearables[slot[1]] ??= { label: slot[2], items: [] }).items.push({ id: gameIdOf(w), name: w.name, ...(w.collab && { collab: w.collab }), ...(rules.holds?.includes(w.id) && { holds: true }), ...(w.assumed && { check: w.assumed }), vslots: meta.vslots ?? [], ...(existsSync(`public/${dir}/icon.png`) && { icon: `${dir}/icon.png` }), ...(rules.stand2Only?.includes(w.id) && { pose: 'stand2' }), ...((w.classicId ?? classicIdOf(w)) && { classicId: w.classicId ?? classicIdOf(w) }), parts, ...(parts2Of(dir, w.name) && { parts2: parts2Of(dir, w.name) }) });
}

// Name tag and chat bubble rings draw no avatar sprite: each is a finished sample picture shown under the feet or over the head (data/rings.json).
const RING_LABELS = { nameTag: 'Name Ring', chatBalloon: 'Chat Ring' };
for (const r of read('data/rings.json').rings) {
  // each ring is its own finished sample picture (scripts/extract-rings.mjs)
  if (!existsSync(`public/${r.file}`)) { addWearablePlaceholder(r.kind, r.name, `Classic id ${r.classicId}: its sample picture is missing (run scripts/extract-rings.mjs)`); continue; }
  if (r.tag && !existsSync(`public/${r.tag.dir}/w.png`)) { addWearablePlaceholder(r.kind, r.name, `Classic id ${r.classicId}: its tag pieces are missing (run scripts/extract-rings.mjs)`); continue; }
  // chat bubbles: the sample picture as it is; name tags: pieces (or a plain box) with the name drawn in, the sample is only the fallback
  const effect = { kind: r.kind, file: r.file, w: r.w, h: r.h, ...(r.text && { text: r.text }), ...(r.tag && { tag: r.tag }), ...(r.plain && { plain: r.plain }) };
  (catalog.wearables[r.kind] ??= { label: RING_LABELS[r.kind], items: [] }).items.push({ id: r.classicId, name: r.name, vslots: [], parts: [], effect, ...(r.released === false && { released: false }), ...(r.check && { check: r.check }) });
}

const spriteDirOf = (s, id) => s.region && s.region !== 'GMS' ? `sprites/${s.region.toLowerCase()}/${s.kind}/${id}` : `sprites/${s.kind}/${id}`;
for (const s of styles) {
  if (rules.exclude?.some(x => x.kind === s.kind && x.gender === s.gender && x.style === s.style)) continue;
  const variants = [];
  for (const c of s.colours) {
    const dir = spriteDirOf(s, c.sprite ?? c.id); // a stand-in whose catalogue id had to differ from its sprite id (scripts/add-provisional-styles.mjs) has its pictures under the sprite id
    // The API names colour variants inconsistently (sometimes all the same), so use the game's standard colour order.
    const label = COLOUR_NAMES[s.kind][c.colour] ?? `Colour ${c.colour + 1}`;
    if (!existsSync(`public/${dir}/meta.json`)) continue; // no sprite data anywhere (see data/download-failed.json): that colour is left out
    const parts = partsOf(read(`public/${dir}/meta.json`), dir);
    if (parts.length) variants.push({ id: c.id, colour: c.colour, label, parts, ...(parts2Of(dir, label) && { parts2: parts2Of(dir, label) }) });
  }
  if (variants.length) catalog[s.kind].push({ style: s.style, gender: s.gender, key: s.classicId ?? s.key, ...(s.classicId && { classicId: s.classicId }), released: s.released !== false, ...(minedIn('s', s.classicId) && { mined: minedIn('s', s.classicId) }), ...(minedIn('s', s.classicId) === newestMined && s.released === false && { tag: 'DATAMINE · NEW' }), ...(s.collab && { collab: 'Frieren' }), ...(s.note && { check: s.note }), variants });
}

for (const u of report.styleUnresolved) placeholders[u.kind].push({ name: u.style, gender: u.gender, reason: 'Name not found in the item database' });
for (const a of report.assumedMatches) warnings.assumed = [...(warnings.assumed ?? []), `${a.pasted} -> ${a.matchedAs}`];
for (const [slotKey, list] of Object.entries(placeholders.wearables)) {
  catalog.wearables[slotKey] ??= { label: slotLabel(slotKey), items: [] };
  catalog.wearables[slotKey].placeholders = list;
}
// Styles on henesys.gg that have no sprite we can draw (scripts/add-datamine.mjs): shown only under the Datamine switch.
for (const p of read('data/datamine-placeholders.json').items) placeholders[p.kind].push({ name: p.style, gender: p.gender, classicId: p.classicId, released: false, ...(minedIn('s', p.classicId) === newestMined && { tag: 'DATAMINE · NEW' }), reason: p.reason });
catalog.placeholders = { hair: placeholders.hair, face: placeholders.face };

// Every list is shown lowest id first. Hair and face follow the Classic ids on henesys.gg (matched by name); styles it does not
// list (such as female hair) use their own sprite id, on the same scale.
const byId = (a, b) => a - b;
const orderOf = (kind, s) => s.classicId ?? (kind === 'hair' ? s.key * 10 : s.key);
catalog.skins.sort((a, b) => byId(a.tone, b.tone));
for (const kind of ['face', 'hair']) catalog[kind].sort((a, b) => byId(orderOf(kind, a), orderOf(kind, b)) || byId(a.key, b.key));
// Datamined cash items (data/datamine/<section>.json, scripts/extract-datamine.mjs): in the game files, not released. They join their tab's
// list with `released: false`; the app lists them only in that tab's All · Datamine view. A weapon with only the two-handed stance
// (`stand2Only`) is drawn like the Toy Rifle: the whole body in the two-handed pose.
// Some belong to a group (data/datamine-sections.json: Founder's Packages, 10-Day Equip Covers): since 2026-12-07 these are released items (no `released: false`,
// so they are in catalog.json and every Released list) that carry a `tag` (FOUNDER'S, EXPIRING NX), which the app shows as a label on their cards.
const releasedDatamine = new Set(read('data/released-datamine.json').ids); // datamined items a cash shop update has since put in a box: ordinary released items
const sections = read('data/datamine-sections.json').sections, tagOf = new Map(sections.flatMap(s => s.items.map(i => [i.id, s.badge])));
for (const file of existsSync('data/datamine') ? readdirSync('data/datamine').filter(f => f.endsWith('.json')) : []) {
  const section = file.slice(0, -5);
  for (const d of read(`data/datamine/${file}`).items) {
    const dir = `sprites/datamine/${section}/${d.id}`, meta = read(`public/${dir}/meta.json`), parts = partsOf(meta, dir);
    if (!parts.length) { warnings.noParts.push(`${d.name} (datamine ${section})`); continue; }
    const p2 = parts2Of(dir, d.name);
    (catalog.wearables[section] ??= { label: slotLabel(section), items: [] }).items.push({ id: d.id, name: d.name, classicId: d.id, ...(!releasedDatamine.has(d.id) && !tagOf.has(d.id) && { released: false }), ...(tagOf.has(d.id) && { tag: tagOf.get(d.id) }), ...(minedIn('w', d.id) && { mined: minedIn('w', d.id) }), ...(minedIn('w', d.id) === newestMined && !releasedDatamine.has(d.id) && { tag: 'DATAMINE · NEW' }), vslots: meta.vslots ?? [], ...(existsSync(`public/${dir}/icon.png`) && { icon: `${dir}/icon.png` }), ...(d.weaponClass && { weaponClass: d.weaponClass }), ...(d.stand2Only && { pose: 'stand2' }), parts, ...(p2 && { parts2: p2 }) });
  }
}
// Dyeing: the game marks the items it lets you dye (data/game-dye.json, scripts/extract-dyeable.mjs). A catalogue item the game has and
// does not mark gets `dyeable: false` (no colour sliders in the app); an item the game files do not list is left alone.
const gameDye = read('data/game-dye.json'), knownIds = new Set(gameDye.known), dyeIds = new Set(gameDye.dyeable);
warnings.dyeUnknown = [];
for (const [slotKey, slot] of Object.entries(catalog.wearables)) for (const it of slot.items) {
  if (it.effect) continue; // rings have no colour settings at all
  if (it.released === false) continue; // datamined items can always be dyed: their flags may not be set before release
  if (tagOf.has(it.id)) continue; // Founder's and 10-day items are released (owner, 2026-12-07) but stay always dyeable, as they were in the datamine: their flags were never checked
  if (releasedDatamine.has(it.id)) continue; // released from the datamine list: the announcement says they are dyeable, though the client's flag is not set until its update
  const cid = it.classicId ?? it.id;
  if (!knownIds.has(cid)) warnings.dyeUnknown.push(`${it.name} (${slotKey} ${cid})`);
  else if (!dyeIds.has(cid)) it.dyeable = false;
}
// Possible upcoming items (data/upcoming.json, scripts/extract-upcoming.mjs): dyeable in the game files, not in the catalogue. They join
// their slot's list flagged `upcoming: true`; the app lists them only in the Upcoming tab. An item the file marks `released: true` (it has come out)
// joins its slot's list as an ordinary released item. UNCONFIRMED: dyeable is only a hint.
for (const u of read('data/upcoming.json').items) {
  const dir = `sprites/upcoming/${u.id}`, slot = slotOf(u.id);
  if (!slot) { warnings.unknownSlot.push(`${u.name}:${u.id}`); continue; }
  const meta = read(`public/${dir}/meta.json`), parts = partsOf(meta, dir);
  if (!parts.length) { warnings.noParts.push(`${u.name} (upcoming ${slot[2]})`); continue; }
  const p2 = parts2Of(dir, u.name);
  (catalog.wearables[slot[1]] ??= { label: slot[2], items: [] }).items.push({ id: u.id, name: u.name, classicId: u.id, ...(!u.released && { upcoming: true, released: false }), vslots: meta.vslots ?? [], ...(existsSync(`public/${dir}/icon.png`) && { icon: `${dir}/icon.png` }), ...(u.weaponClass && { weaponClass: u.weaponClass }), parts, ...(p2 && { parts2: p2 }) });
}
// The Upcoming tab (henehoes pro): every unreleased item the game marks dyeable, labelled with the version whose update newly marked it (data/newly-dyeable.json), else the baseline.
for (const slot of Object.values(catalog.wearables)) for (const it of slot.items) if (it.released === false && !it.effect && dyeIds.has(it.classicId ?? it.id)) it.dyeVersion = dyeVersionOf.get(it.classicId ?? it.id) ?? newlyDyeable.baseline;
catalog.versions = minedVersions.map(v => ({ name: v.name, released: v.released })); // the game versions the Datamine category lists, newest first
catalog.dyeVersions = [newlyDyeable.baseline, ...Object.keys(newlyDyeable.versions)]; // the Upcoming tab's version tabs, oldest first
// Which weapon types a cash weapon goes over, from the game's own descriptions (data/weapon-types.json, scripts/extract-weapon-types.mjs).
const weaponTypes = read('data/weapon-types.json').types;
// Only Classic World's weapon types are kept (main-game ones such as katana or knuckle are dropped); a weapon left with none is warned about.
const CLASSIC_TYPES = new Set(['weapon', 'one-handed sword', 'one-handed axe', 'one-handed blunt weapon', 'dagger', 'wand', 'staff', 'two-handed sword', 'two-handed axe', 'two-handed blunt weapon', 'spear', 'polearm', 'bow', 'crossbow', 'claw']);
for (const it of catalog.wearables.weapon?.items ?? []) {
  const t = weaponTypes[it.classicId ?? it.id]?.filter(x => CLASSIC_TYPES.has(x));
  if (t?.length) it.worksWith = t; else (warnings.noWeaponTypes ??= []).push(`${it.name} (${it.classicId ?? it.id})${t ? ': only main-game types' : ''}`);
}
// rules.baseBody: the starter undergarments are part of the body (drawn by gender unless a top, bottom or overall replaces them), so they
// leave the Top and Bottom lists and go to catalog.base[gender][slot].
catalog.base = {};
for (const [g, slots] of Object.entries(rules.baseBody ?? {})) for (const [slot, id] of Object.entries(slots)) {
  const list = catalog.wearables[slot].items, i = list.findIndex(x => x.id === id);
  if (i < 0) throw new Error(`baseBody: ${g} ${slot} ${id} is not in the catalogue`);
  (catalog.base[g] ??= {})[slot] = list.splice(i, 1)[0];
}
// rules.listFirst: ids shown at the top of their tab, in that order; everything else follows by sprite id.
const firstRank = id => { const i = (rules.listFirst ?? []).indexOf(id); return i === -1 ? Infinity : i; };
for (const slot of Object.values(catalog.wearables)) slot.items.sort((a, b) => firstRank(a.id) - firstRank(b.id) || byId(a.id, b.id));

// Past crates and boxes (data/boxes.json, hand-maintained): each listed name is matched to a catalogue item so the Past tab can draw its card.
const nameKey = n => n.toLowerCase().replace(/[^a-z0-9]/g, '');
warnings.boxUnresolved = [];
catalog.boxes = read('data/boxes.json').groups.map(g => ({ id: g.id, title: g.title, ...(g.tab && { tab: g.tab }), boxes: g.boxes.map(b => ({
  id: b.id, name: b.name, ...(b.pill && { pill: b.pill }), ...(b.dates && { dates: b.dates }), ...(b.range && { range: b.range }), ...(b.start && { start: b.start }), ...(b.end && { end: b.end }), ...(b.latest && { latest: true }), ...(b.note && { note: b.note }), ...(b.pending && { pending: true }),
  items: (b.items ?? []).flatMap(it => {
    const rate = it.rate != null ? { rate: it.rate } : {};
    if (it.kind === 'hair' || it.kind === 'face') {
      const st = catalog[it.kind].find(x => nameKey(x.style) === nameKey(it.match ?? it.name) && (x.gender === it.gender || x.gender === 'both'));
      if (!st) { warnings.boxUnresolved.push(`${b.name}: ${it.kind} ${it.name}`); return []; }
      return [{ kind: it.kind, key: st.key, gender: st.gender, sex: it.gender, ...rate }]; // sex: the list the box puts it in (male or female)
    }
    for (const [slot, data] of Object.entries(catalog.wearables)) { const w = data.items.find(i => nameKey(i.name) === nameKey(it.match ?? it.name)); if (w) return [{ kind: 'wearable', slot, id: w.id, ...rate }]; }
    warnings.boxUnresolved.push(`${b.name}: ${it.name}`); return [];
  }) })) }));

// Release date of each released wearable (`rel`, an ISO date): the start of the box that holds it (the earliest, if it is in several). An item in no box
// (the Frieren collab, the Founder's, Classic Beginnings and MapleStory Fest rings) takes its date from data/release-dates.json, which is filled in by hand;
// without one it has no `rel` and the Released view lists it last. The Released view sorts by it, latest first, then by id; All · Datamine stays in id order.
const boxStart = new Map(); // `${slot}|${id}` -> ISO start
for (const g of catalog.boxes) for (const b of g.boxes) if (b.start) for (const it of b.items) if (it.kind === 'wearable') {
  const k = `${it.slot}|${it.id}`;
  if (!boxStart.has(k) || Date.parse(b.start) < Date.parse(boxStart.get(k))) boxStart.set(k, b.start);
}
const handDates = read('data/release-dates.json').dates ?? {};
warnings.noReleaseDate = [];
for (const [slot, data] of Object.entries(catalog.wearables)) for (const it of data.items) {
  if (it.released === false) continue;
  const d = boxStart.get(`${slot}|${it.id}`) ?? handDates[it.id];
  if (d) it.rel = d; else warnings.noReleaseDate.push(`${slot} ${it.id} ${it.name}`);
}

// Faces and hairs available at any time (character creation, Signature Face / Signature Hair): data/always-available.json puts its label(s) on the style as `src`.
warnings.alwaysAvailableUnresolved = [];
for (const s of read('data/always-available.json').sources) for (const name of s.styles) {
  const st = catalog[s.kind].find(x => x.style === name && x.gender === s.gender && x.released !== false);
  if (!st) { warnings.alwaysAvailableUnresolved.push(`${s.label}: ${s.gender} ${name}`); continue; }
  (st.src ??= []).push(s.label);
}

// Hats the Fit filter files as Helmet by hand (they cover the face or most of the head although their slot codes do not hide the hair).
for (const it of catalog.wearables.cap?.items ?? []) if (rules.fitHelmet?.includes(it.id)) it.fit = 'helmet';
// Datamined clothing, weapons and rings (released: false) go in a file of their own, public/catalog-datamine.json: only a VITE_DATAMINE=1
// build (the GitHub Pages test site) shows them and loads it, so the Vercel site's visitors never download ~2,000 items they cannot see.
// Faces and hairs stay in catalog.json (their datamine views are on everywhere). Scripts read both through scripts/lib-catalog.mjs.
catalog.pets = read('data/game-pets.json'); for (const x of [...catalog.pets.pets, ...catalog.pets.equips]) if (minedIn('p', x.id)) { x.mined = minedIn('p', x.id); if (x.released === false && x.mined === newestMined) x.tag = 'DATAMINE · NEW'; } // pets and pet equipment (scripts/extract-pets.mjs); the unreleased ones are flagged and shown only under All · Datamine
const datamine = { labels: {}, wearables: {} }; // labels: a slot with no released item (Shield) has no label in catalog.json, so the datamine file carries it
for (const [slot, g] of Object.entries(catalog.wearables)) {
  const out = g.items.filter(i => i.released === false);
  if (!out.length) continue;
  datamine.wearables[slot] = out; datamine.labels[slot] = g.label; g.items = g.items.filter(i => i.released !== false);
  if (!g.items.length) delete catalog.wearables[slot]; // nothing released in it (Shield): no tab in a standard build
}
writeFileSync('public/catalog.json', JSON.stringify(catalog));
writeFileSync('public/catalog-datamine.json', JSON.stringify(datamine));
console.log('placeholders:', JSON.stringify(Object.fromEntries(Object.entries(placeholders.wearables).map(([k, v]) => [k, v.map(p => p.name)]))), 'hair', placeholders.hair.map(p => p.name), 'face', placeholders.face.map(p => p.name));
console.log(`skins ${catalog.skins.length}, faces ${catalog.face.length}, hairs ${catalog.hair.length}, wearable slots`, Object.fromEntries(Object.entries(catalog.wearables).map(([k, v]) => [k, v.items.length])));
console.log(JSON.stringify(warnings, null, 1));
