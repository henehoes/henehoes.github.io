// Checks api/classicrank.js with ClassicRank stubbed (no key, no network). Run: node scripts/api-check.mjs
import handler from '../api/classicrank.js';

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${ok ? '' : detail}`); };

const call = async (url, { method = 'GET', headers = {} } = {}) => {
  const out = { status: 0, headers: {}, body: '' };
  const res = { statusCode: 200, setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, end: b => { out.body = b ?? ''; } };
  await handler({ url, method, headers }, res);
  out.status = res.statusCode; out.json = out.body ? JSON.parse(out.body) : null;
  return out;
};
let seen = [], upstream = () => new Response(JSON.stringify({ data: {} }), { status: 200 });
globalThis.fetch = async (url, init) => { seen.push({ url: String(url), init }); return upstream(); };

delete process.env.CLASSICRANK_KEY;
check('no key set: 503 not_set_up, and ClassicRank is not called', (await call('/api/classicrank?name=Sample')).status === 503 && seen.length === 0);
process.env.CLASSICRANK_KEY = 'PASTE_YOUR_KEY_HERE';
check('placeholder key: 503 not_set_up, and ClassicRank is not called', (await call('/api/classicrank?name=Sample')).status === 503 && seen.length === 0);
process.env.CLASSICRANK_KEY = 'crk_test_key';
for (const bad of ['', 'ab', 'a b', '../x', 'Sample/gear', 'x'.repeat(13), 'a%2Fb']) {
  const r = await call(`/api/classicrank?name=${bad}`);
  check(`bad name "${bad}": 400 and ClassicRank is not called`, r.status === 400 && r.json.error === 'bad_name' && seen.length === 0, `${r.status} ${seen.length}`);
}
check('POST is refused (405)', (await call('/api/classicrank?name=Sample', { method: 'POST' })).status === 405);

upstream = () => new Response(JSON.stringify({ data: {
  name: 'Sample', world: 'windia', look: { skin: 2003, face: 21032, hair: 31866, gender: 1 }, secret: 'x', level: 99,
  cash: { hat: { id: 1007136, name: 'Bunny Earmuffs', prism: { range: 0, tone: 40, chroma: 0, brightness: -10 }, extra: 1 }, shoes: { id: 'bad' }, cape: null },
} }), { status: 200 });
let r = await call('/api/classicrank?name=Sample');
const sent = seen.at(-1);
check('ok: 200 with only name, world, look and cash (a bad entry is dropped, extra fields are not passed on)', r.status === 200 && Object.keys(r.json).sort().join() === 'cash,look,name,world' && Object.keys(r.json.cash).join() === 'hat' && Object.keys(r.json.cash.hat).sort().join() === 'id,name,prism', r.body);
check('ok: ClassicRank is asked for that name and only the fields needed, with the key as a bearer token and a User-Agent', sent.url === 'https://classicrank.com/api/v1/characters/Sample?fields=name,world,look,cash' && sent.init.headers.Authorization === 'Bearer crk_test_key' && /classic-henehoes/.test(sent.init.headers['User-Agent']), sent.url);
check('ok: the answer is cached for a minute at the CDN', /s-maxage=60/.test(r.headers['cache-control']));
check('the key never appears in an answer', !r.body.includes('crk_test_key'));
check('CORS: the test site is allowed, another origin is not', (await call('/api/classicrank?name=Sample', { headers: { origin: 'https://henehoes.github.io' } })).headers['access-control-allow-origin'] === 'https://henehoes.github.io' && !(await call('/api/classicrank?name=Sample', { headers: { origin: 'https://evil.example' } })).headers['access-control-allow-origin']);

upstream = () => new Response('{}', { status: 404 });
r = await call('/api/classicrank?name=Nobody');
check('unknown character: 404 not_found', r.status === 404 && r.json.error === 'not_found');
upstream = () => new Response('{}', { status: 429, headers: { 'Retry-After': '7' } });
r = await call('/api/classicrank?name=Sample');
check('ClassicRank busy: 429 with its Retry-After', r.status === 429 && r.headers['retry-after'] === '7');
for (const code of [401, 403, 500]) { upstream = () => new Response('{}', { status: code }); r = await call('/api/classicrank?name=Sample'); check(`ClassicRank ${code}: 502 (a key problem is not shown to visitors)`, r.status === 502 && r.json.error === 'upstream'); }
upstream = () => { throw new Error('network'); };
check('ClassicRank unreachable: 502', (await call('/api/classicrank?name=Sample')).status === 502);

upstream = () => new Response(JSON.stringify({ data: { name: 'Sample', cash: {} } }), { status: 200 });
seen = []; let limited = null;
for (let i = 0; i < 60 && !limited; i++) { const x = await call('/api/classicrank?name=Sample'); if (x.status === 429) limited = x; }
check('rate cap: after about 50 calls a minute our own function answers 429 with Retry-After, keeping under ClassicRank\'s 60', !!limited && !!limited.headers['retry-after'] && seen.length <= 50, `${seen.length}`);

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
