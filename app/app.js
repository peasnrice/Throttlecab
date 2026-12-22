/* ---------- Language ----------
   French pages load fr/strings.js first. Text without a translation stays in English. */
const STRINGS = globalThis.THROTTLE_STRINGS || {};
const tr = (text, values = {}) => (STRINGS[text] || text).replace(/\{(\w+)\}/g, (_, k) => values[k]);
// The browser's own errors are always in English, so other languages show our wording instead
const errorText = (e, fallback) => (globalThis.THROTTLE_STRINGS && e instanceof DOMException) ? tr(fallback) : (e.message || tr(fallback));

/* ---------- Anonymous counts ----------
   Adds one to a daily total on this site's own server (functions/api/event.js).
   No cookies, IDs or names, and it stays quiet if the browser asks not to be tracked. */
const COUNTING = !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !navigator.globalPrivacyControl && navigator.doNotTrack !== '1';
function track(name, detail = '', extra){
  if (!COUNTING) return;
  try{ navigator.sendBeacon('/api/event', JSON.stringify({ name, detail, ...extra })); }catch(_){}
}
{
  let ref = ''; try{ ref = new URL(document.referrer).hostname; }catch(_){}
  track('view', '', { ref });
}

/* ---------- LionChief BLE protocol (from the official LionChief app) ---------- */
const WRITE_CHAR = '08590f7e-db05-467e-8757-72f6faeb13d4';
const AUDIO_CHAR = '08590f7e-db05-467e-8757-72f6faeb15d4';   // engine speaker stream
const READ_CHAR  = '08590f7e-db05-467e-8757-72f6faeb14d3';   // engine status replies
const SERVICE    = 'e20a39f4-73f5-4bc4-a12f-17d1ad07a961';
const MAX_SPEED  = 31;
const CMD = { speed:0x45, dir:0x46, bell:0x47, horn:0x48, front:0x49, rear:0x4A, disconnect:0x4B,
              master:0x4C, volume:0x44, smoke:0x50, status:0x01, talk:0x4D, audioStart:0x68, audioStop:0x69 };
const VOL_TYPE = { horn:1, bell:2, voice:3, engine:4 };
const PITCHES  = [-2,-1,0,1,2];             // pitch slider positions -> signed byte
const ENGINE_KINDS = {'0':'Steam','1':'Diesel','2':'Electric','3':'Helper','4':'Helper','5':'Helper','6':'Helper','B':'Talking car','C':'Talking car'};

