# Mis audiolibros

App web instalable, sin servidor propio ni proceso de compilación. Son archivos estáticos: basta con publicarlos en cualquier alojamiento con HTTPS.

Probar en local:

    python3 -m http.server 8000

- `sources.js`: catálogos libres (LibriVox, Wikisource, Project Gutenberg)
- `importers.js`: fotos (OCR), PDF, EPUB y TXT
- `player.js`: reproductor de audio y voz
- `db.js`: libros, avance y descargas, guardados en el dispositivo
- `vendor/`: tesseract.js 7.0.0, pdf.js 4.10.38, JSZip 3.10.1 y fuentes

No abre archivos con DRM.
