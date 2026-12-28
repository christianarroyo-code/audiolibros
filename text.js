// Funciones puras de texto: limpieza de OCR, capítulos y frases.

// Texto de una página fotografiada -> párrafos limpios.
export function cleanPage(raw) {
  return raw
    .replace(/\r/g, '')
    .split('\n')
    .map(l => l.trim())
    .filter(l => !/^[\W_]*\d{1,4}[\W_]*$/.test(l) || l === '') // números de página
    .join('\n')
    .replace(/(\p{L})[-¬]\n+(\p{Ll})/gu, '$1$2')              // palabras cor-\ntadas
    .replace(/([^\n])\n(?!\n)(?=[^\n])/g, '$1 ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n\n')
    .replace(/([\p{L}\d,;])\n\n(?=\p{Ll})/gu, '$1 ')          // líneas muy espaciadas del mismo párrafo
    .trim();
}

// Une páginas: si una acaba a mitad de frase, continúa en la siguiente.
export function joinPages(pages) {
  let out = '';
  for (const p of pages.map(s => s.trim()).filter(Boolean)) {
    if (!out) out = p;
    else if (/\p{L}-$/u.test(out) && /^\p{Ll}/u.test(p)) out = out.slice(0, -1) + p;
    else if (/[.!?…:»”")\]]$/.test(out) || HEAD.test(p.split('\n')[0])) out += '\n\n' + p;
    else out += ' ' + p;
  }
  return out;
}

const HEAD = /^(cap[ií]tulo|chapter|parte|libro|acto|pr[oó]logo|ep[ií]logo|introducci[oó]n)(\s+[\p{L}\d]+)?([.:\s—-].{0,80})?$|^[IVXLC]{1,7}\.?$/iu;
const isHead = l => l.length < 100 && HEAD.test(l) && !/[,;]$/.test(l);

// Texto completo -> capítulos. Sin títulos reconocibles, partes de tamaño cómodo.
export function toChapters(text, max = 24000) {
  const paras = text.replace(/\r/g, '').split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const chs = [];
  let cur = { title: '', paras: [] };
  for (const p of paras) {
    if (isHead(p)) {
      if (cur.paras.length) chs.push(cur);
      cur = { title: cur.paras.length || !cur.title ? p : cur.title + '. ' + p, paras: [] };
    } else cur.paras.push(p);
  }
  if (cur.paras.length || cur.title) chs.push(cur);
  const out = [];
  for (const c of chs) {
    let part = [], size = 0, n = 1;
    const base = c.title;
    const flush = last => {
      if (!part.length && !(last && base && n === 1)) return;
      const title = base ? (n > 1 ? `${base} (${n})` : base) : '';
      out.push({ title, text: part.join('\n\n') || base });
      part = []; size = 0; n++;
    };
    for (const p of c.paras) {
      if (size && size + p.length > max) flush(false);
      part.push(p); size += p.length;
    }
    flush(true);
  }
  out.forEach((c, i) => { c.title ||= out.length === 1 ? 'Texto completo' : `Parte ${i + 1}`; });
  return out;
}

// Párrafo -> fragmentos cortos: las voces del navegador se cortan con frases largas.
export function toChunks(par, max = 220) {
  const sents = par.match(/[^.!?…]+(?:[.!?…]+[»”"')\]]*|$)\s*/g) || [par];
  const merged = [];
  for (const s of sents) { // no partir tras "Sr." o iniciales
    const last = merged[merged.length - 1];
    if (last && /(?:^|\s)(?:Sra?|Dra?|D|Dña|Ud|Uds|Vd|Mr|Mrs|St|pág|etc|\p{Lu})\.\s*$/u.test(last)) merged[merged.length - 1] += s;
    else merged.push(s);
  }
  const out = [];
  for (let s of merged) {
    while (s.length > max) {
      const w = s.slice(0, max);
      let cut = Math.max(w.lastIndexOf(', '), w.lastIndexOf('; '), w.lastIndexOf(': '));
      if (cut < max / 3) cut = w.lastIndexOf(' ');
      if (cut < 1) cut = max - 1;
      out.push(s.slice(0, cut + 1));
      s = s.slice(cut + 1);
    }
    if (s.trim()) out.push(s);
  }
  return out;
}

export const fmt = s => {
  if (!isFinite(s) || s < 0) s = 0;
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
export const human = s => {
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
// "1:02:03", "62:03" o "3723.4" -> segundos
export const secs = v => String(v || 0).split(':').reduce((a, x) => a * 60 + (parseFloat(x) || 0), 0);
