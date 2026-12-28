import * as db from './db.js';
import * as src from './sources.js';
import * as pl from './player.js';
import { P } from './player.js';
import { fmt, human, joinPages, toChapters } from './text.js';

const main = document.getElementById('main'), mini = document.getElementById('mini'), toastEl = document.getElementById('toast');

// h('div.clase', {onclick}, hijos...) — siempre crea texto, nunca HTML de fuera.
function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const e = document.createElement(tag || 'div');
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && !k.includes('-') && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(3).filter(k => k !== null && k !== undefined && k !== false));
  return e;
}
const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z', pause: 'M6 4.5h4.2v15H6zM13.8 4.5H18v15h-4.2z',
  next: 'M5 5v14l9.5-7zM16 5h3v14h-3z', prev: 'M19 5v14L9.5 12zM5 5h3v14H5z',
  back: 'M12 5V1L6 6l6 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z', fwd: 'M12 5V1l6 5-6 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z',
  mark: 'M6 3h12v18l-6-4.5L6 21z', dots: 'M5 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z', go: 'M8.5 4 7 5.5l6.5 6.5L7 18.5 8.5 20l8-8z',
  find: 'M10.5 3a7.5 7.5 0 1 0 4.600 13.400l4.700 4.700 1.500-1.500-4.700-4.700A7.500 7.500 0 0 0 10.500 3zm0 2.200a5.300 5.300 0 1 1 0 10.600 5.300 5.300 0 0 1 0-10.600z',
  close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z',
};
function icon(n, size = 24) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', PATHS[n]); p.setAttribute('fill', 'currentColor'); s.append(p);
  return s;
}
let toastT;
function toast(msg) { toastEl.textContent = msg; toastEl.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 4500); }

function ask(title, body, yes) {
  return new Promise(ok => {
    const d = h('dialog', { onclose: () => { ok(d.returnValue === 'si'); d.remove(); } },
      h('form', { method: 'dialog' }, h('h2', null, title), h('p', null, body),
        h('div.row', null, h('button.main', { value: 'si' }, yes), h('button', { value: 'no' }, 'Cancelar'))));
    document.body.append(d); d.showModal();
  });
}

// Portadas dibujadas: el color y la composición dependen del título, así cada libro conserva la suya.
const COLORS = [['#c8102e', '#ffe9d6'], ['#0f4c5c', '#ffd166'], ['#f2a541', '#2b1330'], ['#22305e', '#ffb8a3'], ['#e8e2d6', '#1d1d1f'], ['#1d1d1f', '#f7c948'], ['#4c62c0', '#ffd3b8'], ['#2f6f5e', '#f5e9c9'], ['#f4c6c0', '#7a1631'], ['#6b2d3c', '#f2d0a4']];
function cover(b, cls = '') {
  const n = [...(b.title + (b.author || ''))].reduce((a, c) => a * 31 + c.codePointAt(0) >>> 0, 7), [bg, ink] = COLORS[n % COLORS.length];
  const audio = (b.kind || b.type) === 'audio';
  const base = h('span.cover.v' + (n >> 5) % 5 + (audio ? '.sq' : '') + (cls && '.' + cls), { style: `--c:${bg};--i:${ink}`, 'aria-hidden': 'true' }, h('span.art'), h('span.ct', null, b.title), h('span.ca', null, b.author || ''));
  if (b.cover) base.append(h('img', { src: b.cover, alt: '', loading: 'lazy', onerror: e => e.target.remove() }));
  return base;
}

/* ---------- Piezas ---------- */
const head = (title, right) => h('header.head', null, h('h1', null, title), right);
const more = (title, sub, href) => h('div.sec', null, h('h2', null, href ? h('a', { href }, title, icon('go', 20)) : title), sub && h('p.sub', null, sub));
const tile = r => h('button.tile', { onclick: () => sheet(r), 'aria-label': `${r.title}, de ${r.author}` }, cover(r));
const rail = (list, two) => h('div.rail' + (two ? '.two' : ''), { tabIndex: 0, role: 'group', 'aria-label': 'Desliza para ver más' }, list.map(tile));
const bookId = r => (r.kind === 'texto' ? 'gutenberg' : r.kind) + '_' + btoa(String.fromCharCode(...new TextEncoder().encode(r.ref))).replace(/\W/g, '').slice(0, 60);
const TAGS = { cuentos: 'Cuentos y fábulas', misterio: 'Misterio y terror', aventuras: 'Aventuras', historia: 'Historia y viajes', teatro: 'Teatro', poesia: 'Poesía', ideas: 'Ideas y pensamiento' };

