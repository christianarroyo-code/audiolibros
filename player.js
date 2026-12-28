// Un solo reproductor con dos motores: audio grabado y voz sintética.
import * as db from './db.js';
import { toChunks } from './text.js';

const audio = document.getElementById('audio');
const synth = window.speechSynthesis;
const listeners = new Set();
export const on = f => (listeners.add(f), () => listeners.delete(f));
const emit = type => listeners.forEach(f => f(type));

export const P = { book: null, ch: 0, pos: 0, playing: false, rate: 1, sleep: null, chunks: [], error: '' };
let token = 0, utter, objUrl, wake, lastSave = 0, wantSeek = null;

export const isText = () => P.book?.type === 'text';
export const duration = () => isText() ? P.chunks.length : (isFinite(audio.duration) ? audio.duration : P.book?.chapters[P.ch]?.dur || 0);

const prefs = JSON.parse(localStorage.getItem('prefs') || '{}');
export const pref = (k, v) => v === undefined ? prefs[k] : (prefs[k] = v, localStorage.setItem('prefs', JSON.stringify(prefs)), v);
// Solo voces en español de España (algunos sistemas escriben es_ES).
export const voices = () => synth ? synth.getVoices().filter(v => /^es[-_]ES/i.test(v.lang)).sort((a, b) => score(b) - score(a)) : [];
const score = v => /natural|premium|enhanced|mejorada|neural/i.test(v.name) ? 2 : /google|online/i.test(v.name) ? 1 : 0;
const voice = () => { const vs = voices(); return vs.find(v => v.voiceURI === pref('voice')) || vs[0]; };
synth?.addEventListener?.('voiceschanged', () => emit('voices'));

export function save() {
  if (!P.book) return;
  lastSave = Date.now();
  const st = { id: P.book.id, ch: P.ch, pos: P.pos, of: duration(), rate: P.rate, at: Date.now() };
  // localStorage es inmediato: sobrevive aunque la app se cierre antes de que termine IndexedDB.
  try { localStorage.setItem('last', JSON.stringify(st)); } catch {}
  return db.put('state', P.book.id, st).catch(() => {});
}

export async function load(book, ch, pos) {
  if (P.book?.id === book.id && ch === undefined) { P.book = book; return; }
  if (P.book) { await save(); }
  halt();
  let st = await db.get('state', book.id) || {};
  try { const l = JSON.parse(localStorage.getItem('last')); if (l?.id === book.id && l.at > (st.at || 0)) st = l; } catch {}
  P.book = book; P.rate = st.rate || 1; P.error = '';
  await goto(ch ?? st.ch ?? 0, pos ?? (ch === undefined ? st.pos : 0) ?? 0);
  session();
}

// Detiene los motores sin perder la posición.
function halt() {
  token++;
  P.playing = false;
  synth?.cancel();
  audio.pause();
  if (wake) { wake.release().catch(() => {}); wake = null; }
}

export async function goto(ch, pos = 0, play = false) {
  halt();
  const my = token;
  P.ch = Math.min(Math.max(0, ch), P.book.chapters.length - 1);
  P.pos = pos; P.error = '';
  const c = P.book.chapters[P.ch];
  if (isText()) {
    P.chunks = c.text.split(/\n\n+/).flatMap((p, i) => toChunks(p).map(t => ({ t, p: i })));
    P.pos = Math.min(P.pos, Math.max(0, P.chunks.length - 1));
  } else {
    const blob = await db.get('blobs', `${P.book.id}/${P.ch}`);
    if (my !== token) return;
    if (objUrl) URL.revokeObjectURL(objUrl);
    objUrl = blob ? URL.createObjectURL(blob) : null;
    wantSeek = pos;
    audio.src = objUrl || c.url;
    audio.load();
  }
  emit('chapter'); session(); save();
  if (play) return start();
}

export async function start() {
  if (!P.book) return;
  P.error = '';
  if (isText()) {
    if (!synth) { P.error = 'Este navegador no tiene voz. Prueba con Chrome, Edge o Safari.'; return emit('state'); }
    P.playing = true;
    navigator.wakeLock?.request('screen').then(w => { if (P.playing) wake = w; else w.release(); }).catch(() => {});
    speak(++token);
  } else {
    audio.playbackRate = P.rate;
    try { await audio.play(); } catch (e) {
      if (e.name === 'NotAllowedError') P.error = 'Pulsa reproducir para empezar.';
    }
  }
  emit('state');
}
export function pause() { halt(); save(); emit('state'); }
export const toggle = () => P.playing ? pause() : start();

