/* Throttlecab sound board: streams audio to a LionChief engine's speaker.
   Format the engine expects: 16 kHz mono PCM, IMA-style ADPCM
   (2 samples per byte, low nibble first), sent to the audio characteristic as
   [sequence byte + 240 data bytes] every 31 ms, between audio start (0x68)
   and audio stop (0x69) commands on the control characteristic. */
{
const SR = 16000, CHUNK = 240, INTERVAL = 31;
const LEVEL = .6;          // peak level for clips: leaves headroom so the engine's small amp doesn't crackle

/* ---------- IMA ADPCM encoder, written from the public IMA specification ----------
   Each 16-bit sample becomes 4 bits: a sign, then three bits that say which of
   step, step/2 and step/4 add up closest to the change since the last sample. */
const STEPS = [7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,15289,16818,18500,20350,22385,24623,27086,29794,32767];
const INDEX_CHANGE = [-1,-1,-1,-1,2,4,6,8];       // by the three size bits
const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
class Encoder {
  predicted = 0; index = 0;                       // carried from one packet to the next
  sample(value){
    const step = STEPS[this.index], change = value - this.predicted, negative = change < 0;
    let left = Math.abs(change), rebuilt = step >> 3, size = 0;
    for (let shift = 0; shift < 3; shift++){
      const part = step >> shift;
      size <<= 1;
      if (left >= part){ size |= 1; left -= part; rebuilt += part; }
    }
    this.predicted = clamp(this.predicted + (negative ? -rebuilt : rebuilt), -32768, 32767);
    this.index = clamp(this.index + INDEX_CHANGE[size], 0, STEPS.length - 1);
    return negative ? size | 8 : size;
  }
  encode(pcm){                                    // even-length Int16Array -> two samples per byte, first in the low half
    return Uint8Array.from({ length: pcm.length >> 1 }, (_, i) => {
      const low = this.sample(pcm[2*i]);
      return low | this.sample(pcm[2*i + 1]) << 4;
    });
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const toInt16 = f => { const o = new Int16Array(f.length + (f.length & 1)); for (let i = 0; i < f.length; i++) o[i] = Math.max(-1, Math.min(1, f[i])) * 32767; return o; };

/* ---------- Streaming to the engine ---------- */
let session = null;        // { eng, stop, enc, seq, withResp, next, size, took, slowest, ended }

/* Packet sizes, largest first. iPhones usually carry at most 182 bytes per write, and the engine
   can drop the link when a bigger one is split up, so they start at 180 + the sequence byte.
   19 + 1 fits every Bluetooth link. */
const SIZES = [240, 180, 120, 80, 40, 19];
/* The size that suits each engine is remembered in this browser, so a reload doesn't start again with
   one that drops the link. A size that has played a whole sound takes two drops in a row to change,
   since a single drop may only be the train going out of range. */
let audioSizes = {};                              // engine name -> { size, worked, drops }
try{ audioSizes = JSON.parse(localStorage.getItem('throttle-audio-sizes')) || {}; }catch(_){}
function saveSize(eng, value){
  audioSizes[eng.name] = value;
  try{ localStorage.setItem('throttle-audio-sizes', JSON.stringify(audioSizes)); }catch(_){}
}
const firstSize = eng => {
  const saved = audioSizes[eng.name]?.size;
  return SIZES.includes(saved) ? saved : IOS || writeType(eng.audio) !== 'fast' ? 180 : CHUNK;
};
const describe = s => `packet ${s.seq}, ${s.size} bytes, ${s.withResp ? 'acknowledged' : writeType(s.eng.audio)}, last write ${Math.round(s.took)} ms, slowest ${Math.round(s.slowest)} ms`;

// The link went while a sound was playing: use smaller packets next time. The failed write and the
// disconnect event can arrive in either order, so both report here.
function noteDrop(s){
  if (s.ended) return;
  s.ended = true;
  const size = s.eng.chunk, known = audioSizes[s.eng.name], worked = known?.size === size && known.worked;
  if (worked && !known.drops) saveSize(s.eng, { size, worked, drops:1 });
  else saveSize(s.eng, { size:SIZES[Math.min(SIZES.indexOf(size) + 1, SIZES.length - 1)] });
  log(`dropped during audio: ${describe(s)}. Next time: ${audioSizes[s.eng.name].size}`);
}
async function openStream(eng){
  if (session) session.stop = true;
  while (session) await sleep(20);
  const s = session = { eng, stop:false, enc:new Encoder(), seq:0, withResp:false, next:0, size:0, took:0, slowest:0 };
  if (!eng.demo){
    if (!eng.audio) throw new Error(tr('This engine has no speaker channel'));
    eng.chunk = eng.chunk || firstSize(eng);
    eng.lost = () => noteDrop(s);
    log(`audio start: ${eng.chunk}-byte packets, ${writeType(eng.audio)}`);
    // The engine's amp pops as it switches on: hold master volume at 0 until audio is flowing
    eng.audioBusy = true;
    try{
      await eng.send(frame(CMD.audioStart));
      await sleep(400);
    }catch(e){ eng.audioBusy = false; session = null; throw e; }
  }
  s.next = performance.now();
  return s;
}
async function closeStream(s){
  if (!s.eng.demo){
    const e = s.eng;
    if (e.device.gatt.connected){ s.ended = true; log(`audio end: ${describe(s)}`); if (s.whole) saveSize(e, { size:e.chunk, worked:true }); } else noteDrop(s);
    await e.send(frame(CMD.audioStop)).catch(()=>{});
    e.audioBusy = false;
  }
  if (session === s) session = null;
}
/* Packets are 240 data bytes (30 ms) where the Bluetooth link allows it. If a
   quick write is refused because the packet is too big for this link, shrink it
   rather than switching to slow acknowledged writes, which arrive late and crackle. */
async function sendPacket(s, bytes){
  const pkt = new Uint8Array(bytes.length + 1);
  pkt[0] = s.seq & 255; pkt.set(bytes, 1);
  if (!s.eng.demo){
    const t0 = performance.now(); s.size = pkt.length;
    const timed = () => { s.took = performance.now() - t0; s.slowest = Math.max(s.slowest, s.took); };
    try{ await s.eng.send(pkt, s.eng.audio, s.withResp); timed(); }
    catch(e){
      timed(); log(`write failed: ${e?.name || ''} ${e?.message || e}; ${describe(s)}`);
      if (!s.eng.device.gatt.connected) throw e;
      const i = SIZES.indexOf(s.eng.chunk || CHUNK);
      if (!s.withResp && i < SIZES.length - 1){
        s.eng.chunk = SIZES[i + 1];
        toast(tr('Using {size}-byte audio packets for this Bluetooth link', { size:s.eng.chunk }));
        return false;                        // caller resends the same audio, smaller
      }
      if (s.withResp) throw e;
      s.withResp = true;
      await s.eng.send(pkt, s.eng.audio, true);
    }
  }
  s.seq++;
  s.next += bytes.length * INTERVAL / CHUNK;  // same pace as Lionel's app: 31 ms per 240 bytes
  const wait = s.next - performance.now();
  if (wait > 0) await sleep(wait);
  else if (wait < -3 * INTERVAL) s.next = performance.now();   // after a stall, carry on from here: a burst of late packets can overload the link
  return true;
}

/* play a whole clip; also heard locally in demo mode */
/* Lead in with a little silence and fade the edges, so clips never pop */
function smooth(pcm){
  const lead = SR * .06 | 0, ramp = SR * .02 | 0, n = pcm.length;
  let dc = 0; for (let i = 0; i < n; i++) dc += pcm[i]; dc /= n || 1;
  const out = new Int16Array(lead + n + (n & 1));
  for (let i = 0; i < n; i++){
    const g = Math.min(1, i / ramp, (n - 1 - i) / ramp);
    out[lead + i] = (pcm[i] - dc) * g;
  }
  return out;
}
async function playClip(eng, pcm, onProgress){
  pcm = smooth(pcm);
  const s = await openStream(eng);
  let local = null;
  const data = s.enc.encode(pcm);
  try{
    if (eng.demo){ local = await playLocal(pcm); s.next = performance.now(); }
    for (let off = 0; off < data.length && !s.stop; ){
      const n = eng.chunk || CHUNK;
      if (!await sendPacket(s, data.subarray(off, off + n))) continue;
      off += n;
      onProgress && onProgress(Math.min(1, off / data.length));
    }
    s.whole = !s.stop;
  } finally {
    if (local) try{ local.stop(); }catch(_){}
    await closeStream(s);
  }
}

let actx = null;
/* Playing 16 kHz samples directly makes the browser stretch them crudely, which adds harsh
   false treble. Wrapping them as a WAV and decoding it uses its high-quality resampler. */
function toWav(pcm){
  const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
  const tag = (o, t) => { for (let i = 0; i < 4; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  tag(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true);
  return b;
}
async function playLocal(pcm){
  actx = actx || new AudioContext();
  const buffer = await actx.decodeAudioData(toWav(pcm));
  // iPhone can leave this paused after the mic closes; don't hang if it refuses to resume
  if (actx.state !== 'running') await Promise.race([actx.resume().catch(()=>{}), sleep(500)]);
  const src = actx.createBufferSource(); src.buffer = buffer;
  src.connect(actx.destination); src.start();
  return src;
}

function norm(f, peak = .9){ let m = 0; for (const v of f) m = Math.max(m, Math.abs(v)); if (m) for (let i = 0; i < f.length; i++) f[i] *= peak / m; return f; }

/* ---------- Saved sounds (IndexedDB) ---------- */
const DB = new Promise(res => {
  try{
    const r = indexedDB.open('throttle-sounds', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('sounds', { keyPath:'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => res(null);
  }catch(_){ res(null); }
});
async function dbAll(){ const d = await DB; if (!d) return []; return new Promise(r => { const q = d.transaction('sounds').objectStore('sounds').getAll(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); }); }
async function dbPut(v){ const d = await DB; if (d) d.transaction('sounds','readwrite').objectStore('sounds').put(v); }
async function dbDel(id){ const d = await DB; if (d) d.transaction('sounds','readwrite').objectStore('sounds').delete(id); }

async function decodeFile(file){
  const buf = await new OfflineAudioContext(1, 1, SR).decodeAudioData(await file.arrayBuffer());
  const dur = Math.min(buf.duration, 60);
  const off = new OfflineAudioContext(1, Math.ceil(dur*SR), SR);
  const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
  const out = (await off.startRendering()).getChannelData(0);
  return toInt16(norm(out, LEVEL));
}

/* ---------- Board UI ---------- */
const ICON = {
  bell:'<path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2z"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  whistle:'<path d="M3 13h9a4 4 0 1 0 0-1M12 9V5h5"/><circle cx="16" cy="13" r="4"/>',
  horn:'<path d="M3 10v4h3l7 5V5L6 10H3z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
  brake:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2"/>',
  steam:'<path d="M7 18a3 3 0 0 1 0-6 4 4 0 0 1 7.5-2A3.5 3.5 0 1 1 17 18H7z"/>',
  clank:'<path d="M4 12h6M14 12h6"/><rect x="8" y="9" width="4" height="6" rx="1"/><rect x="12" y="9" width="4" height="6" rx="1"/>',
  people:'<circle cx="12" cy="7" r="3"/><path d="M5 21a7 7 0 0 1 14 0"/>',
  star:'<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  radio:'<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l9-5M7 14h4M16 14h.01"/>',
  wave:'<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
};
const BUILTIN = [   // recordings are CC0 (public domain); see sounds/CREDITS.txt
  { id:'crew',      name:'Crew talk', icon:'radio', engine:true },
  { id:'crossing',  name:'Crossing bell', icon:'bell',    file:'/sounds/crossing-bell.wav' },
  { id:'horn',      name:'Diesel horn', icon:'horn', file:'/sounds/diesel-horn.wav' },
  { id:'whistle',   name:'Steam whistle', icon:'whistle', file:'/sounds/steam-whistle.wav' },
  { id:'chuff',     name:'Steam engine', icon:'steam', file:'/sounds/steam-locomotive.wav' },
  { id:'brakes',    name:'Air brakes',    icon:'brake',   file:'/sounds/air-brakes.wav' },
  { id:'clank',     name:'Couplers',      icon:'clank',   file:'/sounds/couplers.wav' },
  { id:'conductor', name:'Conductor whistle', icon:'people', file:'/sounds/conductor.wav' },
  { id:'sleigh',    name:'Sleigh bells',  icon:'star',    file:'/sounds/sleigh-bells.wav' },
];
const cache = {};
let custom = [], playing = null;   // playing: { id, cancel }
let autoplay = null;               // id of a new recording waiting for the mic to close

const grid = document.getElementById('grid');
const esc = t => String(t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const svg = k => `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`;

function draw(){
  const items = [...BUILTIN.map(b => ({ ...b, name:tr(b.name) })), ...custom.map(c => ({ id:c.id, name:c.name, icon:c.rec ? 'mic' : 'wave', custom:true }))];
  grid.innerHTML = items.map(it => `
    <div class="cell"><button class="tile${playing && playing.id === it.id ? ' on' : ''}" data-id="${esc(it.id)}">
      ${svg(it.icon)}<span>${esc(it.name)}</span>
      <i class="bar"></i>
    </button>${it.custom ? `<button class="x" data-del="${esc(it.id)}" aria-label="${esc(tr('Delete {name}', { name:it.name }))}">×</button>` : ''}</div>`).join('') +
    `<button class="tile add" id="addSound">${svg('plus')}<span>${esc(tr('Add sound'))}</span></button>`;
}

grid.addEventListener('click', async ev => {
  const del = ev.target.closest('[data-del]');
  if (del){ ev.stopPropagation(); const id = del.dataset.del; if (!confirm(tr('Delete “{name}”?', { name:custom.find(c => c.id === id)?.name || tr('this sound') }))) return; custom = custom.filter(c => c.id !== id); dbDel(id); draw(); return; }
  if (ev.target.closest('#addSound')){ document.getElementById('file').click(); return; }
  const tile = ev.target.closest('.tile'); if (!tile || !current) return;
  const id = tile.dataset.id;
  if (playing && playing.id === id){ stopPlaying(); return; }
  const it = BUILTIN.find(b => b.id === id);
  if (it && it.engine){                      // built-in engine announcement
    current.send(frame(CMD.talk, 0, 1)); buzz(15); toast(tr('Crew talk')); track('sound', 'crew');
    return;
  }
  let pcm;
  try{
    pcm = it ? (cache[id] = cache[id] || await decodeFile(await fetch(it.file)))
             : custom.find(c => c.id === id)?.pcm;
  }catch(e){ toast(tr('Couldn’t load {name}', { name:tr(it.name) })); return; }
  if (!pcm) return;
  stopPlaying();
  const token = playing = { id, stop:false };
  track('sound', it ? id : 'own');
  draw(); buzz(10);
  const bar = () => grid.querySelector(`[data-id="${CSS.escape(id)}"] .bar`);
  try{
    await playClip(current, pcm, p => { if (playing === token){ const b = bar(); if (b) b.style.width = (p*100) + '%'; } });
  }catch(e){ toast(errorText(e, 'Couldn’t play sound')); }
  if (playing === token){ playing = null; draw(); }
});

function stopPlaying(){ autoplay = null; if (session) session.stop = true; playing = null; draw(); }

document.getElementById('file').addEventListener('change', async ev => {
  for (const file of ev.target.files){
    try{
      toast(tr('Converting {name}…', { name:file.name }));
      const pcm = await decodeFile(file);
      const item = { id:'u' + Date.now() + Math.random().toString(36).slice(2, 6), name:file.name.replace(/\.[^.]+$/, '').slice(0, 28), pcm };
      custom.push(item); dbPut(item); draw(); track('add_sound');
      toast(tr('Added {name}', { name:item.name }));
    }catch(e){ toast(tr('Couldn’t read {name}', { name:file.name })); }
  }
  ev.target.value = '';
});

/* ---------- Hold to talk (live mic) ---------- */
const talk = document.getElementById('talk');
let live = null;
let downAt = 0;
function talkDown(ev){
  ev.preventDefault();
  if (live){ talkEnd(); return; }           // tap again to stop
  downAt = performance.now();
  talkStart();
}
function talkUp(){                          // releasing after a hold also stops
  if (live && live.stream && performance.now() - downAt > 600) talkEnd();
}
async function talkStart(){
  if (!current || live) return;
  if (!navigator.mediaDevices?.getUserMedia){ toast(tr('Microphone isn’t available here')); return; }
  stopPlaying();
  // Create the audio context inside the tap, so Chrome lets it run
  const ctx = new AudioContext(); ctx.resume().catch(()=>{});
  live = { buf:[], rec:[], held:true, ctx };
  talk.classList.add('live'); document.getElementById('talkLbl').textContent = tr('Recording… tap to stop and play'); buzz(20);
  try{
    const dev = await pickMic();
    const stream = await navigator.mediaDevices.getUserMedia({ audio:{ deviceId: dev ? { exact:dev } : undefined, echoCancellation:true, noiseSuppression:true, autoGainControl:true } });
    live.stream = stream;
    // iPhone only lets a page start audio without a tap while the mic is on, so get playback ready now
    actx = actx || new AudioContext(); actx.resume().catch(()=>{});
    fillMics(stream.getAudioTracks()[0]?.getSettings().deviceId);
    if (!live.held){ cleanupLive(); return; }
    await ctx.resume();
    // Mic runs at the device rate (44.1/48 kHz); average down to 16 kHz
    const ratio = ctx.sampleRate / SR; let acc = 0, cnt = 0, pos = 0;
    const src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(2048, 1, 1);
    // Even out the voice and make it loud: the engine's speaker is small
    const comp = new DynamicsCompressorNode(ctx, { threshold:-35, knee:10, ratio:8, attack:.003, release:.2 });
    const boost = new GainNode(ctx, { gain:6 });
    const meter = document.getElementById('lvl');
    proc.onaudioprocess = e => {
      if (!live || !live.held) return;
      const inp = e.inputBuffer.getChannelData(0), out = [];
      let sq = 0;
      for (let i = 0; i < inp.length; i++){
        sq += inp[i] * inp[i];
        acc += inp[i]; cnt++; pos++;
        if (pos >= ratio){ pos -= ratio; out.push(acc / cnt); acc = 0; cnt = 0; }
      }
      const level = Math.min(1, Math.sqrt(sq / inp.length) * 4);
      live.peak = Math.max(live.peak || 0, level);
      if (meter) meter.style.width = (level * 100) + '%';
      live.rec.push(toInt16(out));
    };
    src.connect(comp); comp.connect(boost); boost.connect(proc); proc.connect(ctx.destination);
    live.nodes = [src, comp, boost, proc];
    while (live && live.held) await sleep(50);
  }catch(e){ toast(e.name === 'NotAllowedError' ? tr('Microphone permission was denied') : errorText(e, 'Couldn’t start the microphone')); }
  cleanupLive();
}
function talkEnd(){ if (!live) return; live.held = false; }
function cleanupLive(){
  const done = live; let closed; live = null;
  // Let go of the microphone first, so it isn't still closing when the recording starts playing
  if (done){ try{ done.nodes?.forEach(n => n.disconnect()); done.stream?.getTracks().forEach(t => t.stop()); closed = done.ctx?.close().catch(()=>{}); }catch(_){} }
  if (done && done.stream){
    if ((done.peak || 0) < .03){
      const name = done.stream.getAudioTracks()[0]?.label || tr('this mic');
      toast(tr('No sound from “{name}”. Pick another microphone below.', { name }), 5000);
    }
    else saveRecording(done.rec, closed);
  }
  const meter = document.getElementById('lvl'); if (meter) meter.style.width = '0';
  talk.classList.remove('live'); document.getElementById('talkLbl').textContent = tr('Tap to record');
}
talk.addEventListener('pointerdown', talkDown);
talk.addEventListener('pointerup', talkUp);
talk.addEventListener('click', ev => { if (ev.detail === 0) talkDown(ev); });   // keyboard and screen readers
document.addEventListener('visibilitychange', () => { if (document.hidden) talkEnd(); });
talk.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- Microphone choice (skip silent virtual devices like NDI or Teams) ---------- */
const micSel = document.getElementById('micSel');
const VIRTUAL = /ndi|teams|zoom|blackhole|loopback|soundflower|virtual|aggregate|obs|krisp|camo/i;
const savedMic = () => { try{ return localStorage.getItem('throttle-mic') || ''; }catch(_){ return ''; } };
async function mics(){ try{ return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput'); }catch(_){ return []; } }
async function pickMic(){
  const list = await mics(), saved = savedMic();
  if (saved && list.some(d => d.deviceId === saved)) return saved;
  if (!list.some(d => d.label)) return '';                 // no labels until permission is granted
  const def = list.find(d => d.deviceId === 'default');
  if (def && !VIRTUAL.test(def.label)) return 'default';
  const real = list.find(d => d.deviceId !== 'default' && d.deviceId !== 'communications' && !VIRTUAL.test(d.label));
  return real ? real.deviceId : '';
}
async function fillMics(activeId){
  const list = await mics();
  if (!list.some(d => d.label)) return;
  const cur = savedMic() || activeId || '';
  micSel.innerHTML = list.map(d => `<option value="${esc(d.deviceId)}"${d.deviceId === cur ? ' selected' : ''}>${esc(d.label || tr('Microphone'))}${VIRTUAL.test(d.label) ? ' ' + tr('(virtual)') : ''}</option>`).join('');
}
micSel.addEventListener('change', () => { try{ localStorage.setItem('throttle-mic', micSel.value); }catch(_){} toast(tr('Using {name}', { name:micSel.selectedOptions[0].textContent })); });
micSel.addEventListener('focus', () => fillMics());
navigator.mediaDevices?.addEventListener?.('devicechange', () => fillMics());
fillMics();

/* Every talk session is kept as a sound on the board, so it can be replayed */
async function saveRecording(chunks, closed){
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (total < SR * 0.5) return;                       // ignore taps under half a second
  const pcm = new Int16Array(total + (total & 1)); let o = 0;
  for (const c of chunks){ pcm.set(c, o); o += c.length; }
  let pk = 1; for (const v of pcm) pk = Math.max(pk, Math.abs(v));
  const g = Math.min(8, LEVEL * 32767 / pk); for (let i = 0; i < pcm.length; i++) pcm[i] = pcm[i] * g;
  const n = custom.filter(c => c.rec).length + 1;
  const time = new Date().toLocaleTimeString(document.documentElement.lang === 'fr' ? 'fr-CA' : [], { hour:'numeric', minute:'2-digit' });
  const item = { id:'u' + Date.now() + Math.random().toString(36).slice(2, 6), name:tr('Recording {n}', { n }) + ' · ' + time, pcm, rec:true };
  custom.push(item); dbPut(item); draw(); track('record');
  toast(tr('Saved {name} — playing', { name:item.name }));
  // Play it on the train now that it's done. iPhones need a moment to finish closing the microphone.
  autoplay = item.id;
  await Promise.race([closed, sleep(1000)]);
  if (IOS) await sleep(500);
  if (autoplay !== item.id || live || playing) return;       // stopped, or something else started meanwhile
  autoplay = null;
  grid.querySelector(`[data-id="${item.id}"]`)?.click();
}

/* STOP also silences the speaker */
document.getElementById('stop').addEventListener('click', () => { stopPlaying(); talkEnd(); });

setTimeout(() => BUILTIN.filter(b => b.file).forEach(b => fetch(b.file).then(decodeFile).then(p => cache[b.id] = cache[b.id] || p).catch(()=>{})), 300);
dbAll().then(list => { custom = list.sort((a, b) => a.id < b.id ? -1 : 1); draw(); });
draw();
}
