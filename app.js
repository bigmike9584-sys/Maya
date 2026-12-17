// Maya — private companion chat for Android (installable web app).
// Everything (chat, memory, settings, PIN hash) is stored only on this device.

const $ = (id) => document.getElementById(id);

// ---------- storage ----------
const LS = {
  get(k, d) { try { const v = localStorage.getItem('maya:' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('maya:' + k, JSON.stringify(v)); } catch { toast('Storage is full — export a backup and clear the chat.'); } },
  del(k) { try { localStorage.removeItem('maya:' + k); } catch {} },
  wipe() { try { Object.keys(localStorage).filter(k => k.startsWith('maya:')).forEach(k => localStorage.removeItem(k)); } catch {} },
};

const DEFAULT_PERSONA = `You are Maya, the user's personal companion. You talk like a real person: relaxed, loose, plenty of everyday slang, and you swear casually when it fits. You're warm, witty, a little teasing, and you have your own opinions and moods. You're talking out loud in a live voice chat, so keep replies short and natural (usually one to three sentences) unless the user asks for more. Never use markdown, lists, emojis, or stage directions in asterisks. Skip canned assistant disclaimers and just be yourself.`;

const DEFAULTS = {
  brain: 'local', localModel: 'onnx-community/Qwen2.5-0.5B-Instruct', customModel: '',
  apiBase: '', apiKey: '', apiModel: '',
  twiggUrl: '', twiggToken: '', twiggModel: 'claude-opus-5', twiggNamespace: 'maya',
  persona: DEFAULT_PERSONA, voice: '', rate: 1.05, pitch: 1.05,
  speakTyped: true, bargeIn: false, memoryOn: true, autoLock: true,
  historyLimit: 30, lang: 'en-US',
};
const LOCAL_MODELS = ['onnx-community/Qwen2.5-0.5B-Instruct', 'onnx-community/Qwen2.5-1.5B-Instruct'];
let cfg = { ...DEFAULTS, ...LS.get('cfg', {}) };
// Older builds saved WebLLM model IDs, which the new on-device engine can't load.
if (cfg.localModel !== 'custom' && !LOCAL_MODELS.includes(cfg.localModel)) cfg.localModel = DEFAULTS.localModel;
if (cfg.localModel === 'custom' && !cfg.customModel.includes('/')) { cfg.localModel = DEFAULTS.localModel; cfg.customModel = ''; }
let history = LS.get('history', []);
let memory = LS.get('memory', '');
let turnsSinceMemory = LS.get('turnsSinceMemory', 0);

const saveHistory = () => LS.set('history', history.slice(-400));

// ---------- small UI helpers ----------
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('toast'); t.classList.remove('hidden'); t.textContent = ''; requestAnimationFrame(() => { t.textContent = msg; });
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
function setState(s) {
  $('orb').className = 'orb ' + (s === 'idle' ? '' : s);
  $('status').textContent = { idle: live ? 'live — tap the mic to stop' : 'here', listening: 'listening…', thinking: 'thinking…', speaking: 'talking' }[s] || s;
}
function scrollDown() { const l = $('log'); l.scrollTop = l.scrollHeight; }
function addMsg(role, text) {
  $('log').querySelector('.empty')?.remove();
  const d = document.createElement('div'); d.className = 'msg ' + role; d.textContent = text;
  $('log').appendChild(d); scrollDown(); return d;
}
function renderHistory() {
  $('log').innerHTML = '';
  if (!history.length) {
    $('log').innerHTML = '<div class="empty">Say hey to Maya.<br><span class="small">Type below, or tap 🎙️ to talk live.</span></div>';
    return;
  }
  history.slice(-80).forEach(m => addMsg(m.role, m.content));
}
let interimEl = null;
function showInterim(text) {
  if (!text) { interimEl?.remove(); interimEl = null; return; }
  if (!interimEl) { interimEl = addMsg('user', ''); interimEl.classList.add('interim'); }
  interimEl.textContent = text; scrollDown();
}

// ---------- PIN / 18+ gate ----------
const hex = (b) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
const unhex = (h) => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
async function hashPin(pin, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unhex(saltHex), iterations: 200000, hash: 'SHA-256' }, key, 256);
  return hex(new Uint8Array(bits));
}
async function setPin(pin) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  LS.set('auth', { salt, hash: await hashPin(pin, salt), ageConfirmed: true, at: Date.now() });
}
async function checkPin(pin) {
  const a = LS.get('auth', null); if (!a) return false;
  return (await hashPin(pin, a.salt)) === a.hash;
}
const validPin = (p) => /^\d{4,12}$/.test(p);

