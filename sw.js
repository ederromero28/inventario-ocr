// Service worker: guarda la app y los archivos del OCR para que funcionen sin internet.
const CACHE = 'inventario-ocr-v16';
const SHELL = ['./', './index.html', './parser.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './version.json', './Plantilla_Inventario.xlsx'];
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const XLSX = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
const JSZIP = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
const PDFJS_WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(SHELL.map(u => c.add(u).catch(() => {})));
    try { await c.put(TESS, await fetch(new Request(TESS, { mode: 'no-cors' }))); } catch (_) {}
    try { await c.put(XLSX, await fetch(new Request(XLSX, { mode: 'no-cors' }))); } catch (_) {}
    try { await c.put(JSZIP, await fetch(new Request(JSZIP, { mode: 'no-cors' }))); } catch (_) {}
    try { await c.put(PDFJS, await fetch(new Request(PDFJS, { mode: 'no-cors' }))); } catch (_) {}
    try { await c.put(PDFJS_WORKER, await fetch(new Request(PDFJS_WORKER, { mode: 'no-cors' }))); } catch (_) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit && new URL(req.url).origin === self.location.origin) {
      // archivos de esta página: con internet se usa la versión más nueva; sin internet (o muy lento) la guardada
      try {
        const res = await Promise.race([
          fetch(req, { cache: 'no-cache' }),
          new Promise((_, no) => setTimeout(() => no(new Error('lento')), 4000))
        ]);
        if (res && res.ok) { c.put(req, res.clone()).catch(() => {}); return res; }
      } catch (_) {}
      return hit;
    }
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const shell = await c.match('./index.html');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
