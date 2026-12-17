// Maya → Twigg proxy (Cloudflare Worker).
//
// Twigg's API does not accept calls from other websites, and its key must never be
// stored in a browser. This small Worker holds the key and passes only the calls
// Maya needs through to https://api.twigg.ai.
//
// Secrets (set with `npx wrangler secret put NAME`):
//   TWIGG_API_KEY  your tw_live_… key from https://twigg.ai/dashboard/api-keys
//   APP_TOKEN      any long random password. Paste the same value into Maya → Settings.
// Optional variable:
//   ALLOWED_ORIGIN your app's origin, e.g. https://you.github.io (required)

const TWIGG = 'https://api.twigg.ai';

// Only these calls are let through. Anything else gets a 404.
const ROUTES = [
  ['POST', /^\/api\/v1\/chats\/external\/[A-Za-z0-9._~-]{1,128}\/responses$/],
  ['POST', /^\/api\/v1\/chats\/external\/[A-Za-z0-9._~-]{1,128}\/abort$/],
  ['GET', /^\/api\/v1\/models$/],
];

function cors(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || 'null',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Maya-Token',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
}

function json(status, code, message, env) {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status, headers: { 'Content-Type': 'application/json', ...cors(env) },
  });
}

function sameToken(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const hits = new Map();
function rateOk(req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (recent.length >= 30) { hits.set(ip, recent); return false; }
  recent.push(now); hits.set(ip, recent);
  if (hits.size > 1000) hits.clear();
  return true;
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (!env.TWIGG_API_KEY || !env.APP_TOKEN || !env.ALLOWED_ORIGIN) return json(500, 'proxy_not_configured', 'Set TWIGG_API_KEY, APP_TOKEN and ALLOWED_ORIGIN on the Worker.', env);
    if (req.headers.get('Origin') && req.headers.get('Origin') !== env.ALLOWED_ORIGIN) return json(403, 'origin_not_allowed', 'Origin not allowed.', env);
    if (!sameToken(req.headers.get('X-Maya-Token') || '', env.APP_TOKEN)) return json(401, 'unauthorized', 'Wrong app token.', env);

    const url = new URL(req.url);
    if (!ROUTES.some(([m, re]) => m === req.method && re.test(url.pathname))) return json(404, 'not_found', 'Not allowed through this proxy.', env);

    if (!rateOk(req)) return json(429, 'rate_limited', 'Too many requests. Wait a minute.', env);
    let body;
    if (req.method !== 'GET') {
      const text = await req.text();
      if (text.length > 65536) return json(413, 'too_large', 'Request too large.', env);
      try {
        const parsed = JSON.parse(text || '{}');
        if (typeof parsed.max_tokens === 'number') parsed.max_tokens = Math.min(parsed.max_tokens, 1000);
        body = JSON.stringify(parsed);
      } catch { body = text; }
    }
    const upstream = await fetch(TWIGG + url.pathname + url.search, {
      method: req.method,
      headers: {
        'Authorization': 'Bearer ' + env.TWIGG_API_KEY,
        'Content-Type': req.headers.get('Content-Type') || 'application/json',
        'Accept': req.headers.get('Accept') || '*/*',
      },
      body,
    });

    const headers = new Headers(cors(env));
    for (const h of ['Content-Type', 'Retry-After', 'Cache-Control']) {
      const v = upstream.headers.get(h); if (v) headers.set(h, v);
    }
    // Pass the body straight through so streamed replies arrive as they are written.
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