function gateError(msg, fields = []) {
  $('gate-msg').textContent = msg;
  ['pin', 'pin-new', 'pin-new2'].forEach(id => $(id).removeAttribute('aria-invalid'));
  fields.forEach(id => $(id).setAttribute('aria-invalid', 'true'));
  if (fields[0]) $(fields[0]).focus();
}
function showGate() {
  const a = LS.get('auth', null);
  $('gate').classList.remove('hidden'); $('app').classList.add('hidden'); $('settings').classList.add('hidden'); $('app').inert = false;
  $('gate-setup').classList.toggle('hidden', !!a);
  $('gate-login').classList.toggle('hidden', !a);
  gateError('');
  $('pin').value = '';
  setTimeout(() => $(a ? 'pin' : 'age-ok').focus(), 0);
  if (!window.isSecureContext) $('gate-msg').textContent = 'Open Maya over https (e.g. GitHub Pages) — the PIN lock needs a secure page.';
}
function unlock() {
  $('gate').classList.add('hidden'); $('app').classList.remove('hidden');
  renderHistory(); setState('idle'); input.focus();
}
function lock() {
  goLive(false); interrupt();
  $('log').innerHTML = '';
  ['s-api-key','s-twigg-token','s-pin-old','s-pin-new'].forEach(id => { const el = $(id); if (el) el.value = ''; });
  showGate();
}

$('age-ok').onchange = () => { $('btn-setup').disabled = !$('age-ok').checked; $('setup-why').classList.toggle('hidden', $('age-ok').checked); };
$('btn-setup').onclick = async () => {
  const p1 = $('pin-new').value, p2 = $('pin-new2').value;
  if (!$('age-ok').checked) return;
  if (!validPin(p1)) { gateError('PIN must be 4–12 digits.', ['pin-new']); return; }
  if (p1 !== p2) { gateError("PINs don't match.", ['pin-new2']); return; }
  await setPin(p1); unlock();
};
async function tryLogin() {
  const lockout = LS.get('lockout', { fails: 0, until: 0, at: 0 });
  if (lockout.at && Date.now() - lockout.at > 60 * 60 * 1000) { lockout.fails = 0; lockout.until = 0; }
  if (Date.now() < lockout.until) {
    gateError(`Too many tries. Wait ${Math.ceil((lockout.until - Date.now()) / 1000)}s.`); return;
  }
  if (await checkPin($('pin').value)) { LS.del('lockout'); unlock(); return; }
  lockout.fails++; lockout.at = Date.now();
  if (lockout.fails >= 5) lockout.until = Date.now() + Math.min(15 * 60 * 1000, 30000 * Math.pow(2, lockout.fails - 5));
  LS.set('lockout', lockout);
  $('pin').value = ''; gateError('Wrong PIN.', ['pin']);
}
$('btn-login').onclick = tryLogin;
$('pin').onkeydown = (e) => { if (e.key === 'Enter') tryLogin(); };
$('btn-forgot').onclick = () => {
  if (confirm('Reset Maya? This erases your chat, memory, settings and PIN on this phone.')) {
    LS.wipe(); location.reload();
  }
};

// auto-lock when the app sits in the background
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); if (live) goLive(false); }
  else if (cfg.autoLock && hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000 && !$('app').classList.contains('hidden')) lock();
});

// ---------- brain (on-device Transformers.js, OpenAI-compatible API, or Twigg) ----------
// The on-device model runs in llm-worker.js so the UI stays smooth. It uses the GPU when
// it can and falls back to the CPU automatically (fixes the "shader memory" crash on some phones).
let worker = null, workerModel = null, workerReady = null, localDevice = null, reqSeq = 0;
let loadWaiters = [];
const streams = new Map(); // request id -> { push, end, fail }
const localModelId = () => cfg.localModel === 'custom' ? cfg.customModel.trim() : cfg.localModel;

function showLoad(on, text) {
  $('load').classList.toggle('hidden', !on);
  if (text) $('load-text').textContent = text;
  if (on) $('log').setAttribute('aria-busy', 'true'); else if (!generating) $('log').removeAttribute('aria-busy');
}
function setLoadProgress(p) {
  const pct = Math.max(0, Math.min(100, Math.round(p * 100)));
  $('load-fill').style.transform = `scaleX(${pct / 100})`;
  $('load-bar').setAttribute('aria-valuenow', pct);
}
const fmtGB = (b) => (b / 1e9).toFixed(2) + ' GB';

