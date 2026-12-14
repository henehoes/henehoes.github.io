// Reads the housing homes and furniture from the game's own files and writes public/housing/ (home pictures, furniture pictures
// and catalog.json, the only file the Housing book reads). Needs the game installed: see scripts/lib-wz.mjs.
//   WZ_DATA=".../maplestorycw/appdata/Data" node scripts/extract-housing.mjs
//   WZ_DATA=".../maplestorycw/appdata/Data" node scripts/extract-housing.mjs --states-only   only add the pieces' other states (below) to the
//                                                                                             existing public/housing/catalog.json; nothing else is redrawn
//
// Homes: the Yellow Mushroom House (map 010001008) and the Kerning City apartment (map 010003008), rebuilt from the map's own
// backgrounds, tiles and objects (no parallax, animation or NPCs), stored whole; the app crops it (`origin` and `crop` in HOMES below).
// Furniture: Item/Install 0300 (decor: has its own "placed" art), 0302 (chests) and 0303 (crafting stations), where the placed
// art is the NPC the item puts in the home. Chairs (0301, a sit effect), the 0399 reward items and the straw dummy (0304, its
// picture is in an encrypted pack) cannot be placed, so they are left out.
// States: some decor has named picture sets next to the default one (image/on: the Flower Bud Ceiling Light lit up). Each one's first
// frame is saved as <id>_<state>.png and listed in the piece's `states` (with its own size and anchor); the app switches between them.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { image, png, originOf, at, num, str, openWz } from './lib-wz.mjs';
import { PNG } from 'pngjs';

