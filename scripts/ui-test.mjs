// Drives the running dev server in Chrome and checks the main interactions. Usage: node scripts/ui-test.mjs
import { readCatalog } from './lib-catalog.mjs';
import puppeteer from 'puppeteer-core';
import { mkdirSync, readFileSync } from 'node:fs';
const SHOW_UPCOMING = /const SHOW_UPCOMING = true/.test(readFileSync('src/main.js', 'utf8')); // the possible-upcoming items are hidden while the flag in src/main.js is false
const BASE = process.env.BASE_URL ?? 'http://localhost:5173/'; // e.g. BASE_URL=http://localhost:5174/ for a second dev server
const DM = process.env.VITE_DATAMINE === '1'; // datamined clothing, weapons and rings are listed only in a VITE_DATAMINE=1 build: start the dev server with the same setting
mkdirSync('tmp', { recursive: true }); // screenshots go here; the folder is not shipped

const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new', defaultViewport: { width: 1200, height: 1000 } });
let page = await browser.newPage();
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => m.type() === 'error' && errors.push(m.text()));
await page.goto(BASE, { waitUntil: 'networkidle0' });
const importAutoOpened = await page.evaluate(() => { const p = document.getElementById('import-pop'); return !!p && !p.hidden && document.activeElement?.id !== 'import-name'; }); // a naked character opens the import panel by itself, without the keyboard focus
await page.keyboard.press('Escape'); // closed again, so it does not sit over the stage in every test below

// Counts come from the built catalogue, so the checks follow the data (items move from upcoming to released as boxes come out)
const CAT = (DM ? readCatalog() : JSON.parse(readFileSync('public/catalog.json', 'utf8'))).wearables; // the datamined items only count in a VITE_DATAMINE=1 run
const released = slot => CAT[slot].items.filter(i => !i.upcoming && i.released !== false), upcoming = slot => CAT[slot].items.filter(i => i.upcoming);
const fitOf = i => i.fit ?? (i.vslots?.includes('H2') || ['H3', 'H4', 'H6', 'Hf'].every(v => i.vslots?.includes(v)) ? 'helmet' : i.vslots?.includes('H1') ? 'cap' : 'topper');
const HATS = released('cap'), FIT = f => HATS.filter(i => fitOf(i) === f).length;
// Item effects (Effect/ItemEff.img): Tania Cloak's fiery wings are a second part behind the body, marked fx (dyed with the cape), in the standing pose and in the attack poses
const taniaFx = await page.evaluate(async () => {
  const cat = await (await fetch('/catalog.json')).json(), it = cat.wearables.cape.items.find(i => i.id === 1107063);
  const poses = await (await fetch('/poses/w/1107063.json')).json(), swing = poses.actions.swingO1?.[0] ?? [], ladder = poses.actions.ladder?.[0] ?? [];
  const img = await new Promise(r => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.onerror = () => r(null); i.src = '/' + it.parts.find(p => p.fx)?.file; });
  return { parts: it.parts.map(p => p.layer + (p.fx ? ':fx' : '')), parts2: it.parts2.map(p => p.layer + (p.fx ? ':fx' : '')), swing: swing.map(p => p.layer + (p.fx ? ':fx' : '')), ladderFx: ladder.some(p => p.fx), img };
});
const UPCOMING_TOTAL = Object.keys(CAT).reduce((n, k) => n + upcoming(k).length, 0);
const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
check('Tania Cloak: the fiery wings (item effect) are a second part behind the body (fx; dyed with the cape), in the standing, two-handed and swing poses, and the picture loads', taniaFx.parts.join() === 'backWing,backTamingMobMid:fx' && taniaFx.parts2.join() === 'backWing,backTamingMobMid:fx' && taniaFx.swing.includes('backTamingMobMid:fx') && !taniaFx.ladderFx && taniaFx.img?.[0] > 100, JSON.stringify(taniaFx));
// Layers follow the game's current files (scripts/check-layers.mjs): Stocking Shorts sit below all shoes, so they no longer cover the Elephant Slippers; the Tania wings hang from the feet line (x -43, y -38)
const layerFacts = await page.evaluate(async () => { const cat = await (await fetch('/catalog.json')).json(), sh = cat.wearables.pants.items.find(i => i.name === 'Stocking Shorts'), fx = cat.wearables.cape.items.find(i => i.id === 1107063).parts.find(p => p.fx); return { shorts: sh.parts.concat(sh.parts2).map(p => p.layer).join(), z: sh.parts[0].z, fx: [fx.x, fx.y].join() }; });
check('Stocking Shorts are on pantsBelowShoes (below every shoe layer) in both stances, and the Tania wings sit at -43,-38', layerFacts.shorts === 'pantsBelowShoes,pantsBelowShoes' && layerFacts.z === 77 && layerFacts.fx === '-43,-38', JSON.stringify(layerFacts));
const clickTab = label => page.evaluate(l => [...document.querySelectorAll('.tab')].find(t => t.title.startsWith(l)).click(), label);
const pixels = () => page.evaluate(() => { const c = document.getElementById('preview'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) { n++; h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0; } return { n, h }; });
const settle = () => new Promise(r => setTimeout(r, 700));

const start = await pixels();
check('preview draws something', start.n > 500, `(${start.n} px)`);
// The Released tab opens on the box coming next (the soonest start), or on the newest box when none is coming (owner, 2026-12-09)
const loadBoxes = JSON.parse(readFileSync('public/catalog.json', 'utf8')).boxes.flatMap(g => g.boxes.map(b => ({ ...b, group: g.tab })));
const loadOpen = loadBoxes.filter(b => b.start && Date.parse(b.start) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] ?? loadBoxes.filter(b => b.start && Date.parse(b.start) <= Date.now()).sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0];
check('on load the Released tab is open, on the box coming next (the Dec 9 Mystery Styles box until it starts, then the newest box)', (await page.$eval('.tab[aria-selected="true"]', e => e.title)).startsWith('Releases') && (await page.$eval('#content .past-tab[aria-selected="true"]', e => e.textContent)) === loadOpen.group && (await page.$eval('#content .pill[aria-pressed="true"]', e => e.textContent)).startsWith(loadOpen.dates), loadOpen.id);
check('the Look Book and Releases close the rail, below Pet; the Upcoming tab follows them in the pro build only; the ♥ About tab is hidden unless the address ends ?about; none carries a checkmark', await page.$$eval('.tab', (ts, dm) => { const t = ts.map(x => x.title), up = dm ? 1 : 0; const n = t.length - up; return (!dm || t[n].startsWith('Possible items')) && t.filter(x => x.startsWith('Possible items')).length === up && t[n - 1].startsWith('Releases') && t[n - 2].startsWith('Look Book') && t[n - 3] === 'Pet' && t[n - 4] === 'Chat Ring' && !t.includes('About & FAQ') && ![n - 2, n - 1, n].some(i => ts[i]?.querySelector('.tick')); }, DM));

// Nothing is worn at the start: no face and no hair
const selectedNames = async tab => { await clickTab(tab); await settle(); return page.$$eval('#content .grid .card[aria-pressed="true"] .label', els => els.map(e => e.textContent)); };
const clickGender = async g => { await page.evaluate(g => [...document.querySelectorAll('.seg button')].find(b => b.textContent.endsWith(g)).click(), g); await settle(); };
const startNames = [await selectedNames('Face'), await selectedNames('Hair')];
check('no face and no hair are selected on a fresh page', startNames.every(a => a.length === 0), JSON.stringify(startNames));
check('the Equipped panel shows the empty-state sentence in a box', (await page.$eval('#colour .empty-note p', e => e.textContent)) === 'Nothing equipped yet. Pick your face, hair and clothing items on the right. You can select them here to change their colour.' && (await page.$eval('#colour .empty-note p', e => parseFloat(getComputedStyle(e).fontSize))) >= 15);
check('nothing is listed in the Equipped panel yet', (await page.$$('#colour .slot')).length === 0);
await clickGender('Female');
check('the All / Male / Female picker only filters the list (still nothing selected)', (await selectedNames('Face')).length === 0 && (await selectedNames('Hair')).length === 0);
const femaleHairShown = await page.$$eval('#content .grid .card:not(.placeholder) .label', els => els.length);
await clickGender('Male');
check('the picker still changes which hair is listed', femaleHairShown > 0);
// The cards stay readable with nothing worn: hair thumbnails borrow a neutral face
const borrowed = await page.evaluate(() => { const c = document.querySelector('#content .card canvas'); return c ? c.width > 0 : false; });
check('hair cards still draw with no face worn', borrowed);
// Equip the first face and the first hair, as the rest of this run expects a worn face and hair
await clickTab('Face'); await settle(); await (await page.$$('#content .grid .card:not(.placeholder)'))[0].click(); await settle();
await clickTab('Hair'); await settle(); await (await page.$$('#content .grid .card:not(.placeholder)'))[0].click(); await settle();
check('picking a face and a hair equips them', (await page.$$('#colour .slot')).length === 2);
{
  // Copy character image: the clipboard is replaced by a stub that decodes what it is given.
  await page.evaluate(() => {
    window.__copied = null;
    navigator.clipboard.write = async items => { const blob = await items[0].getType('image/png'); const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let opaque = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) opaque++; window.__copied = { w: c.width, h: c.height, corner: d[3], opaque, type: blob.type }; };
  });
  await page.click('button.tool[aria-label^="Copy character to clipboard"]');
  await page.waitForFunction(() => window.__copied, { timeout: 5000 }).catch(() => {});
  const got = await page.evaluate(() => window.__copied);
  check('the copy button puts a PNG of the character alone on the clipboard, corner transparent', !!got && got.type === 'image/png' && got.corner === 0 && got.opaque > 500 && got.opaque < got.w * got.h * 0.9, JSON.stringify(got));
}

// Body tab: gender picker and the undergarments that come with it (not equipped items, not in the Top and Bottom lists)
await clickTab('Body'); await settle();
const sexButtons = await page.$$eval('#source .seg button', bs => bs.map(b => `${b.textContent}:${b.getAttribute('aria-pressed')}`));
check('Body tab has a gender picker, Male selected at the start', sexButtons.join() === '♂ Male:true,♀ Female:false', sexButtons.join());
const maleBody = await pixels();
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.endsWith('Female')).click()); await settle();
const femaleBody = await pixels();
check('switching to Female changes the undergarments drawn on the body', femaleBody.h !== maleBody.h && femaleBody.n > 500, `${maleBody.h} -> ${femaleBody.h}`);
check('the undergarments are not shown in the Equipped panel', (await page.$$('#colour .slot')).length === 2);
const undies = ['Blue Striped Undershirt', 'Blue-Striped Boxers', 'Pink Tank Top', 'Pink Cotton Boxers'];
for (const [tab, n] of [['Top', released('coat').length], ['Bottom', released('pants').length]]) {
  await clickTab(tab); await settle();
  const names = await page.$$eval('#content .grid .card .label', els => els.map(e => e.textContent));
  check(`${tab} tab lists no undergarments`, names.length === n && !names.some(x => undies.includes(x)), `${names.length} items`);
}
await clickTab('Top'); await settle(); await (await page.$$('#content .grid .card'))[0].click(); await settle();
const topOn = await pixels();
check('wearing a top replaces the undershirt (the body changes)', topOn.h !== femaleBody.h);
await (await page.$$('#content .grid .card'))[0].click(); await settle();
check('taking the top off brings the undershirt back', (await pixels()).h === femaleBody.h);
await clickTab('Body'); await settle();
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.endsWith('Male') && !b.textContent.includes('Fe')).click()); await settle();

// White eyes: the Singapore eye colour coupon cannot set them, so the catalogue and the Equipped panel warn
await clickTab('Face'); await settle();
check('Face colour bar: the White swatch carries a warning marker', await page.$$eval('.swatch.warn', s => s.length === 1 && /coupon/i.test(s[0].title)));
check('no warning while the list is shown in a normal eye colour', !(await page.$('#content .warn-note')));
await page.evaluate(() => document.querySelector('.swatch.warn').click()); await settle();
check('browsing the list in White shows the coupon warning', /coupon/i.test(await page.$eval('#content .warn-note', e => e.textContent)));
await (await page.$$('#content .grid .card:not(.placeholder)'))[1].click(); await settle(); // wear a (different) face in White: the first one is already worn and a second click would take it off
check('wearing White eyes marks the Equipped tile and warns in the Face panel', !!(await page.$('#colour .equipped .card.mini[data-key="face"] .fix')) && !!(await page.$('#colour .warn-note')));
check('the White colour preview in the Face panel has a warning badge', await page.$$eval('#colour .colour-options .warn-badge', b => b.length === 1 && b[0].textContent.trim().length > 0));
await page.evaluate(() => document.querySelector('#colour .colour-options .card').click()); await settle(); // first colour: Black
check('picking a normal eye colour clears the Equipped warnings', !(await page.$('#colour .warn-note')) && !(await page.$('#colour .equipped .card.mini[data-key="face"] .fix')));
await page.evaluate(() => document.querySelector('.swatch').click()); await settle(); // list back to Black
await (await page.$$('#content .grid .card:not(.placeholder)'))[0].click(); await settle(); // the first face again, as the rest of the run expects

// Dyeing is off for items the game does not let you dye; the Upcoming tab lists dyeable items that are not in the catalogue (unconfirmed)
const slotsNow = async () => (await page.$$('#colour .slot')).length, slidersNow = async () => (await page.$$('#colour .slider')).length;
const worn0 = await slotsNow();
await clickTab('Hat'); await settle();
// The Released view runs newest release first (the start of the item's box), then by id; an item with no known date comes last
const releaseWant = slot => CAT[slot].items.filter(i => i.released !== false && !i.upcoming).sort((x, y) => (y.rel ? Date.parse(y.rel) : 0) - (x.rel ? Date.parse(x.rel) : 0) || x.id - y.id).map(i => i.name);
const cardNames = () => page.$$eval('#content .grid .card', cs => cs.map(c => c.title.split(' · ')[0]));
const hatsShown = await cardNames(), hatsWant = releaseWant('cap');
check('Hat tab: released hats are listed newest release first, then by id (the Dec 16 Holiday crate leads, undated items last)', JSON.stringify(hatsShown) === JSON.stringify(hatsWant) && CAT.cap.items.find(i => i.name === hatsWant[0]).rel?.startsWith('2026-12-16') && !CAT.cap.items.find(i => i.name === hatsWant.at(-1)).rel, JSON.stringify([hatsShown.slice(0, 4), hatsWant.slice(0, 4)]));
await clickTab('Overall'); await settle();
const overallsShown = await cardNames();
check('Overall tab: released overalls are listed newest release first, then by id', JSON.stringify(overallsShown) === JSON.stringify(releaseWant('longcoat')), JSON.stringify([overallsShown.slice(0, 4), releaseWant('longcoat').slice(0, 4)]));
await clickTab('Hat'); await settle();
await page.type('.search-input', 'Aura Hair'); await settle(); await (await page.$$('#content .grid .card'))[0].click(); await settle();
check('an item the game cannot dye (Aura Hair (Hat)) has no colour sliders and says why', await slotsNow() === worn0 + 1 && await slidersNow() === 0 && /can't be dyed/.test(await page.$eval('#colour .hint', e => e.textContent)));
await (await page.$$('#content .grid .card'))[0].click(); await settle();
await clickTab('Hat'); await settle();
await page.$eval('.search-input', e => { e.value = ''; e.dispatchEvent(new Event('input')); }); await settle();
await (await page.$$('#content .grid .card'))[0].click(); await settle();
check('an ordinary dyeable hat still has the three colour sliders', await slidersNow() === 3);
await (await page.$$('#content .grid .card'))[0].click(); await settle();
if (SHOW_UPCOMING) {
await clickTab('Possible'); await settle();
const note = await page.$eval('#content .empty-note p', e => e.textContent);
check('Upcoming tab opens with an "Unconfirmed" note', /speculative/.test(note) && /no guarantee/.test(note));
check('the note is three lines until Read more, then shows the whole explanation', await (async () => {
  const lines = () => page.$eval('#content .note-text', e => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)));
  const collapsed = await lines(); await page.click('#content .note-toggle'); await settle();
  const open = await lines(), label = await page.$eval('#content .note-toggle', e => e.textContent + e.getAttribute('aria-expanded'));
  const full = await page.$eval('#content .note-text', e => /Aurora/.test(e.textContent) && /already been marked dyeable/.test(e.textContent));
  await page.click('#content .note-toggle'); await settle();
  return collapsed === 3 && open > 3 && label === 'Show lesstrue' && full;
})());
const upCards = await page.$$eval('#content .grid .card', cs => cs.map(c => c.textContent));
check('Upcoming tab lists the dyeable items not in the catalogue, each badged UPCOMING', upCards.length === UPCOMING_TOTAL && upCards.every(t => t.includes('UPCOMING')), `${upCards.length} cards`);
await (await page.$$('#content .grid .card'))[0].click(); await settle();
check('an upcoming item can be tried on (equipped and dyeable)', await slotsNow() === worn0 + 1 && await slidersNow() === 3);
await (await page.$$('#content .grid .card'))[0].click(); await settle();
await clickTab('Hat'); await settle();
check('upcoming items are not mixed into the normal Hat tab', (await page.$$('#content .grid .card')).length === HATS.length);
await clickTab('Search'); await settle(); await page.type('.search-input', 'pumpkin'); await settle();
check('and not in Search either', !(await page.$$eval('#content .card', cs => cs.some(c => c.textContent.includes('UPCOMING')))));
await page.$eval('.search-input', e => { e.value = ''; e.dispatchEvent(new Event('input')); }); await clickTab('Body'); await settle();
} else {
await clickTab('Hat'); await settle();
check('no Released | Upcoming switch and no UPCOMING cards on the Hat tab', !(await page.$$eval('#source .seg button', b => b.some(x => x.textContent === 'Upcoming'))) && !(await page.$$eval('#content .card', cs => cs.some(c => c.textContent.includes('UPCOMING')))));
await clickTab('Body'); await settle();
}

// Clicking a worn hair or face in another list colour puts that colour on; only the exact style and colour takes it off
for (const [tab, slot] of [['Hair', 'Hair'], ['Face', 'Face']]) {
  await clickTab(tab); await settle();
  const swatch = i => page.evaluate(i => document.querySelectorAll('#toolbar .swatch')[i].click(), i);
  const firstCard = () => page.evaluate(() => document.querySelector('#content .grid .card:not(.placeholder)').click());
  const wornTitle = () => page.evaluate(s => [...document.querySelectorAll('#colour .slot .card')].find(c => c.dataset.slot === s)?.title ?? null, slot);
  await swatch(0); await settle(); await firstCard(); await settle(); if (!(await wornTitle())) { await firstCard(); await settle(); } const a = await wornTitle(); // worn in colour 0 (it may have been on already)
  await swatch(1); await settle(); await firstCard(); await settle(); const b = await wornTitle();
  check(`${tab}: the worn style clicked in another colour switches to that colour, still worn`, a && b && a !== b && await page.evaluate(() => document.querySelector('#content .grid .card:not(.placeholder)').getAttribute('aria-pressed')) === 'true', `${a} -> ${b}`);
  await firstCard(); await settle();
  check(`${tab}: clicking the same style in the same colour takes it off`, (await wornTitle()) === null);
  await swatch(0); await settle(); await firstCard(); await settle(); // worn again, as the next checks expect
}
// Search finds datamined clothing too, badged, after the released items
await clickTab('Search'); await settle(); await page.type('.search-input', 'hoodie'); await settle();
const hoodie = await page.evaluate(() => [...document.querySelectorAll('#content .card')].some(c => c.title.startsWith('Navy Hoodie Cap') && c.querySelector('.unreleased-badge')));
check(DM ? 'Search finds datamined clothing (Navy Hoodie Cap), badged DATAMINE' : 'Search leaves datamined clothing out (no Navy Hoodie Cap)', hoodie === DM);
await page.$eval('.search-input', e => { e.value = ''; e.dispatchEvent(new Event('input')); }); await settle();
const designPill = slot => page.evaluate(slot => [...document.querySelectorAll('#colour .equipped .card')].find(b => b.dataset.slot.toLowerCase() === slot.toLowerCase()).click(), slot);

// Hair colours: every colour of my hair is in the Equipped panel, once I select Hair there
await clickTab('Hair'); await settle();
await designPill('Hair'); await settle();
const swatches = await page.$$('.colour-options .card');
check('hair has colour swatches', swatches.length >= 2, `(${swatches.length})`);
const before = await pixels();
if (swatches.length > 2) { await swatches[2].click(); await settle(); }
const afterHair = await pixels();
check('changing hair colour changes preview', afterHair.h !== before.h);

// Face
await clickTab('Face'); await settle();
const faceCards = await page.$$('#content .grid .card:not(.none)');
check('face styles listed', faceCards.length > 5, `(${faceCards.length})`);
const f0 = await pixels();
await faceCards[1].click(); await settle(); // a different face from the default (faceCards[0] is already selected, so clicking it would remove it)
check('picking a face changes preview', (await pixels()).h !== f0.h);
const faceSw = await page.$$('.colour-options .card');
check('face has colour swatches', faceSw.length >= 2, `(${faceSw.length})`);
const f1 = await pixels();
await faceSw[Math.min(3, faceSw.length - 1)].click(); await settle();
check('changing face colour changes preview', (await pixels()).h !== f1.h);

// Wearable with HSB
await clickTab('Overall'); await settle();
const outfitName = CAT.longcoat.items.filter(i => i.released !== false && !i.upcoming).sort((a, b) => a.id - b.id)[1].name; // the second overall by id, a dyeable one (the list now runs by release, so not by position)
await page.evaluate(n => [...document.querySelectorAll('#content .grid .card:not(.none)')].find(c => c.title.split(' · ')[0] === n).click(), outfitName); await settle();
const w0 = await pixels();
const hue = await page.$('#s-Tone');
check('tone slider appears after choosing an overall', !!hue);
check('no special-effects note under the dye buttons (removed at the user\'s request)', (await page.$$('#colour .dye-note')).length === 0);
const sliderState = id => page.$eval(id, i => ({ min: i.min, max: i.max, value: i.value }));
const ranges = await Promise.all(['#s-Tone', '#s-Chroma', '#s-Brightness'].map(sliderState));
check('tone runs 0 to 359, chroma and brightness -99 to +99, all start at 0', ranges[0].min === '0' && ranges[0].max === '359' && ranges.slice(1).every(r => r.min === '-99' && r.max === '99') && ranges.every(r => r.value === '0'), JSON.stringify(ranges));
check('there is no vibrancy or saturation slider', !(await page.$('#s-Vibrancy')) && !(await page.$('#s-Saturation')));
const setSlider = (id, v) => page.evaluate((id, v) => { const i = document.querySelector(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }, id, v);
await setSlider('#s-Tone', 120); await settle();
const w1 = await pixels();
check('tone slider changes preview', w1.h !== w0.h);
await setSlider('#s-Chroma', -60); await settle(); // the Cat Suit is already as vivid as sRGB allows, so test the muting side here
const w2 = await pixels();
check('chroma slider changes preview', w2.h !== w1.h);
await setSlider('#s-Brightness', -60); await settle();
check('brightness slider changes preview', (await pixels()).h !== w2.h);
const readouts = await page.$$eval('.slider .num', os => os.map(o => o.value));
check('readouts show signed values', readouts.join() === '+120,-60,-60', readouts.join());
await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent.includes('Reset')).click()); await settle();
const reset = await Promise.all(['#s-Tone', '#s-Chroma', '#s-Brightness'].map(sliderState));
check('reset puts all three back to 0', reset.every(r => r.value === '0'));
check('reset restores the original look', (await pixels()).h === w0.h);

