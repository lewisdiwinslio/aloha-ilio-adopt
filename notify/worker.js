// Aloha ʻĪlio Rescue: notification service (Cloudflare Worker).
// Stand-alone: it shares no code, storage or keys with any other app.
// - Visitors opt in from the app (Get notified). Each subscription keeps its own choices and favorites.
// - Every 10 minutes it reads the app's public data (dogs, events, news) and sends:
//     new dogs listed, adoption events the morning before, and favorites that go pending or find a home.
// - Needs one KV namespace bound as NOTIFY. No secrets to paste: the push keys are made on first use.

const DATA_URL = 'https://script.google.com/macros/s/AKfycbySBr33UPnoy-7VDKZb3mqH4psjYYFgnig3duWLYoFYyAJ7jQSJZ4-ut1cCaKKPLMI_YQ/exec';
const APP_URL = 'https://lewisdiwinslio.github.io/aloha-ilio-adopt/';
const ORG = 'Aloha ʻĪlio Rescue';
const TZ_OFFSET_MIN = -600; // Hawaiʻi: UTC-10, no daylight saving
const PREFS = ['newdogs', 'events', 'favs'];

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

/* ---------- bytes ---------- */
const enc = new TextEncoder();
export const b64u = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const ub64 = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const concat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function sha(s) { return b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))).slice(0, 24); }

