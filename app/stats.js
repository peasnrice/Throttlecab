const $ = id => document.getElementById(id);
const el = (tag, text) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; return e; };
const store = { get: () => { try{ return localStorage.getItem('throttle-stats-key') || ''; }catch(_){ return ''; } },
                set: v => { try{ v ? localStorage.setItem('throttle-stats-key', v) : localStorage.removeItem('throttle-stats-key'); }catch(_){} } };
const num = n => n.toLocaleString();
const nice = day => new Date(day + 'T00:00Z').toLocaleDateString([], { month:'short', day:'numeric', timeZone:'UTC' });
const SOUND = { crew:'Crew talk', crossing:'Crossing bell', horn:'Diesel horn', whistle:'Steam whistle', chuff:'Steam engine',
                brakes:'Air brakes', clank:'Couplers', conductor:'Conductor whistle', sleigh:'Sleigh bells', own:'Their own sounds' };
let regions; try{ regions = new Intl.DisplayNames(undefined, { type:'region' }); }catch(_){}
const country = c => { try{ return /^[A-Z]{2}$/.test(c) ? regions.of(c) : c; }catch(_){ return c; } };
const LISTS = [['referrer', 'Came from'], ['country', 'Countries', country], ['device', 'Devices'], ['browser', 'Browsers'],
               ['connect', 'Engines connected'], ['sound', 'Sounds played', s => SOUND[s] || s], ['connect_failed', 'Connection errors']];
let key = store.get(), days = 30, request = 0;

async function load(){
  const mine = ++request;
  $('login').classList.toggle('hidden', !!key);
  if (!key){ $('report').classList.add('hidden'); $('ranges').classList.add('hidden'); return; }
  $('msg').textContent = 'Loading…';
  try{
    const res = await fetch('/api/stats?days=' + days, { headers:{ Authorization:'Bearer ' + key } });
    if (mine !== request) return;
    if (res.status === 401){ key = ''; store.set(''); await load(); $('msg').textContent = 'That key didn’t work.'; return; }
    if (!res.ok) throw new Error();
    const data = await res.json();
    if (mine !== request) return;
    store.set(key); draw(data); $('msg').textContent = '';
  }catch(_){ if (mine === request) $('msg').textContent = 'Couldn’t load the stats. Try again in a moment.'; }
}

function draw({ daily, totals }){
  const total = name => totals.filter(t => t.name === name).reduce((sum, t) => sum + t.n, 0);
  $('report').classList.remove('hidden'); $('ranges').classList.remove('hidden');
  document.querySelectorAll('#ranges button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.days === days));

  $('figures').replaceChildren(...[['Visits', 'view'], ['Trains connected', 'connect'], ['Demos started', 'demo'], ['Sounds played', 'sound'],
    ['Recordings made', 'record'], ['No Bluetooth', 'no_bluetooth']].map(([label, name]) => {
      const d = el('div'); d.append(el('dt', label), el('dd', num(total(name)))); return d; }));

  const max = Math.max(...daily.map(d => d.n));
  $('max').textContent = max ? num(max) : 'No visits yet';
  $('bars').replaceChildren(...daily.map((d, i) => {
    const col = el('div'), bar = el('i'), label = `${nice(d.day)}: ${num(d.n)} ${d.n === 1 ? 'visit' : 'visits'}`;
    bar.style.height = max ? (d.n / max * 100) + '%' : '0';
    col.append(bar); col.tabIndex = 0; col.setAttribute('role', 'img'); col.setAttribute('aria-label', label);
    const show = () => { const t = $('tip'); t.textContent = label; t.style.left = Math.min(90, Math.max(10, (i + .5) / daily.length * 100)) + '%'; t.classList.remove('hidden'); };
    const hide = () => $('tip').classList.add('hidden');
    col.addEventListener('pointerenter', show); col.addEventListener('focus', show);
    col.addEventListener('pointerleave', hide); col.addEventListener('blur', hide);
    return col;
  }));
  $('ends').replaceChildren(el('span', nice(daily[0].day)), el('span', 'Today'));
  $('rows').replaceChildren(...[...daily].reverse().map(d => { const r = el('tr'); r.append(el('td', nice(d.day)), el('td', num(d.n))); return r; }));

  $('lists').replaceChildren(...LISTS.map(([name, title, label = x => x]) => {
    const s = el('section'), items = totals.filter(t => t.name === name), ol = el('ol');
    s.append(el('h2', title));
    if (!items.length){ const p = el('p', 'Nothing yet'); p.className = 'fine'; p.style.margin = 0; s.append(p); return s; }
    ol.append(...items.slice(0, 10).map(t => {
      const li = el('li'), bar = el('i'); bar.style.width = (t.n / items[0].n * 100) + '%';
      li.append(el('span', label(t.detail)), el('b', num(t.n)), bar); return li; }));
    s.append(ol); return s;
  }));
}

$('login').addEventListener('submit', ev => { ev.preventDefault(); key = $('key').value.trim(); $('key').value = ''; load(); });
$('ranges').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b){ days = +b.dataset.days; load(); } });
load();