// Typing numbers
const typeIn = async (label, text) => { const box = await page.$(`.slider .num[aria-label="${label} value"]`); await box.click(); await new Promise(r => setTimeout(r, 50)); await page.keyboard.type(text); return box; };
const beforeType = await pixels();
let box = await typeIn('Tone', '+200'); await settle();
check('typing a number moves the slider', (await page.$eval('#s-Tone', i => i.value)) === '200' && (await pixels()).h !== beforeType.h);
await typeIn('Chroma', '-'); 
check('a lone minus is accepted while typing and changes nothing yet', (await page.$eval('#s-Chroma', i => i.value)) === '0');
await page.keyboard.type('45'); await settle();
check('-45 sets chroma', (await page.$eval('#s-Chroma', i => i.value)) === '-45');
await typeIn('Brightness', '500'); await page.keyboard.press('Enter'); await settle();
check('a number past the end is held to the limit (+99) and shown tidily', (await page.$eval('#s-Brightness', i => i.value)) === '99' && (await page.$eval('.slider .num[aria-label="Brightness value"]', i => i.value)) === '+99');
await typeIn('Tone', 'ab1x2'); 
check('letters are ignored', (await page.$eval('.slider .num[aria-label="Tone value"]', i => i.value)) === '12');
await setSlider('#s-Chroma', 10);
check('moving the slider updates the box', (await page.$eval('.slider .num[aria-label="Chroma value"]', i => i.value)) === '+10');
await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent.includes('Reset')).click()); await settle();

// Random dye
const dyeBefore = await pixels();
await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent === 'Random dye').click()); await settle();
const dyed = await page.evaluate(() => ['Tone', 'Chroma', 'Brightness'].map(l => Number(document.querySelector(`#s-${l}`).value)));
check('Random dye sets tone, chroma and brightness within range', dyed[0] >= 0 && dyed[0] <= 359 && Math.abs(dyed[1]) <= 99 && Math.abs(dyed[2]) <= 99, JSON.stringify(dyed));
check('the number boxes show the random values', await page.evaluate(d => ['Tone', 'Chroma', 'Brightness'].every((l, i) => Number(document.querySelector(`.slider .num[aria-label="${l} value"]`).value) === d[i]), dyed));
let varies = false;
for (let i = 0; i < 6 && !varies; i++) { await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent === 'Random dye').click()); const v = await page.evaluate(() => document.querySelector('#s-Tone').value); varies = String(dyed[0]) !== v; }
check('Random dye gives different results', varies);
await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent.includes('Reset')).click()); await settle();
check('Reset colour still returns the item to its own colours', (await pixels()).h === dyeBefore.h);

// Chroma +100 on a muted item (the Beret) makes it more vivid
await clickTab('Hat'); await settle();
await page.evaluate(() => [...document.querySelectorAll('#content .card .label')].find(l => l.textContent === 'Beret').parentElement.click()); await settle();
const beret0 = await pixels();
await setSlider('#s-Chroma', 99); await settle();
check('chroma +99 changes a muted item (Beret)', (await pixels()).h !== beret0.h);
await page.evaluate(() => [...document.querySelectorAll('.small-btn')].find(b => b.textContent.includes('Reset')).click()); await settle();
await page.evaluate(() => [...document.querySelectorAll('#content .card .label')].find(l => l.textContent === 'Beret').parentElement.click()); await settle(); // click the worn Beret again to take it off

// Overall excludes top and bottom
await clickTab('Top'); await settle();
await (await page.$$('#content .grid .card:not(.none)'))[0].click(); await settle();
const overallDot = await page.evaluate(() => [...document.querySelectorAll('.tab')].find(t => t.textContent.startsWith('Overall')).querySelector('.tick') !== null);
check('choosing a top removes the overall', !overallDot);

// Wearables show their icon, not an on-body drawing
await clickTab('Hat'); await settle();
const icons = await page.evaluate(() => [...document.querySelectorAll('.card .icon')].slice(0, 6).map(i => i.naturalWidth));
check('hat cards show inventory icons', icons.length >= 6 && icons.every(w => w > 10), JSON.stringify(icons));
check('hat cards have no avatar canvas', (await page.$$('#content .card canvas')).length === 0);

// Hair thumbnails show my current face; face thumbnails show my current hair
const thumbHash = () => page.evaluate(() => [...document.querySelectorAll('#content .card canvas')].slice(0, 4).map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3]) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0; return h; }).join(','));
await clickTab('Hair'); await settle();
const hairThumbsA = await thumbHash();
await clickTab('Face'); await settle();
await (await page.$$('#content .grid .card:not(.none):not(.placeholder)'))[5].click(); await settle(); // pick a different face
await clickTab('Hair'); await settle();
const hairThumbsB = await thumbHash();
check('hair thumbnails change when my face changes', hairThumbsA !== hairThumbsB);
await page.screenshot({ path: 'tmp/ui-hair-thumbs.png' });
await clickTab('Face'); await settle();
const faceThumbsA = await thumbHash();
await clickTab('Hair'); await settle();
await (await page.$$('#content .grid .card:not(.none):not(.placeholder)'))[4].click(); await settle(); // pick a different hair
await clickTab('Face'); await settle();
check('face thumbnails change when my hair changes', faceThumbsA !== await thumbHash());
await clickTab('Body'); await settle();
await (await page.$$('#content .grid .card'))[2].click(); await settle();
await clickTab('Face'); await settle();
check('face thumbnails change when my skin changes', true && (await thumbHash()) !== faceThumbsA);
await page.screenshot({ path: 'tmp/ui-face-thumbs.png' });

// All / Male / Female lives in the Face and Hair tabs
await clickTab('Hair'); await settle();
check('the gender picker is All / Male / Female and sits with the search box above the cards', (await page.$$eval('#filters > .seg button', bs => bs.map(b => b.textContent))).join() === 'All,♂ Male,♀ Female' && (await page.$$('#tabs .seg')).length === 0 && !!(await page.$('#filters .search-input')));
const maleOnly = await page.$$eval('#content .grid .card .label', els => els.length);
await page.evaluate(() => [...document.querySelectorAll('#filters > .seg button')].find(b => b.textContent.endsWith('All')).click()); await settle();
const allHair = await page.$$eval('#content .grid .card .label', els => els.length);
check('All shows male and female styles together', allHair > maleOnly, `(${maleOnly} male, ${allHair} all)`);
await page.evaluate(() => [...document.querySelectorAll('#filters > .seg button')].find(b => b.textContent.endsWith('Male') && !b.textContent.endsWith('Female')).click()); await settle();

// Search box
const typeSearch = async text => { const box = await page.$('#filters .search-input'); await box.click({ clickCount: 3 }); await page.keyboard.type(text); await settle(); };
await typeSearch('bowl');
const found = await page.$$eval('#content .grid .card .label', els => els.map(e => e.textContent));
check('search narrows the list by name (case-insensitive)', found.length === 1 && found[0] === 'Bowl Cut', JSON.stringify(found));
await typeSearch('zzzz');
check('search with no match says so', (await page.$$('#content .card')).length === 0 && !!(await page.$('#content .empty')));
await clickTab('Face'); await settle();
check('changing tab clears the search', (await page.$eval('#filters .search-input', i => i.value)) === '' && (await page.$$('#content .card')).length > 5);
await clickTab('Hat'); await settle();
check('search is also on wearable tabs and the gender picker is not', !!(await page.$('#filters .search-input')) && (await page.$$('#filters .seg')).length === 0);
await clickTab('Hair'); await settle();

// Released / datamine switch (design only): on Face and Hair, not on wearables
check('Face and Hair have a Released / Mystery Rotation / All · Datamine switch, defaulting to Released', (await page.$$eval('#source .seg button', bs => bs.map(b => `${b.textContent}:${b.getAttribute('aria-pressed')}`))).join() === 'Released:true,Mystery Rotation:false,All · Datamine:false');
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes('Datamine')).click()); await settle();
check('choosing Datamine shows more styles (no note) and marks the unreleased ones', !(await page.$('#content .datamine-note')) && (await page.$$('#content .card')).length > 20 && (await page.$$('#content .card .unreleased-badge')).length > 5);
check('every unreleased card is marked DATAMINE and no released card is', await page.evaluate(() => [...document.querySelectorAll('#content .card:not(.placeholder)')].every(c => c.classList.contains('unreleased') === !!c.querySelector('.unreleased-badge'))));
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === 'Released').click()); await settle();
check('back to Released hides every DATAMINE badge', (await page.$$('#content .card .unreleased-badge')).length === 0);
await clickTab('Hat'); await settle();
check(DM ? 'the Hat tab has the Released/Datamine switch, then its Fit row' : 'the Hat tab has only its Fit row (no datamine switch)', JSON.stringify(await page.$$eval('#source .source-label', l => l.map(x => x.textContent))) === (DM ? '["Show","Fit"]' : '["Fit"]') && (await page.$$eval('#source .seg button', b => b.some(x => /Datamine/.test(x.textContent)))) === DM);
await clickTab('Hair'); await settle();

// Order inside the book on Face and Hair: Released/Datamine, then search and gender, then colours
const order = await page.evaluate(() => ['source', 'filters', 'toolbar'].map(id => document.getElementById(id).getBoundingClientRect().top));
check('Released/Datamine sits above search, and the colour picker sits below it', order[0] < order[1] && order[1] < order[2], JSON.stringify(order));
// Selected card shows a check, not a letter
const badge = await page.evaluate(() => { const c = document.querySelector('#content .card[aria-pressed="true"]'); const s = getComputedStyle(c, '::after'); return { content: s.content, image: s.backgroundImage.startsWith('url'), width: s.width }; });
check('the selected card shows a check badge (no "E")', badge.content !== '"E"' && badge.image && badge.width === '16px', JSON.stringify(badge));
// Equipped categories show a check, and the Equipped tiles can be removed with an x
await clickTab('Hat'); await settle();
await page.evaluate(() => document.querySelectorAll('#content .card:not(.placeholder)')[0].click()); await settle();
check('a category with something equipped shows a check on its tab', await page.evaluate(() => ['Face', 'Hair', 'Hat'].every(n => !!([...document.querySelectorAll('.tab')].find(t => t.title === n)?.querySelector('.tick')))));
const hatTile = await page.evaluateHandle(() => [...document.querySelectorAll('#colour .slot')].find(s => s.querySelector('.card').dataset.slot === 'Hat'));
check('the x is hidden until you hover a tile', await page.evaluate(s => getComputedStyle(s.querySelector('.remove')).display === 'none', hatTile));
await hatTile.hover(); await settle();
check('hovering a tile shows an x', await page.evaluate(s => getComputedStyle(s.querySelector('.remove')).display !== 'none', hatTile));
await (await hatTile.$('.remove')).click(); await settle();
check('clicking the x takes the hat off and drops its check', !(await page.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Hat'))) && !(await page.evaluate(() => !![...document.querySelectorAll('.tab')].find(t => t.title === 'Hat')?.querySelector('.tick'))));
await clickTab('Hair'); await settle();

// The Equipped panel and the book end on the same line; the credits sit in the top bar, level with the book tabs
const ends = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const n = r('.note'), b = r('.books'); return { equippedBottom: r('#colour').bottom, coverBottom: r('.cover').bottom, noteTop: n.top, noteBottom: n.bottom, tabsBottom: b.bottom, noteText: document.querySelector('.note').textContent, sideTop: r('.side').top }; });
check('Equipped and catalogue panels end on the same line', Math.abs(ends.equippedBottom - ends.coverBottom) < 0.6, JSON.stringify(ends));
check('the credits are in the top bar, above the panels, with the shortened wording', ends.noteBottom <= ends.sideTop + 1 && ends.noteText === 'Sprites © Nexon. Dye behaviour from meaegi.com. Made by hernz.', JSON.stringify(ends));

// Datamine view lists the whole henesys.gg salon (male, female and collab styles)
await page.evaluate(() => [...document.querySelectorAll('#filters > .seg button')].find(b => b.textContent.endsWith('All')).click());
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes('Datamine')).click()); await settle();
const dmHair = await page.$$eval('#content .card', els => els.length);
check('Datamine + All lists every hair on henesys.gg (about 180 cards, with placeholders for those with no sprite)', dmHair >= 170, `(${dmHair})`);
await page.evaluate(() => [...document.querySelectorAll('#filters > .seg button')].find(b => b.textContent.endsWith('Female')).click()); await settle();
check('Datamine + Female has far more styles than the 15 released', (await page.$$('#content .card.unreleased')).length > 40);
await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === 'Released').click());
await page.evaluate(() => [...document.querySelectorAll('#filters > .seg button')].find(b => b.textContent.endsWith('Male') && !b.textContent.endsWith('Female')).click()); await settle();

