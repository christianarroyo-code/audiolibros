// Catálogos de obras libres: LibriVox (vía Internet Archive), Wikisource y Project Gutenberg.
import { secs } from './text.js';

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
const words = q => q.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\b(AND|OR|NOT|TO)\b/g, ' ').trim().split(/\s+/).filter(Boolean);
const LANGS = { spa: 'español', spanish: 'español', es: 'español', eng: 'inglés', english: 'inglés', en: 'inglés', fre: 'francés', french: 'francés', ger: 'alemán', german: 'alemán', ita: 'italiano', italian: 'italiano', por: 'portugués', portuguese: 'portugués' };
const lang = l => LANGS[one(l).toLowerCase()] || one(l).toLowerCase();

// LibriVox cataloga a los autores con su nombre original.
const ALIAS = { julio: 'jules', alejandro: 'alexandre', carlos: 'charles', guillermo: 'william', león: 'leo', leon: 'leo', tolstói: 'tolstoy', tolstoi: 'tolstoy', fiódor: 'fyodor', fiodor: 'fyodor', dostoievski: 'dostoyevsky', homero: 'homer', platón: 'plato', platon: 'plato', aristóteles: 'aristotle', aristoteles: 'aristotle', juana: 'jane', antón: 'anton', chéjov: 'chekhov', chejov: 'chekhov' };

export async function searchAudio(q, onlyEs) {
  const w = words(q);
  if (!w.length) return [];
  const all = w.map(x => `(title:${x} OR creator:${x}${ALIAS[x.toLowerCase()] ? ` OR creator:${ALIAS[x.toLowerCase()]}` : ''})`).join(' AND ');
  const query = `collection:librivoxaudio AND ${all}${onlyEs ? ' AND language:(spa OR Spanish OR es)' : ''}`;
  const p = new URLSearchParams({ q: query, rows: '30', output: 'json' });
  for (const f of ['identifier', 'title', 'creator', 'language', 'runtime']) p.append('fl[]', f);
  p.append('sort[]', 'downloads desc');
  const j = await getJSON('https://archive.org/advancedsearch.php?' + p);
  return j.response.docs.map(d => ({
    kind: 'audio', ref: d.identifier, title: one(d.title), author: one(d.creator), lang: lang(d.language),
    dur: secs(one(d.runtime)), cover: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`,
    url: `https://archive.org/details/${encodeURIComponent(d.identifier)}`,
  }));
}

export async function loadAudio(r) {
  const j = await getJSON('https://archive.org/metadata/' + encodeURIComponent(r.ref));
  const mp3 = (j.files || []).filter(f => /mp3/i.test(f.format || '') && /\.mp3$/i.test(f.name));
  // Hay varias calidades del mismo capítulo: usar una sola.
  const set = ['64Kbps MP3', 'VBR MP3', '128Kbps MP3'].map(f => mp3.filter(x => x.format === f)).find(s => s.length) || mp3;
  if (!set.length) throw new Error('Este libro no tiene archivos MP3');
  set.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  return set.map((f, i) => ({
    title: one(f.title).trim() || `Capítulo ${i + 1}`, dur: secs(f.length), size: +f.size || 0,
    url: `https://archive.org/download/${encodeURIComponent(r.ref)}/${f.name.split('/').map(encodeURIComponent).join('/')}`,
  }));
}

const WS = 'https://es.wikisource.org/w/api.php?origin=*&format=json&formatversion=2&';
export async function searchWiki(q) {
  const j = await getJSON(WS + new URLSearchParams({ action: 'query', list: 'search', srsearch: `intitle:"${words(q).join(' ')}"`, srnamespace: '0', srlimit: '30' }));
  const seen = new Set(), out = [];
  for (const s of j.query?.search || []) {
    const root = s.title.split('/')[0];
    if (seen.has(root)) continue;
    seen.add(root);
    out.push({ kind: 'wiki', ref: root, title: root, author: '', lang: 'español', url: 'https://es.wikisource.org/wiki/' + encodeURIComponent(root.replace(/ /g, '_')) });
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

export async function searchGutenberg(q, onlyEs) {
  const j = await getJSON('https://gutendex.com/books?' + new URLSearchParams({ search: words(q).join(' '), copyright: 'false', ...(onlyEs ? { languages: 'es' } : {}) }));
  return j.results.filter(b => b.media_type === 'Text').slice(0, 12).map(b => ({
    kind: 'gutenberg', ref: String(b.id), title: b.title, author: b.authors.map(a => a.name.split(', ').reverse().join(' ')).join(', '),
    lang: lang(b.languages[0]), url: `https://www.gutenberg.org/ebooks/${b.id}`, epub: `https://www.gutenberg.org/ebooks/${b.id}.epub3.images`,
  }));
}
