# Mis audiolibros

App web instalable, sin servidor propio ni proceso de compilación. Son archivos estáticos: basta con publicarlos en cualquier alojamiento con HTTPS.

Probar en local:

    python3 -m http.server 8000

- `catalogo/index.json`: 246 audiolibros de LibriVox y 335 textos de Project Gutenberg
- `catalogo/textos/`: los textos, limpios y sin la licencia ni la marca de Project Gutenberg
- `sources.js`: catálogo, búsqueda y Wikisource
- `importers.js`: fotos (OCR), PDF, EPUB y TXT
- `player.js`: reproductor de audio y voz
- `db.js`: libros, avance y descargas, guardados en el dispositivo
- `vendor/`: tesseract.js 7.0.0, pdf.js 4.10.38, JSZip 3.10.1 y fuentes

No abre archivos con DRM.

## Criterios del catálogo

- Grabaciones: LibriVox no indica el acento. Se midió en muestras de cada lector si distingue la «z» de la «s»; solo entran obras leídas íntegramente por lectores que la distinguen. Quien sesea en España también queda fuera.
- Derechos: solo autores (y traductores con fecha conocida) fallecidos en 1945 o antes.
