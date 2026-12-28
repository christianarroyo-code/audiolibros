// De dónde salen los libros libres.
import { secs, toChapters } from './text.js';

const getJSON = async (url, tries = 3) => {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(25000) }); }
  catch (e) { if (e.name === 'TimeoutError' || !navigator.onLine) throw e; } // un 429 sin CORS llega como error de red
  if (r?.ok) return r.json();
  if ((r && r.status !== 429 && r.status !== 503) || tries < 2) throw new Error(r ? `HTTP ${r.status}` : 'el catálogo no responde');
  await new Promise(ok => setTimeout(ok, tries > 2 ? 3000 : 8000));
  return getJSON(url, tries - 1);
};
const one = v => Array.isArray(v) ? v.join(', ') : (v || '');
// Catálogo propio: grabaciones con acento de España (LibriVox) y textos libres de Project Gutenberg.
const norm = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const STOP = new Set('de del la las el los un una y e o a en al por para con don su'.split(' '));
const words = q => (q.match(/[\p{L}\p{N}]+/gu) || []);
const ALIAS = { clarin: 'alas', teresa: 'avila', kempis: 'imitacion' };
let cat;
export async function catalog() {
  cat ||= (async () => {
    const r = await fetch(new URL('catalogo/index.json', import.meta.url));
    if (!r.ok) throw new Error('No se pudo cargar el catálogo');
    return (await r.json()).map(x => {
      const w = words(norm(`${x.t} ${x.a}`));
      return {
        kind: x.k === 'a' ? 'audio' : 'texto', ref: x.id, title: x.t, author: x.a, reader: x.r, dur: x.d || x.n / 15,
        tags: x.g || [], pop: x.p || 0, cover: x.k === 'a' ? `https://archive.org/services/img/${encodeURIComponent(x.id)}` : undefined,
        url: x.k === 'a' ? `https://archive.org/details/${encodeURIComponent(x.id)}` : `https://www.gutenberg.org/ebooks/${x.id}`,
        w: [...w, ...w.map(y => ALIAS[y]).filter(Boolean)],
      };
    });
  })();
  try { return await cat; } catch (e) { cat = null; throw e; }
}
// ¿a y b difieren en una sola letra (cambiada, de más, de menos o intercambiada)?
function near(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}
export function find(list, q) {
  let qs = words(norm(q));
  const strong = qs.filter(x => !STOP.has(x));
  if (strong.length) qs = strong;
  if (!qs.length) return list;
  const out = [];
  for (const b of list) {
    let score = 0, hit = 0;
    for (const x of qs) {
      const s = Math.max(...b.w.map(w => w === x ? 4 : w.startsWith(x) && x.length > 1 ? 3 : x.length > 4 && near(w, x) ? 2 : 0));
      if (s) hit++;
      score += s;
    }
    if (hit === qs.length || (qs.length > 2 && hit >= qs.length - 1)) out.push([score + (hit === qs.length ? 10 : 0), b]);
  }
  const best = out.some(x => x[0] >= 10);
  return out.filter(x => !best || x[0] >= 10).sort((a, b) => b[0] - a[0]).map(x => x[1]);
}
export async function loadText(r) {
  const x = await fetch(new URL(`catalogo/textos/${r.ref}.txt`, import.meta.url), { cache: 'no-store' });
  if (!x.ok) throw new Error('No se pudo descargar el libro');
  return toChapters(await x.text());
}