const OUT = 'public/housing', STATES_ONLY = process.argv.includes('--states-only');
if (!STATES_ONLY) rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/homes`, { recursive: true }); mkdirSync(`${OUT}/furniture`, { recursive: true }); mkdirSync('tmp/housing', { recursive: true });

// ---------- decoded sprites ----------
const cache = new Map(); let n = 0;
function sprite(key, node) {
  if (cache.has(key)) return cache.get(key);
  let r = null; const p = png(node);
  if (p) { const f = `tmp/housing/${n++}.png`; if (p.saveToFile(f)) { const d = PNG.sync.read(readFileSync(f)); r = { w: d.width, h: d.height, data: d.data, o: originOf(node), z: num(node, 'z', 0) }; } }
  cache.set(key, r); return r;
}
const toPng = (w, h, data) => PNG.sync.write(Object.assign(new PNG({ width: w, height: h }), { data: Buffer.from(data) }));
function draw(dst, s, x, y, flip) {
  for (let j = 0; j < s.h; j++) { const ty = y + j; if (ty < 0 || ty >= dst.h) continue;
    for (let i = 0; i < s.w; i++) { const tx = x + i; if (tx < 0 || tx >= dst.w) continue;
      const si = (j * s.w + (flip ? s.w - 1 - i : i)) * 4, a = s.data[si + 3]; if (!a) continue;
      const di = (ty * dst.w + tx) * 4, da = dst.data[di + 3];
      if (a === 255 || !da) { dst.data[di] = s.data[si]; dst.data[di + 1] = s.data[si + 1]; dst.data[di + 2] = s.data[si + 2]; dst.data[di + 3] = a; }
      else { const o = a / 255, k = 1 - o; for (let c = 0; c < 3; c++) dst.data[di + c] = Math.round(s.data[si + c] * o + dst.data[di + c] * k); dst.data[di + 3] = Math.min(255, da + a); } } }
}

// ---------- homes ----------
// The stored picture is the WHOLE map (no crop), so a crop change never needs a new picture. Two rectangles, both in that picture's pixels:
//   origin: where a saved piece's (0, 0) is. It is the top-left of the first crop that was ever published (Yellow 330,190; Kerning 300,230),
//           because every saved layout is measured from there. NEVER change it: that is what keeps people's furniture where they put it.
//   crop:   the part the app shows (x, y, width, height). Change this freely; it only moves the window, not the furniture. It can be edited
//           straight in public/housing/catalog.json (and here, to keep the two in step) with no re-extraction.
// Owner, 2026-12-13: both homes 1260x670. Yellow is centred; Kerning starts at y=329 (the home sits about 20% higher; its sky is drawn only
// from row 190 down, so do not start the crop above that).
// Each home is two pictures of the whole map: the scene (tiles, objects, the backgrounds flagged front) with transparent sky, and `back` (the sky and
// hills). The app draws `back` first, `backShift` map pixels lower than the map has it (owner, 2026-12-13: the Yellow Mushroom House's background was
// too high, "about 25% lower", only the upper part of the hill showing as in the game; 168 = 25% of the 670 crop height). backShift is a plain number
// in public/housing/catalog.json: change it there (and here) with no re-extraction.
const HOMES = [
  { key: 'yellow-mushroom-house', name: 'Yellow Mushroom House', mapId: '010001008', origin: [330, 190], crop: [74, 136, 1260, 670], backShift: 168 }, // map picture 1408x942
  { key: 'kerning-apartment', name: 'Kerning City Apartment', mapId: '010003008', origin: [300, 230], crop: [70, 295, 1260, 670] }, // map picture 1400x1061 (y 329 -> 295: 34 = 5% of 670, to show more of the upper part, 2026-12-13)
];
const maps = openWz('Map/Map/Map0/Map0_000.wz').getWzDirectory();
const homes = [];
for (const h of STATES_ONLY ? [] : HOMES) {
  const img = maps.getImageByName(`${h.mapId}.img`); img.parseImage();
  const info = img.getFromPath('info');
  const L = num(info, 'VRLeft'), T = num(info, 'VRTop'), R = num(info, 'VRRight'), B = num(info, 'VRBottom');
  const dst = { w: R - L, h: B - T, data: new Uint8Array((R - L) * (B - T) * 4) };
  const back = { w: dst.w, h: dst.h, data: new Uint8Array(dst.data.length) }; // the sky and hills on their own, so the app can lower them (backShift) without a new picture
  const put = (s, x, y, flip = false, to = dst) => { if (s) draw(to, s, Math.round(x - (flip ? s.w - s.o[0] : s.o[0]) - L), Math.round(y - s.o[1] - T), flip); };
  const front = [];
  for (const b of img.getFromPath('back')?.wzProperties() ?? []) { // backgrounds
    const bS = str(b, 'bS'); if (!bS) continue;
    const no = num(b, 'no'), ani = num(b, 'ani'), type = num(b, 'type'), bx = num(b, 'x'), by = num(b, 'y');
    const s = sprite(`back:${bS}:${ani}:${no}`, at(image('Map/Back', `${bS}.img`), `${ani ? 'ani' : 'back'}/${no}`)); if (!s) continue;
    const cx = num(b, 'cx') || s.w, cy = num(b, 'cy') || s.h;
    const xs = type === 1 || type === 3 ? Array.from({ length: Math.ceil(dst.w / cx) + 3 }, (_, k) => (Math.floor((L - bx) / cx) + k) * cx) : [0];
    const ys = type === 2 || type === 3 ? Array.from({ length: Math.ceil(dst.h / cy) + 3 }, (_, k) => (Math.floor((T - by) / cy) + k) * cy) : [0];
    const isFront = !!num(b, 'front'), job = () => { for (const dx of xs) for (const dy of ys) put(s, bx + dx, by + dy, false, isFront ? dst : back); }; // the ordinary backgrounds go to the back picture, the ones flagged front over the scene
    if (isFront) front.push(job); else job();
  }
  for (let l = 0; l < 8; l++) { // layers: tiles, then objects
    const lay = img.getFromPath(`${l}`); if (!lay) continue;
    const tS = str(lay.getChildByName('info'), 'tS');
    const tiles = [...(lay.getChildByName('tile')?.wzProperties() ?? [])].map(t => ({ t, s: tS && sprite(`tile:${tS}:${str(t, 'u')}:${num(t, 'no')}`, at(image('Map/Tile', `${tS}.img`), `${str(t, 'u')}/${num(t, 'no')}`)) })).filter(x => x.s).sort((a, b) => a.s.z - b.s.z || num(a.t, 'zM') - num(b.t, 'zM'));
    for (const { t, s } of tiles) put(s, num(t, 'x'), num(t, 'y'));
    for (const o of [...(lay.getChildByName('obj')?.wzProperties() ?? [])].sort((a, b) => num(a, 'z') - num(b, 'z'))) {
      const oS = str(o, 'oS'), p = `${str(o, 'l0')}/${str(o, 'l1')}/${str(o, 'l2')}`;
      const o0 = image('Map/Obj', `${oS}.img`), node = at(o0, `${p}/0`) ?? at(o0, p);
      put(sprite(`obj:${oS}:${p}`, node), num(o, 'x'), num(o, 'y'), !!num(o, 'f'));
    }
  }
  front.forEach(j => j());
  // The whole map picture is stored; the app crops it (see HOMES above). Convert it to lossless WebP afterwards (cwebp -lossless -z 6) and fix
  // the path in public/housing/catalog.json to .webp.
  writeFileSync(`${OUT}/homes/${h.key}.png`, toPng(dst.w, dst.h, dst.data));
  writeFileSync(`${OUT}/homes/${h.key}-back.png`, toPng(back.w, back.h, back.data));
  homes.push({ id: h.key, name: h.name, mapId: h.mapId, file: `housing/homes/${h.key}.png`, back: `housing/homes/${h.key}-back.png`, backShift: h.backShift ?? 0, width: dst.w, height: dst.h, origin: { x: h.origin[0], y: h.origin[1] }, crop: { x: h.crop[0], y: h.crop[1], w: h.crop[2], h: h.crop[3] } });
  console.log(h.name, `picture ${dst.w}x${dst.h}, crop ${h.crop.join(',')}`);
}

// ---------- furniture ----------
// A placed item is one or more layers: image/0, image/1, ... (the Cherry Bed is a headboard and a footboard). Each layer's first
// frame (its "0" canvas; the other numbers are animation frames) has an origin that points at one shared anchor, so the layers are
// stacked by z and merged into one picture whose origin is that anchor. Items with only image/0 come out unchanged.
function placedArt(it, id, state = '') { // state '' is the default picture set (the layers sit directly under image), otherwise image/<state>/
  const root = state ? it.getFromPath(`image/${state}`) : it.getFromPath('image'); if (!root) return null;
  const layers = root.wzProperties().filter(l => /^\d+$/.test(l.getName())).map(l => ({ l, z: num(l, 'z', 0), i: Number(l.getName()) })).sort((a, b) => a.z - b.z || a.i - b.i);
  const parts = layers.map(({ l, i }) => sprite(`placed:${id}:${state}:${i}`, l.getChildByName('0'))).filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 1) return parts[0];
  const x0 = Math.min(...parts.map(s => -s.o[0])), y0 = Math.min(...parts.map(s => -s.o[1])), x1 = Math.max(...parts.map(s => s.w - s.o[0])), y1 = Math.max(...parts.map(s => s.h - s.o[1]));
  const dst = { w: x1 - x0, h: y1 - y0, data: new Uint8Array((x1 - x0) * (y1 - y0) * 4) };
  for (const s of parts) draw(dst, s, -s.o[0] - x0, -s.o[1] - y0, false);
  return { w: dst.w, h: dst.h, data: dst.data, o: [-x0, -y0], z: 0 };
}

const names = new Map();
const ins = openWz('String/String_000.wz').getWzDirectory().getImageByName('Ins.img'); ins.parseImage();
for (const p of ins.wzProperties()) names.set(p.getName(), { name: str(p, 'name'), desc: str(p, 'desc') });
const GROUPS = [['0300', 'decor', 'Decor'], ['0302', 'chests', 'Chests'], ['0303', 'stations', 'Crafting stations']];
const furniture = STATES_ONLY ? JSON.parse(readFileSync(`${OUT}/catalog.json`, 'utf8')).furniture : [];
const save = (s, file) => { writeFileSync(`${OUT}/furniture/${file}`, toPng(s.w, s.h, s.data)); return `housing/furniture/${file}`; };
const STATE_LABELS = { on: 'On' };
const statesOf = (it, id) => (it.getFromPath('image')?.wzProperties() ?? []).filter(l => !/^\d+$/.test(l.getName()) && l.getName() !== 'z').flatMap(l => {
  const a = placedArt(it, id, l.getName()); if (!a) return [];
  return [{ id: l.getName(), label: STATE_LABELS[l.getName()] ?? l.getName(), art: { file: save(a, `${id}_${l.getName()}.png`), w: a.w, h: a.h, ox: a.o[0], oy: a.o[1] } }];
});
for (const [f, group] of GROUPS) {
  const book = image('Item/Install', `${f}.img`);
  for (const it of book.wzProperties()) {
    const id = Number(it.getName()), nm = names.get(String(id)); if (!nm?.name) continue;
    if (STATES_ONLY) { const piece = furniture.find(x => x.id === id); const states = piece && statesOf(it, id); if (states?.length) piece.states = states; continue; }
    const info = it.getFromPath('info'), icon = sprite(`icon:${id}`, at(it, 'info/icon'));
    let art = placedArt(it, id);
    if (!art && num(info, 'npcID')) { const npc = image('Npc', `${String(num(info, 'npcID')).padStart(7, '0')}.img`); const node = at(npc, 'stand/0') ?? at(npc, 'stand'); art = sprite(`npc:${id}`, node); } // a chest or station is shown as the NPC it adds
    if (!icon || !art) { console.log('skipped (no art)', id, nm.name); continue; }
    furniture.push({ id, name: nm.name, desc: nm.desc, group, icon: save(icon, `${id}_icon.png`), art: { file: save(art, `${id}.png`), w: art.w, h: art.h, ox: art.o[0], oy: art.o[1] }, ...(statesOf(it, id).length && { states: statesOf(it, id) }) });
  }
}
console.log('furniture', furniture.length, `(${furniture.filter(x => x.states).length} with states)`, GROUPS.map(([, g]) => `${g}:${furniture.filter(x => x.group === g).length}`).join(' '));
if (STATES_ONLY) { const c = JSON.parse(readFileSync(`${OUT}/catalog.json`, 'utf8')); c.furniture = furniture; writeFileSync(`${OUT}/catalog.json`, JSON.stringify(c)); }
else writeFileSync(`${OUT}/catalog.json`, JSON.stringify({ homes, groups: GROUPS.map(([, id, label]) => ({ id, label })), furniture }));
rmSync('tmp/housing', { recursive: true, force: true });
