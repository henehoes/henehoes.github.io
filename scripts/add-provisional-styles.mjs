// Stand-in art for styles that are announced but not in the Classic game files yet: found on the sprite API (maplestory.io), in the GMS 270 data.
// The seeds below are the styles of the Dec 9 Mystery Styles box (the owner, 2026-12-09: pull them from maplestory.io now, replace them with the datamined
// ones later). Run: node scripts/add-provisional-styles.mjs, then node scripts/download.mjs, then node scripts/build-catalog.mjs.
// It checks which colours exist, and writes data/provisional-styles.json, which download.mjs and build-catalog.mjs read after data/items.json.
// These ids are GMS's, NOT Classic's: the Classic id is not known until the datamine has them, so no `classicId` is stored (the app then shows no "Classic ..." tooltip).
// GMS and Classic number some styles differently (GMS 30880 Unbalanced is Classic's Wild Tangles; GMS 21033 Insolent Face is Classic's Existentially Tired Face; GMS 21030 Poker
// Face is Classic's Tender Love): a stand-in whose GMS id is already a style in the catalogue gets 9000000 + its GMS id as its catalogue id (an obvious not-a-game-id marker),
// and keeps the GMS id as `sprite` (where its pictures are fetched and stored).
// When a datamine has a style, delete it here (or the whole file) and let extract-styles.mjs / data/game-styles.json supply it with its real Classic id.
import { readFileSync, writeFileSync } from 'node:fs';
import { API, sleep } from './lib.mjs';

const REGION = 'GMS', VERSION = '270';
// [kind, gender, name, sprite id of colour 0 (black)]
const SEEDS = [
  ['hair', 'male', 'Melon Hair', 33810], ['hair', 'male', 'Unbalanced', 30880], ['hair', 'male', 'Shaggy Star Hair', 33600], ['hair', 'male', 'Overgrown Hair', 32410], ['hair', 'male', 'Windblown Wave Hair', 33340],
  ['hair', 'female', 'Nymph Hair', 34830], ['hair', 'female', 'Flower Bun', 37230], ['hair', 'female', 'Double Hoop Hair', 34850], ['hair', 'female', 'Lilin Hair', 33160], ['hair', 'female', 'Sylph Hair', 37300], ['hair', 'female', 'Moonlight Fairy Hair', 34860],
  ['face', 'male', 'Patissier Face', 23044], ['face', 'male', 'Refreshing Face', 20063], ['face', 'male', 'Gentle Face', 24064], ['face', 'male', 'Bulbous-Eyed Face', 20077], ['face', 'male', 'Neatly Kempt Face', 20087], ['face', 'male', 'Foxy Eyes Face', 20083],
  ['face', 'female', 'Patissiere Face', 24041], ['face', 'female', 'Elegant Lady Face', 21058], ['face', 'female', 'Insolent Face', 21033], ['face', 'female', 'Cutie Pie Face', 21063], ['face', 'female', 'Spica Face', 24003], ['face', 'female', 'Poker Face', 21030],
];
// (Shaggy Wax, the 24th, is already in the Classic data as a datamine style: data/released.json and data/items.json just release it.)

const idOf = (kind, base, c) => kind === 'hair' ? base + c : base + c * 100;
const keyOf = (kind, base) => kind === 'hair' ? Math.floor(base / 10) : base - Math.floor((base % 1000) / 100) * 100;
async function exists(id) {
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(`${API}/${REGION}/${VERSION}/item/${id}/icon`, { signal: AbortSignal.timeout(30000) });
      if (res.status === 404) return false;
      if (res.ok) return true;
    } catch {}
    await sleep(700 * (i + 1));
  }
  throw new Error(`could not check ${id}`);
}

const taken = { hair: new Set(), face: new Set() }, takenKeys = { hair: new Set(), face: new Set() };
for (const st of JSON.parse(readFileSync('data/items.json', 'utf8')).styles) { takenKeys[st.kind].add(st.key); for (const c of st.colours) taken[st.kind].add(c.id); }
const OFFSET = 9000000;
const styles = [];
for (const [kind, gender, style, base] of SEEDS) {
  const found = [];
  for (let c = 0; c < (kind === 'hair' ? 8 : 9); c++) { const id = idOf(kind, base, c); if (c === 0 || await exists(id)) found.push({ id, c }); }
  const clash = takenKeys[kind].has(keyOf(kind, base)) || found.some(f => taken[kind].has(f.id)); // same sprite id as a different style already in the catalogue
  const start = clash ? base + OFFSET : base;
  const colours = found.map(f => ({ id: f.id + (clash ? OFFSET : 0), ...(clash && { sprite: f.id }), name: style, colour: f.c }));
  styles.push({ style, matchedAs: style, kind, gender, region: REGION, version: VERSION, key: keyOf(kind, start), released: true, provisional: true, colours });
  console.log(`${kind} ${gender} ${style} (${base}${clash ? `, clashes with a Classic style: catalogue id ${start}` : ''}): ${colours.length} colours`);
}
writeFileSync('data/provisional-styles.json', JSON.stringify({
  _comment: "Styles announced for the Dec 9 Mystery Styles box that are not in the Classic game files yet, so their art is a stand-in from the sprite API's GMS 270 data (the owner, 2026-12-09: replace them with datamined ones later). Written by scripts/add-provisional-styles.mjs. Ids are GMS's, not Classic's: no classicId is stored. Delete a style from here once the datamine has it.",
  styles,
}, null, 1));
console.log(`wrote ${styles.length} styles`);