// Ficha del libro, con el botón para añadirlo.
function sheet(r) {
  const d = h('dialog.sheet', { 'aria-label': r.title, onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } });
  const btn = h('button.main', {
    onclick: async () => {
      btn.disabled = true; btn.textContent = 'Añadiendo…';
      try { await addFree(r, (i, n) => { btn.textContent = `Capítulo ${i} de ${n}`; }); d.close(); }
      catch (e) { toast('No se pudo añadir: ' + e.message); btn.disabled = false; btn.textContent = 'Añadir y escuchar'; }
    },
  }, 'Añadir y escuchar');
  db.get('books', bookId(r)).then(b => { if (b) btn.textContent = 'Abrir'; }, () => {});
  d.append(h('button.ic.x', { 'aria-label': 'Cerrar', onclick: () => d.close() }, icon('close')), cover(r), h('h2', null, r.title), h('p', null, r.author),
    h('p.sub', null, [r.kind === 'audio' ? `Narrado por ${r.reader}` : 'Lo lee tu dispositivo con voz de España', r.dur && human(r.dur)].filter(Boolean).join(' · ')), btn,
    h('a.sub', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, r.kind === 'audio' ? 'Ver en LibriVox / Archive.org' : r.kind === 'wiki' ? 'Ver en Wikisource' : 'Ver en Project Gutenberg'));
  document.body.append(d); d.showModal();
}

/* ---------- Biblioteca ---------- */
function progress(b, st) {
  if (!st) return 0;
  const inner = st.of ? Math.min(1, st.pos / st.of) : 0;
  const w = b.chapters.map(c => b.type === 'audio' ? c.dur || 1 : c.text.length);
  const total = w.reduce((a, x) => a + x, 0) || 1;
  const p = (w.slice(0, st.ch).reduce((a, x) => a + x, 0) + (w[st.ch] || 0) * inner) / total;
  return p > .995 ? 1 : p;
}
const length = b => b.type === 'audio' ? b.chapters.reduce((a, c) => a + (c.dur || 0), 0) : b.chapters.reduce((a, c) => a + c.text.length, 0) / 15;

const byPop = (a, b) => b.pop - a.pop;
const spread = l => { const n = {}; return l.filter(x => (n[x.author] = (n[x.author] || 0) + 1) <= 2); }; // no más de dos por autor
const pickText = all => ['La Regenta', 'Marianela', 'Los pazos de Ulloa', 'Pepita Jiménez', 'Niebla', 'La isla del tesoro', 'Fuente Ovejuna', 'Peñas arriba', 'La Barraca', 'El prisionero de Zenda', 'Don Quijote', 'Tristana', 'La letra escarlata', 'Sonata de', 'Doña Perfecta', 'El sí de las niñas', 'Pequeñeces', 'La Tía Tula', 'Zadig', 'Arroz y tartana', 'La hermana San Sulpicio', 'El Capitán Veneno']
  .map(t => all.find(b => b.kind === 'texto' && b.title.toLowerCase().startsWith(t.toLowerCase()))).filter(Boolean);
async function mine() {
  const [books, states] = await Promise.all([db.all('books'), db.all('state')]);
  const st = Object.fromEntries(states.map(s => [s.id, s]));
  return { st, books: books.sort((a, b) => (st[b.id]?.at || b.added) - (st[a.id]?.at || a.added)) };
}

async function vHome() {
  const [{ books, st }, all] = await Promise.all([mine(), src.catalog()]);
  const audio = all.filter(b => b.kind === 'audio').sort(byPop), text = pickText(all);
  const now = books.find(b => st[b.id] && progress(b, st[b.id]) < 1);
  const p = now && progress(now, st[now.id]);
  return [head('Inicio'),
    now ? [more('Continuar'), h('a.card.now-card', { href: '#libro-' + now.id }, cover(now), h('span', null, h('b', null, now.title), h('span.sub', null, now.author), h('span.bar', null, h('i', { style: `width:${p * 100}%` })), h('span.sub', null, `Quedan ${human(length(now) * (1 - p))}`)))]
      : [more('Top selecciones'), h('a.card.top-card', { href: '#lista-grabados' }, h('span.fan', null, spread(audio).slice(0, 5).map(b => cover(b))), h('b', null, 'Los más escuchados'), h('span.sub', null, 'Audiolibros narrados por lectores con acento de España.'))],
    h('section.fade', null, more('Audiolibros destacados', 'Grabados por personas', '#lista-grabados'), rail(spread(audio).slice(now ? 0 : 5, 24))),
    h('section.fade', null, more('Novelas y clásicos', 'Completos, con la voz de tu dispositivo', '#lista-leidos'), rail(text)),
    h('section.fade', null, more('Autores'), h('div.rail.names', { tabIndex: 0, role: 'group', 'aria-label': 'Autores' }, topAuthors(all).slice(0, 14).map(([n, l]) => h('a.name', { href: '#autor-' + slug(n) }, l[0].cover ? cover(l[0]) : h('span.ini', { 'aria-hidden': 'true' }, n.split(' ').filter(w => /^\p{Lu}/u.test(w)).slice(0, 2).map(w => w[0]).join('')), h('b', null, n), h('span.sub', null, `${l.length} libros`))))),
    h('section.fade', null, more('Tu propio libro', 'En papel, EPUB, PDF o TXT'), h('a.card.own', { href: '#anadir' }, h('b', null, 'Fotografía las páginas o abre tu archivo'), h('span.sub', null, 'La app lo lee en voz alta y no sale de tu dispositivo.')))];
}
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
function topAuthors(all) {
  const m = new Map();
  for (const b of all) if (!/^(Anónimo|Varios)/.test(b.author)) m.set(b.author, [...(m.get(b.author) || []), b]);
  return [...m].map(([n, l]) => [n, l.sort(byPop)]).sort((a, b) => b[1].length - a[1].length);
}

