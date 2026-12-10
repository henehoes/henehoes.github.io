// Guild emblem art from espy.world's Guild Emblem Creator (the owner, 2026-12-10: use espy for now, replace with our own extraction from the game files later).
// 31 frames and 112 emblems in 5 categories, each in 16 colours, as small pre-coloured PNGs -> public/sprites/emblem/{bg,fg}/...
// Paced politely (4 at a time); files already on disk are skipped, so it can be re-run.
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
const FRAMES = 31, EMBLEMS = { animal: 21, plant: 7, pattern: 22, letter: 36, etc: 26 };
const COLOURS = ['black', 'white', 'peach', 'red', 'orange', 'yellow', 'light-green', 'dark-green', 'light-cyan', 'dark-cyan', 'light-blue', 'dark-blue', 'light-purple', 'dark-purple', 'olive', 'brown'];
const nn = n => String(n).padStart(2, '0');
const jobs = [];
for (const c of COLOURS) {
  for (let i = 0; i < FRAMES; i++) jobs.push([`bg/${c}/bg${nn(i)}_${c}.png`]);
  for (const [k, n] of Object.entries(EMBLEMS)) for (let i = 0; i < n; i++) jobs.push([`fg/${k}/${c}/${k}${nn(i)}_${c}.png`]);
}
let done = 0, failed = [];
const run = async ([path]) => {
  const out = `public/sprites/emblem/${path}`;
  if (existsSync(out)) { done++; return; }
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch(`https://espy.world/msgec/${path}`, { headers: { 'User-Agent': 'classic-henehoes/1.0 (asset import, paced)' } });
      if (r.ok) { mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, Buffer.from(await r.arrayBuffer())); done++; return; }
      if (r.status === 404) break;
    } catch {}
    await new Promise(r => setTimeout(r, 500 * (t + 1)));
  }
  failed.push(path);
};
const queue = [...jobs];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
console.log(`${done}/${jobs.length} files, ${failed.length} failed`, failed.slice(0, 10));
