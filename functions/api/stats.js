/* GET /api/stats?days=30, with "Authorization: Bearer <STATS_KEY>" */
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
const digest = text => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));

export async function onRequestGet({ request, env }){
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (!env.STATS_KEY || !given) return json({ error: 'Key needed' }, 401);
  const [a, b] = await Promise.all([digest(given), digest(env.STATS_KEY)]);
  if (!crypto.subtle.timingSafeEqual(a, b)) return json({ error: 'Wrong key' }, 401);

  const asked = Number(new URL(request.url).searchParams.get('days'));
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  const now = Date.now(), list = Array.from({ length: days }, (_, i) => new Date(now - (days - 1 - i) * 864e5).toISOString().slice(0, 10));
  const [totals, daily] = await env.DB.batch([
    env.DB.prepare('SELECT name, detail, SUM(n) AS n FROM counts WHERE day >= ? GROUP BY name, detail ORDER BY n DESC, detail').bind(list[0]),
    env.DB.prepare("SELECT day, n FROM counts WHERE day >= ? AND name = 'view'").bind(list[0]),
  ]);
  const byDay = Object.fromEntries(daily.results.map(r => [r.day, r.n]));
  return json({ daily: list.map(day => ({ day, n: byDay[day] || 0 })), totals: totals.results });
}
