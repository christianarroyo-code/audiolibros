// Convierte lo que aporta la persona (fotos, PDF, EPUB, TXT) en texto. Todo ocurre en el dispositivo.
import { cleanPage, joinPages, toChapters } from './text.js';

const here = p => new URL(p, import.meta.url).href;
const script = src => new Promise((ok, no) => {
  if (document.querySelector(`script[src="${src}"]`)) return ok();
  const s = Object.assign(document.createElement('script'), { src, onload: ok, onerror: () => { s.remove(); no(new Error('No se pudo cargar ' + src)); } });
  document.head.append(s);
});

let worker, workerLang, onProg;
export async function ocr(source, lang, progress) {
  await script(here('vendor/ocr/tesseract.min.js'));
  if (!worker || workerLang !== lang) {
    await worker?.terminate();
    worker = null;
    worker = await Tesseract.createWorker(lang, 1, {
      workerPath: here('vendor/ocr/worker.min.js'), corePath: here('vendor/ocr'), langPath: here('vendor/ocr'),
      workerBlobURL: false, logger: m => m.status === 'recognizing text' && onProg?.(m.progress),
    });
    workerLang = lang;
  }
  onProg = progress;
  const { data } = await worker.recognize(source, { rotateAuto: true });
  return { text: cleanPage(data.text), confidence: data.confidence };
}

// Foto -> lienzo en gris de tamaño razonable (la orientación EXIF la aplica el navegador).
export async function photo(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Formato de imagen no compatible. Usa JPG o PNG.'); }
  const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d');
  g.filter = 'grayscale(1) contrast(1.15)';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

export async function readFile(file, lang, step) {
  const n = file.name.toLowerCase(), base = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
  if (n.endsWith('.epub')) return epub(file, base);
  if (n.endsWith('.pdf')) return pdf(file, base, lang, step);
  if (n.endsWith('.txt')) {
    const buf = await file.arrayBuffer();
    let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }
    return { title: base, author: '', chapters: toChapters(t) };
  }
  throw new Error('Formato no compatible. Usa EPUB, PDF o TXT.');
}

async function pdf(file, base, lang, step) {
  const lib = await import('./vendor/pdf/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = here('vendor/pdf/pdf.worker.min.mjs');
  let doc;
  try { doc = await lib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise; }
  catch (e) { throw new Error(e.name === 'PasswordException' ? 'El PDF está protegido con contraseña.' : 'No se pudo abrir el PDF.'); }
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    step?.(i, doc.numPages);
    const page = await doc.getPage(i);
    let raw = '', y = null, h = 0;
    for (const it of (await page.getTextContent()).items) {
      const ny = it.transform[5];
      if (y !== null && Math.abs(ny - y) > 2 && !raw.endsWith('\n')) raw += '\n';
      if (y !== null && h && Math.abs(ny - y) > h * 1.9) raw += '\n';
      raw += it.str;
      if (it.hasEOL && !raw.endsWith('\n')) raw += '\n';
      if (it.str.trim()) { y = ny; h = it.height || h; }
    }
    let text = cleanPage(raw);
    if (text.length < 20) { // página escaneada: reconocer la imagen
      const vp = page.getViewport({ scale: 2 });
      const c = Object.assign(document.createElement('canvas'), { width: vp.width, height: vp.height });
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      text = (await ocr(c, lang)).text;
    }
    pages.push(text);
    page.cleanup();
  }
  const info = (await doc.getMetadata().catch(() => ({}))).info || {};
  return { title: info.Title?.trim() || base, author: info.Author?.trim() || '', chapters: toChapters(joinPages(pages)) };
}

async function epub(file, base) {
  await script(here('vendor/jszip.min.js'));
  const xml = (s, t = 'application/xml') => new DOMParser().parseFromString(s, t);
  let zip;
  try { zip = await JSZip.loadAsync(file); } catch { throw new Error('El EPUB está dañado.'); }
  const read = p => zip.file(p)?.async('string');
  const enc = await read('META-INF/encryption.xml');
  if (enc && /xmlenc#(aes|rsa|kw)/i.test(enc)) throw new Error('Este EPUB lleva protección anticopia (DRM) y la app no puede abrirlo.');
  const cont = await read('META-INF/container.xml');
  const opfPath = cont && xml(cont).querySelector('rootfile')?.getAttribute('full-path');
  const opfText = opfPath && await read(opfPath);
  if (!opfText) throw new Error('El EPUB no tiene un índice válido.');
  const opf = xml(opfText), dir = opfPath.includes('/') ? opfPath.replace(/[^/]+$/, '') : '';
  const tag = t => opf.getElementsByTagNameNS('*', t);
  const items = Object.fromEntries([...tag('item')].map(i => [i.getAttribute('id'), i]));
  const chapters = [];
  for (const ref of tag('itemref')) {
    const it = items[ref.getAttribute('idref')];
    if (!it || it.getAttribute('properties')?.includes('nav') || ref.getAttribute('linear') === 'no') continue;
    const path = decodeURIComponent(new URL(it.getAttribute('href'), 'http://x/' + dir).pathname.slice(1));
    const src = await read(path);
    if (!src) continue;
    const d = xml(src, 'text/html');
    d.querySelectorAll('script,style,nav,table,sup').forEach(e => e.remove());
    const sel = 'p,h1,h2,h3,h4,li,blockquote,pre';
    const els = [...d.body.querySelectorAll(sel)].filter(e => !e.querySelector(sel));
    const paras = (els.length ? els.map(e => e.textContent) : d.body.textContent.split(/\n\s*\n/)).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const text = paras.join('\n\n');
    if (text.length < 40) continue;
    const head = d.querySelector('h1,h2,h3')?.textContent.replace(/\s+/g, ' ').trim();
    chapters.push({ title: (head || `Sección ${chapters.length + 1}`).slice(0, 90), text });
  }
  if (!chapters.length) throw new Error('El EPUB no contiene texto legible.');
  return { title: tag('title')[0]?.textContent.trim() || base, author: [...tag('creator')].map(e => e.textContent.trim()).join(', '), chapters };
}
