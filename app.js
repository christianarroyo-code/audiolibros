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
  mark: 'M6 3h12v18l-6-4.5L6 21z', close: 'M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19l5.6-5.6 5.6 5.6 1.4-1.4-5.6-5.6L19 6.4 17.6 5 12 10.6z',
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

const COLORS = [['#8f1d2c', '#ffd9c7'], ['#12474a', '#f6e27a'], ['#e0a526', '#3a1420'], ['#27375e', '#ffc9b8'], ['#d9573b', '#fff3e0'], ['#4a2338', '#f2b84b']];
function cover(b, cls = '') {
  const n = [...(b.title || '')].reduce((a, c) => a * 31 + c.codePointAt(0) >>> 0, 7), [bg, ink] = COLORS[n % COLORS.length];
  const base = h('span.cover' + (cls && '.' + cls), { style: `--c:${bg};--i:${ink};--a:${n % 4 * 45}deg`, 'aria-hidden': 'true' }, h('span.ct', null, b.title), h('span.ca', null, b.author || ''));
  if (b.cover) base.append(h('img', { src: b.cover, alt: '', loading: 'lazy', onerror: e => e.target.remove() }));
  return base;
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

const SUGG = ['Don Quijote', 'Bécquer', 'Pérez Galdós', 'Edgar Allan Poe', 'Julio Verne', 'Emilia Pardo Bazán'];
async function vLibrary() {
  const [books, states] = await Promise.all([db.all('books'), db.all('state')]);
  const st = Object.fromEntries(states.map(s => [s.id, s]));
  books.sort((a, b) => (st[b.id]?.at || b.added) - (st[a.id]?.at || a.added));
  const hero = h('section.hero', null, h('div.wrap', null,
    h('h1', null, books.length ? 'Tu estantería' : '¿Qué libro quieres escuchar?'),
    !books.length && h('p', null, 'Busca una versión gratuita y legal. Si no la hay y tienes el libro, fotografía sus páginas y te lo leo en voz alta.'),
    searchForm(''),
    !books.length && h('div.chips', null, SUGG.map(s => h('a', { href: '#buscar', onclick: () => { lastQ = s; } }, s)))));
  if (!books.length) return [hero, h('section.wrap.ways', null,
    h('div', null, h('h2', null, 'Si es libre'), h('p', null, 'Audiolibros de LibriVox, grabados por voluntarios, y textos de Wikisource y Project Gutenberg. Los guardas y los escuchas cuando quieras.')),
    h('div', null, h('h2', null, 'Si lo tienes en papel'), h('p', null, 'Haz fotos de las páginas. La app reconoce el texto y lo lee con la voz de tu dispositivo. Las fotos no salen de él.'), h('a.btn', { href: '#anadir' }, 'Fotografiar un libro')),
    h('div', null, h('h2', null, 'Si lo tienes en archivo'), h('p', null, 'Abre un EPUB, PDF o TXT sin protección anticopia y escúchalo igual que los demás.'), h('a.btn', { href: '#anadir' }, 'Abrir un archivo')))];
  const q = h('input', { id: 'filtro', type: 'search', placeholder: 'Filtrar por título o autor', 'aria-label': 'Filtrar biblioteca', oninput: () => draw() });
  const grid = h('div.shelf');
  const draw = () => {
    const f = q.value.toLowerCase();
    grid.replaceChildren(...books.filter(b => (b.title + ' ' + b.author).toLowerCase().includes(f)).map(b => {
      const p = progress(b, st[b.id]);
      return h('a.book', { href: '#libro-' + b.id }, cover(b), h('b', null, b.title), h('span.sub', null, b.author || 'Autor sin indicar'),
        h('span.bar', { 'aria-hidden': 'true' }, h('i', { style: `width:${p * 100}%` })),
        h('span.sub', null, p === 1 ? 'Terminado' : p ? `${Math.max(1, Math.round(p * 100))} % · quedan ${human(length(b) * (1 - p))}` : human(length(b))));
    }));
    if (!grid.children.length) grid.append(h('p', null, 'Ningún libro coincide con el filtro.'));
  };
  draw();
  return [hero, h('section.wrap', null, books.length > 6 && q, grid)];
}

/* ---------- Buscar ---------- */
let lastQ = '', lastRes = null;
function searchForm(v) {
  const i = h('input', { id: 'q', type: 'search', value: v, placeholder: 'Título o autor', 'aria-label': 'Título o autor', required: true, autocomplete: 'off', enterKeyHint: 'search' });
  return h('form.search', { onsubmit: e => { e.preventDefault(); lastQ = i.value.trim(); lastRes = null; if (location.hash === '#buscar') route(); else location.hash = 'buscar'; } }, i, h('button.main', null, 'Buscar'));
}
async function vSearch() {
  const es = pl.pref('onlyEs') !== false;
  const chk = h('label.check', null, h('input', { id: 'solo-es', type: 'checkbox', checked: es, onchange: e => { pl.pref('onlyEs', e.target.checked); lastRes = null; route(); } }), 'Solo en español');
  const out = h('div.wrap');
  const view = [h('section.hero.slim', null, h('div.wrap', null, h('h1', null, 'Buscar libros libres'), searchForm(lastQ), chk)), out];
  if (!lastQ) { out.append(h('p', null, 'Escribe un título o un autor. Las obras con derechos vigentes no aparecerán aquí: para esas, usa «Añadir libro» con tu ejemplar.')); return view; }
  const k = lastQ + es, q = lastQ;
  if (lastRes?.k !== k) lastRes = { k, parts: [src.searchAudio(q, es), src.searchWiki(q), src.searchGutenberg(q, es)].map(p => p.then(ok => ({ ok }), err => ({ err }))) };
  const res = lastRes;
  const secs = [
    ['Audiolibros grabados', 'Voces humanas, de LibriVox', 'LibriVox', 'https://librivox.org/search?search_form=advanced&q='],
    ['Textos para leer en voz alta', 'De Wikisource, con la voz de tu dispositivo', 'Wikisource', 'https://es.wikisource.org/w/index.php?search='],
    ['Para descargar en EPUB', 'De Project Gutenberg. Descarga el archivo y ábrelo en «Añadir libro»', 'Project Gutenberg', 'https://www.gutenberg.org/ebooks/search/?query='],
  ].map(([t, d, name, site], i) => {
    const box = h('div.results', null, h('p.wait', null, 'Buscando…'));
    res.parts[i].then(r => {
      if (r.err) box.replaceChildren(h('p', null, `${name} no responde ahora mismo. `, h('button', { onclick: () => { lastRes = null; route(); } }, 'Reintentar'), ' ', h('a.btn', { href: site + encodeURIComponent(q), target: '_blank', rel: 'noopener noreferrer' }, 'Buscar en su web')));
      else if (r.ok.length) box.replaceChildren(...r.ok.map(result));
      else box.replaceChildren(h('p', null, `Sin resultados en ${name}.`));
    });
    return h('section', null, h('h2', null, t), h('p.sub', null, d), box);
  });
  const none = h('div');
  Promise.all(res.parts).then(rs => {
    if (rs.every(r => r.ok && !r.ok.length)) none.append(h('div.callout', null, h('h2', null, 'No hay versión libre de este libro'),
      h('p', null, 'Lo más probable es que siga con derechos de autor. Si tienes tu ejemplar, fotografía las páginas o abre tu archivo y te lo leo.'),
      h('a.btn.main', { href: '#anadir', onclick: () => { draftTitle = q; } }, 'Usar mi ejemplar')));
  });
  out.append(none, ...secs);
  return view;
}
function result(r) {
  const btn = h('button.main', {
    onclick: async () => {
      btn.disabled = true; btn.textContent = 'Añadiendo…';
      try { await addFree(r, (i, n) => { btn.textContent = `Capítulo ${i} de ${n}`; }); }
      catch (e) { toast('No se pudo añadir: ' + e.message); btn.disabled = false; btn.textContent = 'Añadir'; }
    },
  }, 'Añadir');
  return h('article.result', null, cover(r, 'small'), h('div', null, h('b', null, r.title), h('span.sub', null, [r.author, r.lang, r.dur && human(r.dur)].filter(Boolean).join(' · ')),
    h('a.sub', { href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Ver la fuente')),
    r.kind === 'gutenberg' ? h('a.btn', { href: r.epub, target: '_blank', rel: 'noopener noreferrer' }, 'Descargar EPUB') : btn);
}
async function addFree(r, step) {
  const id = r.kind + '_' + btoa(String.fromCharCode(...new TextEncoder().encode(r.ref))).replace(/\W/g, '').slice(0, 60);
  if (!await db.get('books', id)) {
    const base = { id, title: r.title, author: r.author, cover: r.cover, url: r.url, added: Date.now(), marks: [], lang: { español: 'es', inglés: 'en', francés: 'fr', alemán: 'de', italiano: 'it', portugués: 'pt' }[r.lang] || 'es' };
    if (r.kind === 'audio') Object.assign(base, { type: 'audio', source: 'LibriVox', chapters: await src.loadAudio(r) });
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
        const r = await ocr(await photo(files[i]), draft.lang, say);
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
    else b = own({ title: draft.title.trim() || 'Libro sin título', author: draft.author.trim(), pages, chapters: toChapters(text), source: 'Tu ejemplar en papel', lang: draft.lang === 'eng' ? 'en' : 'es' });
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
      const r = await readFile(f, draft.lang, (i, n) => { status.textContent = `Leyendo página ${i} de ${n}`; });
      if (!r.chapters.length) throw new Error('El archivo no contiene texto.');
      const b = own({ ...r, source: 'Tu archivo', lang: draft.lang === 'eng' ? 'en' : 'es' });
      await db.put('books', b.id, b);
      location.hash = 'libro-' + b.id;
    } catch (e) { status.textContent = e.message; }
    finally { reading = false; draw(); }
  }
  const pick = (id, label, cls, props, fn) => h('label.btn' + cls, { htmlFor: id }, label, h('input', { id, type: 'file', ...props, onchange: e => { const f = [...e.target.files]; e.target.value = ''; fn(f); } }));
  const actions = h('div.row', null, saveBtn, h('button', { onclick: async () => { if (await ask('¿Descartar las páginas?', 'Se borrará el texto leído de estas fotos.', 'Descartar')) { draft = null; await db.del('state', 'draft'); route(); } } }, 'Descartar'));
  const paste = h('textarea', { id: 'pegar', rows: 5, placeholder: 'Pega aquí el texto' });
  draw();
  return [h('section.hero.slim', null, h('div.wrap', null, h('h1', null, target ? `Más páginas de «${target.title}»` : 'Añade tu propio libro'),
    h('p', null, 'Tus fotos y archivos se procesan en este dispositivo y no se suben a ninguna parte. Úsalo con libros que tengas, para escucharlos tú.'))),
  h('section.wrap.add', null,
    h('div', null,
      h('h2', null, 'Fotografiar páginas'),
      !target && h('div.fields', null, field('titulo', 'Título', 'title'), field('autor', 'Autor', 'author')),
      h('label.field', null, 'Idioma del texto', h('select', { id: 'idioma', onchange: e => { draft.lang = e.target.value; saveDraft(); } }, [['spa', 'Español'], ['eng', 'Inglés']].map(([v, t]) => h('option', { value: v, selected: draft.lang === v }, t)))),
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
          const b = own({ title: draft.title.trim() || paste.value.trim().slice(0, 40), author: draft.author.trim(), chapters, source: 'Texto pegado', lang: draft.lang === 'eng' ? 'en' : 'es' });
          await db.put('books', b.id, b); location.hash = 'libro-' + b.id;
        },
      }, 'Guardar texto'))))];
}
const own = o => ({ id: 'mio_' + Date.now().toString(36), type: 'text', added: Date.now(), marks: [], ...o });