export async function loadAudio(r) {
  const j = await getJSON('https://archive.org/metadata/' + encodeURIComponent(r.ref));
  const mp3 = (j.files || []).filter(f => /mp3/i.test(f.format || '') && /\.mp3$/i.test(f.name));
  // Hay varias calidades del mismo capítulo: usar una sola.
  const set = ['64Kbps MP3', 'VBR MP3', '128Kbps MP3'].map(f => mp3.filter(x => x.format === f)).find(s => s.length) || mp3;
  if (!set.length) throw new Error('Este libro no tiene archivos MP3');
  set.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return set.map((f, i) => ({
    title: one(f.title).trim().replace(/^(chapter|section) 0*(\d+)/i, (_, k, n) => (/^c/i.test(k) ? 'Capítulo ' : 'Sección ') + n) || `Capítulo ${i + 1}`, dur: secs(f.length), size: +f.size || 0,
    url: `https://archive.org/download/${encodeURIComponent(r.ref)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
  }));
}

const WS = 'https://es.wikisource.org/w/api.php?origin=*&format=json&formatversion=2&';
const LATIN = /argentin|mexican|m[eé]xico|chilen|peruan|colombian|venezolan|uruguay|paraguay|bolivian|ecuatorian|cuban|guatemal|puertorri|hondur|nicarag|salvador|costarric|dominican|paname[nñ]|latinoameric|hispanoameric/i;
export async function searchWiki(q) {
  const j = await getJSON(WS + new URLSearchParams({ action: 'query', generator: 'search', gsrsearch: words(q).map(w => `intitle:${w}`).join(' '), gsrnamespace: '0', gsrlimit: '40', prop: 'categories', cllimit: 'max' }));
  const seen = new Set(), out = [];
  for (const s of (j.query?.pages || []).sort((a, b) => a.index - b.index)) {
    const root = s.title.split('/')[0];
    if (seen.has(root) || (s.categories || []).some(c => LATIN.test(c.title))) continue;
    seen.add(root);
    out.push({ kind: 'wiki', ref: root, title: root, author: '', url: 'https://es.wikisource.org/wiki/' + encodeURIComponent(root.replace(/ /g, '_')) });
  }
  return out.slice(0, 12);
}

async function wikiPage(title) {
  const j = await getJSON(WS + new URLSearchParams({ action: 'parse', page: title, prop: 'text|links', redirects: '1', disableeditsection: '1', disabletoc: '1' }));
  if (!j.parse) throw new Error(j.error?.info || 'Página no disponible');
  const d = new DOMParser().parseFromString(j.parse.text, 'text/html');
  d.querySelectorAll('style,script,table,sup.reference,.references,.noprint,.ws-noexport,.pagenum,.mw-editsection,.navigation,.toc,#headerContainer,#header').forEach(e => e.remove());
  const text = [...d.querySelectorAll('p,h2,h3,h4,dd,.verse,.poem,blockquote')]
    .filter(e => !e.parentElement.closest('p,dd,.poem,.verse,blockquote'))
    .map(e => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n');
  return { title: j.parse.title, text, links: j.parse.links.filter(l => l.exists && l.ns === 0).map(l => l.title) };
}

export async function loadWiki(r, onStep) {
  const root = await wikiPage(r.ref);
  // El índice da los enlaces en orden alfabético: ordenar numéricamente, también en romanos.
  const j = await getJSON(WS + new URLSearchParams({ action: 'query', list: 'allpages', apprefix: root.title + '/', apfilterredir: 'nonredirects', aplimit: '500' }));
  const subs = (j.query?.allpages || []).map(p => p.title).sort(cmpTitle);
  const chs = [];
  if (root.text.length > (subs.length ? 1500 : 0)) chs.push({ title: subs.length ? 'Inicio' : root.title, text: root.text });
  let failed = 0;
  for (let i = 0; i < subs.length; i++) {
    onStep?.(i + 1, subs.length);
    try {
      const p = await wikiPage(subs[i]);
      if (p.text) chs.push({ title: subs[i].slice(root.title.length + 1).replace(/\//g, ' · '), text: p.text });
    } catch { failed++; }
  }
  if (!chs.length) throw new Error('Esta edición no tiene texto legible');
  return { chapters: chs, failed };
}

const ROM = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
const roman = s => [...s].reduce((a, c, i) => a + (ROM[c] < (ROM[s[i + 1]] || 0) ? -ROM[c] : ROM[c]), 0);
const FRONT = /pr[oó]logo|prefacio|introducci|dedicatoria|advertencia|al lector/i, BACK = /ep[ií]logo|ap[eé]ndice|notas|conclusi/i;
const key = t => t.replace(/\b[IVXLCDM]+\b/g, m => roman(m)).replace(/primer[ao]?\b/gi, '1').replace(/segund[ao]\b/gi, '2').replace(/tercer[ao]?\b/gi, '3').replace(/cuart[ao]\b/gi, '4').replace(/quint[ao]\b/gi, '5');
export const cmpTitle = (a, b) => {
  const x = a.split('/'), y = b.split('/');
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const w = t => FRONT.test(t) ? 0 : BACK.test(t) ? 2 : 1;
    const d = w(x[i]) - w(y[i]) || key(x[i]).localeCompare(key(y[i]), 'es', { numeric: true });
    if (d) return d;
  }
  return 0;
};