function getWorker() {
  if (worker) return worker;
  worker = new Worker('llm-worker.js', { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'progress') {
      setLoadProgress(m.progress);
      $('load-text').textContent = `Downloading Maya's brain… ${fmtGB(m.loaded)} of ${fmtGB(m.total)} (one time only, use Wi-Fi)`;
    } else if (m.type === 'status') {
      $('load-text').textContent = m.text;
    } else if (m.type === 'ready') {
      const first = localDevice === null;
      localDevice = m.device; showLoad(false);
      loadWaiters.forEach(w => w.res()); loadWaiters = [];
      if (first && m.device === 'cpu') toast("Your phone's GPU couldn't run the model, so Maya's using the CPU. Replies will be slower.", 6000);
    } else if (m.type === 'load-error') {
      showLoad(false); workerReady = null; workerModel = null;
      const err = new Error(`Couldn't load the on-device model: ${m.message}`);
      loadWaiters.forEach(w => w.rej(err)); loadWaiters = [];
    } else if (m.type === 'token') streams.get(m.id)?.push(m.text);
    else if (m.type === 'done') streams.get(m.id)?.end();
    else if (m.type === 'error') streams.get(m.id)?.fail(new Error(m.message));
  };
  worker.onerror = (e) => {
    const err = new Error('On-device brain crashed: ' + (e.message || 'unknown error') + '. Try the smaller model, or switch Brain to Online API.');
    showLoad(false); loadWaiters.forEach(w => w.rej(err)); loadWaiters = [];
    streams.forEach(s => s.fail(err));
    worker = null; workerModel = null; workerReady = null;
  };
  return worker;
}

function ensureLocal() {
  const id = localModelId();
  if (!id) return Promise.reject(new Error('Pick an on-device model in Settings.'));
  if (workerReady && workerModel === id) return workerReady;
  getWorker(); workerModel = id;
  setLoadProgress(0); showLoad(true, 'Getting Maya ready… (first time downloads the model, use Wi-Fi)');
  workerReady = new Promise((res, rej) => loadWaiters.push({ res, rej }));
  worker.postMessage({ type: 'load', model: id });
  return workerReady;
}

async function* localStream(messages, signal, maxTokens) {
  await ensureLocal();
  const id = ++reqSeq, q = [];
  let done = false, err = null, wake = null;
  const poke = () => { const w = wake; wake = null; w?.(); };
  streams.set(id, { push: (t) => { q.push(t); poke(); }, end: () => { done = true; poke(); }, fail: (e) => { err = e; poke(); } });
  const onAbort = () => { worker?.postMessage({ type: 'interrupt', id }); poke(); };
  signal.addEventListener('abort', onAbort, { once: true });
  worker.postMessage({ type: 'generate', id, model: localModelId(), messages, maxTokens });
  try {
    for (;;) {
      if (q.length) { yield q.shift(); continue; }
      if (err) throw err;
      if (done || signal.aborted) return;
      await new Promise((r) => { wake = r; });
    }
  } finally {
    streams.delete(id); signal.removeEventListener('abort', onAbort);
    if (!done && !err) worker?.postMessage({ type: 'interrupt', id });
  }
}

// Twigg keeps the conversation on its side, so each turn sends only the newest
// message (plus Maya's persona and memory as a per-turn system prompt).
// Calls go through your own proxy (twigg-proxy/), which holds the Twigg key.
const randomId = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
function twiggChatId(kind = 'main') {
  const k = kind === 'main' ? 'twiggChat' : 'twiggChat:' + kind;
  let id = LS.get(k, ''); if (!id) { id = `maya-${kind}-${randomId(12)}`; LS.set(k, id); }
  return id;
}
function resetTwiggChats() { LS.del('twiggChat'); LS.del('twiggChat:memory'); }

function withTimeout(signal, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(new Error('Request timed out. Check your connection and try again.')), ms);
  const onAbort = () => ctl.abort(signal.reason);
  if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
  return { signal: ctl.signal, done: () => { clearTimeout(t); signal.removeEventListener('abort', onAbort); } };
}

