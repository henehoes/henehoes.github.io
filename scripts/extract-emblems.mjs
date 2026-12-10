// Guild emblem art from the game's own files (UI/Guild.img/guildEmblem): 31 frames (BackGround) and the symbols (Mark: Animal, Plant,
// Pattern, Letter, Etc), each a small picture in 16 colours (the game numbers the colours 1-16). Written to public/sprites/emblem/ in the
// layout src/emblem.js reads: bg/<colour>/bgNN_<colour>.png and fg/<category>/<colour>/<category>NN_<colour>.png, NN = the item's
// 0-based position in the game's list (the game ids run 00001000+ for frames and 00002000+, 00003000+, 00004000+, 00005000+, 00009000+
// for the symbol categories).
//   WZ_DATA=".../maplestorycw/appdata/Data" node scripts/extract-emblems.mjs
// Needs the game files: see scripts/lib-wz.mjs. Also writes data/emblems.json (the counts and game ids; the colour order the game uses).
import { mkdirSync, writeFileSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { image, at, png, originOf } from './lib-wz.mjs';

// The game numbers the colours 1-16 in this order (the first seven are the ones a player can pick; the other nine only come from random
// emblems). Found by comparing every picture with espy.world's, which names the colours.
const COLOURS = ['orange', 'yellow', 'brown', 'dark-green', 'light-cyan', 'dark-blue', 'dark-purple', 'red', 'peach', 'olive', 'light-green', 'dark-cyan', 'light-blue', 'light-purple', 'white', 'black'];
const CATS = { Animal: 'animal', Plant: 'plant', Pattern: 'pattern', Letter: 'letter', Etc: 'etc' };
const OUT = process.env.EMBLEM_OUT ?? 'public/sprites/emblem';
const nn = n => String(n).padStart(2, '0');
const g = image('UI', 'Guild.img');
const kids = n => [...(n.wzProperties?.() ?? [])];
const out = file => { mkdirSync(file.replace(/\/[^/]+$/, ''), { recursive: true }); return file; };
const meta = { frames: [], symbols: {} };
let files = 0;
// A symbol is 7-17 px wide and tall; the game draws it centred on the 17 x 17 frame (offset = floor((17 - size) / 2); checked against espy.world's
// pictures, which were already on a 17 x 17 canvas). So the symbols are written on a 17 x 17 canvas, like the frames: every picture then has the
// same size and lines up with any frame.
const TMP = mkdtempSync(join(tmpdir(), 'emblem-'));
const centre = (file, w, h) => {
  const src = PNG.sync.read(readFileSync(file)), dst = new PNG({ width: 17, height: 17 }), dx = Math.floor((17 - src.width) / 2), dy = Math.floor((17 - src.height) / 2);
  PNG.bitblt(src, dst, 0, 0, src.width, src.height, dx, dy);
  return PNG.sync.write(dst);
};
const dump = (node, rel, info) => {
  for (let c = 1; c <= 16; c++) {
    const p = png(node.getFromPath(String(c)));
    if (!p) { (info.missing ??= []).push(COLOURS[c - 1]); continue; } // the game has no picture in this colour
    const dest = out(`${OUT}/${rel.replaceAll('{c}', COLOURS[c - 1])}`);
    if (rel.startsWith('fg/') && (p.getWidth() !== 17 || p.getHeight() !== 17)) { const t = join(TMP, 'x.png'); p.saveToFile(t); writeFileSync(dest, centre(t)); } else p.saveToFile(dest);
    files++;
    info.size ??= [p.getWidth(), p.getHeight()];
  }
};
kids(at(g, 'guildEmblem/BackGround')).forEach((f, i) => { const info = { id: f.getName() }; dump(f, `bg/{c}/bg${nn(i)}_{c}.png`, info); meta.frames.push(info); });
for (const cat of kids(at(g, 'guildEmblem/Mark'))) {
  const key = CATS[cat.getName()]; if (!key) throw new Error(`unknown mark category ${cat.getName()}`);
  meta.symbols[key] = kids(cat).map((s, i) => { const info = { id: s.getName() }; dump(s, `fg/${key}/{c}/${key}${nn(i)}_{c}.png`, info); return info; });
}
writeFileSync('data/emblems.json', JSON.stringify({ _comment: 'Written by scripts/extract-emblems.mjs from UI/Guild.img/guildEmblem: the game ids (frames 00001000+, symbols by category) in list order, and the size of each picture.', colours: COLOURS, ...meta }, null, 1));
const gaps = [...meta.frames.map((f, i) => [`frame ${i}`, f]), ...Object.entries(meta.symbols).flatMap(([k, v]) => v.map((x, i) => [`${k} ${i}`, x]))].filter(([, x]) => x.missing);
if (gaps.length) console.log('colours the game has no picture for:', gaps.map(([n, x]) => `${n}: ${x.missing.join(' ')}`).join('; '));
rmSync(TMP, { recursive: true, force: true });
console.log(`${files} pictures: ${meta.frames.length} frames, ${Object.entries(meta.symbols).map(([k, v]) => `${v.length} ${k}`).join(', ')}`);
