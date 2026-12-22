/* POST /api/event  {"name":"sound","detail":"horn"}
   Adds one to a daily total. Never stores IP addresses, user agents or IDs. */
const KINDS = ['Steam', 'Diesel', 'Electric', 'Helper', 'Talking car', 'LionChief engine'];
const SOUNDS = ['crew', 'crossing', 'horn', 'whistle', 'chuff', 'brakes', 'clank', 'conductor', 'sleigh', 'own'];
const ERRORS = ['NetworkError', 'NotSupportedError', 'SecurityError', 'InvalidStateError', 'AbortError', 'Error'];
const EVENTS = {                       // allowed events, and the details each may carry
  view: null, demo: null, no_bluetooth: null, record: null, add_sound: null,
  connect: KINDS, connect_failed: ERRORS, sound: SOUNDS,
};
const MAX_REFERRERS = 100;             // per day, so junk requests can't fill the table

const done = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

function browser(ua){
  if (/Bluefy/i.test(ua)) return 'Bluefy';
  if (/Edg/.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/SamsungBrowser/.test(ua)) return 'Samsung Internet';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/Chrome|CriOS/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}
function device(ua){
  if (/iPhone|iPod/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Computer';
}

export async function onRequestPost({ request, env }){
  const url = new URL(request.url), ua = request.headers.get('User-Agent') || '';
  if (request.headers.get('Origin') !== url.origin) return done(403);
  if (/bot|crawl|spider|slurp|preview|lighthouse/i.test(ua)) return done(204);

  let event;
  try{
    const body = await request.text();
    if (body.length > 500) return done(413);
    event = JSON.parse(body);
  }catch(_){ return done(400); }
  const name = event?.name, detail = event?.detail ?? '';
  if (typeof name !== 'string' || !Object.hasOwn(EVENTS, name)) return done(400);
  if (EVENTS[name] ? !EVENTS[name].includes(detail) : detail !== '') return done(400);

  const day = new Date().toISOString().slice(0, 10);
  const add = (n, d) => env.DB.prepare(
    'INSERT INTO counts (day, name, detail, n) VALUES (?1, ?2, ?3, 1) ON CONFLICT DO UPDATE SET n = n + 1').bind(day, n, d);
  const writes = [add(name, detail)];
  if (name === 'view'){
    writes.push(add('browser', browser(ua)), add('device', device(ua)), add('country', request.cf?.country || 'Unknown'));
    const ref = String(event.ref || '').toLowerCase();
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(ref) && ref.length <= 60 && ref !== url.hostname)
      writes.push(env.DB.prepare(
        `INSERT INTO counts (day, name, detail, n) SELECT ?1, 'referrer', ?2, 1
         WHERE EXISTS (SELECT 1 FROM counts WHERE day = ?1 AND name = 'referrer' AND detail = ?2)
            OR (SELECT COUNT(*) FROM counts WHERE day = ?1 AND name = 'referrer') < ?3
         ON CONFLICT DO UPDATE SET n = n + 1`).bind(day, ref, MAX_REFERRERS));
  }
  try{ await env.DB.batch(writes); }catch(e){ console.error(e); return done(503); }
  return done(204);
}