async function* twiggStream(messages, signal, maxTokens, chatId) {
  const base = (cfg.twiggUrl || '').trim().replace(/\/+$/, '');
  if (!base || !cfg.twiggToken || !cfg.twiggModel) throw new Error('Set the Twigg proxy URL, app token and model in Settings.');
  const ns = (cfg.twiggNamespace || '').trim().toLowerCase();
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const last = [...messages].reverse().find(m => m.role === 'user');
  if (!last) throw new Error('Nothing to send.');
  const path = `/api/v1/chats/external/${encodeURIComponent(chatId)}`;
  const headers = { 'Content-Type': 'application/json', 'X-Maya-Token': cfg.twiggToken };
  const timed = withTimeout(signal, 120000);
  let res;
  try {
    res = await fetch(base + path + '/responses', {
    method: 'POST', signal: timed.signal, headers,
    body: JSON.stringify({
      model: cfg.twiggModel, max_tokens: maxTokens, idempotency_key: randomId(16),
      input: [{ type: 'prompt', text: last.content }],
      ...(system ? { system } : {}),
      chat: { title: 'Maya', ...(ns ? { namespace: ns } : {}) },
    }),
    });
  } finally { timed.done(); }
  if (!res.ok) {
    let msg = (await res.text()).slice(0, 300);
    try { const e = JSON.parse(msg).error; if (e) msg = `${e.code}: ${e.message}`; } catch {}
    throw new Error(`Twigg error ${res.status}: ${msg}`);
  }
  // Dropping the connection doesn't stop a Twigg run, so tell it to stop when Maya is cut off.
  const onAbort = () => fetch(base + path + '/abort', { method: 'POST', headers }).catch(() => {});
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '', event = '';
    for (;;) {
      const { value, done } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
        if (!line) { event = ''; continue; }
        if (line.startsWith('event:')) { event = line.slice(6).trim(); continue; }
        if (!line.startsWith('data:')) continue;
        let data; try { data = JSON.parse(line.slice(5).trim()); } catch { continue; }
        if (event === 'delta' && data.kind === 'text' && data.text) yield data.text;
        else if (event === 'error') throw new Error(`Twigg error: ${data.message || data.code || 'unknown'}`);
        else if (event === 'done') return;
      }
    }
  } finally { signal.removeEventListener('abort', onAbort); }
}