async function vAudio() {
  const audio = (await src.catalog()).filter(b => b.kind === 'audio').sort(byPop);
  const T = Object.entries(TAGS).map(([k, t]) => [k, t, audio.filter(b => b.tags.includes(k))]).filter(x => x[2].length > 5);
  const hues = [['#4c62c0', '#ffd3b8'], ['#2f7d73', '#f5e9c9'], ['#b3324a', '#ffd9c7'], ['#d98a1f', '#3a1420'], ['#5a3a6e', '#f7c948'], ['#22305e', '#ffb8a3'], ['#3d6b35', '#f1e6b8']];
  return [head('Audiolibros', h('a.pill', { href: '#secciones' }, 'Secciones')),
    h('div.rail.feats', { tabIndex: 0, role: 'group', 'aria-label': 'Géneros' }, T.map(([k, t, l], i) => h('a.feat', { href: '#lista-audio-' + k }, h('span.kick', null, 'Género'), h('b', null, t), h('span.block', { style: `--c:${hues[i][0]};--i:${hues[i][1]}` }, h('span', null, `${l.length} audiolibros`))))),
    h('section.fade', null, more('Más escuchados', null, '#lista-grabados'), rail(audio.slice(0, 30), true)),
    T.map(([k, t, l]) => h('section.fade', null, more(t, null, '#lista-audio-' + k), rail(l.slice(0, 18))))];
}

async function vSections() {
  const all = await src.catalog();
  const row = (href, t, n) => h('a.line', { href }, h('span', null, t), h('span.sub', null, String(n)), icon('go', 18));
  return [head('Secciones'), h('div.lines', null, row('#lista-grabados', 'Todos los audiolibros grabados', all.filter(b => b.kind === 'audio').length), row('#lista-leidos', 'Todos los que lee tu dispositivo', all.filter(b => b.kind === 'texto').length)),
    more('Géneros'), h('div.lines', null, Object.entries(TAGS).map(([k, t]) => row('#lista-' + k, t, all.filter(b => b.tags.includes(k)).length))),
    more('Autores'), h('div.lines', null, topAuthors(all).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([n, l]) => row('#autor-' + slug(n), n, l.length)))];
}

async function vList(name) {
  let l = (await src.catalog()).slice().sort(byPop), title;
  if (name.startsWith('autor-')) { l = l.filter(b => slug(b.author) === name.slice(6)); title = l[0]?.author || 'Autor'; }
  else {
    let k = name.slice(6);
    if (k.startsWith('audio-')) { k = k.slice(6); l = l.filter(b => b.kind === 'audio'); }
    if (k === 'grabados') { l = l.filter(b => b.kind === 'audio'); title = 'Audiolibros grabados'; }
    else if (k === 'leidos') { l = l.filter(b => b.kind === 'texto').sort((a, b) => a.title.localeCompare(b.title, 'es')); title = 'Con la voz de tu dispositivo'; }
    else { l = l.filter(b => b.tags.includes(k)); title = TAGS[k] || 'Libros'; }
  }
  return [head(title), h('p.sub', null, `${l.length} ${l.length === 1 ? 'libro' : 'libros'}`), pages(l)];
}
function pages(l, n = 40) {
  const box = h('div.results');
  const draw = () => { box.replaceChildren(...l.slice(0, n).map(result)); if (l.length > n) box.append(h('button.wide', { onclick: () => { n += 60; draw(); } }, 'Ver más')); };
  draw();
  return box;
}

async function vLibrary() {
  const { books, st } = await mine();
  if (!books.length) return [head('Biblioteca'), h('div.empty', null, h('h2', null, 'Aún no tienes libros'), h('p', null, 'Añade uno del catálogo o usa un libro tuyo.'), h('a.btn.main', { href: '#audiolibros' }, 'Ver audiolibros'), h('a.btn', { href: '#anadir' }, 'Usar un libro mío'))];
  const good = await src.catalog().then(c => new Set(c.map(x => x.ref)), () => null);
  const latin = good ? books.filter(b => b.type === 'audio' && b.url && !good.has(decodeURIComponent(b.url.split('/').pop()))) : [];
  const warn = latin.length > 0 && h('div.callout', null, h('p', null, `${latin.length === 1 ? 'Hay 1 audiolibro' : `Hay ${latin.length} audiolibros`} sin acento de España confirmado: ${latin.map(b => b.title).join(', ')}.`), h('button.main', { onclick: async () => { for (const b of latin) await removeBook(b.id); route(); } }, latin.length === 1 ? 'Quitarlo' : 'Quitarlos'));
  return [head('Biblioteca', h('a.round', { href: '#anadir', 'aria-label': 'Añadir un libro' }, '+')), warn, h('div.shelf', null, books.map(b => {
    const p = progress(b, st[b.id]);
    return h('div.book', null, h('a', { href: '#libro-' + b.id, 'aria-label': `${b.title}, ${b.author || 'autor sin indicar'}` }, cover(b)),
      h('div.under', null, p === 1 ? h('span.sub', null, 'Terminado') : p ? h('span.sub', null, `${Math.max(1, Math.round(p * 100))} %`) : h('span.badge', null, 'Nuevo'),
        h('button.ic', { 'aria-label': `Quitar ${b.title}`, onclick: async () => { if (await ask(`¿Quitar «${b.title}»?`, 'Se borran también tu avance, los marcadores y las descargas.', 'Quitar')) { await removeBook(b.id); route(); } } }, icon('dots'))));
  })), h('p.sub.total', null, `${books.length} ${books.length === 1 ? 'libro' : 'libros'}`)];
}