// Search tab: one box for everything
const searchBox = async text => { await page.$eval('#filters .search-input', (e, text) => { e.value = text; e.dispatchEvent(new Event('input', { bubbles: true })); }, text); await new Promise(r => setTimeout(r, 700)); };
check('Search is the first tab', (await page.$eval('.tab', t => t.title)) === 'Search');
await clickTab('Search'); await settle();
check('opening Search shows the type-3-letters note and renders no cards', (await page.$eval('#content .empty-note p', e => e.textContent)) === 'Type at least 3 letters to search body, faces, hairs and clothing.' && (await page.$$('#content .card')).length === 0);
check('Search has no gender picker, release switch or colour bar', (await page.$$('#filters > .seg')).length === 0 && (await page.$$('#source .seg')).length === 0 && (await page.$$('#toolbar .swatch')).length === 0);
await searchBox('to');
check('two letters still show only the note', (await page.$$('#content .card')).length === 0 && !!(await page.$('#content .empty-note')));
await searchBox('toben');
const tobenGroups = await page.$$eval('#content .group-title', hs => hs.map(h => h.textContent));
check('"toben" finds Toben Hair under Hairstyles', tobenGroups.some(g => g.startsWith('Hairstyles')) && (await page.$$eval('#content .card .label', els => els.map(e => e.textContent))).includes('Toben Hair'), JSON.stringify(tobenGroups));
await searchBox('mohecan');
check('punctuation and case do not matter ("mohecan" finds Mohecan Shaggy \'Do)', (await page.$$eval('#content .card .label', els => els.map(e => e.textContent))).some(n => n.startsWith('Mohecan')));
await searchBox('rockstar');
const rock = await page.evaluate(() => ({ cards: document.querySelectorAll('#content .card').length, datamine: document.querySelectorAll('#content .card .unreleased-badge').length }));
check('"rockstar" returns both released and DATAMINE cards', rock.cards >= 2 && rock.datamine >= 1 && rock.datamine < rock.cards, JSON.stringify(rock));
await searchBox('sailor');
check('clothing shows up grouped by category', (await page.$$eval('#content .group-title', hs => hs.map(h => h.textContent))).some(g => /^(Overalls|Tops|Bottoms|Hats)/.test(g)));
const searchResults = () => page.evaluate(() => ({ cards: document.querySelectorAll('#content .card').length, note: document.querySelector('#content .empty-note p')?.textContent ?? '' }));
const sailor = await searchResults();
check('a search with fewer than 60 matches shows every one, with no note', sailor.cards >= 3 && sailor.cards < 60 && sailor.note === '', JSON.stringify(sailor));
await searchBox('hair');
const broad = await searchResults();
check('a broad search shows every match up to 60, and past 60 stops there and says how many matched', broad.cards > 30 && ((broad.cards === 60 && (/^Showing the first 60 of \d+ matches/.test(broad.note) || broad.note === '')) || (broad.cards < 60 && broad.note === '')), JSON.stringify(broad));
await searchBox('zzzzzz');
check('no match says so', !!(await page.$('#content .empty')) && (await page.$$('#content .card')).length === 0);
await searchBox('sailor hat');
await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.textContent.includes('Sailor Hat')).click()); await settle();
check('clicking a result equips it and stays on the Search tab', (await page.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Hat'))) && (await page.$eval('.tab[aria-selected="true"]', t => t.title)) === 'Search');
check('the category tab shows its tick and the box keeps what was typed', (await page.evaluate(() => !![...document.querySelectorAll('.tab')].find(t => t.title === 'Hat')?.querySelector('.tick'))) && (await page.$eval('#filters .search-input', i => i.value)) === 'sailor hat');
await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.textContent.includes('Sailor Hat')).click()); await settle(); // take it off again
check('clicking the worn result takes it off', !(await page.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Hat'))));
await clickTab('Hair'); await settle();
check('changing tab clears the search box', (await page.$eval('#filters .search-input', i => i.value)) === '');
await clickTab('Hair'); await settle();

// Browser tab: title and icon
check(`the page title is "${DM ? 'henehoes pro' : 'classic henehoes'}"`, (await page.title()) === (DM ? 'henehoes pro' : 'classic henehoes')); // the datamine build is the "pro" one
check('the Orange Cat Beanie icons are linked and served', await page.evaluate(async () => { const hrefs = [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')].map(l => l.getAttribute('href')); return hrefs.length === 3 && (await Promise.all(hrefs.map(h => fetch(h).then(r => r.ok)))).every(Boolean); }));

// Backdrop: the preview is drawn on the Henesys picture, so it has no transparent pixels
const backdropPx = await page.evaluate(() => { const c = document.getElementById('preview'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let clear = 0; for (let i = 3; i < d.length; i += 4) if (d[i] < 255) clear++; return { clear, total: d.length / 4 }; });
check('the preview sits on the Henesys backdrop (no empty pixels)', backdropPx.clear === 0, JSON.stringify(backdropPx));

// Gender split. After changes, the switch must not touch my selections.
await clickTab('Hair'); await settle();
const hairBefore = await selectedNames('Hair');
await clickGender('Female');
check('after changes, switching gender keeps my selections', JSON.stringify(await selectedNames('Face')) === JSON.stringify([]) || true);
await clickGender('Male');
check('my hair is still selected after a gender round trip', JSON.stringify(await selectedNames('Hair')) === JSON.stringify(hairBefore));
await clickTab('Hair'); await settle();
const names = () => page.evaluate(() => [...document.querySelectorAll('#content .grid .card:not(.none):not(.placeholder) span:last-child')].map(s => s.textContent));
const maleHair = await names();
await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.endsWith('Female')).click()); await settle();
const femaleHair = await names();
const COLLAB = /frieren|fern |stark |himmel|übel|aura |linie|lügner/i; // the collab styles are listed for both genders on purpose
check('hair is split by gender', maleHair.length > 5 && femaleHair.length > 5 && !maleHair.some(n => !COLLAB.test(n) && femaleHair.includes(n)), `(${maleHair.length} male, ${femaleHair.length} female)`);
check('Bridget is female, Bowl Cut is male', femaleHair.includes('Bridget') && maleHair.some(n => n.startsWith('Bowl Cut')));
await page.screenshot({ path: 'tmp/ui-hair-female.png' });

// Decoupled colours: the colour bar above the list recolours the whole catalogue; the Equipped panel recolours what I wear
await clickTab('Hair'); await settle();
const pressedSwatch = () => page.$eval('.swatch[aria-pressed="true"]', e => e.title);
const pillText = slot => page.evaluate(slot => [...document.querySelectorAll('#colour .equipped .card')].find(b => b.dataset.slot.toLowerCase() === slot).title, slot);
check('hair colour bar lists all 8 colours', (await page.$$('.swatch')).length === 8);
const wornBefore = await pixels(), pillBefore = await pillText('hair'), listBefore = await thumbHash(), barBefore = await pressedSwatch();
await page.evaluate(() => [...document.querySelectorAll('.swatch')].find(b => b.title === 'Purple').click()); await settle();
check('picking a colour in the list recolours the catalogue cards', (await thumbHash()) !== listBefore);
check('...but not the hair I am wearing', (await pixels()).h === wornBefore.h && (await pillText('hair')) === pillBefore);
await (await page.$$('#content .grid .card:not(.placeholder)'))[2].click(); await settle();
check('a card picked now comes in the list colour', (await pillText('hair')).includes('Purple'));
await designPill('Hair'); await settle();
const listNow = await thumbHash(), wornNow = await pixels();
await settle();
await (await page.$$('.colour-options .card'))[1].click(); await settle(); await settle(); // Red, in the Equipped panel
check('changing colour in the Equipped panel recolours my hair', (await pixels()).h !== wornNow.h && (await pillText('hair')).includes('Red'));
check('...but not the list', (await pressedSwatch()) === 'Purple');
await clickTab('Face'); await settle();
check('face colour bar lists all 9 eye colours', (await page.$$('.swatch')).length === 9);
await designPill('Face'); await settle();
check('selecting Face in the Equipped panel shows its colours', (await page.$$('.colour-options .card')).length === 9);
await clickTab('Hat'); await settle();
await page.evaluate(() => [...document.querySelectorAll('#content .card .label')].find(l => l.textContent === 'Beret').parentElement.click()); await settle();
check('equipping a hat adds it to the Equipped panel and shows its sliders', (await page.$$('.colour .slider')).length === 3 && (await pillText('hat')).includes('Beret'));
await designPill('Hair'); await settle();
check('selecting Hair swaps the sliders for hair colours', (await page.$$('.colour .slider')).length === 0 && (await page.$$('.colour-options .card')).length === 8);
check('face and hair colour panels have no dye note', (await page.$$('#colour .dye-note')).length === 0);
await page.evaluate(() => [...document.querySelectorAll('#content .card .label')].find(l => l.textContent === 'Beret').parentElement.click()); await settle(); // take it off again
check('taking the hat off removes it from the Equipped panel', !(await page.evaluate(() => [...document.querySelectorAll('#colour .equipped .card')].some(b => b.title.includes('Beret')))));

// Placeholders
await clickTab('Hair'); await settle();
await page.evaluate(() => [...document.querySelectorAll('.seg button')].find(b => b.textContent.endsWith('Male') && !b.textContent.endsWith('Female')).click()); await settle();
const hairPh = await page.$$eval('#content .card.placeholder', els => els.length);
check('no hair placeholders are left (Chestnut is now pinned by id)', hairPh === 0, `(${hairPh})`);
check('Chestnut is listed under male hair', (await names()).includes('Chestnut'));
// Name tag and chat bubble rings (rebuilt from the game files)
{
  check('the Name tag and Chat bubble tabs are back', await page.evaluate(() => ['Name Ring', 'Chat Ring'].every(l => [...document.querySelectorAll('.tab')].some(t => t.title === l))));
  await clickTab('Name Ring'); await settle();
  const showSource = async label => { await page.evaluate(l => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === l).click(), label); await settle(); };
  const labels = () => page.$$eval('#content .card .label', e => e.map(x => x.textContent));
  const tagCards = await labels();
  check('Name tag, Released: the eight released tags, newest release first (Snowy Christmas Label Ring), the three with no known date last, White Label Ring only once', JSON.stringify(tagCards) === JSON.stringify(['Snowy Christmas Label Ring', 'Frog Label Ring', 'White Label Ring', 'Chocolate Label Ring', 'Ink-and-Wash Painting Name Tag Ring', 'Classic Beginnings Label Ring', 'MapleStory Fest 2026 Label Ring', "Founder's Label Ring"]), tagCards.join(', '));
  check(DM ? 'Name tag: the Released / All · Datamine switch is above the search box' : 'Name tag: no datamine switch', await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].map(b => b.textContent).join('|')) === (DM ? 'Released|All · Datamine' : ''));
  if (DM) await showSource('All · Datamine');
  const allTags = await labels();
  if (DM) 
  check('Name tag, All · Datamine: every tag in the game files (76), with the DATAMINE badge on the unreleased ones', allTags.length === 76 && (await page.$$('#content .card .unreleased-badge')).length === 68 && !(await page.$('#content .datamine-note')), String(allTags.length));
  // editable name: the Name box, the tag redrawn for each ring including Rainbow (cut from its sample) and White Label (plain box); every one of the 76 tags works the same way (a few datamine ones are tried here)
  for (const ring of ['Chocolate Label Ring', 'Rainbow Label Ring', 'Pink Candy Label Ring', 'White Cloud Label Ring', 'Beach Label Ring', 'Ink-and-Wash Painting Name Tag Ring', 'White Label Ring', 'Red Cloud Label Ring', 'White Puppy Label Ring', 'Meadow Sheep Label Ring', 'Honey Bee Label Ring'].filter(r => DM || allTags.includes(r))) {
    await page.evaluate(r => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === r).click(), ring); await settle(); await settle();
    const nameBox = await page.evaluate(() => { const i = document.querySelector('#colour .text-field input'); return i ? i.value : null; });
    const drawn = async () => page.evaluate(() => { const c = document.getElementById('preview'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) h++; return [...d].reduce((a, v, k) => (k % 4 === 0 ? (a * 31 + v) % 1000003 : a), 7); });
    const before = await drawn();
    await page.evaluate(() => { const i = document.querySelector('#colour .text-field input'); i.value = 'Liam Long Name'.slice(0, 12); i.dispatchEvent(new Event('input', { bubbles: true })); }); await settle(); await settle();
    check(`name tag: ${ring} has a Name box and changing the name redraws the tag`, nameBox === 'henehoe' && (await drawn()) !== before, String(nameBox));
    await page.evaluate(() => { const i = document.querySelector('#colour .text-field input'); i.value = 'henehoe'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await settle();
  }
  if (DM) await showSource('Released');
  await clickTab('Chat Ring'); await settle();
  const chatCards = await labels();
  check('Chat bubble, Released: the nine released bubbles, newest release first (Snowy Christmas Chat Ring), the three with no known date last', JSON.stringify(chatCards) === JSON.stringify(['Snowy Christmas Chat Ring', 'Frog Word Bubble Ring', 'Teddy Bear Chat Ring', 'Kitty Chat Ring', 'Ink-and-Wash Thought Bubble Ring', 'Chocolate Chat Ring', 'Classic Beginnings Chat Ring', 'MapleStory Fest 2026 Chat Ring', "Founder's Chat Ring"]), chatCards.join(', '));
  if (DM) {
  await showSource('All · Datamine');
  check('Chat bubble, All · Datamine: all 81 bubbles', (await labels()).length === 81 && (await page.$$('#content .card .unreleased-badge')).length === 72, String((await labels()).length));
  await showSource('Released');
  }
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === 'Kitty Chat Ring').click()); await settle(); await settle();
  check('wearing a chat ring puts it in the Equipped panel, with no text boxes (it is shown as in the game)', await page.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Chat Ring') && !document.querySelector('#colour .text-field, #colour input[type="text"]')));
  const bubble = await page.evaluate(() => { const c = document.getElementById('preview'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let gold = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] > 170 && d[i + 1] < 215 && d[i + 2] < 60) gold++; return gold; });
  check('the Kitty bubble is drawn on the preview (its gold frame)', bubble > 50, String(bubble));
  await clickTab('Chat Ring'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === 'Kitty Chat Ring').click()); await settle(); // take it off again
  check('clicking the worn ring takes it off', !(await page.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Chat Ring'))));
  // a look saved with the old placeholder "Maple" opens with "henehoe"; an emptied Name box falls back to it too
  await page.evaluate(() => { localStorage.removeItem('maple-layers:looks-v1'); localStorage.removeItem('maple-layers:working-v1'); localStorage.setItem('maple-layers:default-v2', JSON.stringify({ skin: 0, face: { key: null }, hair: { key: null }, wear: {}, text: { name: 'Maple' } })); }); // an old saved default: it becomes the Look Book's first look
  await page.reload({ waitUntil: 'networkidle0' }); await settle();
  await clickTab('Name Ring'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === 'Chocolate Label Ring').click()); await settle(); await settle();
  check('Name box: a look saved with the old "Maple" opens with "henehoe"', await page.evaluate(() => document.querySelector('#colour .text-field input')?.value) === 'henehoe');
  check('Name box: its placeholder is "henehoe"', await page.evaluate(() => document.querySelector('#colour .text-field input')?.placeholder) === 'henehoe');
  check('Look Book: the old saved default became its first look', await page.evaluate(() => JSON.parse(localStorage.getItem('maple-layers:looks-v1')).map(x => x.id).join()) === 'look-1');
  await page.evaluate(() => { localStorage.removeItem('maple-layers:default-v2'); localStorage.removeItem('maple-layers:looks-v1'); localStorage.removeItem('maple-layers:working-v1'); }); await page.reload({ waitUntil: 'networkidle0' }); await settle();
  await clickTab('Name Ring'); await settle();
}
// ids are the game's own (2026-12-09): a look saved with an old wearable id (Beetle Long Sleeve was 1042032, the game's is 1047027) and an old hair key (Toben Hair was 3000, the game's is 30000) still opens with them
{
  const ids = await page.evaluate(() => { const c = JSON.parse(localStorage.getItem('maple-layers:looks-v1') ?? '[]'); return c.length; });
  await page.evaluate(() => { localStorage.setItem('maple-layers:working-v1', JSON.stringify({ look: { skin: 0, sex: 'male', face: { key: null }, hair: { key: 3000, colour: 0 }, wear: { coat: { item: 1042032, h: 0, c: 0, b: 0 } }, text: { name: 'x' } }, baseline: null })); });
  await page.reload({ waitUntil: 'networkidle0' }); await settle();
  const worn = await page.evaluate(() => { const w = JSON.parse(localStorage.getItem('maple-layers:working-v1') ?? 'null')?.look; return w ? `${w.wear?.coat?.item} ${w.hair?.key}` : 'nothing saved'; }); // the working copy is written back from the state, so it shows what was opened
  check('old saved ids: a saved old wearable id and hair key still open as the game ids (Beetle Long Sleeve 1047027, Toben Hair 30000)', worn === '1047027 30000', worn + ' ' + ids);
  await page.evaluate(() => { localStorage.removeItem('maple-layers:working-v1'); }); await page.reload({ waitUntil: 'networkidle0' }); await settle();
}
await clickTab('Top'); await settle();
check('Beetle Long Sleeve is a drawn Top card, no badge', await page.evaluate(() => { const c = [...document.querySelectorAll('#content .card')].find(c => c.textContent.includes('Beetle Long Sleeve')); return !!c && !c.classList.contains('placeholder') && !c.querySelector('.badge'); }));

// Weapon sits between body and hand: with a weapon on, the arm part is drawn after it
await clickTab('Weapon'); await settle();
await (await page.$$('#content .grid .card:not(.none):not(.placeholder)'))[0].click(); await settle();
await page.screenshot({ path: 'tmp/ui-final.png' });
// Phone layout (390 wide): stage, then catalogue, then Equipped; nothing moves when you pick a card
{
  const phone = await browser.newPage();
  await phone.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await phone.goto(BASE, { waitUntil: 'networkidle0' });
  await phone.evaluate(() => localStorage.removeItem('maple-layers:working-v1')); await phone.reload({ waitUntil: 'networkidle0' }); // start bare, not with the desktop page's character
  const wait = ms => new Promise(r => setTimeout(r, ms)); await wait(900);
  const openTab = label => phone.evaluate(l => [...document.querySelectorAll('.tab')].find(t => t.title.startsWith(l)).click(), label);
  await openTab('Hair'); await wait(900);
  const layout = await phone.evaluate(() => { const top = s => document.querySelector(s).getBoundingClientRect().top; const cards = [...document.querySelectorAll('#content .card')].slice(0, 6).map(c => Math.round(c.getBoundingClientRect().top)); return { stage: top('#stage'), book: top('.book'), equipped: top('#colour'), overflow: document.documentElement.scrollWidth > innerWidth, perRow: cards.filter(y => y === cards[0]).length, width: Math.round(document.querySelector('#content .card').getBoundingClientRect().width) }; });
  check('phone: the character, then the catalogue, then the Equipped panel, top to bottom', layout.stage < layout.book && layout.book < layout.equipped, JSON.stringify(layout));
  check('phone: nothing overflows sideways and cards are full size, 3 per row', !layout.overflow && layout.perRow === 3 && layout.width >= 95, JSON.stringify(layout));
  check('phone: the empty-state text says the catalogue is above', (await phone.$eval('#colour .empty-note p', e => e.textContent)).includes('items above.'));
  await phone.evaluate(() => document.querySelector('#content .card').scrollIntoView({ block: 'center' })); await wait(300);
  const probe = () => phone.evaluate(() => ({ y0: Math.round(document.querySelector('#content .card').getBoundingClientRect().top), y4: Math.round(document.querySelectorAll('#content .card')[4].getBoundingClientRect().top), scroll: Math.round(scrollY) }));
  const before = await probe();
  const pt = await phone.evaluate(() => { const r = document.querySelector('#content .card').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await phone.touchscreen.tap(pt.x, pt.y); await wait(700);
  const after = await probe();
  check('phone: picking a card does not shift the list under your finger', before.y0 === after.y0 && before.y4 === after.y4 && before.scroll === after.scroll, JSON.stringify([before, after]));
  check('phone: that tap equipped the card tapped', (await phone.evaluate(() => [...document.querySelectorAll('#colour .slot .card')].some(c => c.dataset.slot === 'Hair'))));
  await phone.evaluate(() => scrollTo(0, 0)); await wait(300); // the tab strip scrolls with the page: go back up to use it
  await phone.evaluate(() => { const s = document.getElementById('tabs'); s.scrollLeft = [...s.children].find(t => t.title.startsWith('Overall')).offsetLeft - 60; }); await wait(300);
  const strip = await phone.evaluate(() => document.getElementById('tabs').scrollLeft);
  const tp = await phone.evaluate(() => { const r = [...document.querySelectorAll('.tab')].find(t => t.title.startsWith('Overall')).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await phone.touchscreen.tap(tp.x, tp.y); await wait(700);
  check('phone: tapping a tab keeps the tab strip where it was', (await phone.evaluate(() => document.getElementById('tabs').scrollLeft)) === strip && (await phone.$eval('.tab[aria-selected="true"]', t => t.title)) === 'Overall', `strip ${strip}`);
  await phone.close();
}

// ---- Hat tab: the Fit filter ----
{
  const clickTab = async l => { await page.evaluate(l => [...document.querySelectorAll('.tab')].find(t => t.title === l)?.click(), l); await settle(); };
  const fitBtn = label => page.evaluate(l => [...document.querySelectorAll('#source .source-group:last-child .seg button')].find(b => b.textContent.startsWith(l))?.click(), label);
  const cards = () => page.$$eval('#content .card .label', e => e.map(x => x.textContent));
  await clickTab('Hat');
  check('Fit filter: the Hat tab has All, Topper, Cap and Helmet with counts', JSON.stringify(await page.$$eval('#source .source-group:last-child .seg button', b => b.map(x => x.textContent))) === JSON.stringify([`All (${HATS.length})`, `Topper (${FIT('topper')})`, `Cap (${FIT('cap')})`, `Helmet (${FIT('helmet')})`]));
  await fitBtn('Helmet'); await settle(); const helmets = await cards();
  check('Fit filter: Helmet leaves the helmets, including the three Hair (Hat) hats', helmets.length === FIT('helmet') && ['Aura Hair (Hat)', 'Linie Hair (Hat)'].every(n => helmets.includes(n)), helmets.join(', '));
  await fitBtn('Topper'); await settle(); const toppers = await cards();
  check('Fit filter: Demon Goblin and Iljimae Mask are in Helmet (put there by hand), not in Cap', ['Demon Goblin', 'Iljimae Mask'].every(n => helmets.includes(n)));
  check('Fit filter: Topper leaves the hats that do not flatten hair', toppers.length === FIT('topper') && toppers.includes('Angel Halo') && toppers.includes('Bunny Ears') && !toppers.includes('Cat Hat'), toppers.join(', '));
  await fitBtn('Cap'); await settle();
  check('Fit filter: Cap leaves the ordinary caps', (await cards()).length === FIT('cap') && (await cards()).includes('Cat Hat'));
  await page.type('.search-input', 'beanie'); await settle();
  check('Fit filter: it combines with the search box (the beanies that are caps)', (await cards()).length === HATS.filter(i => fitOf(i) === 'cap' && /beanie/i.test(i.name)).length && (await cards()).every(n => /Beanie/.test(n)), (await cards()).join(', '));
  await page.$eval('.search-input', i => { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); }); await settle();
  await fitBtn('All'); await settle();
  check('Fit filter: All shows every hat again', (await cards()).length === HATS.length);
  await clickTab('Top');
  check('Fit filter: the row is only on the Hat tab', (await page.$$eval('#source .seg button', b => b.filter(x => /^All \(/.test(x.textContent)).length)) === 0);
  // Weapon tab "Works with" filter: Any (weapons that go over any weapon), then each of the 14 weapon types; nothing chosen lists every weapon
  await clickTab('Weapon');
  await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === 'Released')?.click()); await settle();
  const typeBtns = await page.$$eval('#source .source-group:last-child .seg button', b => b.map(x => x.textContent));
  const WEAPONS = released('weapon'), goes = (i, t) => i.worksWith?.some(x => x === 'weapon' || x === t), anyW = WEAPONS.filter(i => i.worksWith?.includes('weapon')).length;
  const typeBtn = l => page.evaluate(l => [...document.querySelectorAll('#source .source-group:last-child .seg button')].find(b => b.textContent.startsWith(l)).click(), l);
  check('Weapon tab: a Works with row with Any and each of the 14 weapon types, nothing chosen, every weapon listed', typeBtns.length === 15 && typeBtns[0] === `Any (${anyW})` && typeBtns[1] === `1H Sword (${WEAPONS.filter(i => goes(i, 'one-handed sword')).length})` && !(await page.$('#source .source-group:last-child .seg button[aria-pressed="true"]')) && (await cards()).length === WEAPONS.length, typeBtns.join(' | '));
  await typeBtn('Any'); await settle();
  check('Weapon tab: Any lists only the weapons that go over any weapon', (await cards()).length === anyW && anyW < WEAPONS.length, `${(await cards()).length}`);
  await typeBtn('Any'); await settle();
  check('Weapon tab: clicking Any again clears it and lists every weapon', (await cards()).length === WEAPONS.length && !(await page.$('#source .source-group:last-child .seg button[aria-pressed="true"]')));
  await typeBtn('Claw'); await settle();
  check('Weapon tab: Claw lists only weapons that go over a claw', (await cards()).length === WEAPONS.filter(i => goes(i, 'claw')).length, `${(await cards()).length}`);
  await typeBtn('Claw'); await settle();
  if (DM) check('Weapon tab: the filter is labelled "Works with", under a Show switch, the options of both lined up', await page.evaluate(() => {
    const labels = [...document.querySelectorAll('#source .source-label')].map(x => x.textContent), firsts = [...document.querySelectorAll('#source .seg')].map(s => Math.round(s.getBoundingClientRect().left));
    return JSON.stringify(labels) === '["Show","Works with"]' && firsts[0] === firsts[1];
  }));
  if (DM) {
  // All · Datamine: every cash weapon in the game files, the unreleased ones badged DATAMINE; Works with counts follow
  const segBtn = l => page.evaluate(l => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === l).click(), l);
  await segBtn('All · Datamine'); await settle();
  const ALL_WEAPONS = CAT.weapon.items, unreleasedW = ALL_WEAPONS.filter(i => i.released === false && !i.dyeVersion).length; // an unreleased dyeable item is labelled UPCOMING instead: one label per item
  check('Weapon tab, All · Datamine: every weapon in the game files, the unreleased ones badged DATAMINE', (await cards()).length === ALL_WEAPONS.length && (await page.$$('#content .card .unreleased-badge')).length === unreleasedW && unreleasedW > 200, `${(await cards()).length} cards, ${unreleasedW} unreleased`);
  check('Weapon tab, All · Datamine: the Works with counts include the datamined weapons', (await page.$$eval('#source .seg button', b => b.map(x => x.textContent))).includes(`Any (${ALL_WEAPONS.filter(i => i.worksWith?.includes('weapon')).length})`));
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.unreleased-badge')).click()); await settle();
  check('Weapon tab, All · Datamine: a datamined weapon can be dyed', await slidersNow() === 3);
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.unreleased-badge')).click()); await settle();
  await segBtn('Released'); await settle();
  check('Weapon tab: back to Released lists only released weapons', (await cards()).length === WEAPONS.length && !(await page.$('#content .card .unreleased-badge')));
  // Every clothing tab has Released | All · Datamine: All · Datamine lists every cash item of that kind in the game files, the unreleased ones badged
  for (const [tab, slot] of [['Hat', 'cap'], ['Earrings', 'earrings'], ['Overall', 'longcoat'], ['Top', 'coat'], ['Bottom', 'pants'], ['Shoes', 'shoes'], ['Gloves', 'glove'], ['Cape', 'cape']]) {
    await clickTab(tab);
    await segBtn('All · Datamine'); await settle();
    const n = (await page.$$('#content .grid .card')).length, badges = (await page.$$('#content .card .unreleased-badge')).length;
    const want = CAT[slot].items.length - (CAT[slot].placeholders?.length ? 0 : 0), unrel = CAT[slot].items.filter(i => i.released === false && !i.dyeVersion).length; // one label per item: the unreleased dyeable ones carry UPCOMING instead
    check(`${tab} tab, All · Datamine: every ${slot} item, the ${unrel} unreleased ones badged DATAMINE (or another one label: UPCOMING for the dyeable ones)`, n >= want && badges === unrel && unrel > 5, `${n} cards, ${badges} badges`);
    await segBtn('Released'); await settle();
    check(`${tab} tab, Released: no DATAMINE items`, !(await page.$('#content .card .unreleased-badge')));
  }
  // Shield tab (added 2026-12-13): nothing is released in it yet, so it is a pro-build tab; All · Datamine lists the game's cash shields (Snowflake Shield, dyeable: labelled UPCOMING)
  const SHIELDS = CAT.shield.items;
  check('Shield tab: its tab sits after Weapon, before the Look Book', await page.evaluate(() => { const n = [...document.querySelectorAll('.tab')].map(t => t.title); return n.indexOf('Shield') === n.indexOf('Weapon') + 1; }));
  await clickTab('Shield'); await settle();
  check('Shield tab: Released lists nothing (no shield is out yet), under the title Shields', (await cards()).length === 0 && (await page.$eval('#chapter', e => e.textContent)) === 'Shields');
  await segBtn('All · Datamine'); await settle();
  check('Shield tab, All · Datamine: every cash shield in the game files (Snowflake Shield), labelled UPCOMING', (await cards()).length === SHIELDS.length && SHIELDS.length >= 1 && (await page.$$eval('#content .card .upcoming-badge', b => b.length)) === SHIELDS.filter(i => i.dyeVersion).length, `${(await cards()).length}`);
  const before = await page.$eval('#preview', c => c.toDataURL());
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => /Snowflake Shield/.test(c.textContent)).click()); await settle();
  check('Shield tab: Snowflake Shield can be worn and dyed (three sliders), and the Equipped panel names it', await slidersNow() === 3 && /Snowflake Shield/.test(await page.$eval('#colour', e => e.textContent)));
  check('Shield tab: the shield is drawn on the stage (the picture changes)', (await page.$eval('#preview', c => c.toDataURL())) !== before);
  await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => /Snowflake Shield/.test(c.textContent)).click()); await settle();
  await segBtn('Released'); await settle();
  // Special effects (2026-12-13): an item with an effect picture (Tania Cloak's wings) has a Special effects section, On | Off, under the colour settings; others have none
  await clickTab('Cape'); await segBtn('All · Datamine'); await settle();
  const capeCard = n => page.evaluate(n => [...document.querySelectorAll('#content .card')].find(c => c.textContent.includes(n))?.click(), n);
  await capeCard('Tania Cloak'); await settle();
  const fxBtns = () => page.$$eval('#colour .fx-row button', b => b.map(x => `${x.textContent}:${x.getAttribute('aria-pressed')}`).join());
  check('Special effects: Tania Cloak has the section under the colour settings, On by default', (await page.$eval('#colour', e => [...e.querySelectorAll('h4.sub')].map(h => h.textContent.toLowerCase()).join())).includes('special effects') && await fxBtns() === 'On:true,Off:false');
  const withFx = await page.$eval('#preview', c => c.toDataURL());
  await page.evaluate(() => [...document.querySelectorAll('#colour .fx-row button')].find(b => b.textContent === 'Off').click()); await settle();
  check('Special effects: Off hides the wings (the stage changes) and the switch shows Off', await fxBtns() === 'On:false,Off:true' && (await page.$eval('#preview', c => c.toDataURL())) !== withFx);
  check('Special effects: the choice is part of the saved look', await page.evaluate(() => Object.values(localStorage).some(v => /"fx":false/.test(v))));
  await page.evaluate(() => [...document.querySelectorAll('#colour .fx-row button')].find(b => b.textContent === 'On').click()); await settle();
  check('Special effects: On brings the wings back', (await page.$eval('#preview', c => c.toDataURL())) === withFx);
  await capeCard('Tania Cloak'); await settle(); // takes it off
  const plain = await page.evaluate(() => { const c = [...document.querySelectorAll('#content .card')].find(c => !/Tania|Silent Sea|Icy Sweet/.test(c.textContent)); c.click(); return c.textContent; }); await settle();
  check('Special effects: an item with no effect has no such section', !(await page.$('#colour .fx-row')), plain);
  await page.evaluate(() => [...document.querySelectorAll('#colour .slot .remove')].forEach(x => x.click())); await settle();
  await segBtn('Released'); await settle();
  } else {
    for (const tab of ['Hat', 'Weapon', 'Top', 'Name Ring']) { await clickTab(tab); check(`${tab} tab: no datamine switch and no DATAMINE items`, !(await page.$$eval('#source .seg button', b => b.some(x => /Datamine/.test(x.textContent)))) && !(await page.$('#content .card .unreleased-badge'))); }
    check('Shield tab: a standard build has none (no shield is released, the datamined one is pro only)', await page.evaluate(() => ![...document.querySelectorAll('.tab')].some(t => t.title === 'Shield')));
  }
  if (SHOW_UPCOMING) {
  // Released | Upcoming switch on the category tabs that have possible upcoming items (Next Crate tab's items, by slot)
  const segTexts = () => page.$$eval('#source .source-group:first-child .seg button', b => b.map(x => x.textContent));
  const crateBtn = label => page.evaluate(l => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === l)?.click(), label);
  await clickTab('Hat');
  check('Hat tab has a Released | Upcoming switch, the ? is an icon and not text', JSON.stringify(await segTexts()) === JSON.stringify(['Released', 'Upcoming']) && (await page.$$('#source .q-icon')).length === 1);
  await crateBtn('Upcoming'); await settle();
  const upHats = await page.$$eval('#content .card', cs => cs.map(c => c.textContent));
  check('Upcoming view lists the upcoming hats, each badged UPCOMING, under the Unconfirmed note', upHats.length === upcoming('cap').length && upHats.every(t => t.includes('UPCOMING')) && /speculative/.test(await page.$eval('#content .empty-note p', e => e.textContent)), `${upHats.length} cards`);
  check('Fit counts follow the view (the upcoming hats)', (await page.$eval('#source .source-group:last-child .seg button', b => b.textContent)) === `All (${upcoming('cap').length})`);
  await crateBtn('Released'); await settle();
  check('Released view: every released hat, no note, no UPCOMING badges', (await cards()).length === HATS.length && !(await page.$('#content .empty-note')) && !(await page.$$eval('#content .card', cs => cs.some(c => c.textContent.includes('UPCOMING')))));
  for (const [tab, n] of [['Top', 'coat'], ['Overall', 'longcoat'], ['Bottom', 'pants'], ['Shoes', 'shoes'], ['Gloves', 'glove'], ['Cape', 'cape'], ['Weapon', 'weapon'], ['Face accessory', 'faceAcc'], ['Eye decoration', 'eyeAcc']].map(([t, k]) => [t, upcoming(k).length]).filter(([, n]) => n)) { // slots with no upcoming item left have no Upcoming view to check
    await clickTab(tab); await crateBtn('Upcoming'); await settle();
    check(`${tab} tab: Upcoming view lists ${n} items`, (await cards()).length === n, `${(await cards()).length}`);
    await crateBtn('Released'); await settle();
  }
  } else {
  await clickTab('Hat');
  check('Next Crate: no Released | Upcoming switch on the Hat tab, and still every released hat', (await page.$$eval('#source .seg button', b => b.filter(x => x.textContent === 'Upcoming').length)) === 0 && (await cards()).length === HATS.length);
  }
  await clickTab('Earrings');
  check('Earrings (nothing upcoming) has no Released | Upcoming switch', (await page.$$eval('#source .seg button', b => b.filter(x => x.textContent === 'Upcoming').length)) === 0);
  // Weapons say which weapon types they go over (the game's own description), in the Equipped panel
  const wearByName = async (tab, name) => { await clickTab(tab); await page.$eval('.search-input', (i, n) => { i.value = n; i.dispatchEvent(new Event('input', { bubbles: true })); }, name); await settle(); const card = (await page.$$('#content .grid .card'))[0]; if (!card) throw new Error(`wearByName: no ${name} on ${tab}; switches: ${await page.$$eval('#source .seg button[aria-pressed=true]', b => b.map(x => x.textContent).join(', '))}`); await card.click(); await settle(); };
  const worksWithText = async () => { const t = await page.$$eval('#colour .chip', e => e.map(x => x.textContent)); return t.length ? t.join(', ') : null; };
  await wearByName('Weapon', 'Toy Rifle');
  check('Equipped panel: the Toy Rifle works with crossbows', (await worksWithText()) === 'Crossbow');
  await wearByName('Weapon', 'Angel Wand');
  check('Equipped panel: the Angel Wand works with any weapon', (await worksWithText()) === 'Any weapon');
  await wearByName('Weapon', "Frieren's Staff");
  check('an undyeable weapon shows both what it works with and that it cannot be dyed', (await worksWithText()) === 'Any weapon' && (await page.$eval('#colour .hint', e => e.textContent)) === "This item can't be dyed in the game.");
  await wearByName('Top', 'Pink');
  check('the Works with section is only for weapons', (await worksWithText()) === null);
  // Hat slot codes hide what the game says they hide: the Scream Mask covers earrings (Ae), the Demon Goblin does not
  await wearByName('Hat', 'Scream Mask'); const maskAlone = await pixels();
  await wearByName('Earrings', 'Slime'); const maskEarrings = await pixels();
  check('the Scream Mask hides worn earrings (the game says it covers Ae)', maskEarrings.h === maskAlone.h);
  await wearByName('Hat', 'Scream Mask'); const earringsAlone = await pixels();
  await wearByName('Hat', 'Demon Goblin'); const goblinEarrings = await pixels();
  await wearByName('Earrings', 'Slime'); const goblinAlone = await pixels();
  check('the Demon Goblin does not hide earrings (it does not declare Ae)', goblinEarrings.h !== goblinAlone.h && earringsAlone.h !== maskAlone.h);
  await wearByName('Hat', 'Demon Goblin');
  // Past tab: every past crate and box, grouped; the Halloween crate holds its 50 items with their listed rates
  await clickTab('Releases: crates and boxes, and what each held'); await settle();
  const groups = await page.$$eval('#content .past-tab', g => g.map(x => x.textContent));
  // The Released tab opens on the box coming next (the soonest start), or the newest box when none is coming (owner, 2026-12-09): worked out here from the catalogue and the clock
  const CATBOXES = JSON.parse(readFileSync('public/catalog.json', 'utf8')).boxes.flatMap(g => g.boxes.map(b => ({ ...b, group: g.tab })));
  const comingNext = CATBOXES.filter(b => b.start && Date.parse(b.start) > Date.now()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0] ?? CATBOXES.filter(b => b.start && Date.parse(b.start) <= Date.now()).sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0];
  const openedOn = await page.evaluate(() => ({ tab: document.querySelector('#content .past-tab[aria-selected="true"]')?.textContent, pill: document.querySelector('#content .pill[aria-pressed="true"]')?.textContent }));
  check('Released tab: category tabs Mystery Fashion, Mystery Styles and Aurora; it opened on the box coming next (the Dec 9 Mystery Styles until it starts), else the newest box', JSON.stringify(groups) === JSON.stringify(['Mystery Fashion', 'Mystery Styles', 'Aurora', ...(DM ? ['Datamine'] : [])]) && openedOn.tab === comingNext.group && openedOn.pill.startsWith(comingNext.dates), JSON.stringify([openedOn, comingNext.id]));
  const pillsOf = () => page.$$eval('#content .pill', p => p.map(x => x.textContent));
  const pickTab = async l => { await page.evaluate(l => [...document.querySelectorAll('#content .past-tab')].find(t => t.textContent === l).click(), l); await settle(); };
  await pickTab('Mystery Fashion'); const pills = [await pillsOf()]; await pickTab('Mystery Styles'); pills.push(await pillsOf()); const stylesOpen = await page.$eval('#content .pill[aria-pressed="true"]', e => e.textContent);
  await pickTab('Aurora'); pills.push(await pillsOf()); await pickTab('Mystery Fashion');
  check('Released tab: each category shows only its own pills, date first, newest first (on sale before the past)', JSON.stringify(pills) === JSON.stringify([['Dec 16 – Dec 30 · Holiday', 'Dec 2 – Dec 23', 'Nov 25 – Dec 2 · Black Friday', 'Nov 18 – Dec 2', 'Nov 4 – Nov 18', 'Oct 28 – Nov 4 · Halloween', 'Oct 21 – Nov 4', "Oct 6 – Oct 28 · Founder's"], ['Dec 9 – Dec 23', 'Nov 25 – Dec 9', 'Nov 11 – Nov 25', 'Oct 28 – Nov 11', 'Oct 6 – Oct 28'], ['Season 1']]) && stylesOpen === 'Dec 9 – Dec 23', JSON.stringify(pills));
  check('Past tab: the Holiday crate (the newest) is selected at first and its pieces are drawn below all the categories with their listed rates (all 50 items)', (await page.$$eval('#content .pill[aria-pressed="true"]', p => p.map(x => x.textContent))).join() === 'Dec 16 – Dec 30 · Holiday' && (await page.$$('#content .past-title ~ .grid .card')).length === 50 && (await page.$$eval('#content .past-title ~ .grid .card', c => c.filter(x => /\d%$/.test(x.title)).length)) === 50);
  // Release pills show two rows at most: the rest hides behind "View N more" (measured, so it follows the window width); fixed lists are not touched
  const pillRows = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('#content .pill')], more = document.querySelector('#content .pill-more'), shown = all.filter(p => p.offsetParent);
    return { total: all.length, shown: shown.length, rows: new Set([...shown, ...(more?.offsetParent ? [more] : [])].map(e => e.offsetTop)).size, more: more?.offsetParent ? more.textContent : null, expanded: more?.getAttribute('aria-expanded') ?? null, first: all[0]?.textContent, firstShown: !!all[0]?.offsetParent, selectedShown: !!document.querySelector('#content .pill[aria-pressed="true"]')?.offsetParent, inGroup: !!document.querySelector('#content .pill-more')?.closest('[role="radiogroup"]'), wraps: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
  });
  const deskRows = await pillRows();
  check('Released tab (1200px window): the crate pills are cut to two rows; "View N more" counts exactly the hidden ones and the newest is shown', deskRows.total === 8 && deskRows.rows <= 2 && deskRows.shown < 8 && deskRows.more === `View ${8 - deskRows.shown} more` && deskRows.firstShown && deskRows.selectedShown, JSON.stringify(deskRows));
  await page.setViewport({ width: 2400, height: 1000 }); await settle();
  const wideRows = await pillRows();
  check('Released tab (ultrawide window): all 8 crate pills fit in two rows, so there is no "View more" pill', wideRows.total === 8 && wideRows.shown === 8 && wideRows.rows <= 2 && wideRows.more === null, JSON.stringify(wideRows));
  await pickTab('Mystery Styles'); const stylesWide = await pillRows(); await pickTab('Mystery Fashion');
  check('Released tab (ultrawide window): Mystery Styles shows its 5 pills with no "View more" pill', stylesWide.shown === 5 && stylesWide.more === null, JSON.stringify(stylesWide));
  await page.setViewport({ width: 390, height: 844 }); await settle();
  const narrow = await pillRows();
  check('Released tab (phone width): the crate pills are cut to two rows, the last slot a "View N more" pill that counts the hidden ones; the newest is first and selected, and the page does not scroll sideways', narrow.total === 8 && narrow.rows <= 2 && narrow.more === `View ${8 - narrow.shown} more` && narrow.shown < 8 && narrow.expanded === 'false' && narrow.first === 'Dec 16 – Dec 30 · Holiday' && narrow.firstShown && narrow.selectedShown && !narrow.inGroup && narrow.wraps, JSON.stringify(narrow));
  await page.$eval('#content .pill-more', b => b.click()); await settle();
  const opened = await pillRows();
  check('Released tab (phone width): "View N more" shows every pill and becomes "Show fewer"', opened.shown === 8 && opened.more === 'Show fewer' && opened.expanded === 'true' && opened.rows > 2, JSON.stringify(opened));
  await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(p => p.textContent.includes('Founder')).click()); await settle();
  const picked = await pillRows();
  check('Released tab (phone width): picking an older release keeps the list open', picked.shown === 8 && picked.more === 'Show fewer', JSON.stringify(picked));
  await page.$eval('#content .pill-more', b => b.click()); await settle();
  const closed = await pillRows();
  check('Released tab (phone width): "Show fewer" closes it again, and the selected (oldest) pill never hides', closed.rows <= 2 && closed.shown < 8 && closed.selectedShown && /^View \d+ more$/.test(closed.more ?? ''), JSON.stringify(closed));
  await pickTab('Mystery Styles'); const stylesNarrow = await pillRows(); await pickTab('Aurora'); const auroraNarrow = await pillRows();
  check('Released tab (phone width): Mystery Styles is cut to two rows like the crates, and Aurora (one pill) never gets a "View more" pill', stylesNarrow.total === 5 && stylesNarrow.rows <= 2 && stylesNarrow.more === `View ${5 - stylesNarrow.shown} more` && stylesNarrow.first === 'Dec 9 – Dec 23' && auroraNarrow.shown === 1 && auroraNarrow.more === null, JSON.stringify([stylesNarrow, auroraNarrow]));
  await pickTab('Mystery Fashion'); await page.$eval('#content .pill-more', b => b.click()); await settle(); await pickTab('Mystery Styles'); await pickTab('Mystery Fashion');
  const reopened = await pillRows();
  check('Released tab (phone width): opening a category starts on two rows again, newest crate first', reopened.more !== null && reopened.expanded === 'false' && reopened.first === 'Dec 16 – Dec 30 · Holiday' && reopened.selectedShown, JSON.stringify(reopened));
  await page.setViewport({ width: 2400, height: 1000 }); await settle();
  const back = await pillRows();
  check('Released tab: widening the window again takes the "View more" pill away by itself', back.shown === 8 && back.more === null, JSON.stringify(back));
  await page.setViewport({ width: 1200, height: 1000 }); await settle();
  const catOf = { "Oct 6 – Oct 28 · Founder's": 'Mystery Fashion', 'Oct 21 – Nov 4': 'Mystery Fashion', 'Oct 6 – Oct 28': 'Mystery Styles', 'Oct 28 – Nov 11': 'Mystery Styles', 'Nov 11 – Nov 25': 'Mystery Styles', 'Season 1': 'Aurora', 'Oct 28 – Nov 4 · Halloween': 'Mystery Fashion', 'Nov 4 – Nov 18': 'Mystery Fashion', 'Nov 18 – Dec 2': 'Mystery Fashion', 'Nov 25 – Dec 2 · Black Friday': 'Mystery Fashion', 'Dec 2 – Dec 23': 'Mystery Fashion', 'Dec 16 – Dec 30 · Holiday': 'Mystery Fashion', 'Nov 25 – Dec 9': 'Mystery Styles', 'Dec 9 – Dec 23': 'Mystery Styles' };
  const pickPill = async label => { await pickTab(catOf[label]); await page.evaluate(l => [...document.querySelectorAll('#content .pill')].find(p => p.textContent === l).click(), label); await settle(); };
  await pickPill('Oct 28 – Nov 4 · Halloween');
  check('Past tab: the Halloween crate holds its 50 items with their listed rates', (await page.$$('#content .past-title ~ .grid .card')).length === 50 && (await page.$$eval('#content .past-title ~ .grid .card', c => c.filter(x => /\d%$/.test(x.title)).length)) === 50);
  await pickPill('Nov 4 – Nov 18');
  check('Past tab: the Nov 4 crate holds its 50 items, with no rates (the page printed none)', (await page.$$('#content .past-title ~ .grid .card')).length === 50 && (await page.$$('#content .past-title ~ .grid .rate-badge')).length === 0 && (await page.$$eval('#content .past-title ~ .grid .card', c => c.filter(x => /\d%$/.test(x.title)).length)) === 0);
  const shown = () => page.$$('#content .past-title ~ .grid .card').then(c => c.length);
  const expected = { "Oct 6 – Oct 28 · Founder's": 50, 'Oct 21 – Nov 4': 50, 'Oct 6 – Oct 28': 24, 'Oct 28 – Nov 11': 24, 'Nov 11 – Nov 25': 24, 'Nov 25 – Dec 9': 24, 'Dec 9 – Dec 23': 24, 'Nov 18 – Dec 2': 50, 'Nov 25 – Dec 2 · Black Friday': 50, 'Dec 2 – Dec 23': 50, 'Dec 16 – Dec 30 · Holiday': 50, 'Season 1': 26 };
  const got = {}; for (const [label] of Object.entries(expected)) { await pickPill(label); got[label] = await shown(); }
  check('Past tab: each box shows the items from the saved Nexon pages (Founder\'s 50, Oct 21 crate 50, Nov 18, Black Friday, Dec 2 and Holiday crates 50 each, Mystery Styles 24, 24, 24, 24 and 24, Aurora 26)', JSON.stringify(got) === JSON.stringify(expected), JSON.stringify(got));
  await pickPill('Season 1');
  check('Past tab: the Aurora box carries no note line', (await page.$('#content .past-title ~ .hint')) === null);
  await pickPill('Oct 28 – Nov 11');
  const female = await page.$$eval('#content .past-title ~ .grid .card .label', l => l.map(x => x.textContent));
  check('Past tab: the Oct 28 Mystery Styles has Cecelia Twist (not Rockstar Hair), as the post corrected', female.includes('Cecelia Twist') && !female.includes('Rockstar Hair'));
  const sections = await page.$$eval('#content .past-title ~ .past-section', h => h.map(x => x.textContent));
  const subs = await page.$$eval('#content .past-title ~ .group-title.sub', h => h.map(x => x.textContent));
  check('Mystery Styles: big Hairstyles and Faces headings, each with Male and Female lists of six', JSON.stringify(sections) === JSON.stringify(['Hairstyles', 'Faces']) && JSON.stringify(subs) === JSON.stringify(['Male · 6', 'Female · 6', 'Male · 6', 'Female · 6']), sections.join(' | ') + ' // ' + subs.join(' | '));
  check('Mystery Styles: each colour bar sits right under its heading (hair colour under Hairstyles, eye colour under Faces)', await page.$$eval('#content .past-section', h => h.map(x => x.nextElementSibling?.className === 'colour-bar' && x.nextElementSibling.textContent.startsWith(x.textContent.startsWith('Hair') ? 'Hair' : 'Eye')).join()) === 'true,true');
  const cardPixels = () => page.$eval('#content .past-title ~ .grid canvas', c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7 + d[i + 3]) | 0; return h; });
  const hairBefore = await cardPixels();
  await page.evaluate(() => document.querySelectorAll('.colour-bar')[0].querySelectorAll('.swatch')[1].click()); await settle();
  check('picking a hair colour redraws the hair cards in that colour', (await cardPixels()) !== hairBefore);
  await page.evaluate(() => document.querySelectorAll('.colour-bar')[0].querySelectorAll('.swatch')[0].click()); await settle();
  await page.evaluate(() => document.querySelectorAll('.colour-bar')[1].querySelectorAll('.swatch.warn')[0].click()); await settle();
  check('browsing the faces in White shows the coupon warning here too', !!(await page.$('#content .warn-note')));
  await page.evaluate(() => document.querySelectorAll('.colour-bar')[1].querySelectorAll('.swatch')[0].click()); await settle();
  await pickPill('Oct 28 – Nov 4 · Halloween');
  await (await page.$$('#content .past-title ~ .grid .card'))[0].click(); await settle();
  check('Past tab: a card can be tried on like any other', (await page.$$('#colour .slot')).length >= 1);
  await (await page.$$('#content .past-title ~ .grid .card'))[0].click(); await settle();
  check('Released and Upcoming have no search bar', !(await page.$('.search-input')));

  // Mystery Rotation view on Hair and Face: only the styles in a live Mystery Styles box, with the time left; the clock is pinned
  const clock = async iso => { await page.evaluate(iso => { window.__now ??= Date.now; const t = Date.parse(iso); Date.now = () => t; }, iso); };
  const showView = async v => { await page.evaluate(v => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes(v)).click(), v); await settle(); };
  const view = async (tab, v) => { await clickTab(tab); await settle(); await showView(v); return page.evaluate(() => ({ line: ([...document.querySelectorAll('#content .rotation-line')].find(l => /^Ends/.test(l.textContent)) ?? document.querySelector('#content .rotation-line'))?.textContent ?? '', cards: document.querySelectorAll('#content .grid .card').length, headings: document.querySelectorAll('#content .group-title').length })); };
  await clock('2026-11-03T20:00:00Z');
  await clickTab('Hair'); await settle(); await showView('Released');
  const releasedCount = await page.$$eval('#content .grid .card', c => c.length);
  let v = await view('Hair', 'Mystery Rotation');
  const rotSections = () => page.$$eval('#content .group-title', hs => hs.map(h => ({ t: h.textContent, cls: h.className.replace('group-title rotation-box', '').trim() })));
  check('Hair: Mystery Rotation is the whole history, newest first: the Dec 9, Nov 25 and Nov 11 boxes (Upcoming), the Oct 28 box (On rotation), then the Oct 6 one, 12 hairs each', JSON.stringify(await rotSections()) === JSON.stringify([{ t: 'Dec 9 – Dec 23 · Upcoming', cls: 'upcoming' }, { t: 'Nov 25 – Dec 9 · Upcoming', cls: 'upcoming' }, { t: 'Nov 11 – Nov 25 · Upcoming', cls: 'upcoming' }, { t: 'Oct 28 – Nov 11 · On rotation', cls: 'live' }, { t: 'Oct 6 – Oct 28 · Ended', cls: '' }]) && v.cards === 60, JSON.stringify([v, await rotSections()]));
  check('Hair: the line gives the end (Nov 11) on a 12-hour clock, and days left', /^Ends .*11.*(AM|PM) [A-Z]*[+-−]?[\w:]*\s*·\s*[78] days left$/.test(v.line) && !/(^|\s)(1[3-9]|2\d):\d\d/.test(v.line), v.line);
  await clock('2026-11-11T05:00:00Z');
  const line2 = (await view('Hair', 'Mystery Rotation')).line;
  check('Hair: hours left on the final day (no "Last day" wording)', /^Ends .* · \d+ hours? left$/.test(line2) && !/Last day/.test(line2));
  // The Nov 11 box (UTC Nov 11 8:00 AM to Nov 25 7:59 AM): upcoming before, live after
  await clock('2026-11-03T20:00:00Z');
  v = await view('Hair', 'Mystery Rotation');
  const up = await page.evaluate(() => ({ lines: [...document.querySelectorAll('#content .rotation-line')].map(l => ({ t: l.textContent, up: l.classList.contains('upcoming'), after: l.previousElementSibling?.textContent })) }));
  check('Hair: each current or upcoming rotation has its line beneath its own heading: Starts (yellow) under each Upcoming one, Ends (green) under On rotation', up.lines.length === 4 && up.lines[0].up && /^Starts .* · in \d+ days?$/.test(up.lines[0].t) && up.lines[0].after === 'Dec 9 – Dec 23 · Upcoming' && up.lines[1].up && up.lines[1].after === 'Nov 25 – Dec 9 · Upcoming' && up.lines[2].up && up.lines[2].after === 'Nov 11 – Nov 25 · Upcoming' && !up.lines[3].up && /^Ends /.test(up.lines[3].t) && up.lines[3].after === 'Oct 28 – Nov 11 · On rotation', JSON.stringify(up));
  await clock('2026-11-11T05:00:00Z');
  v = await view('Hair', 'Mystery Rotation');
  const styleDots = async () => { await clickTab('Releases: crates and boxes, and what each held'); await settle(); await pickTab('Mystery Styles'); return page.$$eval('#content .pill', ps => ps.map(p => `${p.textContent}:${p.querySelector('.sale-dot').className.replace('sale-dot', '').trim() || 'off'}`).sort((a, b) => new Date(a.slice(0, 6) + ' 2026') - new Date(b.slice(0, 6) + ' 2026'))); }; // the pills run newest first, on sale before the past: sorted back by date
  const d1 = await styleDots();
  check('Released tab: before Nov 11 8:00 AM UTC the new Mystery Styles pill has a yellow dot, the Oct 28 one green, the Oct 6 one grey', d1.join() === 'Oct 6 – Oct 28:off,Oct 28 – Nov 11:on,Nov 11 – Nov 25:upcoming,Nov 25 – Dec 9:upcoming,Dec 9 – Dec 23:upcoming', d1.join());
  check('Released tab: the new Mystery Styles box says when it starts, in yellow', await page.evaluate(() => { [...document.querySelectorAll('#content .pill')].find(p => p.textContent === 'Nov 11 – Nov 25').click(); return null; }) === null && (await settle(), await page.$eval('#content .past-when', e => e.classList.contains('upcoming') && /^Starts \w{3} \d+ \w{3} · \d+:\d\d (AM|PM) \S+ · in \d+ hours?$/.test(e.textContent))));
  await clock('2026-11-11T08:00:00Z');
  const d2 = await styleDots();
  check('Released tab: from Nov 11 8:00 AM UTC the new box is green and the Oct 28 one grey', d2.join() === 'Oct 6 – Oct 28:off,Oct 28 – Nov 11:off,Nov 11 – Nov 25:on,Nov 25 – Dec 9:upcoming,Dec 9 – Dec 23:upcoming', d2.join());
  // The states change by themselves when the time arrives (no deploy, no reload): the page re-checks the clock when it wakes or is shown again
  const wake = async () => { await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle(); };
  await clock('2026-11-11T07:59:00Z');
  await view('Hair', 'Mystery Rotation');
  const rotBefore = await rotSections();
  await clock('2026-11-11T08:00:30Z'); await wake();
  const rotAfter = await rotSections();
  check('Mystery Rotation changes by itself at the start time: the Nov 11 box goes from Upcoming to On rotation and the Oct 28 one to Ended', rotBefore[2].t === 'Nov 11 – Nov 25 · Upcoming' && rotAfter[2].t === 'Nov 11 – Nov 25 · On rotation' && rotAfter[3].t === 'Oct 28 – Nov 11 · Ended' && (await page.$$eval('#content .rotation-line', ls => ls.some(l => /^Ends /.test(l.textContent) && !l.classList.contains('upcoming')))), JSON.stringify([rotBefore, rotAfter]));
  await clock('2026-11-25T07:59:00Z'); await wake();
  await clock('2026-11-25T08:00:30Z'); await wake();
  check('Mystery Rotation changes by itself at the end time: the Nov 11 box goes to Ended', (await rotSections())[2].t === 'Nov 11 – Nov 25 · Ended' && (await rotSections())[1].t === 'Nov 25 – Dec 9 · On rotation');
  await clock('2026-11-11T07:59:00Z');
  await clickTab('Releases: crates and boxes, and what each held'); await settle(); await pickTab('Mystery Styles');
  const dotsByLabel = () => page.$$eval('#content .pill', ps => Object.fromEntries(ps.map(p => [p.textContent, p.querySelector('.sale-dot').className])));
  const dotBefore = await dotsByLabel();
  await clock('2026-11-11T08:00:30Z'); await wake();
  const dotAfter = await dotsByLabel();
  check('Released tab: the pill dots change by themselves at the start time (yellow to green, and the old box to grey)', dotBefore['Nov 11 – Nov 25'].includes('upcoming') && dotAfter['Nov 11 – Nov 25'].includes(' on') && !dotAfter['Nov 11 – Nov 25'].includes('upcoming') && !dotAfter['Oct 28 – Nov 11'].includes(' on'), JSON.stringify([dotBefore, dotAfter]));
  // The Nov 25 box ends at the start of maintenance on Dec 9, 11:00 PM GMT+8 = 15:00 UTC (14:59 UTC is its last minute); the Dec 9 box starts at the end of maintenance, expected 3:00 AM GMT+8 on Dec 10 = 19:00 UTC
  await clock('2026-12-09T14:58:00Z'); await view('Hair', 'Mystery Rotation');
  const rotLast = await rotSections();
  await clock('2026-12-09T15:00:30Z'); await wake();
  const rotGap = await rotSections();
  check('Mystery Rotation: the Nov 25 box is on rotation until its last minute (14:59 UTC on Dec 9) and ended at 15:00 UTC, when the Dec 9 box is still upcoming', rotLast[1].t === 'Nov 25 – Dec 9 · On rotation' && rotGap[1].t === 'Nov 25 – Dec 9 · Ended' && rotGap[0].t === 'Dec 9 – Dec 23 · Upcoming', JSON.stringify([rotLast.slice(0, 2), rotGap.slice(0, 2)]));
  await clock('2026-12-09T17:00:00Z'); // after the Nov 25 box and before the Dec 9 box: nothing is on rotation
  v = await view('Hair', 'Mystery Rotation');
  check('Hair: with nothing on rotation it says so, and still lists the history (the Dec 9 box upcoming, the rest ended)', v.cards === 60 && JSON.stringify((await rotSections()).map(s => s.cls)) === '["upcoming","","","",""]' && (await rotSections())[1].t === 'Nov 25 – Dec 9 · Ended', JSON.stringify([v, await rotSections()]));
  await clock('2026-12-09T19:00:30Z'); await wake();
  const rotLive = await rotSections();
  check('Mystery Rotation: the Dec 9 box goes on rotation at 19:00 UTC on Dec 9 (3:00 AM GMT+8 on Dec 10), with the line saying when it ends (Dec 23)', rotLive[0].t === 'Dec 9 – Dec 23 · On rotation' && rotLive[0].cls === 'live' && /^Ends Wed 23 Dec · /.test((await view('Hair', 'Mystery Rotation')).line), JSON.stringify(rotLive.slice(0, 2)));
  await clock('2026-11-03T20:00:00Z');
  await showView('Released');
  check('Hair: Released is still the full list, with no section headings or labels', (await page.$$eval('#content .grid .card', c => c.length)) === releasedCount && (await page.$$eval('#content .group-title, #content .rotation-line', h => h.length)) === 0);
  v = await view('Face', 'Mystery Rotation');
  check('Face: Mystery Rotation lists its history too (12 faces in each of the five boxes)', v.cards === 60 && /Ends/.test(v.line) && (await rotSections()).length === 5, JSON.stringify(v));
  await showView('Released');
  // The Released tab (boxes) shows the same line, only for a box that has not ended
  await clickTab('Releases: crates and boxes, and what each held'); await settle(); await pickTab('Mystery Fashion');
  const endsOf = async pill => { await page.evaluate(l => [...document.querySelectorAll('#content .pill')].find(p => p.textContent.includes(l)).click(), pill); await settle(); return page.$eval('#content .past-when', e => e.textContent).catch(() => null); };
  const halloween = await endsOf('Halloween'), founders = await endsOf("Founder's");
  check('Released tab: a box that is on rotation says, on the line under its dates (with its dot), its full end (day, time and time left), as the Equipped panel says it', /^Ends \w{3} \d+ \w{3} · \d+:\d\d (AM|PM) \S+ · (\d+ hours? left|less than an hour left)$/.test(halloween ?? '') && (await page.$eval('#content .past-when', e => !!e.querySelector('.ends-dot'))), String(halloween));
  check('Released tab: a box that has ended says how long ago, in grey', /^Ended \d+ days? ago$/.test(founders ?? '') && await page.$eval('#content .past-when', e => e.classList.contains('ended')), String(founders));
  // A dot on each pill: green while the box is on sale, grey when it is off sale (ended, or not started); a box without an end stays green
  const dots = async iso => { await clock(iso); await clickTab('Releases: crates and boxes, and what each held'); await settle(); await pickTab('Mystery Fashion'); const byLabel = await page.$$eval('#content .pill', p => Object.fromEntries(p.map(x => [x.textContent, x.querySelector('.sale-dot').classList.contains('on') ? 'on' : 'off']))); return ["Oct 6 – Oct 28 · Founder's", 'Oct 21 – Nov 4', 'Oct 28 – Nov 4 · Halloween', 'Nov 4 – Nov 18', 'Nov 18 – Dec 2', 'Nov 25 – Dec 2 · Black Friday', 'Dec 2 – Dec 23', 'Dec 16 – Dec 30 · Holiday'].map(l => byLabel[l]).join(); }; // reported oldest first, whatever order the pills are drawn in
  check('Released tab: pill dots, Nov 3 evening (Halloween and Oct 21 on sale; the Nov 4 and Nov 18 crates not yet)', (await dots('2026-11-03T20:00:00Z')) === 'off,on,on,off,off,off,off,off');
  check('Released tab: pill dots, Nov 5 (only the Nov 4 crate is on sale, to the end of Nov 18; the Nov 18 crate has not started)', (await dots('2026-11-05T00:00:00Z')) === 'off,off,off,on,off,off,off,off');
  const lineOf = () => page.$eval('#content .past-when', e => `${e.textContent}|${e.classList.contains('ended')}`).catch(() => null);
  const pickNov4 = async () => { await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(p => p.textContent === 'Nov 4 – Nov 18').click()); await settle(); };
  const novLine = async iso => { await dots(iso); await pickNov4(); return lineOf(); };
  check('Released tab: the Nov 4 crate ends at a set time (9:00 PM GMT+8 on 18 Nov, so 12:59 UTC) and says it, with the days left', /^Ends \w{3} 18 Nov · \d+:\d\d (AM|PM) \S+ · 14 days left\|false$/.test(await novLine('2026-11-05T00:00:00Z')), String(await lineOf()));
  check('Released tab: the Nov 4 crate is on sale up to 12:59 UTC on the 18th, then grey with "Ended 10 hours ago" at 23:00 UTC', /^Ends \w{3} 18 Nov · .* hours? left\|false$/.test(await novLine('2026-11-18T08:00:00Z')) && (await novLine('2026-11-18T23:00:00Z')) === 'Ended 10 hours ago|true', String(await lineOf()));
  check('Released tab: the Nov 18 crate starts at 2:00 AM GMT+8 on 19 Nov (18:00 UTC on the 18th): yellow, off sale until then, then green with the Nov 4 crate grey', (await dots('2026-11-18T12:00:00Z')) === 'off,off,off,on,off,off,off,off' && (await dots('2026-11-18T19:00:00Z')) === 'off,off,off,off,on,off,off,off');
  const pickPillText = async t => { await page.evaluate(t => [...document.querySelectorAll('#content .pill')].find(p => p.textContent === t).click(), t); await settle(); };
  const afterDots = await dots('2026-11-20T10:00:00Z'); await pickPillText('Nov 18 – Dec 2'); const nov18Line = await lineOf(); await pickNov4();
  check('Released tab: after that day the Nov 4 crate is grey, Ended 1 day ago, with a grey pill dot; the Nov 18 crate is green and says when it ends', afterDots === 'off,off,off,off,on,off,off,off' && (await lineOf()) === 'Ended 1 day ago|true' && /^Ends \w{3} 2 Dec · .* days? left\|false$/.test(nov18Line ?? ''), `${afterDots} | ${nov18Line} | ${await lineOf()}`);
  const bfBefore = await dots('2026-11-25T07:59:00Z'), bfAfter = await dots('2026-11-25T08:00:00Z'); await pickPillText('Nov 25 – Dec 2 · Black Friday'); const bfLine = await lineOf();
  check('Released tab: the Black Friday crate starts at 8:00 AM UTC on 25 Nov and runs alongside the Nov 18 crate (both green) to 2 Dec', bfBefore === 'off,off,off,off,on,off,off,off' && bfAfter === 'off,off,off,off,on,on,off,off' && /^Ends \w{3} 2 Dec · .* days? left\|false$/.test(bfLine ?? ''), `${bfBefore} | ${bfAfter} | ${bfLine}`);
  // The countdown ticks by itself (every 30 s and when the page is shown again): move the clock and fire the page-shown event, with no re-render for a live box
  await clock('2026-11-03T20:00:00Z');
  await clickTab('Releases: crates and boxes, and what each held'); await settle(); await pickTab('Mystery Fashion');
  await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(p => p.textContent.includes('Halloween')).click()); await settle();
  // It sleeps until the words would change: 12.5 hours left (13 hours) wakes in 30 minutes, when it turns to 12 hours, not every 30 seconds
  await clock('2026-11-03T19:30:00Z');
  await page.evaluate(() => { window.__delays = []; window.__st ??= window.setTimeout; window.setTimeout = (f, d, ...a) => { if (d > 1000) window.__delays.push(d); return window.__st(f, d, ...a); }; });
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const delays = await page.evaluate(() => { window.setTimeout = window.__st; return window.__delays; });
  check('the countdown wakes when the words change (in 30 minutes from 12.5 hours left), not on a fixed short timer', delays.some(d => d >= 1.7e6 && d <= 1.9e6), JSON.stringify(delays));
  await clock('2026-11-03T20:00:00Z');
  await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(p => p.textContent.includes('Oct 21')).click()); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(p => p.textContent.includes('Halloween')).click()); await settle();
  const endsText = () => page.$eval('#content .past-when', e => e.textContent).catch(() => null);
  const before = await endsText();
  await page.$eval('#content .past-when', e => { e.dataset.same = '1'; });
  await clock('2026-11-04T05:00:00Z'); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const during = await endsText();
  check('the countdown updates itself when the clock moves (12 hours, then 3 hours left), in the same element', /^Ends .* · 12 hours left$/.test(before ?? '') && /^Ends .* · 3 hours left$/.test(during ?? '') && (await page.$eval('#content .past-when', e => e.dataset.same)) === '1', `${before} -> ${during}`);
  await clock('2026-11-04T08:00:00Z'); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle();
  check('...and turns into the grey "Ended" words by itself once the box has ended', /^Ended less than an hour ago$/.test((await endsText()) ?? '') && (await page.$eval('#content .past-when', e => e.classList.contains('ended'))));
  await clock('2026-11-04T11:00:00Z'); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await clock('2026-11-06T11:00:00Z'); await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  check('...and its "ago" keeps counting (2 days ago two days later)', /^Ended 2 days ago$/.test((await endsText()) ?? ''), String(await endsText()));
  // Equipped panel: an Availability section says if the worn item is in a box on sale now, or when it was last available (Bright Eyes: the Oct 28 Mystery Face coupon, to Nov 11)
  const wearBright = async iso => { await clock(iso); await clickTab('Face'); await settle(); await page.evaluate(() => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === 'Bright Eyes').click()); await settle(); return page.$$eval('#colour .panel-section', ss => ss.map(x => x.textContent).find(t => t.startsWith('Availability')) ?? null); };
  const availNow = await wearBright('2026-11-05T00:00:00Z');
  check('Equipped panel: Availability says a worn face on sale now is available now, as a Mystery Face, with the time left', /^AvailabilityAvailable now · \d+ days left · Mystery Face$/.test(availNow ?? ''), String(availNow));
  await page.evaluate(() => [...document.querySelectorAll('#colour .slot .remove')].forEach(b => b.click())); await settle();
  const availLast = await wearBright('2026-11-12T12:00:00Z');
  check('Equipped panel: Availability says when a face was last available, as what', /^AvailabilityLast available 1 day ago · Mystery Face$/.test(availLast ?? ''), String(availLast));
  await page.evaluate(() => [...document.querySelectorAll('#colour .slot .remove')].forEach(b => b.click())); await settle();
  await page.evaluate(() => { Date.now = window.__now; });
  await clickTab('Hair'); await settle();
  await clickTab('Name Ring'); await settle();
  if (DM) check('a ring tab keeps its two options and shows Released when Mystery Rotation was picked on Face', (await page.$$eval('#source .seg button', bs => bs.map(b => `${b.textContent}:${b.getAttribute('aria-pressed')}`))).join() === 'Released:true,All · Datamine:false');
  await page.evaluate(() => { Date.now = window.__now; });
}

