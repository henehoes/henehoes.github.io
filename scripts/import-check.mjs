// Checks the ClassicRank import mapping on a real response (the owner's own character, name replaced). Run: node scripts/import-check.mjs
import { readFileSync } from 'node:fs';
import { lookFromRank } from '../src/classicrank.js';
import { readCatalog } from './lib-catalog.mjs';

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${ok ? '' : detail}`); };

const standard = JSON.parse(readFileSync('public/catalog.json', 'utf8')); // what the Vercel site has
const full = readCatalog(); // what the test site has (datamine merged)
const WEAR = ['cap', 'faceAcc', 'eyeAcc', 'earrings', 'longcoat', 'coat', 'pants', 'glove', 'shoes', 'cape', 'weapon', 'shield', 'nameTag', 'chatBalloon'];
const blank = () => ({ text: { name: 'henehoe' }, sex: 'male', skin: 0, face: { style: null, colour: 0 }, hair: { style: null, colour: 0 }, pet: { id: null, equip: null }, wear: Object.fromEntries(WEAR.map(k => [k, { item: null, h: 0, c: 0, b: 0, two: false }])) });
const usable = cat => i => i.released !== false || cat === full;
const run = (data, cat = standard) => lookFromRank(data, cat, blank(), usable(cat));
const nameOf = (cat, slot, r) => cat.wearables[slot].items.find(i => i.id === r.state.wear[slot].item)?.name ?? null;

// A real answer from /api/v1/characters/{name}?fields=all, cut to what api/classicrank.js passes on
const sample = {
  name: 'Sample', world: 'windia', look: { skin: 2003, face: 21032, hair: 31866, gender: 1 },
  cash: {
    cape: { id: 1107010, name: 'Silent Sea of Clouds', prism: null }, earrings: { id: 1037007, name: 'Beaded Cross Earrings', prism: null },
    face_acc: { id: 1017022, name: 'Dollish Pink', prism: null }, gloves: { id: 1087028, name: 'Elizabeth Gloves', prism: null },
    hat: { id: 1007136, name: 'Bunny Earmuffs', prism: null }, overall: { id: 1057057, name: 'Bunny Costume', prism: null }, shoes: { id: 1077020, name: 'Bunny Slippers', prism: null },
  },
};
const a = run(sample);
check('look: skin 2003 is tone 3, gender 1 is female', a.state.skin === 3 && a.state.sex === 'female' && a.gender === 'female');
check('look: face 21032 is Bright Eyes in Black, hair 31866 is Side Ponytail in Purple', standard.face[a.state.face.style].style === 'Bright Eyes' && a.state.face.colour === standard.face[a.state.face.style].variants.find(v => v.id === 21032).colour && standard.hair[a.state.hair.style].style === 'Side Ponytail' && standard.hair[a.state.hair.style].variants.find(v => v.id === 31866).colour === a.state.hair.colour);
check('items: the six released pieces are worn, matched by Classic id (Dollish Pink has a different catalogue id)', ['faceAcc:Dollish Pink', 'earrings:Beaded Cross Earrings', 'glove:Elizabeth Gloves', 'cap:Bunny Earmuffs', 'longcoat:Bunny Costume', 'shoes:Bunny Slippers'].every(x => nameOf(standard, x.split(':')[0], a) === x.split(':')[1]), JSON.stringify(a.state.wear));
check('items: the Founder\'s cape (Silent Sea of Clouds) is a released item now, so it is worn from the standard catalogue too, nothing missing', nameOf(standard, 'cape', a) === 'Silent Sea of Clouds' && a.missing.length === 0, a.missing.join());
const b = run(sample, full);
check('items: with the datamine merged in the result is the same', nameOf(full, 'cape', b) === 'Silent Sea of Clouds' && b.missing.length === 0 && JSON.stringify(b.state) === JSON.stringify(a.state), b.missing.join());
check('the name tag text is the character name; nothing else is worn (rings, weapon, top, bottom)', a.state.text.name === 'Sample' && ['nameTag', 'chatBalloon', 'weapon', 'coat', 'pants'].every(k => a.state.wear[k].item === null) && a.state.pet.id === null);

// skins: the game's skin ids 2000-2009 are numbered differently from our tones
const skinOf = id => run({ name: 'Sample', look: { skin: id }, cash: {} });
check('skin: 2000-2004 are our tones 0-4, 2005 Ghostly is our 9, 2006 Fair is our 10 (Pink), 2007 Alabaster is our 12, 2008 Clay is our 11 (Warm), 2009 Green is our 5',
  [2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009].map(id => skinOf(id).state.skin).join() === '0,1,2,3,4,9,10,12,11,5');
check('skin: every game skin is in the catalogue (none listed as missing), and an id past 2009 is listed', [2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009].every(id => skinOf(id).missing.length === 0) && skinOf(2010).missing.join() === 'Skin 2010' && skinOf(2010).state.skin === 0);

// a character ClassicRank has items for but no look (the real answer for SinisterHoon: skin, face, hair and gender all null)
const nl = run({ name: 'Sample', look: { skin: null, face: null, hair: null, gender: null }, cash: { hat: { id: 1007136, name: 'Bunny Earmuffs', prism: null } } });
check('no look on record: the items still import, and skin, face and hair are reported as not on record', nameOf(standard, 'cap', nl) === 'Bunny Earmuffs' && nl.noLook.join() === 'skin,face,hair' && nl.missing.length === 0 && nl.state.face.style === null && nl.state.hair.style === null && nl.state.skin === 0 && nl.state.sex === 'male', JSON.stringify([nl.noLook, nl.missing]));
check('no look on record: only what is null is reported (hair alone), and a full look reports nothing', run({ name: 'Sample', look: { skin: 2000, face: 20000, hair: null, gender: 0 }, cash: {} }).noLook.join() === 'hair' && run(sample).noLook.length === 0);

// dyes
const hat = (prism, cat = standard) => run({ name: 'Sample', look: {}, cash: { hat: { id: 1007136, name: 'Bunny Earmuffs', prism } } }, cat);
let r = hat({ range: 0, tone: 40, chroma: -10, brightness: 25 });
check('dye: tone, chroma and brightness are copied', [r.state.wear.cap.h, r.state.wear.cap.c, r.state.wear.cap.b].join() === '40,-10,25');
r = hat({ range: 0, tone: -100, chroma: 150, brightness: -150 });
check('dye: a tone of -100 is 260, chroma and brightness stop at 99', [r.state.wear.cap.h, r.state.wear.cap.c, r.state.wear.cap.b].join() === '260,99,-99');
check('dye: no prism means the item\'s own colours', (r = hat(null)).state.wear.cap.h === 0 && r.state.wear.cap.c === 0 && r.state.wear.cap.b === 0);
check('dye: a colour range above 0 is counted (the app has no ranges); range 0 is not', hat({ range: 3, tone: 10, chroma: 0, brightness: 0 }).ranges === 1 && hat({ range: 0, tone: 10, chroma: 0, brightness: 0 }).ranges === 0);
const undyeable = standard.wearables.cap.items.find(i => i.dyeable === false);
if (undyeable) {
  r = run({ name: 'Sample', look: {}, cash: { hat: { id: undyeable.classicId, prism: { range: 0, tone: 40, chroma: 5, brightness: 5 } } } });
  check('dye: an item the game does not let you dye keeps zero dye', r.state.wear.cap.item === undyeable.id && r.state.wear.cap.h === 0 && r.state.wear.cap.c === 0);
}

// what cannot be matched
r = run({ name: 'Sample', look: { skin: 2999, face: 1, hair: 2, gender: 0 }, cash: { shield: { id: 1092002, name: 'Pan Lid' }, hat: { id: 1, name: 'Nothing' } } });
check('missing: an unknown skin, face, hair, shield and item are each listed, and the import does not stop', r.missing.join('|') === 'Skin 2999|Face 1|Hair 2|Pan Lid|Nothing', r.missing.join('|'));
check('look: a character with no look data leaves a blank body (male, no face, no hair)', (r = run({ name: 'Sample', look: null, cash: {} })).state.face.style === null && r.state.hair.style === null && r.state.sex === 'male' && r.gender === 'all');
const top = standard.wearables.coat.items[0], bottom = standard.wearables.pants.items[0], overall = standard.wearables.longcoat.items[0];
r = run({ name: 'Sample', look: {}, cash: { top: { id: top.classicId }, bottom: { id: bottom.classicId }, overall: { id: overall.classicId } } });
check('items: an overall replaces a top and bottom sent with it', r.state.wear.longcoat.item === overall.id && r.state.wear.coat.item === null && r.state.wear.pants.item === null);
r = run({ name: 'Sample', look: {}, cash: { top: { id: top.classicId }, bottom: { id: bottom.classicId } } });
check('items: a top and bottom are worn on their own', r.state.wear.coat.item === top.id && r.state.wear.pants.item === bottom.id);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