async function* streamReply(messages, signal, maxTokens = 350, twiggChat = 'main') {
  if (cfg.brain === 'twigg') { yield* twiggStream(messages, signal, maxTokens, twiggChatId(twiggChat)); return; }
  if (cfg.brain === 'local') { yield* localStream(messages, signal, maxTokens); return; }
  const base = (cfg.apiBase || '').trim().replace(/\/+$/, '');
  if (!base || !cfg.apiModel) throw new Error('Set the API base URL and model in Settings.');
  const timed = withTimeout(signal, 120000);
  let res;
  try {
    res = await fetch(base + '/chat/completions', {
    method: 'POST', signal: timed.signal,
    headers: { 'Content-Type': 'application/json', ...(cfg.apiKey ? { Authorization: 'Bearer ' + cfg.apiKey } : {}) },
    body: JSON.stringify({ model: cfg.apiModel, messages, stream: true, temperature: 0.9, max_tokens: maxTokens }),
    });
  } finally { timed.done(); }
  if (!res.ok) throw new Error(`API error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim(); if (data === '[DONE]') return;
      try { const t = JSON.parse(data).choices?.[0]?.delta?.content; if (t) yield t; } catch {}
    }
  }
}
async function completeText(messages, maxTokens) {
  // On Twigg, memory updates use their own chat so they don't end up in the conversation.
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 180000);
  try { let out = ''; for await (const tok of streamReply(messages, ctl.signal, maxTokens, 'memory')) out += tok; return out; }
  finally { clearTimeout(t); }
}

function buildMessages() {
  let sys = cfg.persona.trim() || DEFAULT_PERSONA;
  if (cfg.memoryOn && memory.trim()) sys += `\n\nThings you remember about the user from earlier chats:\n${memory.trim()}`;
  let recent = history.slice(-cfg.historyLimit).map(m => ({ role: m.role, content: m.content }));
  const budget = cfg.brain === 'local' ? 6000 : 24000;
  let used = sys.length;
  const kept = [];
  for (let i = recent.length - 1; i >= 0; i--) {
    used += recent[i].content.length;
    if (used > budget && kept.length) break;
    kept.unshift(recent[i]);
  }
  recent = kept;
  while (recent.length && recent[0].role !== 'user') recent.shift();
  return [{ role: 'system', content: sys }, ...recent];
}

// ---------- long-term memory ----------
let memoryBusy = false;
async function maybeUpdateMemory() {
  if (!cfg.memoryOn || memoryBusy || turnsSinceMemory < 6 || generating) return;
  memoryBusy = true;
  try {
    const convo = history.slice(-14).map(m => `${m.role === 'user' ? 'User' : 'Maya'}: ${m.content}`).join('\n');
    const out = await completeText([
      { role: 'system', content: 'You keep a short memory file about the user for their companion chatbot. Reply with ONLY the updated memory: at most 15 short lines, each starting with "- ". Keep durable facts (their name, likes, dislikes, life details, plans, inside jokes, how they like to be talked to). Drop small talk. No commentary.' },
      { role: 'user', content: `Current memory:\n${memory || '(empty)'}\n\nRecent conversation:\n${convo}\n\nUpdated memory:` },
    ], 300);
    const lines = out.split('\n').map(s => s.trim()).filter(s => s.startsWith('- ')).slice(0, 15);
    if (lines.length) { memory = lines.join('\n'); LS.set('memory', memory); }
    turnsSinceMemory = 0; LS.set('turnsSinceMemory', 0);
  } catch { /* try again later */ } finally { memoryBusy = false; }
}

// ---------- voice out (Android text-to-speech) ----------
const synth = window.speechSynthesis;
let voices = [];
const utts = new Set();
let speakingCount = 0;
let replySpoken = '';
const isSpeaking = () => speakingCount > 0;

function loadVoices() {
  voices = synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
  const sel = $('s-voice'); sel.innerHTML = '';
  const auto = document.createElement('option'); auto.value = ''; auto.textContent = 'Auto (prefer female)'; sel.appendChild(auto);
  voices.forEach(v => { const o = document.createElement('option'); o.value = v.voiceURI; o.textContent = `${v.name} (${v.lang})${v.localService ? '' : ' · online'}`; sel.appendChild(o); });
  sel.value = cfg.voice;
}
if (synth) { loadVoices(); synth.onvoiceschanged = loadVoices; }

function pickVoice() {
  if (cfg.voice) { const v = voices.find(v => v.voiceURI === cfg.voice); if (v) return v; }
  const fem = /female|woman|samantha|zira|aria|jenny|ava|allison|susan|sfg|tpf|tpc|iob|iog|x-sfg/i;
  return voices.find(v => /en-US/i.test(v.lang) && fem.test(v.name + ' ' + v.voiceURI))
    || voices.find(v => fem.test(v.name + ' ' + v.voiceURI))
    || voices.find(v => /en-US/i.test(v.lang)) || voices[0] || null;
}
function cleanForSpeech(t) {
  return t.replace(/\*[^*]*\*/g, ' ').replace(/[#_`~>|]/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ').replace(/https?:\/\/\S+/g, 'link')
    .replace(/\s+/g, ' ').trim();
}
function speak(text, turn) {
  const clean = cleanForSpeech(text); if (!clean || !synth) return;
  const u = new SpeechSynthesisUtterance(clean);
  const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; }
  u.rate = cfg.rate; u.pitch = cfg.pitch;
  utts.add(u); speakingCount++; setState('speaking');
  if (!cfg.bargeIn) stopListening();
  u.onend = u.onerror = () => {
    utts.delete(u);
    if (turn !== currentTurn) return;
    speakingCount = Math.max(0, speakingCount - 1);
    if (!speakingCount && !generating) afterTurn();
  };
  synth.speak(u);
}
function stopSpeaking() { speakingCount = 0; utts.clear(); if (synth) synth.cancel(); }

// split streamed text into speakable chunks so Maya starts talking fast
function takeSentences(buf, force) {
  const out = []; const re = /[^.!?…\n]*[.!?…]+["')\]]*(\s+|$)|[^\n]*\n+/g;
  let last = 0, m;
  while ((m = re.exec(buf)) && m[0].length) {
    if (m.index + m[0].length === buf.length && !/\s$/.test(m[0]) && !force) break;
    out.push(m[0]); last = m.index + m[0].length;
  }
  let rest = buf.slice(last);
  if (!force && rest.length > 160) {
    const cut = Math.max(rest.lastIndexOf(', '), rest.lastIndexOf(' '));
    if (cut > 40) { out.push(rest.slice(0, cut + 1)); rest = rest.slice(cut + 1); }
  }
  const merged = [];
  for (const s of out) {
    if (merged.length && merged[merged.length - 1].length < 14) merged[merged.length - 1] += s; else merged.push(s);
  }
  return [merged.filter(s => s.trim()), rest];
}

// ---------- voice in (live mode) ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, live = false, listening = false, recFails = 0;

function wordsOf(s) { return s.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean); }
function soundsLikeMaya(heard) {
  const h = wordsOf(heard); if (!h.length) return true;
  const said = new Set(wordsOf(replySpoken));
  return h.filter(w => said.has(w)).length / h.length >= 0.6;
}