/* ---------- Bluetooth log ----------
   Phones have no console, so open the site with ?log, or tap the logo five times, to see this on
   screen. Lines last until the tab closes, so a reload keeps them. Nothing is sent anywhere. */
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);   // iPads can say they are Macs
let logLines = [], logBox = null;
try{ logLines = JSON.parse(sessionStorage.getItem('throttle-log')) || []; }catch(_){}
function log(text){
  logLines.push(new Date().toTimeString().slice(0, 8) + ' ' + text);
  logLines = logLines.slice(-200);
  try{ sessionStorage.setItem('throttle-log', JSON.stringify(logLines)); }catch(_){}
  console.info(text);
  drawLog();
}
function drawLog(){ if (logBox){ logBox.textContent = logLines.join('\n'); logBox.scrollTop = logBox.scrollHeight; } }
function showLog(){
  if (logBox) return;
  const panel = document.createElement('div'), copy = document.createElement('button');
  panel.className = 'btlog'; logBox = document.createElement('pre'); copy.textContent = 'Copy log';
  copy.onclick = () => navigator.clipboard.writeText(logLines.join('\n')).then(() => toast('Log copied'), () => toast('Couldn’t copy. Take a screenshot instead.'));
  panel.append(logBox, copy); document.body.append(panel); drawLog();
}
log('page opened: ' + navigator.userAgent);
if (/[?&#]log\b/i.test(location.search + location.hash)) showLog();      // any case: phones capitalise the first letter
{
  let taps = [];
  document.querySelector('.brand').addEventListener('click', () => {
    taps = [...taps, performance.now()].slice(-5);
    if (taps.length === 5 && taps[4] - taps[0] < 3000) showLog();
  });
}
// How a characteristic will be written to: 'fast' has no acknowledgement, 'acknowledged' waits for one
const writeType = ch => ch.writeValueWithoutResponse && ch.properties.writeWithoutResponse ? 'fast' : 'acknowledged';

window.addEventListener('unhandledrejection', e => e.preventDefault());
function frame(cmd, ...args){
  const b = [0x00, cmd, ...args.map(v => v & 0xFF)];
  const sum = b.reduce((a,v)=>a+v,0);
  b.push((0 - sum) & 0xFF);
  return new Uint8Array(b);
}

/* ---------- Engine model ---------- */
let engines = [], current = null, uid = 0, view = 'drive';

class Engine {
  constructor(name, device, ch, demo=false){
    this.id = ++uid; this.name = name; this.device = device; this.ch = ch; this.demo = demo;
    this.speed = 0; this.dir = 1; this.bell = false; this.smoke = false;
    this.vol = { master:5, horn:10, bell:10, voice:10, engine:10 }; this.pitch = { horn:2, bell:2 };
    this.chain = Promise.resolve(); this.pendingSpeed = null; this.speedBusy = false;
    const parts = (name||'').split('-');   // e.g. LC-0-1-ABCD
    this.kind = ENGINE_KINDS[parts[1]] || 'LionChief engine';
  }
  send(bytes, ch = this.ch, withResponse = false){
    let err = null;
    this.chain = this.chain.then(async () => {
      if (this.demo) return;
      if (!this.device.gatt.connected) throw new Error('disconnected');
      if (!withResponse && writeType(ch) === 'fast')
        await ch.writeValueWithoutResponse(bytes);
      else await (ch.writeValueWithResponse ? ch.writeValueWithResponse(bytes) : ch.writeValue(bytes));
    }).catch(e => { err = e; console.warn(e); });
    return this.chain.then(() => { if (err) throw err; });
  }
  // Speed writes are coalesced so dragging the throttle never floods the radio
  setSpeed(s){
    this.speed = s; this.pendingSpeed = s;
    if (this.speedBusy) return;
    this.speedBusy = true;
    const pump = () => {
      if (this.pendingSpeed === null){ this.speedBusy = false; return; }
      const v = this.pendingSpeed; this.pendingSpeed = null;
      this.send(frame(CMD.speed, v)).catch(()=>{}).then(pump);
    };
    pump();
  }
}

/* ---------- Connection ---------- */
const hasBt = !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

async function connect(){
  if (!hasBt){ toast(tr('Bluetooth isn’t available in this browser')); return; }
  try{
    const device = await navigator.bluetooth.requestDevice({
      filters:[{ namePrefix:'LC' }],
      optionalServices:[SERVICE]
    });
    await connectDevice(device);
  }catch(e){
    if (e.name === 'NotFoundError') return;          // closed the picker
    toast(errorText(e, 'Couldn’t connect'));
    track('connect_failed', ['NetworkError', 'NotSupportedError', 'SecurityError', 'InvalidStateError', 'AbortError'].includes(e.name) ? e.name : 'Error');
  }
}

const connecting = new Set();
async function connectDevice(device, auto = false){
  const open = engines.find(e => e.device === device);
  if (open){ if (!auto) select(open); return; }
  if (connecting.has(device)) return;
  connecting.add(device); stopWaiting(device);
  try{
    toast(tr('Connecting to {name}…', { name:fullName({ name:device.name || tr('Engine') }) }));
    const server = await device.gatt.connect();
    let ch = null, audio = null, notify = null, svcs = [];
    try{ svcs = [await server.getPrimaryService(SERVICE)]; }catch(e){ svcs = await server.getPrimaryServices(); }
    for (const svc of svcs){
      try{ ch = await svc.getCharacteristic(WRITE_CHAR); }catch(_){ continue; }
      try{ audio = await svc.getCharacteristic(AUDIO_CHAR); }catch(_){}
      try{ notify = await svc.getCharacteristic(READ_CHAR); }catch(_){}
      break;
    }
    if (!ch) throw new Error(tr('This doesn’t look like a LionChief engine'));
    const eng = new Engine(device.name || 'Engine', device, ch);
    eng.audio = audio;
    const can = c => ['write', 'writeWithoutResponse'].filter(p => c.properties?.[p]).join('+') || 'unknown';
    log(`connected ${eng.name}; commands ${writeType(ch)} (${can(ch)}); audio ${audio ? `${writeType(audio)} (${can(audio)})` : 'none'}`);
    device.addEventListener('gattserverdisconnected', () => onLost(eng), { once:true });
    engines.push(eng);
    if (auto && current) renderChips(); else select(eng);     // never switch away from a train being driven
    eng.send(frame(CMD.dir, 1)); eng.setSpeed(0); restoreSound(eng);
    if (notify){
      try{
        notify.addEventListener('characteristicvaluechanged', ev => onStatus(eng, new Uint8Array(ev.target.value.buffer)));
        await notify.startNotifications();
        eng.send(frame(CMD.status));
        eng.poll = setInterval(() => { if (engines.includes(eng)) eng.send(frame(CMD.status)).catch(()=>{}); else clearInterval(eng.poll); }, 3000);
      }catch(e){ console.warn('status unavailable', e); }
    }
    toast(tr('Connected ✓')); buzz(30); track('connect', eng.kind);
    keepAwake();
  }catch(e){
    try{ if (!engines.some(x => x.device === device)) device.gatt.disconnect(); }catch(_){}
    throw e;
  }finally{ connecting.delete(device); }
}

/* ---------- Connecting by itself ----------
   Needs Chrome's "new permissions backend for Web Bluetooth" flag (see /faq#autoconnect).
   Without it getDevices() doesn't exist and none of this runs. Trains picked once before are
   watched for, and joined when they switch on. */
const waiting = new Map();                 // device -> AbortController
function stopWaiting(device){ waiting.get(device)?.abort(); waiting.delete(device); renderWaiting(); }
function renderWaiting(){
  const names = [...waiting.keys()].map(d => fullName({ name:d.name }));
  $('waiting').textContent = names.length ? tr('Waiting for {names}…', { names:names.join(', ') }) : '';
}
async function waitFor(device, tries = 3){
  if (!device.watchAdvertisements || waiting.has(device) || engines.some(e => e.device === device)) return;
  const stop = new AbortController(); waiting.set(device, stop); renderWaiting();
  device.addEventListener('advertisementreceived', async () => {
    if (stop.signal.aborted) return;
    try{ await connectDevice(device, true); }
    catch(e){ console.warn('autoconnect', e); if (tries > 1) setTimeout(() => waitFor(device, tries - 1), 2000); }
  }, { once:true, signal:stop.signal });
  try{ await device.watchAdvertisements({ signal:stop.signal }); }
  catch(e){ if (!stop.signal.aborted){ console.warn('autoconnect', e); stopWaiting(device); } }
}
async function autoConnect(){
  if (!hasBt || !navigator.bluetooth.getDevices) return;
  try{ (await navigator.bluetooth.getDevices()).filter(d => /^LC/.test(d.name || '')).forEach(d => waitFor(d)); }
  catch(e){ console.warn('autoconnect', e); }
}

function demo(){
  const eng = new Engine('LC-0-1-DEMO', null, null, true);
  eng.name = 'Demo engine';
  engines.push(eng); select(eng); restoreSound(eng); toast(tr('Demo mode — nothing is sent')); track('demo');
}

/* Status reply (type 0x81): what the engine is actually doing, including its smoke switch */
function onStatus(eng, b){
  if (b.length < 8 || b[1] !== 0x81) return;
  const caps = b[6], st = b[7];
  eng.status = {
    rearCoupler: !!(caps & 1), frontCoupler: !!(caps & 2), smokeUnit: !!(caps & 8),
    smokeOn: !!(st & 8), smokeSwitch: !!(st & 16), bell: !!(st & 2), master: b[5],
  };
  const recent = t => t && performance.now() - t < 1500;   // don't undo a tap the engine hasn't caught up with
  if (!recent(eng.smokeSentAt)) eng.smoke = eng.status.smokeOn && eng.status.smokeSwitch;
  if (!recent(eng.bellSentAt)) eng.bell = eng.status.bell;
  if (b[5] <= 7 && !eng.audioBusy) eng.vol.master = b[5];   // ignore the brief mute while a clip starts
  if (eng === current) render();
}

function onLost(eng){
  log(`link lost: ${eng.name}`);
  eng.lost?.();                                 // sounds.js: was audio playing?
  if (!engines.includes(eng)) return;
  engines = engines.filter(e => e !== eng);
  toast(tr('{name} disconnected', { name:fullName(eng) }));
  if (navigator.bluetooth?.getDevices) waitFor(eng.device);     // dropped, not disconnected on purpose: rejoin when it's back
  select(engines[0] || null);
}

async function disconnect(eng){
  if (!eng) return;
  engines = engines.filter(e => e !== eng);
  if (!eng.demo){
    try{ eng.setSpeed(0); await eng.send(frame(CMD.disconnect)); eng.device.gatt.disconnect(); }catch(_){}
  }
  closeSheet(); select(engines[0] || null);
}

/* ---------- UI ---------- */
const $ = id => document.getElementById(id);
const ui = { empty:$('empty'), cab:$('cab'), stop:$('stop') };

function select(eng){
  current = eng;
  const has = !!eng;
  ui.empty.classList.toggle('hidden', has);
  $('work').classList.toggle('hidden', !has);
  document.body.classList.toggle('home', !has);
  document.body.dataset.view = view;      // phones show one view; CSS shows both on wide screens
  $('tabs').classList.toggle('hidden', !has);
  ui.stop.classList.toggle('hidden', !has);
  renderChips();
  if (has) render();
}

function renderChips(){
  const el = $('engines'); el.innerHTML = '';
  engines.forEach(e => {
    const c = document.createElement('button');
    c.className = 'chip' + (e===current?' active':'');
    c.textContent = shortName(e); c.setAttribute('aria-pressed', e === current);
    c.onclick = () => select(e);
    el.appendChild(c);
  });
  el.querySelector('.active')?.scrollIntoView({ block:'nearest', inline:'center' });   // long names can overflow on phones
}
/* Names people give their trains: kept in this browser, looked up by Bluetooth name */
let trainNames = {};
try{ trainNames = JSON.parse(localStorage.getItem('throttle-train-names')) || {}; }catch(_){}
const trainKey = e => 'train:' + e.name;
const originalName = e => e.demo ? tr('Demo engine') : (e.name || tr('Engine'));
const fullName = e => trainNames[trainKey(e)] || originalName(e);
const shortName = e => trainNames[trainKey(e)] || (e.demo ? tr('Demo') : (e.name.split('-').pop() || e.name));
function renameTrain(e, text){
  const name = text.trim().replace(/\s+/g, ' ');
  if (name) trainNames[trainKey(e)] = name; else delete trainNames[trainKey(e)];   // empty: back to the original
  try{ localStorage.setItem('throttle-train-names', JSON.stringify(trainNames)); }catch(_){}
  renderChips(); render();
}

function render(){
  const e = current; if (!e) return;
  $('engName').textContent = fullName(e);
  $('engClass').textContent = tr(e.kind);
  const pct = e.speed / MAX_SPEED;
  $('spd').textContent = e.speed;
  $('spdLbl').textContent = tr(e.speed === 0 ? 'Stopped' : e.dir===1 ? 'Forward' : 'Reverse');
  const arc = $('arc');
  arc.setAttribute('stroke-dasharray', `${(pct*100).toFixed(1)} 101`);
  arc.setAttribute('stroke', e.dir===1 ? 'var(--accent)' : 'var(--blue)');
  $('dir').classList.toggle('rev', e.dir===2);
  document.querySelectorAll('#dir button').forEach(b => b.classList.toggle('on', +b.dataset.dir===e.dir));
  $('throttle').classList.toggle('rev', e.dir===2);
  $('bell').classList.toggle('on', e.bell);
  $('smoke').classList.toggle('on', e.smoke);
  const st = e.status;
  $('smokeLbl').textContent = tr(!st ? 'Smoke' : !st.smokeUnit ? 'No smoke unit' : !st.smokeSwitch ? 'Smoke switch off' : 'Smoke');
  $('smoke').classList.toggle('off', !!st && (!st.smokeUnit || !st.smokeSwitch));
  renderControls(e);
  document.querySelectorAll('#dir button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.dir === e.dir));
  $('bell').setAttribute('aria-pressed', e.bell); $('smoke').setAttribute('aria-pressed', e.smoke);
  thr.setAttribute('aria-valuenow', e.speed);
  thr.setAttribute('aria-valuetext', e.speed ? tr('{speed} of {max}', { speed:e.speed, max:MAX_SPEED }) + ', ' + tr(e.dir===1 ? 'Forward' : 'Reverse').toLowerCase() : tr('Stopped'));
  positionKnob(pct);
}

/* ---------- Which buttons to show, remembered for each train by its Bluetooth name ---------- */
const CONTROLS = { horn:'Horn', bell:'Bell', smoke:'Smoke', front:'Front coupler', rear:'Rear coupler', jingle:'Jingle Bells' };
let hiddenByTrain = {};
try{ hiddenByTrain = JSON.parse(localStorage.getItem('throttle-hidden-buttons')) || {}; }catch(_){}
const isHidden = (e, k) => (hiddenByTrain[trainKey(e)] || []).includes(k);
const isMissing = (e, k) => !!e.status && ((k === 'front' && !e.status.frontCoupler) || (k === 'rear' && !e.status.rearCoupler));

function setHidden(e, k, hide){
  const list = (hiddenByTrain[trainKey(e)] || []).filter(x => x !== k);
  if (hide) list.push(k);
  if (list.length) hiddenByTrain[trainKey(e)] = list; else delete hiddenByTrain[trainKey(e)];
  try{ localStorage.setItem('throttle-hidden-buttons', JSON.stringify(hiddenByTrain)); }catch(_){}
  // Never leave something running with no button to turn it off
  if (hide && (k === 'bell' || k === 'smoke') && e[k]) $(k).click();
  if (hide && k === 'jingle') jingling = null;
  render();
}
for (const k in CONTROLS){
  const row = document.createElement('label'), name = document.createElement('span'), box = document.createElement('input');
  name.textContent = tr(CONTROLS[k]); box.type = 'checkbox'; box.id = 'show_' + k; box.setAttribute('role', 'switch');
  box.addEventListener('change', () => current && setHidden(current, k, !box.checked));
  row.append(name, box); $('controls').append(row);
}
function renderControls(e){
  for (const k in CONTROLS){
    const missing = isMissing(e, k), box = $('show_' + k);
    $(k).classList.toggle('hidden', missing || isHidden(e, k));
    box.checked = !missing && !isHidden(e, k); box.disabled = missing;
    box.previousSibling.textContent = tr(CONTROLS[k]) + (missing ? ' ' + tr('(not on this engine)') : '');
  }
  // Fill each row, whatever number of buttons is left (Settings always stays)
  const small = [...$('fx').children].filter(b => b.id !== 'horn' && !b.classList.contains('hidden')), n = small.length;
  small.forEach((b, i) => b.style.gridColumn = 'span ' + (n === 1 ? 6 : n === 2 || n === 4 || (n === 5 && i > 2) ? 3 : 2));
}

/* throttle */
const thr = $('throttle'), knob = $('knob'), fill = $('fill');
for (let i=0;i<=MAX_SPEED;i++){ const t=document.createElement('i'); $('ticks').appendChild(t); }
const PAD = 22;
function positionKnob(pct){
  const h = thr.clientHeight - PAD*2;
  knob.style.bottom = (PAD + pct*h) + 'px';
  fill.style.height = (PAD + pct*h) + 'px';
}
function speedFromY(clientY){
  const r = thr.getBoundingClientRect();
  const h = r.height - PAD*2;
  const pct = Math.min(1, Math.max(0, (r.bottom - PAD - clientY) / h));
  return Math.round(pct * MAX_SPEED);
}
let dragging = false;
thr.addEventListener('pointerdown', ev => { dragging = true; thr.setPointerCapture(ev.pointerId); applyThrottle(ev); });
thr.addEventListener('pointermove', ev => { if (dragging) applyThrottle(ev); });
['pointerup','pointercancel'].forEach(t => thr.addEventListener(t, () => dragging = false));
function applyThrottle(ev){
  if (!current) return;
  const s = speedFromY(ev.clientY);
  if (s !== current.speed){ current.setSpeed(s); if (s % 4 === 0) buzz(6); render(); }
}
thr.addEventListener('keydown', ev => {
  const e = current; if (!e) return;
  const to = { ArrowUp:e.speed+1, ArrowRight:e.speed+1, ArrowDown:e.speed-1, ArrowLeft:e.speed-1,
               PageUp:e.speed+5, PageDown:e.speed-5, Home:0, End:MAX_SPEED }[ev.key];
  if (to === undefined) return;
  ev.preventDefault();
  const s = Math.max(0, Math.min(MAX_SPEED, to));
  if (s !== e.speed){ e.setSpeed(s); render(); }
});
window.addEventListener('resize', () => current && render());

/* direction */
document.querySelectorAll('#dir button').forEach(b => b.onclick = () => {
  const e = current; const d = +b.dataset.dir; if (!e || e.dir === d) return;
  dragging = false;                       // a finger still on the throttle must not restart it
  if (e.speed > 0) e.setSpeed(0);         // stop before reversing
  e.dir = d; e.send(frame(CMD.dir, d)); buzz(20); render();
});

/* horn: press and hold */
const horn = $('horn');
const hornOn  = ev => { ev.preventDefault(); if (!current) return; horn.classList.add('held'); current.send(frame(CMD.horn,1)); buzz(15); };
const hornOff = () => { if (!horn.classList.contains('held')) return; horn.classList.remove('held'); current && current.send(frame(CMD.horn,0)); };
horn.addEventListener('pointerdown', hornOn);
['pointerup','pointerleave','pointercancel'].forEach(t => horn.addEventListener(t, hornOff));
horn.addEventListener('keydown', ev => { if ((ev.key === ' ' || ev.key === 'Enter') && !ev.repeat) hornOn(ev); });
horn.addEventListener('keyup', ev => { if (ev.key === ' ' || ev.key === 'Enter') hornOff(); });
horn.addEventListener('blur', hornOff);
horn.addEventListener('contextmenu', e => e.preventDefault());

$('bell').onclick  = () => { const e=current; e.bell=!e.bell; e.bellSentAt=performance.now();   e.send(frame(CMD.bell, e.bell?1:0));  buzz(10); render(); };
$('smoke').onclick = () => {
  const e = current, st = e.status;
  if (st && !st.smokeUnit){ toast(tr('This engine has no smoke unit')); return; }
  if (st && !st.smokeSwitch){ toast(tr('Flip the smoke switch on the engine to ON first')); return; }
  e.smoke = !e.smoke; e.smokeSentAt = performance.now();
  e.send(frame(CMD.smoke, e.smoke ? 1 : 0)); buzz(10); render();
  setTimeout(() => e.send(frame(CMD.status)).catch(()=>{}), 700);   // confirm with the engine
};
$('front').onclick = () => { current.send(frame(CMD.front)); buzz(25); toast(tr('Front coupler released')); };
$('rear').onclick  = () => { current.send(frame(CMD.rear));  buzz(25); toast(tr('Rear coupler released')); };

/* Jingle Bells on the horn: the horn has 5 pitches, mapped to C D E F G */
const NOTE = { C:0, D:1, E:2, F:3, G:4 };     // index into PITCHES
const BEAT = 320;                              // ms per beat
const VERSE = 'E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4 F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5';
const JINGLE = (VERSE + ' E1 D1 D1 E1 D2 G2 ' + VERSE + ' G1 G1 F1 D1 C4')
  .split(' ').map(t => [t[0], parseFloat(t.slice(1))]);
let jingling = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function playJingle(e){
  const token = jingling = {};
  $('jingle').classList.add('on'); $('jingleLbl').textContent = tr('Stop song');
  const vol = e.vol.horn || 10, saved = e.pitch.horn ?? 2;
  let last = null;
  for (const [n, beats] of JINGLE){
    if (jingling !== token || !engines.includes(e)) break;
    if (NOTE[n] !== last){ e.send(frame(CMD.volume, VOL_TYPE.horn, vol, PITCHES[NOTE[n]])); last = NOTE[n]; }
    const dur = beats * BEAT;
    await e.send(frame(CMD.horn, 1));
    await sleep(Math.max(120, dur * 0.7));
    await e.send(frame(CMD.horn, 0));
    await sleep(dur * 0.3);
  }
  e.send(frame(CMD.horn, 0));
  e.send(frame(CMD.volume, VOL_TYPE.horn, vol, PITCHES[saved]));   // put the user's pitch back
  if (jingling === token) jingling = null;
  $('jingle').classList.remove('on'); $('jingleLbl').textContent = tr('Jingle Bells');
}
$('jingle').onclick = () => { if (!current) return; if (jingling){ jingling = null; return; } buzz(15); playJingle(current); };

$('stop').onclick = () => {
  dragging = false;                       // a finger still on the throttle must not restart the train
  jingling = null;
  engines.forEach(e => { e.setSpeed(0); if (e.bell){ e.bell=false; e.send(frame(CMD.bell,0)); } });
  buzz([40,40,40]); render();
};

/* sound sheet */
const PITCH_LABELS = ['Lowest','Low','Normal','High','Highest'];
document.querySelectorAll('.pitch').forEach(p => {
  PITCH_LABELS.forEach((l,i) => {
    const b = document.createElement('button'); b.textContent = tr(l); b.dataset.i = i;
    b.onclick = () => { current.pitch[p.dataset.for] = i; sendVol(p.dataset.for); saveSound(current, p.dataset.for); syncSheet(); };
    p.appendChild(b);
  });
});
/* Levels the user has set, remembered for each train. Only those are sent on connecting;
   anything never touched is left as the engine has it. */
let savedSound = {};
try{ savedSound = JSON.parse(localStorage.getItem('throttle-sound')) || {}; }catch(_){}
function saveSound(e, kind){
  (savedSound[trainKey(e)] ||= {})[kind] = { vol:e.vol[kind], pitch:e.pitch[kind] };
  try{ localStorage.setItem('throttle-sound', JSON.stringify(savedSound)); }catch(_){}
}
function restoreSound(e){
  const saved = savedSound[trainKey(e)] || {};
  for (const kind in e.vol){
    const s = saved[kind]; if (!s) continue;
    if (Number.isInteger(s.vol) && s.vol >= 0 && s.vol <= (kind === 'master' ? 7 : 14)) e.vol[kind] = s.vol;
    if (kind in e.pitch && PITCHES[s.pitch] !== undefined) e.pitch[kind] = s.pitch;
    sendVol(kind, e);
  }
}
function sendVol(kind, e = current){
  if (!e) return;
  const bytes = kind === 'master' ? frame(CMD.master, e.vol.master) : frame(CMD.volume, VOL_TYPE[kind], e.vol[kind], PITCHES[e.pitch[kind] ?? 2]);
  e.send(bytes).catch(()=>{});
}
['master','horn','bell','voice','engine'].forEach(k => {
  const input = $('v_'+k);
  input.addEventListener('input', () => { current.vol[k] = +input.value; $('v_'+k+'_o').textContent = input.value; });
  input.addEventListener('change', () => { if (!current) return; sendVol(k); saveSound(current, k); });
});
function syncSheet(){
  const e = current; if (!e) return;
  for (const k in e.vol){ $('v_'+k).value = e.vol[k]; $('v_'+k+'_o').textContent = e.vol[k]; }
  document.querySelectorAll('.pitch').forEach(p =>
    p.querySelectorAll('button').forEach(b => { const on = +b.dataset.i === e.pitch[p.dataset.for]; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }));
}
function openSheet(){ syncSheet(); $('sheetEngine').textContent = originalName(current); $('trainName').value = trainNames[trainKey(current)] || ''; $('trainName').placeholder = originalName(current); $('sheet').classList.add('open'); $('scrim').classList.add('open'); $('sheet').inert = false; $('sheetDone').focus({ preventScroll:true }); }
function closeSheet(){
  if (!$('sheet').classList.contains('open')) return;
  $('sheet').classList.remove('open'); $('scrim').classList.remove('open');
  $('sheet').inert = true; $('volBtn').focus({ preventScroll:true });
}
document.addEventListener('keydown', ev => {       // Esc closes settings, otherwise it is the emergency stop
  if (ev.key !== 'Escape') return;
  if ($('sheet').classList.contains('open')) closeSheet(); else if (current) $('stop').click();
});
$('volBtn').onclick = openSheet; $('scrim').onclick = $('sheetDone').onclick = closeSheet;
$('trainName').addEventListener('input', ev => current && renameTrain(current, ev.target.value));
$('trainName').addEventListener('keydown', ev => { if (ev.key === 'Enter') ev.target.blur(); });
$('disconnectBtn').onclick = () => disconnect(current);

$('connectBtn').onclick = connect; $('addBtn').onclick = () => hasBt ? connect() : demo(); $('demoBtn').onclick = demo;

/* helpers */
function buzz(p){ try{ navigator.vibrate && navigator.vibrate(p); }catch(_){} }
let tT; function toast(msg, ms=2200){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(tT); tT=setTimeout(()=>t.classList.remove('show'),ms); }
let wake; async function keepAwake(){ try{ wake = await navigator.wakeLock?.request('screen'); }catch(_){} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState==='visible' && engines.length) keepAwake(); });

if (!hasBt){
  const w = $('noBt'); w.classList.remove('hidden');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  w.innerHTML = tr(ios
    ? 'Safari can’t connect to Bluetooth trains. Open this page in <b>Bluefy</b>, a free browser from the App Store. The demo works here.'
    : !isSecureContext ? 'Bluetooth only works on a secure page. Open this site with <b>https://</b> at the start of the address.'
    : 'This browser can’t connect to Bluetooth trains. Open this page in <b>Chrome</b> or <b>Edge</b>. The demo works here.');
  $('connectBtn').classList.add('hidden');
  track('no_bluetooth');
}
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  view = b.dataset.view;
  document.querySelectorAll('#tabs button').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
  select(current);
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(()=>{});
autoConnect();
