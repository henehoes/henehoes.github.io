// Import from ClassicRank: GET /api/classicrank?name=<in-game name> answers with one character's look and Cash Shop items.
// It runs on the server because the partner fields (look, cash) need the owner's key, which must never reach the browser: the key is read from the
// CLASSICRANK_KEY environment variable (Vercel project settings; for `npm run dev`, a .env.local file, which is git-ignored). Only the fields the
// app needs are passed on. Cached for a minute by Vercel's CDN, and ClassicRank's own limit for code is 60 read requests a minute, so the
// requests this function makes are capped below that.
const NAME = /^[A-Za-z0-9]{3,12}$/; // in-game names are 4-12 letters and digits; a cut-off name can be shorter
const UPSTREAM = 'https://classicrank.com/api/v1/characters/';
const USER_AGENT = 'classic-henehoes/1.0 (+https://henehoes.github.io)';
const ORIGINS = new Set(['https://henehoes.github.io']); // the test site calls this function from another address; Vercel's own site calls it from the same one
const MAX_PER_MINUTE = 50; // per server instance, best effort; ClassicRank's cap for code is 60

const recent = [];
const allowed = () => {
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return Math.ceil((60_000 - (now - recent[0])) / 1000);
  recent.push(now);
  return 0;
};

const send = (res, status, body, headers = {}) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
};

export default async function handler(req, res) {
  const origin = req.headers?.origin;
  if (origin && ORIGINS.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  if (req.method === 'OPTIONS') return send(res, 204, {}, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' });
  if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });

  const name = (new URL(req.url, 'http://localhost').searchParams.get('name') ?? '').trim();
  if (!NAME.test(name)) return send(res, 400, { error: 'bad_name' });
  const key = process.env.CLASSICRANK_KEY;
  if (!key?.startsWith('crk_')) return send(res, 503, { error: 'not_set_up' }); // missing, or still the placeholder from .env.local
  const wait = allowed();
  if (wait) return send(res, 429, { error: 'busy' }, { 'Retry-After': String(wait) });

  let up;
  try {
    up = await fetch(`${UPSTREAM}${encodeURIComponent(name)}?fields=name,world,look,cash`, {
      headers: { Authorization: `Bearer ${key}`, 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch { return send(res, 502, { error: 'unreachable' }); }

  if (up.status === 404) return send(res, 404, { error: 'not_found' }, { 'Cache-Control': 'public, s-maxage=30' });
  if (up.status === 429 || up.status === 503) return send(res, 429, { error: 'busy' }, { 'Retry-After': up.headers.get('Retry-After') ?? '10' });
  if (!up.ok) return send(res, 502, { error: 'upstream' }); // 401 or 403 means the key is wrong or lacks the partner fields: not for visitors to see
  const { data } = await up.json().catch(() => ({}));
  if (!data || typeof data !== 'object') return send(res, 502, { error: 'upstream' });

  const cash = {};
  for (const [slot, v] of Object.entries(data.cash ?? {})) {
    if (v && Number.isInteger(v.id)) cash[slot] = { id: v.id, name: typeof v.name === 'string' ? v.name : null, prism: v.prism && typeof v.prism === 'object' ? v.prism : null };
  }
  return send(res, 200, { name: data.name, world: data.world, look: data.look ?? null, cash }, { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300' });
}
