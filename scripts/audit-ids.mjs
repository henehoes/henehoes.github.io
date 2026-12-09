// Audits every catalogue id against the game's own files (needs WZ_DATA, see lib-wz.mjs). Writes nothing.
//   WZ_DATA=".../maplestorycw/appdata/Data" node scripts/audit-ids.mjs
// For wearables (released and datamined), faces, hairs, pets and rings it checks that the id is one the game holds, that the in-game name
// (String/Eqp.img ClassicWorld, String/Pet.img) is ours, and lists every item whose primary `id` is not the game's.
import { readFileSync, readdirSync } from 'node:fs';
import { openWz, image, at, str, DATA } from './lib-wz.mjs';

const FOLDERS = ['Accessory', 'Cap', 'Cape', 'Coat', 'Face', 'Glove', 'Hair', 'Longcoat', 'Pants', 'Ring', 'Shoes', 'Weapon', 'PetEquip'];
const game = new Map(); // id -> folder
for (const folder of FOLDERS) {
  for (const wz of readdirSync(`${DATA}/Character/${folder}`).filter(n => /_\d{3}\.wz$/.test(n))) {
    for (const img of openWz(`Character/${folder}/${wz}`).getWzDirectory().wzImages()) { const id = parseInt(img.getName()); if (id) game.set(id, folder); }
  }
}
const eqp = image('String', 'Eqp.img');
const fix = n => n?.replace(/�/g, 'ü');
const nameOf = (folder, id) => fix(str(at(eqp, `ClassicWorld/${folder}/${id}`), 'name')) ?? null;
const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const read = f => JSON.parse(readFileSync(f, 'utf8'));
const cat = read('public/catalog.json'), dm = read('public/catalog-datamine.json');
const problems = {};
const note = (kind, msg) => (problems[kind] ??= []).push(msg);
const count = {};

const wearables = (c, tag) => Object.entries(c.wearables).flatMap(([slot, g]) => (Array.isArray(g) ? g : g.items).map(i => ({ ...i, slot, tag })));
for (const w of [...wearables(cat, 'released'), ...wearables(dm, 'datamine')]) {
  count.wearables = (count.wearables ?? 0) + 1;
  const gid = w.classicId ?? w.id;
  if (w.classicId == null) note('wearable has no classicId', `${w.slot} ${w.id} ${w.name} (${w.tag})`);
  if (!game.has(gid)) { note('wearable id not in the game files', `${w.slot} id ${w.id} classicId ${w.classicId} ${w.name} (${w.tag})`); continue; }
  if (w.id !== gid) note('wearable id differs from the game id', `${w.slot} ${w.name}: id ${w.id}, game ${gid} (${w.tag})`);
  const gname = nameOf(game.get(gid), gid);
  if (gname && norm(gname) !== norm(w.name)) note('wearable name differs from the game name', `${gid} ours "${w.name}", game "${gname}"`);
}
for (const kind of ['face', 'hair']) {
  const folder = kind === 'face' ? 'Face' : 'Hair';
  for (const s of cat[kind]) {
    count[kind] = (count[kind] ?? 0) + 1;
    for (const v of s.variants) {
      count[`${kind} variants`] = (count[`${kind} variants`] ?? 0) + 1;
      if (!game.has(v.id)) { note(`${kind} variant id not in the game files`, `${s.style} ${v.id}`); continue; }
      const gname = nameOf(folder, v.id);
      if (gname && norm(gname).replace(/^(black|blue|brown|green|red|violet|orange|white|yellow|pink|purple|dark|light|gray|grey) /, '') !== norm(s.style).replace(/^(black|blue|brown|green|red|violet|orange|white|yellow|pink|purple|dark|light|gray|grey) /, '')) note(`${kind} name differs`, `${v.id} ours "${s.style}", game "${gname}"`);
    }
    const first = s.variants[0]?.id;
    if (s.classicId != null && s.classicId !== first) note(`${kind} classicId is not its first variant`, `${s.style}: classicId ${s.classicId}, first variant ${first}`);
    if (s.classicId == null) note(`${kind} style has no classicId`, `${s.style} key ${s.key}`);
  }
}
const pets = image('String', 'Pet.img');
for (const p of cat.pets.pets ?? cat.pets) {
  count.pets = (count.pets ?? 0) + 1;
  const n = str(at(pets, String(p.id)), 'name');
  if (!n) note('pet id has no game name', `${p.id} ${p.name}`); else if (norm(n) !== norm(p.name)) note('pet name differs', `${p.id} ours "${p.name}", game "${n}"`);
}
console.log('checked', count, '\nthe game files hold', game.size, 'equipment ids');
for (const [k, v] of Object.entries(problems)) console.log(`\n${k}: ${v.length}\n  ${v.slice(0, 80).join('\n  ')}${v.length > 80 ? `\n  ... ${v.length - 80} more` : ''}`);
if (!Object.keys(problems).length) console.log('no mismatches');