function speak(my) {
  if (my !== token) return;
  const c = P.chunks[P.pos];
  if (!c) return ended();
  emit('time');
  utter = new SpeechSynthesisUtterance(c.t.trim());
  const v = voice();
  if (v) utter.voice = v;
  utter.lang = 'es-ES';
  utter.rate = P.rate;
  utter.onend = () => {
    if (my !== token) return;
    P.pos++;
    if (Date.now() - lastSave > 5000) save();
    speak(my);
  };
  utter.onerror = e => {
    if (my !== token || e.error === 'canceled' || e.error === 'interrupted') return;
    halt(); save();
    P.error = 'La voz del dispositivo ha fallado. Prueba con otra voz.';
    emit('state');
  };
  synth.speak(utter);
}

function ended() {
  if (P.sleep?.mode === 'chapter') { P.sleep = null; halt(); if (P.ch + 1 < P.book.chapters.length) goto(P.ch + 1); return emit('state'); }
  if (P.ch + 1 < P.book.chapters.length) return goto(P.ch + 1, 0, true);
  halt(); P.pos = duration(); save(); emit('state');
}

export function seek(v) {
  if (isText()) {
    P.pos = Math.min(Math.max(0, Math.round(v)), P.chunks.length - 1);
    if (P.playing) { synth.cancel(); const my = ++token; setTimeout(() => speak(my), 60); }
  } else { P.pos = Math.min(Math.max(0, v), duration() || v); audio.currentTime = P.pos; }
  save(); emit('time');
}
// En texto se salta por frases; en audio, por segundos.
export const back = () => seek(P.pos - (isText() ? 1 : 15));
export const fwd = () => seek(P.pos + (isText() ? 1 : 30));
export const next = () => P.ch + 1 < P.book.chapters.length && goto(P.ch + 1, 0, P.playing);
export const prev = () => P.pos > (isText() ? 1 : 4) || P.ch === 0 ? seek(0) : goto(P.ch - 1, 0, P.playing);
export function setRate(r) {
  P.rate = Math.round(Math.min(3, Math.max(.5, r)) * 100) / 100;
  if (isText()) { if (P.playing) seek(P.pos); } else audio.playbackRate = P.rate;
  save(); emit('state');
}
export function setVoice(uri) { pref('voice', uri); if (isText() && P.playing) seek(P.pos); }
export function setSleep(v) {
  P.sleep = !v ? null : v === 'chapter' ? { mode: v } : { mode: 'time', at: Date.now() + v * 60000 };
  emit('state');
}
setInterval(() => { if (P.sleep?.at && Date.now() >= P.sleep.at) { P.sleep = null; pause(); } }, 1000);

audio.addEventListener('loadedmetadata', () => {
  if (wantSeek) audio.currentTime = Math.min(wantSeek, Math.max(0, audio.duration - 1));
  wantSeek = null; audio.playbackRate = P.rate; emit('time');
});
audio.addEventListener('timeupdate', () => {
  if (isText() || wantSeek !== null) return;
  P.pos = audio.currentTime;
  if (P.playing && Date.now() - lastSave > 5000) save();
  emit('time');
});
audio.addEventListener('play', () => { P.playing = true; emit('state'); });
audio.addEventListener('pause', () => { if (!isText() && P.playing && !audio.ended) { P.playing = false; save(); emit('state'); } });
audio.addEventListener('ended', ended);
audio.addEventListener('error', () => {
  if (isText() || !audio.src) return;
  P.playing = false;
  P.error = navigator.onLine ? 'No se pudo cargar este capítulo. Inténtalo de nuevo en un momento.' : 'Sin conexión. Este capítulo no está descargado.';
  emit('state');
});
addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => document.hidden && save());

function session() {
  const m = navigator.mediaSession;
  if (!m || !P.book) return;
  m.metadata = new MediaMetadata({ title: P.book.chapters[P.ch].title, artist: P.book.author || '', album: P.book.title, artwork: P.book.cover ? [{ src: P.book.cover }] : [] });
  const h = { play: start, pause, seekbackward: back, seekforward: fwd, previoustrack: prev, nexttrack: next, seekto: d => !isText() && seek(d.seekTime) };
  for (const k in h) try { m.setActionHandler(k, h[k]); } catch {}
}

export function unload() { halt(); audio.removeAttribute('src'); P.book = null; P.chunks = []; emit('chapter'); }