/* ---------- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) ---------- */
export async function encryptPayload(sub, payload) {
  const uaPub = ub64(sub.keys.p256dh), auth = ub64(sub.keys.auth);
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(auth, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}
async function vapid(env) {
  let v = await env.NOTIFY.get('vapid', 'json');
  if (!v) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    v = { jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
    await env.NOTIFY.put('vapid', JSON.stringify(v));
  }
  return v;
}
export async function vapidHeader(v, endpoint) {
  const aud = new URL(endpoint).origin;
  const h = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const c = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL })));
  const key = await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(h + '.' + c)));
  return `vapid t=${h}.${c}.${sig}, k=${v.pub}`;
}
async function sendPush(env, sub, data) {
  const v = await vapid(env);
  const r = await fetch(sub.endpoint, { method: 'POST', body: await encryptPayload(sub, JSON.stringify(data)), headers: {
    Authorization: await vapidHeader(v, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' } });
  return r.status;
}
async function subscribers(env, keep) {
  const out = []; let cursor;
  do {
    const l = await env.NOTIFY.list({ prefix: 'sub:', cursor }); cursor = l.list_complete ? null : l.cursor;
    for (const k of l.keys) { const s = await env.NOTIFY.get(k.name, 'json'); if (s && keep(s)) out.push({ key: k.name, ...s }); }
  } while (cursor);
  return out;
}
async function pushTo(env, subs, data) {
  let sent = 0;
  for (const s of subs) {
    const st = await sendPush(env, s.sub, data).catch(() => 0);
    if (st === 404 || st === 410) await env.NOTIFY.delete(s.key); else if (st && st < 300) sent++;
  }
  return sent;
}

/* ---------- what to send ---------- */
const z = n => String(n).padStart(2, '0');
const parse = s => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
const ymd = d => d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
const addDay = (d, n) => { const x = parse(d); x.setDate(x.getDate() + n); return ymd(x); };
export function hawaiiNow(ms = Date.now()) {
  const d = new Date(ms + TZ_OFFSET_MIN * 60000);
  return { date: `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`, min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}
const visible = d => d && d.name && !/adopted|hidden|hold/i.test(d.status || '');
const dogUrl = d => APP_URL + '#/dog/' + encodeURIComponent(d.id);

// data: the app's public data; prev: what was seen last run. Returns notices to send and the state to keep.
export function whatToSend(data, prev, now) {
  const dogs = (data.dogs || []).filter(visible), out = [];
  const known = prev.known || null, status = prev.status || {};
  const ids = new Set(dogs.map(d => String(d.id)));
  if (known) {
    const fresh = dogs.filter(d => !known.includes(String(d.id)));
    if (fresh.length === 1) { const d = fresh[0]; out.push({ key: 'new:' + d.id, pref: 'newdogs', data: { title: `Meet ${d.name}`, body: d.tagline || `${d.name} just arrived at ${ORG} and is looking for a home.`, tag: 'new-' + d.id, url: dogUrl(d) } }); }
    else if (fresh.length > 1) out.push({ key: 'new:' + fresh.map(d => d.id).sort().join(','), pref: 'newdogs', data: { title: `${fresh.length} new dogs to meet`, body: fresh.map(d => d.name).join(', ') + ' just arrived and are looking for homes.', tag: 'new', url: APP_URL } });
    for (const d of dogs) { const was = status[d.id]; if (was && !/pending/i.test(was) && /pending/i.test(d.status || '')) out.push({ key: 'pend:' + d.id, fav: String(d.id), data: { title: `${d.name} has an adoption pending`, body: 'Someone has applied. Tap to meet other dogs still waiting for a home.', tag: 'fav-' + d.id, url: APP_URL } }); }
    const adoptedNews = (data.news || []).filter(n => /adopt/i.test(n.kind || '') || /found a home/i.test(n.title || ''));
    for (const id of known) if (!ids.has(id)) {
      const name = (prev.names || {})[id]; if (!name) continue;
      if (adoptedNews.some(n => String(n.dog || n.title || '').toLowerCase().includes(name.toLowerCase())))
        out.push({ key: 'home:' + id, fav: id, data: { title: `${name} found a home!`, body: 'Thank you for caring. Tap to meet other dogs still waiting.', tag: 'fav-' + id, url: APP_URL } });
    }
  }
  const tomorrow = addDay(now.date, 1);
  if (now.min >= 9 * 60 && now.min < 12 * 60) for (const e of data.events || []) {
    if (String(e.date || '').slice(0, 10) !== tomorrow || !e.title) continue;
    const when = [e.start, e.end].filter(Boolean).join('–'), where = e.place || e.address || '';
    out.push({ key: 'ev:' + tomorrow + ':' + e.title, pref: 'events', data: { title: `Tomorrow: ${e.title}`, body: [when, where].filter(Boolean).join(', ') || 'Adoption event', tag: 'ev-' + tomorrow, url: APP_URL + '#/events' } });
  }
  const next = { known: [...ids], status: Object.fromEntries(dogs.map(d => [String(d.id), d.status || ''])), names: { ...(prev.names || {}), ...Object.fromEntries(dogs.map(d => [String(d.id), d.name])) } };
  return { out, next };
}

async function run(env) {
  const data = await (await fetch(DATA_URL + '?t=' + Date.now())).json();
  if (!data || !Array.isArray(data.dogs) || !data.dogs.length) return { skipped: 'no data' }; // a failed load is not "every dog left"
  const prev = (await env.NOTIFY.get('state', 'json')) || {};
  const { out, next } = whatToSend(data, prev, hawaiiNow());
  let sent = 0;
  for (const x of out) {
    const k = 'sent:' + x.key; if (await env.NOTIFY.get(k)) continue;
    await env.NOTIFY.put(k, '1', { expirationTtl: 30 * 86400 });
    const subs = await subscribers(env, s => s.prefs && (x.fav ? s.prefs.favs && (s.favs || []).map(String).includes(x.fav) : s.prefs[x.pref]));
    sent += await pushTo(env, subs, x.data);
  }
  await env.NOTIFY.put('state', JSON.stringify(next));
  return { notices: out.length, sent };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url), path = url.pathname.replace(/^\/al(?=\/)/, ''); // the app's notification panel calls /al/…
    try {
      if (path === '/vapid') return json({ key: (await vapid(env)).pub });
      if (req.method !== 'POST') return json({ ok: true, app: ORG + ' notifications' });
      const b = await req.json().catch(() => ({}));
      const ep = b.sub ? b.sub.endpoint : b.endpoint;
      if (!ep || !/^https:\/\//.test(ep)) return json({ error: 'bad request' }, 400);
      const key = 'sub:' + await sha(ep);
      if (path === '/subscribe') {
        if (!b.sub.keys || !b.sub.keys.p256dh || !b.sub.keys.auth) return json({ error: 'bad request' }, 400);
        const prefs = Object.fromEntries(PREFS.map(p => [p, !!(b.prefs || {})[p]]));
        const favs = Array.isArray(b.favs) ? b.favs.map(String).slice(0, 200) : [];
        await env.NOTIFY.put(key, JSON.stringify({ sub: b.sub, prefs, favs, at: Date.now() }));
        return json({ ok: true });
      }
      if (path === '/favs') { const s = await env.NOTIFY.get(key, 'json'); if (s) { s.favs = (b.favs || []).map(String).slice(0, 200); await env.NOTIFY.put(key, JSON.stringify(s)); } return json({ ok: true }); }
      if (path === '/unsubscribe') { await env.NOTIFY.delete(key); return json({ ok: true }); }
      if (path === '/test') {
        const s = await env.NOTIFY.get(key, 'json'); if (!s) return json({ error: 'not subscribed' }, 404);
        const n = await pushTo(env, [{ key, ...s }], { title: `${ORG} notifications are on`, body: 'This is how they will look on this phone.', tag: 'test' });
        return json({ ok: true, sent: n });
      }
      return json({ error: 'not found' }, 404);
    } catch (e) { return json({ error: 'server error' }, 500); }
  },
  async scheduled(evt, env, ctx) { ctx.waitUntil(run(env)); },
};