/* ---------- Buscar ---------- */
let lastQ = '', typeT;
async function vSearch() {
  const all = await src.catalog(), out = h('div');
  const i = h('input', { id: 'q', type: 'search', value: lastQ, placeholder: 'Títulos y autores', 'aria-label': 'Buscar títulos y autores', autocomplete: 'off', enterKeyHint: 'search', oninput: () => { lastQ = i.value.trim(); draw(); } });
  const discover = [...pickText(all).slice(0, 6), ...spread(all.filter(b => b.kind === 'audio').sort(byPop)).slice(0, 14)].sort((a, b) => a.title.localeCompare(b.title, 'es'));
  const mist = all.filter(b => b.kind === 'audio' && b.tags.includes('misterio')).sort(byPop);
  const draw = () => {
    clearTimeout(typeT);
    const q = lastQ;
    if (!q) {
      out.replaceChildren(h('div.promo', null, h('a', { href: '#lista-misterio' }, h('h2', null, TAGS.misterio), h('p.sub', null, 'Relatos para escuchar con la luz apagada.')), h('div.trio', null, mist.slice(0, 3).map(tile))),
        more('Descubrir', null, '#secciones'), pages(discover));
      return;
    }
    const found = src.find(all, q), none = h('div'), box = h('div.results', null, h('p.sub', null, 'Buscando…'));
    out.replaceChildren(h('p.sub', { role: 'status' }, `${found.length} ${found.length === 1 ? 'resultado' : 'resultados'}`), none, found.length ? pages(found) : '', more('Más textos en Wikisource'), box);
    const callout = () => none.replaceChildren(h('div.callout', null, h('h2', null, 'No está entre los libros libres'),
      h('p', null, 'Los libros con derechos vigentes, como casi todas las novelas actuales, no se pueden ofrecer gratis. Si tienes tu ejemplar, abre el archivo o fotografía las páginas y te lo leo.'),
      h('a.btn.main', { href: '#anadir', onclick: () => { draftTitle = q; } }, 'Usar mi ejemplar')));
    if (!found.length) callout();
    typeT = setTimeout(() => src.searchWiki(q).then(l => {
      if (q !== lastQ) return;
      if (l.length) none.replaceChildren();
      box.replaceChildren(...(l.length ? l.map(result) : [h('p.sub', null, 'Sin resultados en Wikisource.')]));
    }, () => { if (q === lastQ) box.replaceChildren(h('p', null, 'Wikisource no responde ahora mismo.'), h('div.row', null, h('button', { onclick: draw }, 'Reintentar'), h('a.btn', { href: 'https://es.wikisource.org/w/index.php?search=' + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer' }, 'Buscar en su web'))); }), 700);
  };
  draw();
  return [head('Buscar'), h('form.search', { role: 'search', onsubmit: e => { e.preventDefault(); i.blur(); } }, h('span', { 'aria-hidden': 'true' }, icon('find', 22)), i), out];
}
const result = r => h('article.result', null, h('button.hit', { onclick: () => sheet(r) }, cover(r, 'small'), h('span', null, h('b', null, r.title), r.author && h('span', null, r.author), h('span.sub', null, [r.kind === 'audio' ? 'Audiolibro' : 'Lo lee tu dispositivo', r.dur && human(r.dur)].filter(Boolean).join(' · ')))), h('button.pill', { 'aria-label': 'Añadir ' + r.title, onclick: () => sheet(r) }, 'Añadir'));
async function addFree(r, step) {
  const id = bookId(r);
  if (!await db.get('books', id)) {
    const base = { id, title: r.title, author: r.author, cover: r.cover, url: r.url, added: Date.now(), marks: [], lang: 'es' };
    if (r.kind === 'audio') Object.assign(base, { type: 'audio', source: 'LibriVox', chapters: await src.loadAudio(r) });
    else if (r.kind === 'texto') Object.assign(base, { type: 'text', source: 'Project Gutenberg', chapters: await src.loadText(r) });
    else {
      const w = await src.loadWiki(r, step);
      Object.assign(base, { type: 'text', source: 'Wikisource', chapters: w.chapters });
      if (w.failed) toast(`Faltan ${w.failed} secciones que Wikisource no devolvió. Puedes quitar el libro y añadirlo de nuevo.`);
    }
    await db.put('books', id, base);
    navigator.storage?.persist?.();
  }
  location.hash = 'libro-' + id;
}

/* ---------- Añadir libro propio ---------- */
let draftTitle = '', draft = null, reading = false;
const saveDraft = () => db.put('state', 'draft', { ...draft, id: 'draft', at: 0 }).catch(() => toast('No queda espacio para guardar el borrador.'));
async function vAdd() {
  draft ||= await db.get('state', 'draft') || { title: '', author: '', lang: 'spa', pages: [] };
  if (draftTitle) { if (!draft.pages.length) draft.title = draftTitle; draftTitle = ''; }
  const target = draft.bookId && await db.get('books', draft.bookId);
  if (draft.bookId && !target) delete draft.bookId;
  const field = (id, label, key) => h('label.field', null, label, h('input', { id, value: draft[key], maxLength: 200, oninput: e => { draft[key] = e.target.value; saveDraft(); } }));
  const status = h('p.status', { role: 'status' });
  const list = h('div.pages');
  const saveBtn = h('button.main', { onclick: saveBook }, target ? 'Añadir estas páginas' : 'Guardar y escuchar');
  const count = h('h2');
  const draw = () => {
    count.textContent = draft.pages.length ? `${draft.pages.length} ${draft.pages.length === 1 ? 'página leída' : 'páginas leídas'}` : '';
    saveBtn.disabled = reading || !draft.pages.some(p => p.text.trim());
    actions.hidden = !draft.pages.length;
    list.replaceChildren(...draft.pages.map((p, i) => h('details.page', { open: p.conf < 70 },
      h('summary', null, `Página ${i + 1}`, h('span.sub', null, p.err || (p.conf < 70 ? 'Lectura dudosa: revisa el texto o repite la foto' : p.text.slice(0, 60) + '…'))),
      h('textarea', { id: 'pag-' + i, rows: 9, value: p.text, 'aria-label': `Texto de la página ${i + 1}`, oninput: e => { p.text = e.target.value; saveDraft(); saveBtn.disabled = reading; } }),
      h('div.row', null,
        h('button', { disabled: !i || reading, onclick: () => { draft.pages.splice(i - 1, 0, draft.pages.splice(i, 1)[0]); saveDraft(); draw(); } }, 'Subir'),
        h('button', { disabled: i === draft.pages.length - 1 || reading, onclick: () => { draft.pages.splice(i + 1, 0, draft.pages.splice(i, 1)[0]); saveDraft(); draw(); } }, 'Bajar'),
        h('button', { disabled: reading, onclick: () => { draft.pages.splice(i, 1); saveDraft(); draw(); } }, 'Quitar')))));
  };
  async function shots(files) {
    if (!files.length || reading) return;
    reading = true; draw();
    const { photo, ocr } = await import('./importers.js');
    files = [...files].sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
    let bad = 0;
    for (let i = 0; i < files.length; i++) {
      const say = p => { status.textContent = `Leyendo foto ${i + 1} de ${files.length}${p ? ` · ${Math.round(p * 100)} %` : ''}`; };
      say(0);
      try {
        const r = await ocr(await photo(files[i]), 'spa', say);
        if (r.text) draft.pages.push({ text: r.text, conf: r.confidence }); else bad++;
      } catch (e) { bad++; toast(e.message || 'No se pudo leer una foto'); }
      await saveDraft(); draw();
    }
    reading = false; draw();
    status.textContent = bad ? `${bad} ${bad === 1 ? 'foto no tenía' : 'fotos no tenían'} texto legible. Repítelas con más luz y la página plana.` : 'Listo. Revisa el texto o sigue añadiendo páginas.';
  }
  async function saveBook() {
    const text = joinPages(draft.pages.map(p => p.text));
    const pages = draft.pages.map(p => p.text);
    let b = target;
    if (b) { b.pages = [...(b.pages || []), ...pages]; b.chapters = toChapters(joinPages(b.pages)); }
    else b = own({ title: draft.title.trim() || 'Libro sin título', author: draft.author.trim(), pages, chapters: toChapters(text), source: 'Tu ejemplar en papel', lang: 'es' });
    if (P.book?.id === b.id) pl.unload();
    try { await db.put('books', b.id, b); } catch { return toast('No se pudo guardar: falta espacio en el dispositivo.'); }
    draft = null; await db.del('state', 'draft');
    location.hash = 'libro-' + b.id;
  }
  async function file(f) {
    if (!f || reading) return;
    reading = true; draw(); status.textContent = 'Abriendo ' + f.name;
    try {
      const { readFile } = await import('./importers.js');
      const r = await readFile(f, 'spa', (i, n) => { status.textContent = `Leyendo página ${i} de ${n}`; });
      if (!r.chapters.length) throw new Error('El archivo no contiene texto.');
      const b = own({ ...r, source: 'Tu archivo', lang: 'es' });
      await db.put('books', b.id, b);
      location.hash = 'libro-' + b.id;
    } catch (e) { status.textContent = e.message; }
    finally { reading = false; draw(); }
  }
  const pick = (id, label, cls, props, fn) => h('label.btn' + cls, { htmlFor: id }, label, h('input', { id, type: 'file', ...props, onchange: e => { const f = [...e.target.files]; e.target.value = ''; fn(f); } }));
  const actions = h('div.row', null, saveBtn, h('button', { onclick: async () => { if (await ask('¿Descartar las páginas?', 'Se borrará el texto leído de estas fotos.', 'Descartar')) { draft = null; await db.del('state', 'draft'); route(); } } }, 'Descartar'));
  const paste = h('textarea', { id: 'pegar', rows: 5, placeholder: 'Pega aquí el texto' });
  draw();
  return [h('section', null, h('div', null, head(target ? `Más páginas de «${target.title}»` : 'Añadir'),
    h('p.sub', null, 'Tus fotos y archivos se procesan en este dispositivo y no se suben a ninguna parte. Úsalo con libros que tengas, para escucharlos tú.'))),
  h('section.wrap.add', null,
    h('div', null,
      h('h2', null, 'Fotografiar páginas'),
      !target && h('div.fields', null, field('titulo', 'Título', 'title'), field('autor', 'Autor', 'author')),
      h('div.row', null, pick('camara', 'Abrir la cámara', '.main', { accept: 'image/*', capture: 'environment' }, shots), pick('fotos', 'Elegir fotos', '', { accept: 'image/*', multiple: true }, shots)),
      h('p.sub', null, 'Una página por foto, plana, recta y con buena luz. Puedes hacer un capítulo hoy y seguir otro día.'),
      status, count, list, actions),
    !target && h('aside', null,
      h('h2', null, 'Abrir un archivo'), h('p', null, 'EPUB, PDF o TXT. También sirve un PDF escaneado, aunque tarda más.'),
      h('div.row', null, pick('archivo', 'Elegir archivo', '', { accept: '.epub,.pdf,.txt' }, f => file(f[0]))),
      h('h2', null, 'Pegar texto'), paste,
      h('div.row', null, h('button', {
        onclick: async () => {
          const chapters = toChapters(paste.value);
          if (!chapters.length) return toast('Pega primero algún texto.');
          const b = own({ title: draft.title.trim() || paste.value.trim().slice(0, 40), author: draft.author.trim(), chapters, source: 'Texto pegado', lang: 'es' });
          await db.put('books', b.id, b); location.hash = 'libro-' + b.id;
        },
      }, 'Guardar texto'))))];
}
const own = o => ({ id: 'mio_' + Date.now().toString(36), type: 'text', added: Date.now(), marks: [], ...o });

/* ---------- Libro y reproductor ---------- */
let offView, downloading = new Set();
async function removeBook(id) {
  downloading.delete(id); if (P.book?.id === id) pl.unload();
  if ((localStorage.getItem('last') || '').includes(`"${id}"`)) localStorage.removeItem('last');
  await Promise.all([db.del('books', id), db.del('state', id), db.delPrefix('blobs', id + '/')]);
}
async function vBook(id) {
  const b = await db.get('books', id);
  if (!b) return [h('section.wrap', null, h('h1', null, 'Este libro ya no está en tu biblioteca'), h('a.btn', { href: '#biblioteca' }, 'Volver'))];
  b.marks ||= [];
  await pl.load(b);
  const txt = b.type === 'text', isMine = () => P.book?.id === b.id;
  const ch = h('p.now'), t1 = h('span'), t2 = h('span'), err = h('p.err', { role: 'alert' });
  let drag = false;
  const range = h('input', { id: 'avance', type: 'range', min: 0, step: 1, 'aria-label': 'Posición en el capítulo', oninput: () => { drag = true; times(+range.value); }, onchange: () => { drag = false; pl.seek(+range.value); } });
  const playB = h('button.play', { onclick: pl.toggle });
  const rate = h('select', { id: 'velocidad', onchange: e => pl.setRate(+e.target.value) }, [.5, .75, .9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3].map(r => h('option', { value: r }, `${String(r).replace('.', ',')}×`)));
  const sleep = h('select', { id: 'apagado', onchange: e => pl.setSleep(e.target.value === 'chapter' ? 'chapter' : +e.target.value) }, [['0', 'No'], ['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['45', '45 min'], ['60', '1 hora'], ['chapter', 'Fin del capítulo']].map(([v, t]) => h('option', { value: v }, t)));
  const voiceSel = txt && h('select', { id: 'voz', onchange: e => pl.setVoice(e.target.value) });
  const noVoice = h('p.sub.warn', { hidden: true }, 'Tu dispositivo no tiene ninguna voz en español de España. Instálala y vuelve a abrir la app. iPhone: Ajustes → Accesibilidad → Leer y decir (o Contenido leído) → Voces → Español (España). Android: ajustes de Síntesis de voz → Instalar datos de voz → Español (España).');
  const fillVoices = () => {
    if (!txt) return;
    const vs = pl.voices();
    voiceSel.replaceChildren(...(vs.length ? vs.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === pl.pref('voice') }, `${v.name} (${v.lang})`)) : [h('option', null, 'Sin voz de España')]));
    noVoice.hidden = !!vs.length;
  };
  const chList = h('ol.chapters'), marks = h('ul.marks'), reader = txt && h('div.reader', { lang: b.lang || 'es' });
  let spans = [], lit;
  const times = p => {
    const d = pl.duration();
    t1.textContent = txt ? `Frase ${Math.min(p + 1, d)} de ${d}` : fmt(p);
    t2.textContent = txt ? '' : '-' + fmt((d - p) / P.rate);
  };
  const onTime = () => {
    if (!isMine()) return;
    if (!drag) { range.max = txt ? Math.max(0, pl.duration() - 1) : Math.floor(pl.duration()); range.value = P.pos; times(P.pos); }
    if (txt) {
      lit?.classList.remove('lit');
      lit = spans[P.pos];
      if (lit) {
        lit.classList.add('lit');
        if (P.playing) { const r = lit.getBoundingClientRect(), q = reader.getBoundingClientRect(); if (r.top < q.top + 30 || r.bottom > q.bottom - 60) reader.scrollTo({ top: reader.scrollTop + r.top - q.top - q.height / 3, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); }
      }
    }
  };
  const onState = () => {
    if (!isMine()) return;
    playB.replaceChildren(icon(P.playing ? 'pause' : 'play', 34)); playB.setAttribute('aria-label', P.playing ? 'Pausar' : 'Reproducir');
    if (![...rate.options].some(o => +o.value === P.rate)) rate.append(h('option', { value: P.rate }, P.rate + '×'));
    rate.value = P.rate; err.textContent = P.error;
    if (!P.sleep) sleep.value = '0'; else if (P.sleep.mode === 'chapter') sleep.value = 'chapter';
    onTime();
  };
  const onChapter = () => {
    if (!isMine()) return;
    ch.textContent = b.chapters[P.ch].title;
    [...chList.children].forEach((li, i) => { const x = li.firstChild; if (i === P.ch) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); });
    if (txt) {
      spans = []; lit = null; let last = -1, par;
      const frag = document.createDocumentFragment();
      P.chunks.forEach((c, i) => {
        if (c.p !== last) { par = h('p'); frag.append(par); last = c.p; }
        const s = h('span', null, c.t); s.dataset.i = i; spans.push(s); par.append(s);
      });
      reader.replaceChildren(frag); reader.scrollTop = 0;
      if (P.pos) requestAnimationFrame(() => { const s = spans[P.pos]; if (s) reader.scrollTop = s.offsetTop - reader.clientHeight / 3; });
    }
    onState();
  };
  if (txt) reader.addEventListener('click', e => { const i = e.target.dataset?.i; if (i !== undefined && !String(getSelection())) { pl.seek(+i); if (!P.playing) pl.start(); } });
  chList.append(...b.chapters.map((c, i) => h('li', null, h('button', { onclick: () => pl.goto(i, 0, true) }, h('span', null, c.title), h('small', null, txt ? human(c.text.length / 15) : c.dur ? fmt(c.dur) : '')))));
  const drawMarks = () => marks.replaceChildren(...(b.marks.length ? b.marks.map((m, i) => h('li', null,
    h('button', { onclick: () => pl.goto(m.ch, m.pos, true) }, h('span', null, m.label), h('small', null, b.chapters[m.ch]?.title || '')),
    h('button.ic', { 'aria-label': 'Borrar marcador', onclick: async () => { b.marks.splice(i, 1); await db.put('books', b.id, b); drawMarks(); } }, icon('close', 18)))) : [h('li.sub', null, 'Pulsa el marcador del reproductor para guardar un punto.')]));
  const addMark = async () => {
    b.marks.push({ ch: P.ch, pos: P.pos, label: txt ? (P.chunks[P.pos]?.t.trim().slice(0, 70) || 'Final') : fmt(P.pos) });
    await db.put('books', b.id, b); drawMarks(); toast('Marcador guardado');
  };
  const ic = (n, label, fn, s) => h('button.ic', { 'aria-label': label, title: label, onclick: fn }, icon(n, s));

  // Descarga para escuchar sin conexión
  const dl = h('button');
  const have = async () => (await db.keys('blobs')).filter(k => k.startsWith(b.id + '/')).length;
  const drawDl = async () => {
    if (txt || downloading.has(b.id)) return;
    const n = await have(), size = b.chapters.reduce((a, c) => a + c.size, 0);
    dl.textContent = n >= b.chapters.length ? 'Borrar la descarga' : n ? `Seguir la descarga (${n} de ${b.chapters.length})` : `Descargar para escuchar sin conexión${size ? ` (${Math.round(size / 1e6)} MB)` : ''}`;
  };
  dl.onclick = async () => {
    if (downloading.has(b.id)) { downloading.delete(b.id); return; }
    if (await have() >= b.chapters.length) { await db.delPrefix('blobs', b.id + '/'); return drawDl(); }
    downloading.add(b.id);
    try {
      for (let i = 0; i < b.chapters.length && downloading.has(b.id); i++) {
        dl.textContent = `Descargando ${i + 1} de ${b.chapters.length}. Pulsa para parar`;
        if (await db.get('blobs', `${b.id}/${i}`)) continue;
        const r = await fetch(b.chapters[i].url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const blob = await r.blob();
        if (downloading.has(b.id)) await db.put('blobs', `${b.id}/${i}`, blob);
      }
    } catch (e) { toast(e.name === 'QuotaExceededError' ? 'No queda espacio en el dispositivo.' : 'La descarga se ha interrumpido. Puedes seguirla cuando quieras.'); }
    downloading.delete(b.id); drawDl();
  };
  if (downloading.has(b.id)) dl.textContent = 'Descargando. Pulsa para parar';
  drawDl(); drawMarks(); fillVoices();
  offView = pl.on(t => ({ time: onTime, state: onState, chapter: onChapter, voices: fillVoices })[t]?.());
  onChapter();
  const opt = (label, el) => h('label.opt', null, label, el);
  return [h('section.player', null, h('div.wrap', null, b.cover ? h('img.glow', { src: b.cover, alt: '' }) : h('span.glow'), cover(b, 'big'), h('div.deck', null,
    h('h1', null, b.title), b.author && h('p', null, b.author), ch, range, h('div.times', null, t1, t2),
    h('div.ctl', null, ic('prev', 'Capítulo anterior', pl.prev), ic('back', txt ? 'Frase anterior' : 'Retroceder 15 segundos', pl.back, 30), playB, ic('fwd', txt ? 'Frase siguiente' : 'Avanzar 30 segundos', pl.fwd, 30), ic('next', 'Capítulo siguiente', pl.next), ic('mark', 'Guardar marcador', addMark)),
    err, h('div.opts', null, opt('Velocidad', rate), opt('Apagado', sleep), txt && opt('Voz', voiceSel))))),
  h('section.wrap.cols' + (txt ? '' : '.audio'), null,
    txt && h('div', null, h('h2', null, 'Sigue la lectura'), noVoice, reader, h('p.sub', null, 'Toca una frase para leer desde ahí. En el móvil, deja la pantalla encendida: la voz se detiene al bloquearla.')),
    h('div', null, h('h2', null, 'Capítulos'), chList),
    h('div', null, h('h2', null, 'Marcadores'), marks, h('h2', null, 'Este libro'),
      h('p.sub', null, 'Fuente: ', b.url ? h('a', { href: b.url, target: '_blank', rel: 'noopener noreferrer' }, b.source) : b.source),
      h('div.stack', null, !txt && dl,
        b.pages && h('button', {
          onclick: async () => {
            draft ||= await db.get('state', 'draft') || null;
            if (draft?.pages.length && draft.bookId !== b.id && !await ask('Tienes otras páginas a medias', 'Si sigues, se descartan las fotos leídas que aún no has guardado.', 'Descartarlas')) return;
            if (draft?.bookId !== b.id) draft = { title: b.title, author: b.author, lang: 'spa', pages: [], bookId: b.id };
            saveDraft(); location.hash = 'anadir';
          },
        }, 'Añadir más páginas'),
        h('button', {
          onclick: async () => {
            if (!await ask('¿Quitar este libro?', 'Se borran también tu avance, los marcadores y las descargas.', 'Quitar')) return;
            await removeBook(b.id);
            location.hash = 'biblioteca';
          },
        }, 'Quitar de la biblioteca'))))];
}

/* ---------- Minirreproductor, rutas y teclado ---------- */
function drawMini() {
  const here = location.hash === '#libro-' + P.book?.id;
  mini.hidden = !P.book || here || !P.playing && !mini.childElementCount && !P.pos;
  document.body.classList.toggle('has-mini', !mini.hidden);
  if (mini.hidden) return;
  mini.replaceChildren(h('a', { href: '#libro-' + P.book.id }, cover(P.book, 'tiny'), h('span', null, h('b', null, P.book.title), h('span.sub', null, P.book.chapters[P.ch].title))),
    h('button.ic', { 'aria-label': P.playing ? 'Pausar' : 'Reproducir', onclick: pl.toggle }, icon(P.playing ? 'pause' : 'play', 28)));
}
pl.on(t => (t === 'state' || t === 'chapter') && drawMini());

let nav = 0;
async function route() {
  const my = ++nav, name = location.hash.slice(1) || 'inicio';
  offView?.(); offView = null;
  let view;
  try { view = await (name.startsWith('libro-') ? vBook(name.slice(6)) : /^(lista|autor)-/.test(name) ? vList(name) : ({ buscar: vSearch, anadir: vAdd, biblioteca: vLibrary, audiolibros: vAudio, secciones: vSections }[name] || vHome)()); }
  catch (e) { console.error(e); view = [h('section.wrap', null, h('h1', null, 'Algo ha fallado'), h('p', null, 'Comprueba la conexión y vuelve a intentarlo. Si usas una ventana privada, ábrela en una normal: la app necesita guardar tus libros.'), h('button.main', { onclick: route }, 'Reintentar'))]; }
  if (my !== nav) return;
  main.replaceChildren(...view.flat(3).filter(Boolean));
  document.querySelectorAll('dialog').forEach(d => d.close());
  document.querySelectorAll('nav a').forEach(a => { if (a.hash === '#' + (name.startsWith('libro-') ? 'biblioteca' : /^(lista|autor|secciones)/.test(name) ? 'audiolibros' : name)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  scrollTo(0, 0); drawMini();
}
addEventListener('hashchange', route);
addEventListener('keydown', e => {
  if (!P.book || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,textarea,select,button,a,dialog,summary')) return;
  const f = { ' ': pl.toggle, ArrowLeft: pl.back, ArrowRight: pl.fwd }[e.key];
  if (f) { e.preventDefault(); f(); }
});
route();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