/* ---------- Libro y reproductor ---------- */
let offView, downloading = new Set();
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
  const fillVoices = () => {
    if (!txt) return;
    const vs = pl.voices().filter(v => v.lang.slice(0, 2) === (b.lang || 'es'));
    voiceSel.replaceChildren(...(vs.length ? vs.map(v => h('option', { value: v.voiceURI, selected: v.voiceURI === pl.pref('voice') }, `${v.name} (${v.lang})`)) : [h('option', null, 'Voz del sistema')]));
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
  return [h('section.player', null, h('div.wrap', null, cover(b, 'big'), h('div.deck', null,
    h('h1', null, b.title), b.author && h('p', null, b.author), ch, range, h('div.times', null, t1, t2),
    h('div.ctl', null, ic('prev', 'Capítulo anterior', pl.prev), ic('back', txt ? 'Frase anterior' : 'Retroceder 15 segundos', pl.back, 30), playB, ic('fwd', txt ? 'Frase siguiente' : 'Avanzar 30 segundos', pl.fwd, 30), ic('next', 'Capítulo siguiente', pl.next), ic('mark', 'Guardar marcador', addMark)),
    err, h('div.opts', null, opt('Velocidad', rate), opt('Apagado', sleep), txt && opt('Voz', voiceSel))))),
  h('section.wrap.cols' + (txt ? '' : '.audio'), null,
    txt && h('div', null, h('h2', null, 'Sigue la lectura'), reader, h('p.sub', null, 'Toca una frase para leer desde ahí. En el móvil, deja la pantalla encendida: la voz se detiene al bloquearla.')),
    h('div', null, h('h2', null, 'Capítulos'), chList),
    h('div', null, h('h2', null, 'Marcadores'), marks, h('h2', null, 'Este libro'),
      h('p.sub', null, 'Fuente: ', b.url ? h('a', { href: b.url, target: '_blank', rel: 'noopener noreferrer' }, b.source) : b.source),
      h('div.stack', null, !txt && dl,
        b.pages && h('button', {
          onclick: async () => {
            draft ||= await db.get('state', 'draft') || null;
            if (draft?.pages.length && draft.bookId !== b.id && !await ask('Tienes otras páginas a medias', 'Si sigues, se descartan las fotos leídas que aún no has guardado.', 'Descartarlas')) return;
            if (draft?.bookId !== b.id) draft = { title: b.title, author: b.author, lang: b.lang === 'en' ? 'eng' : 'spa', pages: [], bookId: b.id };
            saveDraft(); location.hash = 'anadir';
          },
        }, 'Añadir más páginas'),
        h('button', {
          onclick: async () => {
            if (!await ask('¿Quitar este libro?', 'Se borran también tu avance, los marcadores y las descargas.', 'Quitar')) return;
            downloading.delete(b.id); if (isMine()) pl.unload();
            await Promise.all([db.del('books', b.id), db.del('state', b.id), db.delPrefix('blobs', b.id + '/')]);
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
  const my = ++nav, name = location.hash.slice(1) || 'biblioteca';
  offView?.(); offView = null;
  let view;
  try { view = await (name.startsWith('libro-') ? vBook(name.slice(6)) : ({ buscar: vSearch, anadir: vAdd }[name] || vLibrary)()); }
  catch (e) { console.error(e); view = [h('section.wrap', null, h('h1', null, 'Algo ha fallado'), h('p', null, 'Si usas una ventana privada, ábrela en una normal: la app necesita guardar tus libros.'))]; }
  if (my !== nav) return;
  main.replaceChildren(...view);
  document.querySelectorAll('nav a').forEach(a => { if (a.hash === '#' + name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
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
