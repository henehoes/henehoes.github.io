// Blizzard Stick (1702198): the game's own standing and walking pictures draw the snowflake about 32 wide by 43 tall, so it looks stretched.
// The owner asked for it round (2026-12-13; 0.75 was not enough, the icon is left as the game drew it): this squashes those pictures vertically by 0.65 (area-averaged), keeping the grip point (the
// origin) where it was. Run it AFTER extract-datamine / extract-poses, because those rewrite the pictures; it does nothing twice
// (meta.json gets "squash"). The swing and shoot pictures are not touched.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { PNG } = createRequire(import.meta.url)('pngjs');
const R = new URL('../public/', import.meta.url).pathname, S = 0.65;
const dir = 'sprites/datamine/weapon/1702198/';
const meta = JSON.parse(fs.readFileSync(R + dir + 'meta.json'));

if (meta.squash) { console.log('pictures already squashed'); process.exit(0); }

function squash(file) { // returns the new height and how far the picture's top moved down
  const im = PNG.sync.read(fs.readFileSync(R + file)), { width: w, height: h, data } = im, nh = Math.round(h * S), k = h / nh;
  const out = new PNG({ width: w, height: nh });
  for (let y = 0; y < nh; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0, a = 0, wt = 0;
    for (let sy = y * k; sy < (y + 1) * k - 1e-9; ) { // area average, premultiplied by alpha
      const iy = Math.floor(sy), cover = Math.min(iy + 1, (y + 1) * k) - sy, i = (iy * w + x) * 4, al = data[i + 3] / 255;
      r += data[i] * al * cover; g += data[i + 1] * al * cover; b += data[i + 2] * al * cover; a += al * cover; wt += cover; sy += cover;
    }
    const o = (y * w + x) * 4, al = a / wt;
    out.data[o] = al ? Math.round(r / a) : 0; out.data[o + 1] = al ? Math.round(g / a) : 0; out.data[o + 2] = al ? Math.round(b / a) : 0; out.data[o + 3] = Math.round(al * 255);
  }
  fs.writeFileSync(R + file, PNG.sync.write(out));
  return nh;
}
function newOrigin(oy, h, nh) { return Math.round(oy * nh / h); }

const poses = JSON.parse(fs.readFileSync(R + 'poses/w/1702198.json'));
const stand = poses.actions.stand2, poseFile = stand[0][0].f;
const meta2 = JSON.parse(fs.readFileSync(R + dir + 'meta2.json'));
const done = new Set();
for (const [pic, m] of [[dir + 'weapon.png', meta], [dir + 'weapon.2.png', meta2]]) {
  const p = m.parts[0], oldH = p.h, nh = squash(pic), noy = newOrigin(p.origin.y, oldH, nh);
  if (pic.endsWith('.2.png')) for (const fr of stand) for (const q of fr) q.y += p.origin.y - noy; // the pose's top moves so the grip stays put
  p.h = nh; p.origin.y = noy; done.add(pic);
}
// the standing frames use their own copy of weapon.2's picture
squash(poseFile);
meta.squash = S;
fs.writeFileSync(R + dir + 'meta.json', JSON.stringify(meta, null, 1) + '\n');
fs.writeFileSync(R + dir + 'meta2.json', JSON.stringify(meta2, null, 1) + '\n');
fs.writeFileSync(R + 'poses/w/1702198.json', JSON.stringify(poses));
console.log('squashed', [...done, poseFile].join(', '));