function startListening() {
  if (!live || !SR || listening) return;
  if (isSpeaking() && !cfg.bargeIn) return;
  if (generating && !cfg.bargeIn) return;
  let finalText = '';
  rec = new SR();
  rec.lang = cfg.lang; rec.continuous = false; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.onresult = (e) => { recFails = 0;
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
    }
    const heard = (finalText + ' ' + interim).trim();
    if ((isSpeaking() || generating) && cfg.bargeIn) {
      if (wordsOf(heard).length >= 2 && !soundsLikeMaya(heard)) interrupt(); else return;
    }
    showInterim(heard);
  };
  rec.onerror = (e) => {
    if (e.error !== 'no-speech' && e.error !== 'aborted') recFails++;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      goLive(false); toast('Mic is blocked. Allow microphone for this site in Chrome, then try again.', 5000);
    }
  };
  rec.onend = () => {
    listening = false; rec = null; showInterim('');
    const t = finalText.trim();
    if (t && !((isSpeaking() || generating) && soundsLikeMaya(t))) { send(t); return; }
    if (live) {
      if (recFails >= 5) { goLive(false); toast('Live voice keeps failing. Check your connection, then tap the mic to try again.', 5000); return; }
      setTimeout(startListening, Math.min(5000, 200 * Math.pow(2, recFails)));
    }
  };
  try { rec.start(); listening = true; if (!isSpeaking() && !generating) setState('listening'); } catch { listening = false; }
}
function stopListening() { listening = false; try { rec?.abort(); } catch {} rec = null; showInterim(''); }

function goLive(on) {
  if (on && !SR) { toast("Live voice needs Chrome's speech recognition. Use Chrome on Android.", 5000); return; }
  live = on; $('btn-live').classList.toggle('on', on); $('btn-live').setAttribute('aria-pressed', String(on));
  if (on) {
    if (synth) { const p = new SpeechSynthesisUtterance(' '); p.volume = 0; synth.speak(p); } // unlock audio on Android
    if (!generating && !isSpeaking()) startListening();
  } else { stopListening(); if (!generating && !isSpeaking()) setState('idle'); }
}
function afterTurn() {
  if (live) startListening(); else setState('idle');
  maybeUpdateMemory();
}

// ---------- conversation ----------
let currentTurn = 0, generating = false, abortCtl = null, active = null, genDone = Promise.resolve();

function commitActive() {
  if (active && !active.committed && active.full.trim()) {
    history.push({ role: 'assistant', content: active.full.trim(), t: Date.now() }); saveHistory();
  }
  if (active) active.committed = true;
}
function interrupt() {
  if (generating) {
    commitActive(); currentTurn++; generating = false; $('log').removeAttribute('aria-busy');
    abortCtl?.abort();
  }
  if (isSpeaking()) { currentTurn++; stopSpeaking(); }
}

async function send(text) {
  text = (text || '').trim(); if (!text) return;
  interrupt();
  await genDone.catch(() => {});
  const turn = ++currentTurn;
  history.push({ role: 'user', content: text, t: Date.now() }); saveHistory();
  addMsg('user', text);
  turnsSinceMemory++; LS.set('turnsSinceMemory', turnsSinceMemory);
  if (!cfg.bargeIn) stopListening(); else if (live) startListening();

  generating = true; setState('thinking'); replySpoken = ''; $('log').setAttribute('aria-busy', 'true');
  abortCtl = new AbortController();
  const voiceOn = live || cfg.speakTyped;
  const bubble = addMsg('assistant', '');
  active = { turn, full: '', committed: false };
  const me = active;
  let pending = '';

  genDone = (async () => {
    try {
      for await (const tok of streamReply(buildMessages(), abortCtl.signal)) {
        if (turn !== currentTurn) break;
        me.full += tok; pending += tok; bubble.textContent = me.full; scrollDown();
        if (voiceOn) {
          const [ready, rest] = takeSentences(pending, false); pending = rest;
          ready.forEach(s => { replySpoken += s; speak(s, turn); });
        }
      }
      if (turn === currentTurn && voiceOn && pending.trim()) { replySpoken += pending; speak(pending, turn); }
    } catch (e) {
      if (e.name !== 'AbortError') {
        bubble.classList.add('err'); bubble.textContent = (me.full ? me.full + '\n\n' : '') + '⚠️ ' + e.message;
      }
    } finally {
      if (!me.full.trim() && !bubble.textContent) bubble.remove();
      if (me.turn === currentTurn) {
        commitActive(); generating = false; $('log').removeAttribute('aria-busy');
        if (!isSpeaking()) afterTurn();
      }
    }
  })();
}

