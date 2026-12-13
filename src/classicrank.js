// Import a character from ClassicRank: fetch it through our own function (api/classicrank.js, which holds the key) and turn it into a look.
// `lookFromRank` is pure (the catalogue and a blank state go in, a state and a list of what could not be matched come out), so scripts/import-check.mjs tests it.

// ClassicRank's Cash Shop slot names -> ours. The shield slot is the app's Shield tab; ClassicRank does not carry name tag or chat rings.
export const SLOT_OF = { hat: 'cap', face_acc: 'faceAcc', eye_acc: 'eyeAcc', earrings: 'earrings', top: 'coat', bottom: 'pants', overall: 'longcoat', shoes: 'shoes', gloves: 'glove', cape: 'cape', weapon: 'weapon', shield: 'shield' };
// ClassicRank sends the game's skin id, 2000 + N for the game's Character/0000200N.img. Our tones are numbered differently from the game's
// (scripts/lib-skins.mjs GAME_TONE, compared pixel for pixel): the game's 5 is our 9 (Ghostly), 6 our 10 (Fair, shown as Pink), 7 our 12 (Alabaster), 8 our 11 (Clay, shown as Warm), 9 our 5 (Green).
const SKIN_BASE = 2000, TONE_OF_GAME_SKIN = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 9, 6: 10, 7: 12, 8: 11, 9: 5 };

export const IMPORT_URL = import.meta.env?.VITE_IMPORT_URL || '/api/classicrank'; // the test site (GitHub Pages) sets the Vercel address

// The character's data, or throws an Error whose `code` is 'bad_name', 'not_found', 'busy', 'not_set_up' or 'offline'.
export async function fetchRank(name) {
  let res;
  try { res = await fetch(`${IMPORT_URL}?name=${encodeURIComponent(name)}`); } catch { throw Object.assign(new Error('offline'), { code: 'offline' }); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? 'offline'), { code: ['bad_name', 'not_found', 'busy', 'not_set_up'].includes(body.error) ? body.error : 'offline' });
  return body;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// The game's dye numbers as the app stores them: tone 0..359 (older readings have -180..-1, the same colour +360), chroma and brightness -99..99.
const dyeOf = p => p ? { h: ((Math.round(+p.tone || 0) % 360) + 360) % 360, c: clamp(Math.round(+p.chroma || 0), -99, 99), b: clamp(Math.round(+p.brightness || 0), -99, 99) } : { h: 0, c: 0, b: 0 };

// -> { state, gender, missing: [what the app does not have], ranges: how many dyes use a colour range, noLook: [skin, face or hair ClassicRank has no record of] }
//    catalog: the app's catalogue; blank: a fresh state; usable(item): whether an item may be worn in this build (released, or the datamine is on)
export function lookFromRank(data, catalog, blank, usable = () => true) {
  const state = blank, missing = [];
  let ranges = 0;
  const look = data.look ?? {};
  const noLook = ['skin', 'face', 'hair'].filter(k => look[k] == null); // ClassicRank has only what a scan or reading sent: a character may have items but no look
  state.text = { name: String(data.name ?? '').slice(0, 12) || state.text.name };
  state.sex = look.gender === 1 ? 'female' : 'male';
  const gender = look.gender === 1 ? 'female' : look.gender === 0 ? 'male' : 'all';
  if (look.skin != null) {
    const tone = TONE_OF_GAME_SKIN[look.skin - SKIN_BASE];
    if (tone != null && catalog.skins.some(s => s.tone === tone)) state.skin = tone; else missing.push(`Skin ${look.skin}`);
  }
  for (const kind of ['face', 'hair']) {
    const id = look[kind];
    if (id == null) continue;
    const i = catalog[kind].findIndex(s => s.variants.some(v => v.id === id));
    if (i < 0) { missing.push(`${kind === 'face' ? 'Face' : 'Hair'} ${id}`); continue; }
    state[kind] = { style: i, colour: catalog[kind][i].variants.find(v => v.id === id).colour };
  }
  for (const [theirs, item] of Object.entries(data.cash ?? {})) {
    const slot = SLOT_OF[theirs];
    if (!slot) { missing.push(`${item.name ?? item.id} (${theirs})`); continue; }
    const found = catalog.wearables[slot]?.items.find(i => i.classicId === item.id && usable(i));
    if (!found) { missing.push(item.name ?? `Item ${item.id}`); continue; }
    if (item.prism && item.prism.range > 0) ranges++;
    state.wear[slot] = { item: found.id, two: false, ...(found.dyeable === false ? { h: 0, c: 0, b: 0 } : dyeOf(item.prism)) };
  }
  // An overall replaces a top and bottom (and the reverse), as when wearing items by hand.
  if (state.wear.longcoat.item != null) { state.wear.coat.item = null; state.wear.pants.item = null; }
  return { state, gender, missing, ranges, noLook };
}