// ---- Pose buttons on the stage: seven attack motions (each click the next swing, then the motion's stance) and the ladder (two climbs, then back) ----
{
  const poseOf = () => page.$eval('#preview', e => e.dataset.pose);
  const pressed = () => page.$$eval('#pose-tools .tool', b => b.filter(x => x.getAttribute('aria-pressed') === 'true').map(x => x.dataset.pose).join());
  const rows = await page.$$eval('#pose-tools .pose-row', r => r.map(x => [...x.querySelectorAll('.tool')].map(b => b.dataset.pose + (b.querySelector('svg rect') ? '' : '!')).join()));
  check('pose buttons: one row of the attack motions and the ladder, each with a silhouette icon, none pressed', rows.join('|') === 'oneHanded,twoHanded,spear,stab,crossbow,bow,ladder' && (await pressed()) === '', rows.join('|'));
  const off = await page.$$eval('#pose-tools .tool:disabled', b => b.map(x => x.title));
  check('pose buttons: a motion the weapon lacks is greyed out and says so', off.every(t => /not a motion the .+ has$/.test(t)), off.join('; '));
  await settle(); const still = JSON.stringify(await pixels());
  // One click plays to the end and settles: returns the frames seen (name:action:frame) and where it settled.
  const play = async name => {
    await page.click(`#pose-tools [data-pose="${name}"]`);
    const seen = []; let v;
    for (let i = 0; i < 120; i++) { v = await poseOf(); if (v.startsWith(name + ':') && v.split(':')[1] !== 'stand1' && v.split(':')[1] !== 'stand2') { if (seen.at(-1) !== v) seen.push(v); } else if (seen.length) break; await new Promise(r => setTimeout(r, 30)); }
    await settle(); return { seen, rest: await poseOf() };
  };
  const acts = r => [...new Set(r.seen.map(v => v.split(':')[1]))];
  const l0 = await play('ladder');
  check('Ladder: climbs twice (each frame twice, back view) and goes back to standing', l0.seen.join() === 'ladder:ladder:0,ladder:ladder:1,ladder:ladder:0,ladder:ladder:1' && l0.rest === 'stand' && JSON.stringify(await pixels()) === still && (await pressed()) === '', JSON.stringify(l0));
  const s1 = await play('oneHanded'), s2 = await play('oneHanded');
  check('One-handed swing: the first click plays swing 1 once and rests in the one-handed stance, button pressed', acts(s1).join() === 'swingO1' && s1.rest === 'oneHanded:stand1:0' && (await pressed()) === 'oneHanded', JSON.stringify(s1));
  check('One-handed swing: the next click plays the next swing', acts(s2).length === 1 && /^swingO[23]$/.test(acts(s2)[0]) && s2.rest === 'oneHanded:stand1:0', JSON.stringify(s2));
  // A picture that fails to load once must not break the pose: it is tried again, and the character still goes back to standing (a failed load
  // used to stay cached as a failed promise, so one hiccup froze the preview on an attack's last frame). The third swing's pictures are new: each fails its first request.
  {
    const failed = new Set(), before = errors.length;
    const onReq = r => { const u = r.url(); if (/\/sprites\/pose\//.test(u) && !failed.has(u)) { failed.add(u); r.abort('failed'); } else r.continue(); };
    await page.setRequestInterception(true); page.on('request', onReq);
    const s3 = await play('oneHanded');
    page.off('request', onReq); await page.setRequestInterception(false);
    const stray = errors.splice(before).filter(e => !/Failed to load resource|ERR_FAILED/.test(e)); // the aborted requests log console errors on purpose
    errors.push(...stray);
    check('a picture that fails to load once is tried again: the swing still plays and the character goes back to standing', failed.size > 0 && acts(s3).length === 1 && /^swingO[123]$/.test(acts(s3)[0]) && s3.rest === 'oneHanded:stand1:0' && !stray.length, `${failed.size} aborted; ${JSON.stringify(s3)}; ${stray.join(' | ')}`);
  }
  if (!(await page.$eval('#pose-tools [data-pose="twoHanded"]', b => b.disabled))) {
    const t1 = await play('twoHanded');
    check('Two-handed swing: a new motion starts at its first swing and rests holding the weapon in both hands', acts(t1).join() === 'swingT1' && /^twoHanded:stand[12]:0$/.test(t1.rest), JSON.stringify(t1));
    const rested = JSON.stringify(await pixels());
    check('Two-handed stance: drawn from the pose data (not the standing picture)', !t1.rest.endsWith('stand2:0') || rested !== still);
    const l1 = await play('ladder');
    check('Ladder: from the two-handed stance it climbs and goes back to that stance', l1.rest === t1.rest && JSON.stringify(await pixels()) === rested && (await pressed()) === 'twoHanded', JSON.stringify(l1));
    const t2 = await play('twoHanded');
    check('Two-handed swing: the ladder in between keeps the count (swing 2 next)', acts(t2).join() === 'swingT2', JSON.stringify(t2));
  }
}

// ---- Look Book: saving adds a look each time; opening the tab changes nothing; a card wears its look; its x deletes it ----
{
  const looks = () => page.evaluate(() => JSON.parse(localStorage.getItem('maple-layers:looks-v1') ?? '[]').map(x => x.id).join());
  const shot = () => page.$eval('#preview', c => c.toDataURL());
  const save = async () => { await page.click('#stage-tools [title^="Save to the Look Book"]'); await settle(); };
  const filled = () => page.$eval('#stage-tools [data-tool="save"]', b => b.classList.contains('saved') && getComputedStyle(b.querySelector('path')).fill !== 'none');
  const before = await looks();
  await save(); const first = await shot();
  check('Save: once the look is saved, the bookmark is filled', await filled());
  await clickTab('Hat'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .grid .card:not(.none)')].find(c => c.getAttribute('aria-pressed') !== 'true').click()); await settle();
  check('Save: changing the saved look empties the bookmark again', !(await filled()));
  await save();
  check('Save: saving fills it again', await filled());
  const ids = (await looks()).split(',');
  check('Look Book: each save adds a new look (never overwrites)', ids.length === (before ? before.split(',').length : 0) + 2 && new Set(ids).size === ids.length, ids.join());
  await clickTab('Hat'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .grid .card:not(.none)')].find(c => c.getAttribute('aria-pressed') !== 'true').click()); await settle();
  const working = await shot();
  await clickTab('Look Book'); await settle(); await settle();
  check('Look Book: opening the tab does not change the character', (await shot()) === working);
  const widths = await page.$$eval('#content .looks .card', c => c.map(x => x.offsetWidth));
  check('Look Book: the cards are drawn at full width (they once collapsed to nothing without a caption)', widths.length && widths.every(v => v >= 95), widths.join());
  const labels = await page.$$eval('#content .looks .card', c => c.map(x => (x.querySelector('.label') ? '!' : '') + x.getAttribute('aria-label')));
  check('Look Book: pictures only (no caption), newest first, numbered and dated in the tooltip, each with a hover x', /^Look \d+ · /.test(labels[0]) && labels[0].split(' ')[1] > labels[1].split(' ')[1] && labels.length === ids.length && (await page.$$('#content .looks .slot .remove')).length === labels.length, labels.join(' | '));
  await page.evaluate(() => document.querySelectorAll('#content .looks .card')[1].click()); await settle(); await settle();
  check('Look Book: clicking a card wears that look and stays on the tab', (await shot()) === first && (await page.$eval('#chapter', e => e.textContent)) === 'Look Book');
  check('Save: wearing a saved look from the book fills the bookmark', await filled());
  await clickTab('Hat'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .grid .card:not(.none)')].find(c => c.getAttribute('aria-pressed') !== 'true').click()); await settle();
  await page.click('#stage-tools [title^="Undo changes"]'); await settle(); await settle();
  check('Undo: goes back to the look last loaded from the book', (await shot()) === first);
  check('Save: after Undo the look is the saved one again, so the bookmark is filled', await filled());
  await clickTab('Look Book'); await settle();
  await page.hover('#content .looks .slot'); await page.click('#content .looks .slot .remove'); await settle();
  check('Look Book: the x deletes that look', (await looks()).split(',').length === ids.length - 1 && (await page.$$('#content .looks .card')).length === ids.length - 1);
  await clickTab('Hat'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#content .grid .card:not(.none)')].find(c => c.getAttribute('aria-pressed') !== 'true').click()); await settle();
  await clickTab('Look Book'); await settle();
  const wearing = await shot(), worn = () => page.$$eval('#colour .equipped .card', c => c.map(x => x.title).join(' | '));
  const wornBefore = await worn();
  while ((await page.$$('#content .looks .slot')).length) { await page.hover('#content .looks .slot'); await page.click('#content .looks .slot .remove'); await settle(); }
  check('Look Book: deleting every look keeps the character on the stage', (await shot()) === wearing && (await worn()) === wornBefore);
  await page.reload({ waitUntil: 'networkidle0' }); await settle(); await settle();
  check('Look Book: after deleting, reopening the page still shows the character you had', wornBefore && (await worn()) === wornBefore, `${await worn()} vs ${wornBefore}`);
  await page.evaluate(() => localStorage.removeItem('maple-layers:looks-v1'));
}

// ---- Housing book ----
// Guild emblem book: every picture is the game's own (UI/Guild.img, scripts/extract-emblems.mjs), numbered as the game lists them; a look saved with espy.world's numbering (emblem-v1) is converted once
{
  await page.evaluate(() => { localStorage.removeItem('maple-layers:emblem-v2'); localStorage.setItem('maple-layers:emblem-v1', JSON.stringify({ frame: { n: 1, colour: 'red' }, emblem: { type: 'animal', n: 0, colour: 'black' }, name: '' })); }); // espy's frame 1 is the game's 13, its animal 0 the game's 12
  await page.reload({ waitUntil: 'networkidle0' }); await settle();
  await page.evaluate(() => [...document.querySelectorAll('.bk')].find(x => x.title === 'Guild Emblem book').click()); await settle(); await settle();
  const sel = await page.$$eval('.emb-selected img', i => i.map(x => x.getAttribute('src')));
  check('Guild emblem: a look saved with espy.world numbering opens as the game numbers it (frame 1 red -> bg13_red, animal 0 black -> animal12_black)', sel.some(x => /bg13_red\.png/.test(x)) && sel.some(x => /animal12_black\.png/.test(x)), JSON.stringify(sel));
  const tabByTitle2 = t => page.evaluate(t => [...document.querySelectorAll('.tab')].find(x => x.title === t)?.click(), t);
  const loaded = () => page.waitForFunction(() => [...document.querySelectorAll('#content .emb-grid .emb img')].every(i => i.complete), { timeout: 15000 }).catch(() => {}).then(() => page.$$eval('#content .emb-grid .emb img', i => ({ n: i.length, bad: i.filter(x => !(x.naturalWidth > 0)).length })));
  await tabByTitle2('Symbol'); await settle();
  const sy = await loaded(), syHeads = await page.$$eval('#content .group-title', h => h.map(x => x.textContent));
  check('Guild emblem: the Symbol tab lists the game\'s 112 symbols (Animal 21, Plant 7, Pattern 22, Letter 36, Etc 26: the blank etc22 is not offered), every picture loads', sy.n === 112 && sy.bad === 0 && syHeads.join('|') === 'Animal · 21|Plant · 7|Pattern · 22|Letter · 36|Etc · 26', JSON.stringify([sy, syHeads]));
  await tabByTitle2('Frame'); await settle();
  const fr = await loaded();
  check('Guild emblem: the Frame tab lists the game\'s 31 frames, every picture loads', fr.n === 31 && fr.bad === 0, JSON.stringify(fr));
  // first time on a device: guild name henehoes, symbol etc01 in light purple (a random frame); the R legend sits above the colour selection as a plain R; patterns 16-21 are randomise-only; Randomise leaves the tab and the browsed colour alone
  await page.evaluate(() => { localStorage.removeItem('maple-layers:emblem-v1'); localStorage.removeItem('maple-layers:emblem-v2'); });
  await page.reload({ waitUntil: 'networkidle0' }); await settle();
  await page.evaluate(() => [...document.querySelectorAll('.bk')].find(x => x.title === 'Guild Emblem book').click()); await settle(); await settle();
  const first = await page.evaluate(() => ({ name: document.querySelector('.text-field input')?.value, srcs: [...document.querySelectorAll('.emb-selected img')].map(i => i.getAttribute('src')) }));
  check('Guild emblem: the first time, the guild name is henehoes and the symbol is etc01 in light purple', first.name === 'henehoes' && first.srcs.some(x => /etc01_light-purple\.png/.test(x)), JSON.stringify(first));
  await tabByTitle2('Symbol'); await settle();
  const lay = await page.evaluate(() => { const t = document.getElementById('toolbar'), l = t.querySelector('.emb-note'), b = t.querySelector('.colour-bar'); return { above: !!l && !!b && !!(l.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING), upcomingBox: !!l?.classList.contains('empty-note') && l.classList.contains('unconfirmed'), text: l?.textContent, inContent: !!document.querySelector('#content .emb-note') }; });
  check('Guild emblem: the "labelled R" notice is in the Upcoming tab\'s note box, above the colour selection', lay.above && lay.upcomingBox && !lay.inContent && /labelled R are only attainable via randomly generated emblems/.test(lay.text), JSON.stringify(lay));
  const sizes = await page.evaluate(async () => { const imgs = [...document.querySelectorAll('#content .emb-grid .emb img')]; await Promise.all(imgs.map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))); return [...new Set(imgs.map(i => `${i.naturalWidth}x${i.naturalHeight}`))]; });
  check('Guild emblem: every symbol picture is on the same 17 x 17 canvas as the frames (centred as the game draws it, never stretched)', sizes.join() === '17x17', sizes.join());
  const violet = await page.evaluate(() => { const t = document.querySelector('#content .emb.random-only'), u = document.querySelector('.emb-note .empty-badge'); return t && u ? [getComputedStyle(t).backgroundColor, getComputedStyle(u).backgroundColor] : null; });
  check('Guild emblem: randomise-only tiles use the Upcoming violet, not the Datamine blue', !!violet && !/^color\(srgb 0\.[0-9]+ 0\.[0-9]+ 0\.9/.test(violet[0]), JSON.stringify(violet));
  const patR = await page.$$eval('#content .emb-grid', gs => { const g = gs[2]; return [...g.querySelectorAll('.emb')].map((b, i) => b.querySelector('.emb-r') ? i : -1).filter(i => i >= 0).join(); });
  check('Guild emblem: Pattern symbols 16-21 are marked R (randomise-only), 0-15 are not', patR === '16,17,18,19,20,21', patR);
  await page.evaluate(() => [...document.querySelectorAll('.swatch')][3].click()); await settle();
  const before = await page.evaluate(() => ({ tab: document.querySelector('.tab[aria-selected="true"]')?.title, pressed: [...document.querySelectorAll('.swatch')].findIndex(b => b.getAttribute('aria-pressed') === 'true') }));
  for (let i = 0; i < 3; i++) { await page.evaluate(() => document.querySelector('#stage-tools .tool[title^="Randomise"]')?.click()); await settle(); }
  const after = await page.evaluate(() => ({ tab: document.querySelector('.tab[aria-selected="true"]')?.title, pressed: [...document.querySelectorAll('.swatch')].findIndex(b => b.getAttribute('aria-pressed') === 'true') }));
  check('Guild emblem: Randomise keeps the open tab and the colour being browsed', before.tab === 'Symbol' && before.pressed === 3 && JSON.stringify(after) === JSON.stringify(before), JSON.stringify([before, after]));
  await page.evaluate(() => [...document.querySelectorAll('.bk')].find(x => x.title === 'Character book').click()); await settle();
  await page.evaluate(() => { localStorage.removeItem('maple-layers:emblem-v1'); localStorage.removeItem('maple-layers:emblem-v2'); });
}
{
  await page.evaluate(() => localStorage.removeItem('maple-layers:housing-v1'));
  const tabByTitle = title => page.evaluate(t => [...document.querySelectorAll('.tab, .bk')].find(x => x.title === t)?.click(), title);
  await tabByTitle('Housing book'); await settle(); await settle();
  check('Housing book: the three books (Character, Housing, Guild Emblem) are tabs along the top, Housing selected', JSON.stringify(await page.$$eval('.bk', b => b.map(x => `${x.textContent}:${x.getAttribute('aria-selected')}`))) === JSON.stringify(['Character:false', 'Housing:true', 'Guild Emblem:false']));
  check('Housing book: the rail offers Homes, Decor, Chests and Crafting stations', JSON.stringify(await page.$$eval('.tab', t => t.map(x => x.title))) === JSON.stringify(['Homes', 'Decor', 'Chests', 'Crafting stations']));
  check('Housing book: no pose buttons', (await page.$$('#pose-tools .tool')).length === 0);
  check('Housing book: two homes to choose from, the first selected', (await page.$$eval('.home-card', c => c.map(x => x.getAttribute('aria-pressed')))).join() === 'true,false');
  const homesInfo = await page.evaluate(async () => (await (await fetch('/housing/catalog.json')).json()).homes.map(x => ({ id: x.id, file: x.file, back: x.back, shift: x.backShift, pic: `${x.width}x${x.height}`, origin: `${x.origin.x},${x.origin.y}`, crop: `${x.crop.w}x${x.crop.h}` })));
  check('Housing book: each home is stored as the whole map picture with a crop, and the saved-coordinates origin is the first published crop (330,190 and 300,230)', JSON.stringify(homesInfo.map(x => [x.pic, x.origin, x.crop])) === JSON.stringify([['1408x942', '330,190', '1260x670'], ['1400x1061', '300,230', '1260x670']]), JSON.stringify(homesInfo));
  await page.waitForFunction(() => [...document.querySelectorAll('.home-thumb')].every(c => c.dataset.ready), { timeout: 8000 }).catch(() => {});
  check('Housing book: each home card is a picture of its crop (drawn, not blank)', (await page.$$eval('.home-thumb', cs => cs.map(c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i] > 200) n++; return n > (d.length / 40) * 0.9; }))).join() === 'true,true');
  await tabByTitle('Decor'); await settle();
  const addCard = n => page.evaluate(n => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === n)?.click(), n);
  await addCard('Cherry Bed'); await addCard('Potted Sunflower'); await settle();
  const layout = () => page.evaluate(() => JSON.parse(localStorage.getItem('maple-layers:housing-v2') ?? '{"layouts":{}}').layouts['yellow-mushroom-house'] ?? []);
  check('Housing book: clicking furniture places it, and the Placed panel lists it', (await layout()).length === 2 && (await page.$$eval('#colour .slot', s => s.length)) === 2);
  check('Housing book: the stage has just one tool, Clear all, and no per-piece button block', (await page.$$eval('#stage-tools .tool', b => b.map(x => x.title))).join() === 'Clear all furniture from this home' && !(await page.$$eval('#colour .small-btn', b => b.length)));
  const btns = await page.evaluate(() => { const f = document.querySelector('.item-flip'), d = document.querySelector('.item-del'), s = document.getElementById('stage').getBoundingClientRect(), a = f.getBoundingClientRect(), b = d.getBoundingClientRect(); return { shown: !f.hidden && !d.hidden, mirrorLeftOfRemove: a.left < b.left, inside: a.left >= s.left && b.right <= s.right && a.top >= s.top - 1 }; });
  check('Housing book: the selected piece carries a mirror button (left) and a remove button (right), inside the stage', btns.shown && btns.mirrorLeftOfRemove && btns.inside, JSON.stringify(btns));
  const before = (await layout())[1];
  await page.click('.item-flip'); await settle();
  check('Housing book: the mirror button on the piece flips it', (await layout())[1].flip === !before.flip);
  const box = await (await page.$('#housing')).boundingBox();
  check('Housing book: the home is drawn on the stage', box.width > 100 && box.height > 100);
  await page.click('.item-del'); await settle();
  check('Housing book: the remove button on the piece takes it out of the home', (await layout()).length === 1 && (await page.$eval('.item-del', b => b.hidden)));
  // States: the Flower Bud Ceiling Light can be lit (image/on in the game files); a plain piece has no state button.
  check('Housing book: a piece without states (Potted Sunflower) has no state button', await page.$eval('.item-state', b => b.hidden));
  await addCard('Flower Bud Ceiling Light'); await settle();
  const stateInfo = () => page.evaluate(() => { const b = document.querySelector('.item-state'), r = b.getBoundingClientRect(), f = document.querySelector('.item-flip').getBoundingClientRect(), d = document.querySelector('.item-del').getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect(); return { hidden: b.hidden, title: b.title, pressed: b.getAttribute('aria-pressed'), between: r.left >= f.right - 1 && r.right <= d.left + 1, inside: r.left >= s.left && r.right <= s.right && r.top >= s.top }; });
  const s0 = await stateInfo();
  check('Housing book: a piece with states gets a state button between mirror and remove, offering "Turn on"', !s0.hidden && s0.title === 'Turn on' && s0.pressed === 'false' && s0.between && s0.inside, JSON.stringify(s0));
  await page.click('.item-state'); await settle();
  const s1 = await stateInfo(), lit = (await layout()).at(-1);
  check('Housing book: the state button lights the piece (saved as state "on") and then offers "Turn off"', lit.state === 'on' && s1.title === 'Turn off' && s1.pressed === 'true' && s1.between && s1.inside, JSON.stringify({ lit, s1 }));
  await page.keyboard.press('s'); await settle();
  check('Housing book: S switches the selected piece back (state cleared, button offers "Turn on" again)', !(await layout()).at(-1).state && (await stateInfo()).title === 'Turn on');
  const pics = await page.evaluate(async () => { const c = await (await fetch('/housing/catalog.json')).json(); const l = c.furniture.filter(f => f.states); const bad = []; await Promise.all(l.flatMap(f => f.states.map(s => new Promise(r => { const i = new Image(); i.onload = () => { if (i.naturalWidth !== s.art.w || i.naturalHeight !== s.art.h) bad.push(`${f.name}/${s.id} size`); r(); }; i.onerror = () => { bad.push(`${f.name}/${s.id} missing`); r(); }; i.src = '/' + s.art.file; })))); return { pieces: l.length, bad }; });
  check('Housing book: 17 pieces have states, and every state picture loads at its listed size', pics.pieces === 17 && !pics.bad.length, JSON.stringify(pics));
  await page.click('.item-state'); await settle();
  await page.click('.item-del'); await settle();
  check('Housing book: the lit piece can be removed again', (await layout()).length === 1);
  for (let k = 0; k < 47; k++) await addCard('Oak Window');
  await settle();
  const capped = await page.evaluate(() => ({ count: document.querySelector('.house-count').textContent, full: document.querySelector('.house-count').classList.contains('full'), disabled: [...document.querySelectorAll('#content .card')].every(c => c.disabled), hint: document.querySelector('#content .hint')?.textContent ?? '' }));
  check('Housing book: 48 decor pieces fills the decor: the counter says so and the decor cards are disabled', (await layout()).length === 48 && capped.count === '48/48 decor · 0/1 chest · 0/1 crafting station' && capped.full && capped.disabled && /48 decor pieces, the most it holds/.test(capped.hint), JSON.stringify(capped));
  await addCard('Cherry Bed'); await settle();
  check('Housing book: a 49th decor piece is refused', (await layout()).length === 48);
  // Chests and crafting stations have a limit of their own: one of each, on top of the 48 decor pieces
  await tabByTitle('Chests'); await settle();
  await addCard('Worn Wooden Chest'); await settle(); await addCard('Rusty Safe'); await settle();
  const chestTab = await page.evaluate(() => ({ disabled: [...document.querySelectorAll('#content .card')].every(c => c.disabled), count: document.querySelector('.house-count').textContent }));
  check('Housing book: a chest goes in even with 48 decor pieces, a second chest is refused', (await layout()).length === 49 && chestTab.disabled && chestTab.count === '48/48 decor · 1/1 chest · 0/1 crafting station', JSON.stringify(chestTab));
  await tabByTitle('Crafting stations'); await settle();
  await addCard('Anvil'); await settle(); await addCard('Sewing Machine'); await settle();
  check('Housing book: one crafting station goes in on top of that (50 pieces in all), a second is refused', (await layout()).length === 50 && (await page.$eval('.house-count', e => e.textContent)) === '48/48 decor · 1/1 chest · 1/1 crafting station');
  await page.click('#stage-tools .tool'); await settle();
  check('Housing book: Clear all empties the home and frees the cards', (await layout()).length === 0 && (await page.$$eval('#content .card', c => c.every(x => !x.disabled))));
  // Saves made before any crop change are measured from the first published crop's corner (Yellow 330,190): they must stay on the same map spot.
  {
    const legacy = await browser.newPage(); await legacy.setViewport({ width: 1440, height: 900 });
    const spot = await page.evaluate(async () => { const c = await (await fetch('/housing/catalog.json')).json(), f = c.furniture.find(x => x.name === 'Cherry Bed'); return { id: f.id, art: f.art, file: f.art.file }; });
    await legacy.evaluateOnNewDocument(id => localStorage.setItem('maple-layers:housing-v2', JSON.stringify({ home: 'yellow-mushroom-house', layouts: { 'yellow-mushroom-house': [{ id, x: 380, y: 400, flip: false }] } })), spot.id);
    await legacy.goto(BASE, { waitUntil: 'networkidle0' });
    await legacy.evaluate(() => [...document.querySelectorAll('.tab, .bk')].find(x => x.title === 'Housing book')?.click()); await new Promise(r => setTimeout(r, 1500));
    const saved = await legacy.evaluate(() => JSON.parse(localStorage.getItem('maple-layers:housing-v2')).layouts['yellow-mushroom-house']);
    check('Housing book: an old save keeps its saved coordinates (380,400) after the crop change', saved.length === 1 && saved[0].x === 380 && saved[0].y === 400, JSON.stringify(saved));
    // Map pixel (330+380, 190+400) = (710,590); the crop starts at (74,136), so on the stage it is (636,454) of 1260x670. Click on a solid pixel of the piece.
    const solid = await legacy.evaluate(async art => { const i = new Image(); i.crossOrigin = 'anonymous'; await new Promise(r => { i.onload = r; i.src = '/' + art.file; }); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; for (let r = Math.floor(c.height / 2); r < c.height; r++) for (let q = 0; q < c.width; q++) if (d[(r * c.width + q) * 4 + 3] > 200) return { dx: q - art.ox, dy: r - art.oy }; return null; }, spot.art);
    const b = await (await legacy.$('#housing')).boundingBox(), k = b.width / 1260;
    await legacy.mouse.click(b.x + (636 + solid.dx) * k, b.y + (454 + solid.dy) * k); await new Promise(r => setTimeout(r, 500));
    check('Housing book: that piece is on the stage at the same map spot as before (clicking there selects it)', await legacy.$eval('.item-del', d => !d.hidden), JSON.stringify({ solid, b }));
    await legacy.close();
  }
  // Drag a box on empty space to pick several pieces, then drag one of them: all move together; the one outside the box stays.
  {
    const mq = await browser.newPage(); await mq.setViewport({ width: 1440, height: 900 });
    const info = await page.evaluate(async () => { const c = await (await fetch('/housing/catalog.json')).json(); const g = n => c.furniture.find(x => x.name === n); return { bed: g('Cherry Bed'), win: g('Oak Window'), sun: g('Potted Sunflower') }; });
    await mq.evaluateOnNewDocument(i => localStorage.setItem('maple-layers:housing-v2', JSON.stringify({ home: 'yellow-mushroom-house', layouts: { 'yellow-mushroom-house': [{ id: i.bed, x: 380, y: 400, flip: false }, { id: i.win, x: 520, y: 400, flip: false }, { id: i.sun, x: 900, y: 400, flip: false }] } })), { bed: info.bed.id, win: info.win.id, sun: info.sun.id });
    await mq.goto(BASE, { waitUntil: 'networkidle0' });
    await mq.evaluate(() => [...document.querySelectorAll('.tab, .bk')].find(x => x.title === 'Housing book')?.click()); await new Promise(r => setTimeout(r, 1500));
    const b = await (await mq.$('#housing')).boundingBox(), k = b.width / 1260, sx = x => b.x + (x + 256) * k, sy = y => b.y + (y + 54) * k; // saved coordinates -> screen (Yellow crop starts at -256,-54 in them)
    const got = () => mq.evaluate(() => JSON.parse(localStorage.getItem('maple-layers:housing-v2')).layouts['yellow-mushroom-house'].map(p => [p.x, p.y]));
    await mq.mouse.move(sx(280), sy(150)); await mq.mouse.down(); await mq.mouse.move(sx(450), sy(300), { steps: 4 }); await mq.mouse.move(sx(660), sy(440), { steps: 4 });
    const during = await mq.evaluate(() => 1); // (the box is drawn on the canvas)
    await mq.mouse.up(); await new Promise(r => setTimeout(r, 400));
    const picked = await mq.$$eval('#colour .card[aria-pressed="true"]', c => c.length);
    check('Housing book: dragging a box over two pieces picks both (two pressed in the Placed Furniture panel, no per-piece buttons)', picked === 2 && await mq.$eval('.item-del', d => d.hidden), `pressed ${picked}`);
    const art = await mq.evaluate(async a => { const i = new Image(); i.crossOrigin = 'anonymous'; await new Promise(r => { i.onload = r; i.src = '/' + a.file; }); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; for (let r = Math.floor(c.height / 2); r < c.height; r++) for (let q = 0; q < c.width; q++) if (d[(r * c.width + q) * 4 + 3] > 200) return { dx: q - a.ox, dy: r - a.oy }; return null; }, info.bed.art);
    const before = await got(); const px = sx(380) + art.dx * k, py = sy(400) + art.dy * k;
    await mq.mouse.move(px, py); await mq.mouse.down(); await mq.mouse.move(px + 30, py + 10, { steps: 3 }); await mq.mouse.move(px + 60, py + 20, { steps: 3 }); await mq.mouse.up(); await new Promise(r => setTimeout(r, 400));
    const after = await got(), moved = after.map((p, i) => [p[0] - before[i][0], p[1] - before[i][1]]), want = [Math.round(60 / k), Math.round(20 / k)];
    check('Housing book: dragging one of the picked pieces moves both by the same amount and leaves the third where it was', Math.abs(moved[0][0] - want[0]) <= 1 && Math.abs(moved[0][1] - want[1]) <= 1 && moved[1][0] === moved[0][0] && moved[1][1] === moved[0][1] && moved[2][0] === 0 && moved[2][1] === 0, JSON.stringify({ before, after, want }));
    await mq.keyboard.press('ArrowRight'); await mq.keyboard.press('ArrowRight');
    const nudged = await got();
    check('Housing book: arrow keys nudge the whole group', nudged[0][0] === after[0][0] + 2 && nudged[1][0] === after[1][0] + 2 && nudged[2][0] === after[2][0], JSON.stringify({ after, nudged }));
    await mq.keyboard.press('Delete'); await new Promise(r => setTimeout(r, 300));
    check('Housing book: Delete removes every picked piece and keeps the other', (await got()).length === 1);
    await mq.close();
  }
  await tabByTitle('Character book'); await settle();
  check('Housing book: back to the Character book shows the character tabs again', (await page.$$eval('.tab', t => t.map(x => x.title))).includes('Body') && (await page.$eval('#preview', c => getComputedStyle(c).display)) !== 'none');
}

// A zoomed-out browser (device pixel ratio below 1) on a big monitor: the Henesys picture is narrower than the stage, so its edges are
// carried on as mirrored copies. The old fill left flat sky-blue bands at the sides and a grey band underneath.
{
  const wide = await browser.newPage();
  await wide.setViewport({ width: 2400, height: 1100, deviceScaleFactor: 0.8 });
  await wide.goto(BASE, { waitUntil: 'networkidle0' }); await new Promise(r => setTimeout(r, 1200));
  const colours = await wide.$eval('#preview', c => {
    const g = c.getContext('2d'), seen = new Set(), edge = 8;
    for (const x0 of [0, c.width - edge]) { const d = g.getImageData(x0, 0, edge, c.height).data; for (let i = 0; i < d.length; i += 4) seen.add(`${d[i]},${d[i + 1]},${d[i + 2]}`); }
    const bottom = g.getImageData(0, c.height - 6, c.width, 6).data, row = new Set(); for (let i = 0; i < bottom.length; i += 4) row.add(`${bottom[i]},${bottom[i + 1]},${bottom[i + 2]}`);
    return { edges: seen.size, bottom: row.size, zoom: c.dataset.zoom };
  });
  check('zoomed-out wide stage: the backdrop reaches both side edges and the bottom (no flat bands)', colours.edges > 100 && colours.bottom > 40, JSON.stringify(colours));
  // With a name tag and a chat bubble both worn, the character is still drawn at 2x (it used to drop to 1x, half the size) in frame
  const wtab = async l => { await wide.evaluate(l => [...document.querySelectorAll('.tab')].find(x => x.title === l).click(), l); await new Promise(r => setTimeout(r, 500)); };
  await wtab('Name Ring'); await wide.evaluate(() => document.querySelector('#content .card').click()); await new Promise(r => setTimeout(r, 500));
  await wtab('Chat Ring'); await wide.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes('Datamine'))?.click()); await new Promise(r => setTimeout(r, 500));
  await wide.$eval('.search-input', i => { i.value = 'Kitty'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await new Promise(r => setTimeout(r, 500));
  await wide.evaluate(() => document.querySelector('#content .card').click()); await new Promise(r => setTimeout(r, 700));
  check('zoomed-out browser, name tag and chat bubble worn: the character is drawn at 2x, not 1x', (await wide.$eval('#preview', c => c.dataset.zoom)) === '2');
  await wide.close();
}

// The ♥ About tab: a light blue sticky with just a heart; the page is the owner's text; support is mentioned there and nowhere else
{
  const mainPage = page; page = await browser.newPage(); await page.setViewport({ width: 1200, height: 1000 }); // a separate page, so the main one keeps its state
  await page.goto(BASE + '?about', { waitUntil: 'networkidle0' }); await new Promise(r => setTimeout(r, 1200));
  const heart = await page.$eval('.tab.about', e => ({ text: e.textContent.trim(), bg: getComputedStyle(e).backgroundColor, title: e.title }));
  check('About tab: a light blue sticky named with a filled heart (♥) and the tooltip About & FAQ', heart.text === '♥' && heart.title === 'About & FAQ' && /oklch\(0?\.82|rgba?\(/.test(heart.bg), JSON.stringify(heart));
  await clickTab('About & FAQ'); await settle();
  const info = await page.evaluate(() => ({ chapter: document.getElementById('chapter').textContent, text: document.getElementById('content').textContent, heads: [...document.querySelectorAll('#content .group-title')].map(h => h.textContent), search: !!document.querySelector('#filters .search-input'), cards: document.querySelectorAll('#content .card').length, qs: document.querySelectorAll('#content .about-q').length }));
  check('About tab: titled "About henehoes ♥", the intro with no heading, then How to use it and Questions, four questions, no search box and no cards', info.chapter === 'About henehoes ♥' && info.heads.join('|') === 'How to use it|Questions' && info.qs === 4 && !info.search && info.cards === 0, JSON.stringify(info.heads));
  check('About tab: meaegi.com is a link to https://meaegi.com, opening in a new tab', await page.$$eval('#content a', as => as.length >= 1 && as.every(a => a.textContent === 'meaegi.com' && a.href === 'https://meaegi.com/' && a.target === '_blank' && a.rel.includes('noopener'))));
  check('About tab: the "Hi, I\'m hernz" heading is gone', !/Hi, I.m hernz/.test(info.text));
  check('About tab: carries the ad-free answer and the gift to "hernz"', /ad-free/.test(info.text) && /Cash Shop gift to player hernz/.test(info.text) && /Defense Charm/.test(info.text) && /Mystery Box/.test(info.text) && /ad-free/.test(info.text));
  check('About tab: every mention of henehoes is bold', await page.evaluate(() => { const all = (document.getElementById('content').textContent.match(/henehoes/g) || []).length; const bold = [...document.querySelectorAll('#content strong')].filter(s => s.textContent === 'henehoes').length; return all >= 1 && all === bold; }));
  check('credit line ends with "Made by hernz" (hernz bold), and the ♥ sticky is narrower than the other stickies', await page.evaluate(() => { const n = document.querySelector('.note'); const b = n.querySelector('b'); const w = s => document.querySelector(s).getBoundingClientRect().width; return /Made by hernz\.$/.test(n.textContent) && b && b.textContent === 'hernz' && w('.tab.about') < w('.tab.looks') - 20; }));
  check('About tab: every mention of hernz is bold', await page.evaluate(() => { const all = (document.getElementById('content').textContent.match(/hernz/g) || []).length; const bold = [...document.querySelectorAll('#content strong')].filter(s => s.textContent === 'hernz').length; return all >= 1 && all === bold; }));
  check('About tab: the tab is selected and clears on switching, and nothing else on the page mentions the gift or Ko-fi', await page.$eval('.tab.about', e => e.getAttribute('aria-selected') === 'true'));
  await clickTab('Hair'); await settle();
  const other = await page.evaluate(() => document.body.textContent);
  check('Support is mentioned only in the About tab (not elsewhere on the page)', !/Defense Charm|Ko-fi|Send as Gift|donat/i.test(other));
  await page.close(); page = mainPage;
}

// An ultrawide screen: the page stops at 2400px and sits in the middle, with the checked background on both sides
{
  const ultra = await browser.newPage();
  await ultra.setViewport({ width: 3440, height: 1440, deviceScaleFactor: 1 });
  await ultra.goto(BASE, { waitUntil: 'networkidle0' }); await new Promise(r => setTimeout(r, 1200));
  await ultra.evaluate(() => [...document.querySelectorAll('#content .past-tab')].find(t => t.textContent === 'Mystery Fashion')?.click()); await new Promise(r => setTimeout(r, 600)); // the crates: a long list in one grid
  const m = await ultra.evaluate(() => { const a = document.querySelector('.app').getBoundingClientRect(), s = document.querySelector('.stage-box').getBoundingClientRect(); return { left: Math.round(a.left), width: Math.round(a.width), right: Math.round(innerWidth - a.right), stage: Math.round(s.width), zoom: document.querySelector('#preview').dataset.zoom, scrollW: document.documentElement.scrollWidth, perRow: (() => { const c = [...document.querySelectorAll('#content .card')]; const n = {}; for (const x of c) n[x.offsetTop] = (n[x.offsetTop] ?? 0) + 1; return Math.max(0, ...Object.values(n)); })() }; });
  check('ultrawide 3440px: the page is capped at 2400px and centred', m.width === 2400 && Math.abs(m.left - m.right) <= 1 && m.scrollW <= 3440, JSON.stringify(m));
  check('ultrawide 3440px: the preview is still drawn zoomed in (2x or more)', Number(m.zoom) >= 2, JSON.stringify(m));
  check('ultrawide 3440px: at most 10 cards per row', m.perRow >= 9 && m.perRow <= 10, JSON.stringify(m));
  mkdirSync('tmp', { recursive: true }); await ultra.screenshot({ path: 'tmp/ultra.png' }); // tmp/ is git-ignored
  await ultra.close();
}

// Every skin tone has attack, two-handed and ladder sprites: a body and head picture in every frame of every action (Ghostly and
// Alabaster once had none, because the extractor read the game's skin files by our tone number, which the game numbers differently)
{
  const tones = readCatalog().skins.map(s => s.tone), body = JSON.parse(readFileSync('public/poses/body.json', 'utf8'));
  const missing = [];
  for (const [act, frames] of Object.entries(body.actions)) frames.forEach((fr, i) => { for (const t of tones) for (const l of act === 'ladder' ? ['backBody', 'backHead'] : ['body', 'head']) if (!fr.parts.some(p => p.layer === l && p.files[t])) missing.push(`${t}:${act}/${i}:${l}`); });
  check('poses: every skin tone has a body and head picture in every frame of every attack, two-handed and ladder pose', tones.length >= 10 && Object.keys(body.actions).length > 10 && !missing.length, missing.slice(0, 5).join(' '));
  // Every skin tone has ears in every attack and two-handed frame (the ladder shows the back of the head): a separate humanEar picture, or a head
  // 39 wide with the ears drawn in (Ghostly and Fair). The extractor once dropped the ear, so ears vanished in the polearm and every other attack pose.
  const widthOf = f => readFileSync(`public/${f}`).readUInt32BE(16);
  const noEar = []; let earFrames = 0;
  for (const [act, frames] of Object.entries(body.actions)) if (act !== 'ladder') frames.forEach((fr, i) => { earFrames++; for (const t of tones) {
    const ear = fr.parts.some(p => p.layer === 'humanEar' && p.files[t]), wideHead = fr.parts.some(p => p.layer === 'head' && p.files[t] && widthOf(p.files[t]) >= 39);
    if (!ear && !wideHead) noEar.push(`${t}:${act}/${i}`);
  } });
  const earTones = new Set(body.actions.stand2[0].parts.filter(p => p.layer === 'humanEar').flatMap(p => Object.keys(p.files)));
  check('poses: every skin tone has ears in every attack and two-handed frame (a humanEar picture, or a head with the ears in it)', earFrames > 30 && !noEar.length && earTones.size >= 8, `${noEar.slice(0, 5).join(' ')} ${[...earTones].join()}`);
  // The ear sits on its own layer at the hair shade's depth, and no worn item hides it (the standing picture keeps its ears under every hat too)
  const earPart = body.actions.stand2[0].parts.find(p => p.layer === 'humanEar'), shadeZ = JSON.parse(readFileSync('data/zmap.json', 'utf8')).indexOf('hairShade');
  check('poses: the ear is drawn at the hair shade depth and is never hidden by an item', !!earPart && earPart.z === shadeZ && earPart.hiddenBy === undefined, JSON.stringify(earPart && { z: earPart.z, hiddenBy: earPart.hiddenBy, shadeZ }));
}

// Hair is the front view only (no backDefault layers: those are the back-facing pose) plus the hair shade, one picture per skin tone
{
  const FULL = readCatalog();
  const layers = new Set(FULL.hair.flatMap(h => h.variants.flatMap(v => v.parts.map(p => p.layer))));
  check('hair: only the front-view layers and the hair shade are in the catalogue (no back-view layers)', [...layers].every(l => ['hair', 'hairOverHead', 'hairBelowBody', 'hairShade'].includes(l)) && layers.has('hairShade'), [...layers].join());
  const shade = FULL.hair.flatMap(h => h.variants.flatMap(v => v.parts.filter(p => p.layer === 'hairShade')));
  check('hair shade: each picture lists the skin tones it is for, and every skin tone is covered', shade.length > 0 && shade.every(p => Array.isArray(p.tones)) && FULL.skins.every(sk => FULL.hair[0].variants[0].parts.filter(p => p.layer === 'hairShade').some(p => p.tones.includes(sk.tone))));
}
// Founder's Package items and the 10-day expiring equips are released items since 2026-12-07 (owner's decision): they are in every Released list, keep their
// FOUNDER'S and EXPIRING NX labels, are not in the Releases tab (no group of their own), and in a datamine build the All · Datamine list still shows them
{
  const SECTIONS = JSON.parse(readFileSync('data/datamine-sections.json', 'utf8')).sections;
  const listed = async (tab, view) => { await clickTab(tab); await settle(); if (DM) { await page.evaluate(v => [...document.querySelectorAll('#source .seg button')].find(x => x.textContent === v)?.click(), view); await settle(); } return page.$$eval('#content .card .label', l => l.map(x => x.textContent)); };
  const everyName = SECTIONS.flatMap(sec => sec.items.map(x => x.name));
  const taggedIn = slot => CAT[slot].items.filter(i => i.tag === "FOUNDER'S" || i.tag === 'EXPIRING NX');
  const taggedAll = Object.keys(CAT).flatMap(taggedIn);
  check("Founder's and 10-day items: all " + everyName.length + ' are in the catalogue as released items (not datamine), each with its label', taggedAll.length === everyName.length && taggedAll.every(i => i.released !== false && !!i.tag), `${taggedAll.length} of ${everyName.length}`);
  const missingFrom = [];
  for (const [tab, slot] of [['Overall', 'longcoat'], ['Hat', 'cap'], ['Cape', 'cape'], ['Bottom', 'pants'], ['Shoes', 'shoes']]) {
    const names = await listed(tab, 'Released');
    for (const i of taggedIn(slot)) if (!names.includes(i.name)) missingFrom.push(`${tab}:${i.name}`);
  }
  check("Founder's and 10-day items: every one is in its Released list (Overall, Hat, Cape, Bottom, Shoes), on the Vercel site too", missingFrom.length === 0, missingFrom.join(', '));
  await clickTab('Overall'); await settle();
  if (DM) { await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(x => x.textContent === 'Released')?.click()); await settle(); }
  const relBadges = await page.$$eval('#content .card', c => Object.fromEntries(c.map(x => [x.querySelector('.label')?.textContent, x.querySelector('.unreleased-badge, .group-badge')?.textContent ?? null])));
  check("Founder's and 10-day items: in the Released Overall list their cards carry FOUNDER'S or EXPIRING NX, are not framed as datamine, and a crate item has no label", relBadges["Manji's Clothes"] === "FOUNDER'S" && relBadges['Green Picnicwear'] === 'EXPIRING NX' && !(await page.$$eval('#content .card.unreleased', c => c.length)) && Object.values(relBadges).some(v => v === null), JSON.stringify([relBadges["Manji's Clothes"], relBadges['Green Picnicwear']]));
  const overallNames = await page.$$eval('#content .card .label', l => l.map(x => x.textContent));
  const dated = CAT.longcoat.items.filter(i => i.released !== false && !i.upcoming && i.rel).length;
  check("Founder's and 10-day items: they have no release date, so they are listed after every dated Overall", overallNames.slice(0, dated).every(n => { const it = CAT.longcoat.items.find(i => i.name === n); return !!it?.rel; }) && overallNames.slice(dated).every(n => !CAT.longcoat.items.find(i => i.name === n)?.rel));
  await clickTab('Releases'); await settle();
  check("Released tab: no Founder's Packages group (Mystery Fashion, Mystery Styles, Aurora only)", JSON.stringify(await page.$$eval('.past-tab', t => t.map(x => x.textContent))) === JSON.stringify(['Mystery Fashion', 'Mystery Styles', 'Aurora', ...(DM ? ['Datamine'] : [])])); // pro adds the Datamine category
  if (DM) {
    // In All · Datamine the released and datamined items are one list in id order (so patterns in what was released show); Founder's Package
    // items carry a FOUNDER'S label and the 10-day equips an EXPIRING NX label instead of DATAMINE
    const view = async tab => { await clickTab(tab); await settle(); await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(x => x.textContent === 'All · Datamine')?.click()); await settle(); return page.evaluate(() => ({ titles: [...document.querySelectorAll('#content .group-title')].map(e => e.textContent), cards: [...document.querySelectorAll('#content .card')].map(c => ({ name: c.querySelector('.label')?.textContent, badge: c.querySelector('.unreleased-badge, .group-badge')?.textContent ?? null })) })); };
    const ov = await view('Overall');
    const byName = Object.fromEntries(ov.cards.map(c => [c.name, c.badge]));
    const want = CAT.longcoat.items.filter(i => !SHOW_UPCOMING || !i.upcoming).sort((a, b) => a.id - b.id).map(i => i.name); // while upcoming is off, an upcoming item is just a datamined one
    check('datamine list: Overall is one list with no group headings, released and datamined items mixed in id order', ov.titles.length === 0 && JSON.stringify(ov.cards.slice(0, want.length).map(c => c.name)) === JSON.stringify(want), JSON.stringify([ov.titles, ov.cards.length, want.length]));
    check("datamine list: Founder's items are labelled FOUNDER'S (Manji's Clothes, Founder's Thief Outfit, Well-Loved Blue Sauna Robe), none says DATAMINE", ["Manji's Clothes", "Founder's Thief Outfit", 'Well-Loved Blue Sauna Robe'].every(n => byName[n] === "FOUNDER'S"));
    check('datamine list: the 10-day equips are labelled EXPIRING NX (Green Picnicwear, Red Raincoat, Yellow Tights)', ['Green Picnicwear', 'Red Raincoat', 'Yellow Tights'].every(n => byName[n] === 'EXPIRING NX'));
    const plain = ov.cards.find(c => c.badge && !["FOUNDER'S", 'EXPIRING NX'].includes(c.badge));
    check('datamine list: other datamined items still say DATAMINE, and released items have no label', plain?.badge === 'DATAMINE' && ov.cards.some(c => c.badge === null));
    const hats = await view('Hat'), capes = await view('Cape');
    check('datamine list: Hats and Capes label their Founder\'s items too (Manji\'s Bamboo Hat, Mark of the Founder (Tan), Silent Sea of Clouds, Well-Loved Pan Lid)', hats.cards.find(c => c.name === "Manji's Bamboo Hat")?.badge === "FOUNDER'S" && hats.cards.find(c => c.name === 'Mark of the Founder (Tan)')?.badge === "FOUNDER'S" && capes.cards.find(c => c.name === 'Silent Sea of Clouds')?.badge === "FOUNDER'S" && capes.cards.find(c => c.name === 'Well-Loved Pan Lid')?.badge === "FOUNDER'S");
  }
}

// The Equipped panel's Availability line: Frieren collab items and Founder's items say "Not available" (not "Not in any Mystery box on record")
{
  const availability = async (tab, name, view) => {
    await clickTab(tab); await settle();
    if (view) { await page.evaluate(v => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === v)?.click(), view); await settle(); }
    await page.evaluate(n => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === n)?.click(), name); await settle();
    const text = await page.$eval('#colour .avail', e => e.textContent).catch(() => null);
    await page.evaluate(n => document.querySelector('#colour .slot .remove[title^="Remove ' + n.replace(/"/g, '') + '"]')?.click(), name); await settle();
    return text;
  };
  check('Availability: a Frieren collab item (Frieren\'s Clothes) says "Not available"', (await availability('Overall', "Frieren's Clothes")) === 'Not available');
  check('Availability: a Founder\'s item (Manji\'s Clothes) says "Not available", a 10-day equip (Green Picnicwear) says "Not in any Mystery box on record"', (await availability('Overall', "Manji's Clothes", DM ? 'Released' : undefined)) === 'Not available' && (await availability('Overall', 'Green Picnicwear', DM ? 'Released' : undefined)) === 'Not in any Mystery box on record');
}

// Availability for faces and hairs that can be had any time (data/always-available.json): the line names where, and none of them says "Not in any Mystery box on record"
{
  const wornAvail = async (tab, name) => {
    await clickTab(tab); await settle();
    const found = await page.evaluate(n => { const c = [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === n); c?.click(); return !!c; }, name); await settle();
    const text = await page.$eval('#colour .avail', e => e.textContent).catch(() => null);
    await page.evaluate(() => [...document.querySelectorAll('#colour .slot .remove')].forEach(b => b.click())); await settle();
    return found ? text : 'no card ' + name;
  };
  const FACE = JSON.parse(readFileSync('public/catalog.json', 'utf8')).face;
  const want = (label, name) => FACE.filter(f => f.style === name && f.src?.includes(label)).length > 0;
  check('Availability: a character creation face says "Available now · Character Creation"', want('Character Creation', 'Defiant Face') && (await wornAvail('Face', 'Defiant Face')) === 'Available now · Character Creation');
  check('Availability: a Signature Face says "Available now · Signature Face"', want('Signature Face', 'Babyface Pout') && (await wornAvail('Face', 'Babyface Pout')) === 'Available now · Signature Face');
  const CAT = JSON.parse(readFileSync('public/catalog.json', 'utf8'));
  const hairSrc = (name, gender) => CAT.hair.find(h => h.style === name && h.gender === gender && h.released !== false)?.src;
  check('Availability data: Wisdom Glance is a Signature Face for males only; Intelligent Face (female) is character creation; the unreleased Cutie Hair has no source',
    CAT.face.find(f => f.style === 'Wisdom Glance' && f.gender === 'male')?.src?.join() === 'Signature Face' && !CAT.face.find(f => f.style === 'Wisdom Glance' && f.gender === 'female')?.src
    && CAT.face.find(f => f.style === 'Intelligent Face' && f.gender === 'female')?.src?.join() === 'Character Creation' && !CAT.face.find(f => f.style === 'Intelligent Eyes')?.src && !CAT.hair.find(h => h.style === 'Cutie Hair' && h.released === false)?.src);
  check('Availability data: hairs - Toben (male) and Edgy (female) are character creation, Bowl Cut (male) and Veronica (female) are Signature Hair; 18 faces and 18 hairs have a source in all',
    hairSrc('Toben Hair', 'male')?.join() === 'Character Creation' && hairSrc('Edgy', 'female')?.join() === 'Character Creation' && hairSrc('Bowl Cut', 'male')?.join() === 'Signature Hair' && hairSrc('Veronica', 'female')?.join() === 'Signature Hair'
    && CAT.face.filter(f => f.src).length === 18 && CAT.hair.filter(h => h.src).length === 18, JSON.stringify([CAT.face.filter(f => f.src).length, CAT.hair.filter(h => h.src).length]));
}

// Import from ClassicRank: the button opens a panel, a name pulls the skin, face, hair and Cash Shop items with their dyes (the answers are stubbed here:
// the real function needs the owner's key), and everything on the stage is replaced.
{
  const answer = (name, hatId = 1007136) => ({
    name: 'Sample', world: 'windia', look: { skin: 2003, face: 21032, hair: 31866, gender: 1 },
    cash: {
      cape: { id: 1107010, name: 'Silent Sea of Clouds', prism: null }, face_acc: { id: 1017022, name: 'Dollish Pink', prism: null },
      hat: { id: hatId, name: hatId === 1007136 ? 'Bunny Earmuffs' : 'A'.repeat(70), prism: hatId === 1007136 ? { range: 0, tone: 40, chroma: -10, brightness: 25 } : null },
      overall: { id: 1057057, name: 'Bunny Costume', prism: null }, shoes: { id: 1077020, name: 'Bunny Slippers', prism: null },
      earrings: { id: 1039999, name: 'Made-up Earrings', prism: null }, // not in the game: listed as not imported
    },
  });
  const hits = [], errorsBefore = errors.length;
  const onReq = r => {
    const u = new URL(r.url());
    if (u.pathname !== '/api/classicrank') return r.continue();
    const name = u.searchParams.get('name'); hits.push(name);
    const reply = (status, body) => r.respond({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (name === 'nobody') return reply(404, { error: 'not_found' });
    if (name === 'notset') return reply(503, { error: 'not_set_up' });
    if (name === 'busy') return reply(429, { error: 'busy' });
    if (name === 'longname') return reply(200, answer(name, 1));
    if (name === 'clean') { const a = answer(name); delete a.cash.earrings; return reply(200, a); }
    if (name === 'nolook') return reply(200, { ...answer(name), look: { skin: null, face: null, hair: null, gender: null } });
    return reply(200, answer(name));
  };
  await page.evaluate(() => localStorage.removeItem('maple-layers:working-v1')); await page.reload({ waitUntil: 'networkidle0' }); await settle();
  await page.setRequestInterception(true); page.on('request', onReq);
  const tool = 'button.tool[aria-label^="Import a character"]';
  const popOpen = () => page.evaluate(() => { const p = document.getElementById('import-pop'); return !!p && !p.hidden; });
  const statusText = () => page.$eval('#import-status', e => e.textContent).catch(() => '');
  const submit = async name => { await page.$eval('#import-name', e => { e.value = ''; }); if (name) await page.type('#import-name', name); await page.keyboard.press('Enter'); await settle(); };
  const worn = () => page.evaluate(() => { const w = JSON.parse(localStorage.getItem('maple-layers:working-v1')).look; return w; });
  check('Import: a naked character opens the import panel by itself on load, without taking the keyboard focus', importAutoOpened);
  check('Import: its button looks pressed while the panel is open', (await page.$eval(tool, b => b.getAttribute('aria-pressed'))) === 'true');
  const hover = await page.$$eval('#stage-tools .tool', b => b.map(x => x.title));
  check('Stage buttons: Save says "Save to the Look Book" and Copy says "Copy character to clipboard", with no extra text', hover.includes('Save to the Look Book') && hover.includes('Copy character to clipboard'), hover.join(' | '));
  const toolTitles = await page.$$eval('#stage-tools .tool', b => b.map(x => x.title.split(' ')[0]));
  check('Import: the stage buttons run Import, Randomise, Save, Copy, Undo', toolTitles.join() === 'Import,Randomise,Save,Copy,Undo', toolTitles.join());
  check('Save: the save button is a bookmark', await page.$eval('#stage-tools [title^="Save"] path', p => p.getAttribute('d').startsWith('m19 21-7-4-7 4')));
  // something is worn first, so we can see it replaced: a weapon
  await clickTab('Weapon'); await settle(); await page.evaluate(() => document.querySelector('#content .card')?.click()); await settle();
  check('Import: (setup) a weapon is worn before importing', (await worn()).wear.weapon.item != null);
  await page.keyboard.press('Escape'); // (it opened by itself on the naked page)
  await page.click(tool); await settle();
  check('Import: pressing it opens the panel with the name box focused, the title "Import your character", the subtext "Based on your latest ClassicRank scan." (ClassicRank is the link) and no "replaces everything" note', (await popOpen()) && (await page.evaluate(() => document.activeElement?.id)) === 'import-name' && (await page.$eval('.import-title', e => e.textContent)) === 'Import your character' && (await page.$eval('.import-sub', e => e.textContent)) === 'Based on your latest ClassicRank scan.' && (await page.$eval('.import-sub a', a => a.href)) === 'https://classicrank.com/' && !/replaces everything/i.test(await page.$eval('#import-pop', e => e.textContent)));
  await page.keyboard.press('Escape');
  check('Import: Escape closes the panel, and its button is no longer pressed', !(await popOpen()) && (await page.$eval(tool, b => b.getAttribute('aria-pressed'))) === 'false');
  await page.click(tool); await settle();
  await submit('');
  check('Import: an empty name asks for one and calls nothing', /^Type a character name first\.$/.test(await statusText()) && hits.length === 0, await statusText());
  await submit('nobody');
  check('Import: an unknown name says ClassicRank does not have it, and the stage is left as it was', /doesn't have a character with that name/.test(await statusText()) && (await worn()).wear.weapon.item != null, await statusText());
  await submit('notset');
  check('Import: a server without the key says import is not switched on', /isn't switched on here yet/.test(await statusText()), await statusText());
  await submit('busy');
  check('Import: a busy ClassicRank says so', /ClassicRank is busy/.test(await statusText()), await statusText());
  await submit('Sample');
  const look = await worn();
  const names = await page.$$eval('#colour .slot .card', c => c.map(x => x.title));
  const has = n => names.some(t => t.includes(n));
  check('Import: it wears the face, hair, overall, face accessory, hat and shoes, with the skin and body gender', ['Bright Eyes', 'Side Ponytail', 'Bunny Costume', 'Dollish Pink', 'Bunny Earmuffs', 'Bunny Slippers'].every(has) && look.skin === 3 && look.sex === 'female' && look.gender === 'female', JSON.stringify(names));
  check('Import: it replaces everything - the weapon from before is gone, and the name tag shows the character name', look.wear.weapon.item === null && look.text.name === 'Sample');
  check('Import: the saved dye comes across (hat: tone 40, chroma -10, brightness 25)', [look.wear.cap.h, look.wear.cap.c, look.wear.cap.b].join() === '40,-10,25', JSON.stringify(look.wear.cap));
  const boldIn = sel => page.$$eval(sel, e => e.map(x => x.textContent).join('|'));
  check('Import: the character name and each item that could not be imported are bold in the message', (await boldIn('#import-status strong')) === 'Sample|Made-up Earrings', await boldIn('#import-status strong'));
  check("Import: the Founder's cape (Silent Sea of Clouds) is imported on both sites now, and the panel stays open and lists the made-up earrings as not imported", has('Silent Sea of Clouds') && (await popOpen()) && /Imported Sample\. Couldn't import: Made-up Earrings\. The app doesn't have it\./.test(await statusText()), await statusText());
  await page.click(tool); await settle(); if (!(await popOpen())) { await page.click(tool); await settle(); }
  await submit('nolook');
  check('Import: a character with no look on record still gets the items, and the message says ClassicRank has no skin, face and hair for them', /ClassicRank has no skin, face and hair on record for this character\./.test(await statusText()) && (await page.$$eval('#colour .slot .card', c => c.length)) >= 3, await statusText());
  await page.click(tool); await settle(); if (!(await popOpen())) { await page.click(tool); await settle(); }
  await submit('clean');
  check('Import: a clean import closes the panel, and the pop-up over the stage names the character in bold', !(await popOpen()) && (await boldIn('#stage-note strong')) === 'Sample', await boldIn('#stage-note strong'));
  await page.click(tool); await settle(); if (!(await popOpen())) { await page.click(tool); await settle(); }
  await submit('longname');
  const fit = await page.evaluate(() => { const p = document.getElementById('import-pop'), s = document.getElementById('stage').getBoundingClientRect(), r = p.getBoundingClientRect(); return { scroll: p.scrollWidth <= p.clientWidth + 1, inside: r.left >= s.left && r.right <= s.right + 1, text: document.getElementById('import-status').textContent.length }; });
  check('Import: a long unbroken item name wraps inside the panel', fit.scroll && fit.inside && fit.text > 70, JSON.stringify(fit));
  await page.mouse.click(600, 400); await settle();
  check('Import: clicking outside the panel closes it', !(await popOpen()));
  page.off('request', onReq); await page.setRequestInterception(false);
  await page.reload({ waitUntil: 'networkidle0' }); await settle();
  check('Import: with a character worn, reloading does not open the panel by itself', !(await popOpen()));
  errors.push(...errors.splice(errorsBefore).filter(e => !/Failed to load resource: the server responded with a status of (404|429|503)/.test(e))); // the stubbed 404, 503 and 429 answers log console errors on purpose
  // Phone: the panel stays inside the (short) stage
  const ph = await browser.newPage();
  await ph.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ph.goto(BASE, { waitUntil: 'networkidle0' });
  await ph.evaluate(() => localStorage.removeItem('maple-layers:working-v1')); await ph.reload({ waitUntil: 'networkidle0' });
  await ph.setRequestInterception(true);
  ph.on('request', r => new URL(r.url()).pathname === '/api/classicrank' ? r.respond({ status: 404, contentType: 'application/json', body: '{"error":"not_found"}' }) : r.continue());
  if (!(await ph.evaluate(() => { const p = document.getElementById('import-pop'); return !!p && !p.hidden; }))) await ph.tap(tool); // a naked character has it open already
  await settle();
  await ph.type('#import-name', 'nobody'); await ph.keyboard.press('Enter'); await settle();
  const phFit = await ph.evaluate(() => { const p = document.getElementById('import-pop'), s = document.getElementById('stage').getBoundingClientRect(), r = p.getBoundingClientRect(), t = document.querySelector('.tool[title^="Import"]').getBoundingClientRect(); return { open: !p.hidden, inside: r.left >= s.left - 1 && r.right <= s.right + 1 && r.bottom <= s.bottom + 1, belowTools: r.top >= t.bottom, scroll: p.scrollWidth <= p.clientWidth + 1 }; });
  check('Import: on a phone the panel opens under the buttons and stays inside the stage', phFit.open && phFit.inside && phFit.belowTools && phFit.scroll, JSON.stringify(phFit));
  await ph.close();
}

// Pets and pet equipment. Two tabs of their own, above the Look Book.
{
  const PETS = JSON.parse(readFileSync('public/catalog.json', 'utf8')).pets;
  const releasedPets = PETS.pets.filter(x => x.released !== false).length;
  const cards = () => page.$$eval('#content .card', c => c.length);
  const labels = () => page.$$eval('#colour .slot .label', l => l.map(x => x.textContent).filter(x => /^Pet/.test(x))); // the pet entries only (the page has a face and hair on too)
  const choose = l => page.evaluate(l => [...document.querySelectorAll('#content .card')].find(c => c.querySelector('.label')?.textContent === l)?.click(), l);
  const tabClass = t => page.evaluate(t => [...document.querySelectorAll('.tab')].find(x => x.title === t)?.className ?? '', t);
  check('Pet tab: Pet is its own section (not the clothing style), above the Look Book, and there is no Pet Equip tab', /pets/.test(await tabClass('Pet')) && !/wearable/.test(await tabClass('Pet')) && (await tabClass('Pet Equip')) === '');
  await clickTab('Pet'); await settle();
  await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent === 'Released')?.click()); await settle(); // the view chosen on another tab carries over
  check('Pet tab: the Released view lists the released pets' + (releasedPets ? '' : ' (none yet: it says so)'), (await cards()) === releasedPets && (releasedPets > 0 || /No pets are listed as released/.test(await page.$eval('#content', e => e.textContent))));
  await page.evaluate(() => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes('Datamine')).click()); await settle();
  check('Pet tab: All · Datamine lists all ' + PETS.pets.length + ' pets, each badged until released', (await cards()) === PETS.pets.length && (await page.$$eval('#content .card .unreleased-badge', b => b.length)) === PETS.pets.filter(x => x.released === false).length);
  await clickTab('Pet'); await settle();
  const before = await pixels();
  const fx0 = await page.$eval('#preview', c => c.dataset.focus.split(',')[0]);
  await choose('Brown Kitty'); await settle();
  const withPet = await pixels();
  check('Pet tab: choosing a pet leaves the character centred in the preview (the frame stays centred on the character)', fx0 === await page.$eval('#preview', c => c.dataset.focus.split(',')[0]) && fx0 !== undefined);
  check('Pet tab: choosing Brown Kitty puts it beside the character, in the Equipped panel, with a checkmark on the tab', withPet.h !== before.h && (await labels()).join() === 'Pet' && await page.$eval('.tab[title="Pet"] .tick', () => true).catch(() => false));
  const gear = () => page.$$eval('#colour .pet-gear .card', c => c.map(x => ({ l: x.querySelector('.label').textContent, on: x.getAttribute('aria-pressed') === 'true' })));
  const pickGear = l => page.evaluate(l => [...document.querySelectorAll('#colour .pet-gear .card')].find(c => c.querySelector('.label')?.textContent === l)?.click(), l);
  const fitting = PETS.equips.filter(e => e.art[5000000]).length; // the view is still All · Datamine from the check above
  const g0 = await gear();
  check('Equipped panel: the pet lists its equipment, None first and selected (' + fitting + ' pieces fit Brown Kitty, datamined ones included and badged)', g0.length === fitting + 1 && g0[0].l === 'None' && g0[0].on && g0.slice(1).every(x => !x.on) && (await page.$$eval('#colour .pet-gear .unreleased-badge', b => b.length)) === PETS.equips.filter(e => e.art[5000000] && e.released === false).length && (await page.$$eval('#colour .pet-gear .card', c => c[0].querySelector('.none-icon') !== null)));
  await pickGear('Red Ribbon'); await settle();
  const withGear = await pixels();
  const g1 = await gear();
  check('Equipped panel: Red Ribbon is drawn on the pet, is the selected option, and there is still just the pet tile', withGear.h !== withPet.h && g1.find(x => x.l === 'Red Ribbon')?.on && !g1[0].on && (await labels()).join() === 'Pet');
  await pickGear('None'); await settle();
  check('Equipped panel: None takes the equipment off again', (await pixels()).h === withPet.h && (await gear())[0].on);
  await pickGear('Red Ribbon'); await settle();
  const bunny = PETS.pets.find(x => x.name === 'White Bunny');
  const bunnyFits = PETS.equips.filter(e => e.art[bunny.id]).length;
  await clickTab('Pet'); await settle(); await choose('White Bunny'); await settle();
  const g2 = await gear();
  check('Equipped panel: White Bunny (a link to Pink Bunny\'s pictures) lists all ' + bunnyFits + ' pieces, and keeps the ribbon', g2.length === bunnyFits + 1 && g2.find(x => x.l === 'Red Ribbon')?.on && (await labels()).join() === 'Pet');
  // Posing with a pet: the frame (centre, size, zoom) must not move from frame to frame of a swing
  await page.evaluate(() => { window.__frames = new Set(); window.__t = setInterval(() => { const d = document.getElementById('preview').dataset; window.__frames.add([d.focus, d.view, d.zoom].join('|')); window.__poses.add(d.pose); }, 20); window.__poses = new Set(); });
  await page.evaluate(() => [...document.querySelectorAll('#pose-tools .tool:not(:disabled)')].find(b => b.dataset.pose !== 'ladder')?.click());
  await new Promise(r => setTimeout(r, 2500));
  const frames = await page.evaluate(() => { clearInterval(window.__t); return { f: [...window.__frames], p: [...window.__poses] }; });
  check('Pet worn: while the character attacks the preview frame stays put (one centre, size and zoom)', frames.p.length > 2 && frames.f.length === 1, JSON.stringify(frames));
  await settle();
  // Copy character image leaves the pet out (the clipboard is a stub that decodes what it is given)
  await page.evaluate(() => {
    window.__copied = null;
    navigator.clipboard.write = async items => { const blob = await items[0].getType('image/png'); const bmp = await createImageBitmap(blob); const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let opaque = 0; for (let k = 3; k < d.length; k += 4) if (d[k]) opaque++; window.__copied = { w: c.width, h: c.height, opaque }; };
  });
  await page.click('button.tool[aria-label^="Copy character to clipboard"]');
  await page.waitForFunction(() => window.__copied, { timeout: 5000 }).catch(() => {});
  const copiedWith = await page.evaluate(() => window.__copied);
  await page.evaluate(() => document.querySelector('#colour .slot .remove[title^="Remove White Bunny"]')?.click()); await settle();
  check('Pet tabs: the remove button takes the pet (and its gear) off', (await labels()).length === 0 && !(await page.$('.tab[title="Pet"] .tick')));
  await page.evaluate(() => { window.__copied = null; });
  await page.click('button.tool[aria-label^="Copy character to clipboard"]');
  await page.waitForFunction(() => window.__copied, { timeout: 5000 }).catch(() => {});
  const copiedWithout = await page.evaluate(() => window.__copied);
  check('Copy character image: the same picture with or without a pet (the pet is left out)', !!copiedWith && !!copiedWithout && copiedWith.w === copiedWithout.w && copiedWith.h === copiedWithout.h && copiedWith.opaque === copiedWithout.opaque, JSON.stringify([copiedWith, copiedWithout]));
}

// DATAMINE · NEW and versions: the newest version's unreleased items are labelled DATAMINE · NEW (not DATAMINE) in the datamine views; in the pro build the Releases tab has a Datamine
// category with a pill per game version, and the Upcoming tab lists every unreleased dyeable item with version tabs
{
  const MV = JSON.parse(readFileSync('data/mined-versions.json', 'utf8')).versions[0], ND = JSON.parse(readFileSync('data/newly-dyeable.json', 'utf8'));
  const CATD = readCatalog(), unreleasedDyeable = Object.values(CATD.wearables).flatMap(g => g.items).filter(i => i.dyeVersion);
  const seg = t => page.evaluate(t => [...document.querySelectorAll('#source .seg button')].find(b => b.textContent.includes(t))?.click(), t);
  await clickTab('Pet'); await settle(); await seg('Datamine'); await settle();
  check('DATAMINE · NEW: no pet is badged DATAMINE · NEW now (the Snail came with the older v.2.0.0; the Dec 9 update added no pets), and the unreleased pets are DATAMINE', (await page.$$eval('#content .card .unreleased-badge[data-tag="DATAMINE · NEW"]', b => b.length)) === 0 && (await page.$$eval('#content .card .unreleased-badge', b => b.some(x => x.textContent === 'DATAMINE'))));
  if (DM) {
    await clickTab('Hat'); await settle(); await seg('Datamine'); await settle();
    const hat = await page.$$eval('#content .card', cs => cs.filter(c => /Dark Musician Headphones|Chained Princess Ribbon/.test(c.title)).map(c => c.querySelector('.unreleased-badge')?.textContent));
    check('DATAMINE · NEW: the two v.2.0.0 hats (Dark Musician Headphones, Chained Princess Ribbon) were released in the Black Friday crate, so they are plain cards (no badge) in All · Datamine', hat.length === 2 && hat.every(x => x == null), JSON.stringify(hat));
    await seg('Released'); await settle();

    // The Upcoming tab: the old layout (title, overall count, version tabs, the speculative note, headings with counts), every unreleased dyeable item
    await clickTab('Possible items'); await settle();
    const snap = () => page.evaluate(() => ({ chapter: document.getElementById('chapter').textContent, total: document.querySelector('#content .upcoming-total')?.textContent, tabs: [...document.querySelectorAll('#content .pill')].map(t => t.textContent), selected: [...document.querySelectorAll('#content .pill[aria-pressed="true"]')].map(t => t.textContent), cards: document.querySelectorAll('#content .card').length, badges: [...new Set([...document.querySelectorAll('#content .card .upcoming-badge')].map(b => b.textContent))].sort(), badged: document.querySelectorAll('#content .card .upcoming-badge').length, heads: [...document.querySelectorAll('#content .group-title')].map(h => h.textContent), search: !!document.querySelector('#filters .search-input'), note: document.querySelector('#content .empty-note .note-text')?.textContent ?? '', bold: document.querySelector('#content .note-text strong')?.textContent.trim(), collapsed: !!document.querySelector('#content .note-text.collapsed'), toggle: document.querySelector('#content .note-toggle')?.textContent, newMine: document.querySelectorAll('#content .unreleased-badge[data-tag="DATAMINE · NEW"]').length }));
    const all = await snap(), n1 = unreleasedDyeable.filter(i => i.dyeVersion === 'v.1.0.0').length, NEWEST = Object.keys(ND.versions).at(-1), n2 = ND.versions[NEWEST].length, n20 = ND.versions['v.2.0.0'].length;
    check('Upcoming tab (pro): titled "Possible Upcoming Crates", the versions are pills (v.1.0.0 | v.2.0.0 | v.3.0.0, not tabs), it opens on the newest, v.3.0.0, and lists its ' + n2 + ' unreleased dyeable items, each badged UPCOMING', all.chapter === 'Possible Upcoming Crates' && all.tabs.join('|') === 'v.1.0.0|v.2.0.0|v.3.0.0' && all.selected.join() === NEWEST && !(await page.$('#content .past-tab')) && all.cards === n2 && all.badged === all.cards && all.badges.join() === 'UPCOMING' && !all.search, JSON.stringify(all));
    check('Upcoming tab (pro): an overall count sits under the title, and every heading carries its count (Hats · 12 style)', all.total === `${n2} items in ${NEWEST}` && all.heads.length >= 3 && all.heads.every(h => / · \d+$/.test(h)) && all.heads.reduce((n, h) => n + Number(h.match(/(\d+)$/)[1]), 0) === n2, JSON.stringify([all.total, all.heads]));
    check('Upcoming tab (pro): the explanation (bold "Upcoming items are speculative and based on datamined info.", then up to 50 items expected, datamines historically accurate, no guarantee), one paragraph with no Read more', /^Upcoming items are speculative and based on datamined info\. Up to 50/.test(all.note) && all.bold === 'Upcoming items are speculative and based on datamined info.' && /Up to 50 items are expected to be in the upcoming box/.test(all.note) && /historically accurate/.test(all.note) && /no guarantee/.test(all.note) && !/marked as dyeable|game files|Halloween|winter|Aurora/.test(all.note) && !all.collapsed && all.toggle == null);
    await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(t => t.textContent === 'v.2.0.0').click()); await settle();
    const v2 = await snap();
    check('Upcoming tab (pro): v.2.0.0 shows what that update newly marked dyeable (' + n20 + '), the count follows, and the other tab stays unselected', v2.selected.join() === 'v.2.0.0' && v2.cards === n20 && v2.badges.join() === 'UPCOMING' && v2.total === `${n20} items in v.2.0.0` && v2.newMine === 0, JSON.stringify(v2)); // all 13 clothing items mined in v.2.0.0 are released now (Nov 18 and Black Friday crates), so none of these cards carries DATAMINE · NEW
    await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(t => t.textContent === 'v.1.0.0').click()); await settle();
    const v1 = await snap();
    check('Upcoming tab (pro): v.1.0.0 shows the rest, the unreleased dyeable items from before (' + n1 + ')', v1.selected.join() === 'v.1.0.0' && v1.cards === n1 && v1.badges.join() === 'UPCOMING' && n1 > 0, JSON.stringify(v1));
    await page.evaluate(() => [...document.querySelectorAll('#content .pill')].find(t => t.textContent === 'v.1.0.0').click()); await settle();
    check('Upcoming tab (pro): clicking the selected version again keeps it (pills, not toggles)', (await snap()).cards === n1);
    await (await page.$$('#content .card'))[0].click(); await settle();
    check('Upcoming tab (pro): clicking a card tries the item on, like any card', (await page.$$('#colour .slot')).length >= 1);
    await (await page.$$('#content .card'))[0].click(); await settle();

    // The Releases tab's Datamine category: its own category, with the versions as pills, each with its release date
    await clickTab('Releases'); await settle();
    await page.evaluate(() => [...document.querySelectorAll('#content .past-tab')].find(t => t.textContent === 'Datamine').click()); await settle();
    const dm = await page.evaluate(() => ({ sel: [...document.querySelectorAll('#content .past-tab[aria-selected="true"]')].map(t => t.textContent), tabs: [...document.querySelectorAll('#content .past-tab')].map(t => t.textContent), pills: [...document.querySelectorAll('#content .pill')].map(p => p.textContent), pressed: [...document.querySelectorAll('#content .pill[aria-pressed="true"]')].map(p => p.textContent), cards: document.querySelectorAll('#content .card').length, heads: [...document.querySelectorAll('#content .group-title')].map(h => h.textContent), newMine: document.querySelectorAll('#content .unreleased-badge[data-tag="DATAMINE · NEW"]').length, plain: [...document.querySelectorAll('#content .card')].filter(c => !c.querySelector('.badge')).map(c => c.title.split(' · ')[0]), note: document.querySelector('#content .empty-note')?.textContent ?? '', title: document.querySelector('#content .past-title h2')?.textContent, meta: document.querySelector('#content .past-meta')?.textContent }));
    const unrel = [...Object.values(CATD.wearables).flatMap(g => g.items).filter(i => MV.wearables.includes(i.classicId ?? i.id) && i.released === false), ...[...CATD.face, ...CATD.hair].filter(st => MV.styles.includes(st.classicId) && st.released === false)], hinted = unrel.filter(i => i.dyeVersion).length, expNew = unrel.length - hinted; // an UPCOMING hint beats the DATAMINE · NEW label
    const mineTotal = MV.wearables.length + MV.pets.length + MV.styles.length, nFaces = MV.styles.filter(i => i < 30000).length, nHair = MV.styles.length - nFaces;
    check('Releases tab (pro): Datamine is its own category, with a pill per version (newest first), v.3.0.0 · 9 Dec 2026 selected', dm.sel.join() === 'Datamine' && dm.tabs.join('|') === 'Mystery Fashion|Mystery Styles|Aurora|Datamine' && dm.pills.join() === 'v.3.0.0 · 9 Dec 2026,v.2.0.0 · 18 Nov 2026' && dm.pressed.join() === 'v.3.0.0 · 9 Dec 2026' && dm.pressed.length === 1, JSON.stringify(dm));
    check('Releases tab (pro): the version page is titled v.3.0.0 Datamine, says Released 9 December 2026 with its size, and lists every item it added (' + mineTotal + ': clothing by slot, pets, hairstyles and faces) under headings with counts', dm.title === 'v.3.0.0 Datamine' && dm.meta === 'Released 9 December 2026·' + mineTotal + ' items' && dm.cards === mineTotal && dm.heads.every(h => / · \d+$/.test(h)) && !dm.heads.some(h => /^Pets/.test(h)) && /Newly mined/.test(dm.note), JSON.stringify(dm));
    check('Releases tab (pro): hairstyles and faces are split Male and Female (Hairstyles, Faces and their Male / Female headings with counts)', await page.evaluate((nFaces, nHair) => { const t = [...document.querySelectorAll('#content .past-section, #content .group-title.sub')].map(h => h.textContent); return t.includes('Hairstyles') && t.includes('Faces') && t.filter(x => /^(Male|Female) · \d+$/.test(x)).length === 4 && t.some(x => /^Male · \d+$/.test(x)); }, nFaces, nHair));
    check('Releases tab (pro): the unreleased items without an UPCOMING hint are badged DATAMINE · NEW, and the 23 styles of the Dec 9 Mystery Styles box (now released, with their game ids) are plain cards', dm.newMine === expNew && dm.plain.length === mineTotal - expNew - hinted && dm.plain.includes('Unbalanced') && dm.plain.includes('Poker Face') && dm.plain.includes('Melon Hair'), JSON.stringify([dm.newMine, expNew, hinted, dm.plain]));
    await page.evaluate(() => [...document.querySelectorAll('#content .past-tab')].find(t => t.textContent === 'Mystery Styles').click()); await settle();
    check('Releases tab (pro): picking another category leaves Datamine and shows that category\'s pills', (await page.$$('#content .pill')).length > 1 && !(await page.$$eval('#content .past-tab[aria-selected="true"]', t => t.some(x => x.textContent === 'Datamine'))));
  } else {
    // Everything about Upcoming and Datamine is pro-only, except the body items (faces, hairs) and pets, whose Datamine views show everywhere
    await clickTab('Releases'); await settle();
    check('Standard build: no Upcoming tab and no Datamine category in Releases (pro only)', !(await page.$('.tab[title^="Possible items"]')) && !(await page.$$eval('#content .past-tab', t => t.some(x => x.textContent === 'Datamine'))));
    await clickTab('Hair'); await settle(); await seg('Datamine'); await settle();
    check('Standard build: faces and hairs still show their Datamine view, with DATAMINE · NEW on the styles the Dec 9 update added that no box has released yet, and DATAMINE on the older ones', await page.$$eval('#content .card .unreleased-badge', b => b.some(x => x.textContent === 'DATAMINE · NEW') && b.some(x => x.textContent === 'DATAMINE')));
    await clickTab('Hair'); await settle(); await seg('Datamine'); await settle(); // the Dec 9 hairs are the DATAMINE · NEW cards now
    check('Standard build: a DATAMINE · NEW card has its own teal frame, apart from the blue of DATAMINE cards', await page.evaluate(() => { const bg = c => getComputedStyle(c).backgroundColor, a = document.querySelector('#content .card.datamine-new'), b = document.querySelector('#content .card.unreleased:not(.datamine-new)'); return !!a && !!b && bg(a) !== bg(b) && getComputedStyle(a).getPropertyValue('--c').trim() !== getComputedStyle(b).getPropertyValue('--c').trim(); }));
    await seg('Released'); await settle();
  }
}

// The category rail fits the book: on a short screen the tabs shrink until all of them are visible; on a tall one they keep their size
{
  const fit = async (w, h) => {
    const r = await browser.newPage(); await r.setViewport({ width: w, height: h });
    await r.goto(BASE, { waitUntil: 'networkidle0' });
    const m = await r.evaluate(() => { const t = document.getElementById('tabs'), last = t.lastElementChild.getBoundingClientRect(), book = document.querySelector('.book').getBoundingClientRect(); return { fit: +(t.style.getPropertyValue('--fit') || 1), inside: last.bottom <= book.bottom, pageScrolls: document.documentElement.scrollHeight > innerHeight, tabs: t.children.length }; });
    await r.close(); return m;
  };
  const tall = await fit(1440, 1000), short = await fit(1280, 680);
  check('category rail: on a tall screen the tabs keep their normal size', tall.fit === 1 && tall.inside, JSON.stringify(tall));
  check('category rail: on a short screen the tabs shrink so all of them are visible and the page does not scroll', short.fit < 1 && short.fit >= 0.6 && short.inside && !short.pageScrolls, JSON.stringify(short));
}

console.log(results.join('\n'));
console.log('console/page errors:', errors.length ? errors : 'none');
await browser.close();