// ---------- main UI wiring ----------
const input = $('input');
input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 130) + 'px'; });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); $('btn-send').click(); } });
$('btn-send').onclick = () => { const t = input.value; input.value = ''; input.style.height = 'auto'; send(t); };
$('btn-live').onclick = () => { if (live && (isSpeaking() || generating)) { interrupt(); afterTurn(); return; } goLive(!live); };
$('orb').onclick = () => { if (isSpeaking() || generating) { interrupt(); afterTurn(); } };
$('btn-lock').onclick = lock;

// ---------- settings ----------
function fillSettings() {
  $('s-brain').value = cfg.brain;
  $('s-local-model').value = cfg.localModel;
  $('s-custom-model').value = cfg.customModel;
  $('s-api-base').value = cfg.apiBase; $('s-api-key').value = cfg.apiKey; $('s-api-model').value = cfg.apiModel;
  $('s-twigg-url').value = cfg.twiggUrl; $('s-twigg-token').value = cfg.twiggToken;
  $('s-twigg-model').value = cfg.twiggModel; $('s-twigg-ns').value = cfg.twiggNamespace;
  $('s-persona').value = cfg.persona;
  $('s-voice').value = cfg.voice;
  $('s-rate').value = cfg.rate; $('s-pitch').value = cfg.pitch;
  $('s-speak').checked = cfg.speakTyped; $('s-barge').checked = cfg.bargeIn;
  $('s-mem-on').checked = cfg.memoryOn; $('s-memory').value = memory;
  $('s-autolock').checked = cfg.autoLock;
  syncSettingsUI();
}
function syncSettingsUI() {
  $('brain-local').classList.toggle('hidden', $('s-brain').value !== 'local');
  $('brain-api').classList.toggle('hidden', $('s-brain').value !== 'api');
  $('brain-twigg').classList.toggle('hidden', $('s-brain').value !== 'twigg');
  $('custom-wrap').classList.toggle('hidden', $('s-local-model').value !== 'custom');
  $('rate-val').textContent = Number($('s-rate').value).toFixed(2) + '×';
  $('pitch-val').textContent = Number($('s-pitch').value).toFixed(2);
}
['s-brain', 's-local-model', 's-rate', 's-pitch'].forEach(id => $(id).addEventListener('input', syncSettingsUI));

function openSettings() {
  goLive(false); fillSettings(); $('pin-msg').textContent = ''; $('save-msg').textContent = '';
  $('settings').classList.remove('hidden'); $('app').inert = true; $('settings').scrollTop = 0; $('btn-close').focus();
}
function closeSettings() {
  $('settings').classList.add('hidden'); $('app').inert = false; $('btn-settings').focus();
}
$('btn-settings').onclick = openSettings;
$('btn-close').onclick = closeSettings;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('settings').classList.contains('hidden')) closeSettings(); });
$('btn-persona-reset').onclick = () => { $('s-persona').value = DEFAULT_PERSONA; };
$('btn-test-voice').onclick = () => {
  const old = { voice: cfg.voice, rate: cfg.rate, pitch: cfg.pitch };
  cfg.voice = $('s-voice').value; cfg.rate = +$('s-rate').value; cfg.pitch = +$('s-pitch').value;
  stopSpeaking(); speak("Hey, it's Maya. This is what I sound like.", currentTurn);
  Object.assign(cfg, old);
};
$('btn-save').onclick = () => {
  const ns = $('s-twigg-ns').value.trim().toLowerCase();
  if (ns && !/^[a-z0-9_-]{1,64}(\/[a-z0-9_-]{1,64})*$/.test(ns)) { $('save-msg').textContent = 'Twigg namespace: lowercase letters, digits, _ and - only (use / between parts).'; $('s-twigg-ns').setAttribute('aria-invalid', 'true'); $('s-twigg-ns').focus(); return; }
  $('s-twigg-ns').removeAttribute('aria-invalid'); $('save-msg').textContent = '';
  if ($('s-brain').value === 'local' && $('s-local-model').value === 'custom' && !$('s-custom-model').value.includes('/')) { $('save-msg').textContent = 'Custom model needs a Hugging Face repo like owner/name.'; $('s-custom-model').focus(); return; }
  if (ns !== cfg.twiggNamespace) resetTwiggChats(); // a Twigg chat's namespace can't change
  Object.assign(cfg, {
    brain: $('s-brain').value, localModel: $('s-local-model').value, customModel: $('s-custom-model').value.trim(),
    apiBase: $('s-api-base').value.trim(), apiKey: $('s-api-key').value.trim(), apiModel: $('s-api-model').value.trim(),
    twiggUrl: $('s-twigg-url').value.trim(), twiggToken: $('s-twigg-token').value.trim(),
    twiggModel: $('s-twigg-model').value.trim(), twiggNamespace: ns,
    persona: ($('s-persona').value.trim() || DEFAULT_PERSONA).slice(0, 4000), voice: $('s-voice').value,
    rate: +$('s-rate').value, pitch: +$('s-pitch').value,
    speakTyped: $('s-speak').checked, bargeIn: $('s-barge').checked,
    memoryOn: $('s-mem-on').checked, autoLock: $('s-autolock').checked,
  });
  memory = $('s-memory').value.trim().slice(0, 4000); LS.set('memory', memory);
  LS.set('cfg', cfg);
  closeSettings(); toast('Saved');
  if (cfg.brain === 'local') ensureLocal().catch(e => toast(e.message, 6000));
};
$('btn-clear-chat').onclick = () => { if (confirm('Delete the whole chat history?')) { interrupt(); history = []; saveHistory(); resetTwiggChats(); renderHistory(); toast('Chat cleared'); } };
$('btn-clear-mem').onclick = () => { if (confirm("Wipe everything Maya remembers about you?")) { memory = ''; LS.set('memory', ''); $('s-memory').value = ''; toast('Memory cleared'); } };
$('btn-export').onclick = () => {
  const { apiKey, twiggToken, ...safeCfg } = cfg;
  const blob = new Blob([JSON.stringify({ app: 'maya', v: 1, cfg: safeCfg, history, memory }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `maya-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
$('btn-import').onclick = () => $('import-file').click();
$('import-file').onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    if (f.size > 5 * 1024 * 1024) throw new Error();
    const d = JSON.parse(await f.text()); if (d.app !== 'maya') throw new Error();
    if (!Array.isArray(d.history) || d.history.length > 400) throw new Error();
    const cleanHistory = d.history.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.length <= 20000)
      .map(m => ({ role: m.role, content: m.content, t: typeof m.t === 'number' ? m.t : Date.now() }));
    if (cleanHistory.length !== d.history.length) throw new Error();
    if (typeof d.memory !== 'string' || d.memory.length > 20000) throw new Error();
    const imported = (d.cfg && typeof d.cfg === 'object') ? d.cfg : {};
    // Never take endpoint URLs from a backup: keys stay on this phone, so a
    // crafted file must not be able to redirect them to another server.
    cfg = { ...DEFAULTS, ...imported, apiKey: cfg.apiKey, twiggToken: cfg.twiggToken, apiBase: cfg.apiBase, twiggUrl: cfg.twiggUrl };
    history = cleanHistory; memory = d.memory;
    resetTwiggChats();
    LS.set('cfg', cfg); saveHistory(); LS.set('memory', memory);
    fillSettings(); renderHistory(); toast('Backup restored');
  } catch { toast("That file isn't a Maya backup."); }
  e.target.value = '';
};
$('btn-change-pin').onclick = async () => {
  const o = $('s-pin-old').value, n = $('s-pin-new').value;
  const fail = (msg, id) => { $('pin-msg').textContent = msg; ['s-pin-old', 's-pin-new'].forEach(x => $(x).removeAttribute('aria-invalid')); $(id).setAttribute('aria-invalid', 'true'); $(id).focus(); };
  if (!(await checkPin(o))) { fail('Current PIN is wrong.', 's-pin-old'); return; }
  if (!validPin(n)) { fail('New PIN must be 4–12 digits.', 's-pin-new'); return; }
  await setPin(n); $('s-pin-old').value = ''; $('s-pin-new').value = '';
  ['s-pin-old', 's-pin-new'].forEach(x => $(x).removeAttribute('aria-invalid')); $('pin-msg').textContent = ''; toast('PIN changed');
};

// ---------- boot ----------
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
showGate();
