// Garde l'application sur le téléphone pour l'ouvrir sans Internet. La bibliothèque elle-même vient de Supabase.
const CACHE = 'library-bodard-dfdefd7a3d';
const FILES = [
  './app.css',
  './app.js',
  './fonts/cormorant-garamond-latin-500-italic.woff2',
  './fonts/cormorant-garamond-latin-500-normal.woff2',
  './fonts/cormorant-garamond-latin-600-italic.woff2',
  './fonts/cormorant-garamond-latin-600-normal.woff2',
  './fonts/cormorant-garamond-latin-700-normal.woff2',
  './fonts/inter-latin-400-normal.woff2',
  './fonts/inter-latin-500-normal.woff2',
  './fonts/inter-latin-600-normal.woff2',
  './img/au-nom-de-tous.jpg',
  './img/auteur.jpg',
  './img/autrui.jpg',
  './img/aveugle-par-les-emotions.jpg',
  './img/bal-masque.jpg',
  './img/cage-doree.jpg',
  './img/dans-le-flou.jpg',
  './img/et-si-dieu-n-existait-pas.jpg',
  './img/excuses.jpg',
  './img/exterioriser.jpg',
  './img/fears.jpg',
  './img/how-many-versions-of-you.jpg',
  './img/icone-180.png',
  './img/icone-192.png',
  './img/icone-512.png',
  './img/la-melancolie.jpg',
  './img/la-nouvelle-generation.jpg',
  './img/le-bonheur.jpg',
  './img/ouverture.jpg',
  './',
  './lib/pdf.min.js',
  './lib/pdf.worker.min.js',
  './lib/standard_fonts/FoxitDingbats.pfb',
  './lib/standard_fonts/FoxitFixed.pfb',
  './lib/standard_fonts/FoxitFixedBold.pfb',
  './lib/standard_fonts/FoxitFixedBoldItalic.pfb',
  './lib/standard_fonts/FoxitFixedItalic.pfb',
  './lib/standard_fonts/FoxitSerif.pfb',
  './lib/standard_fonts/FoxitSerifBold.pfb',
  './lib/standard_fonts/FoxitSerifBoldItalic.pfb',
  './lib/standard_fonts/FoxitSerifItalic.pfb',
  './lib/standard_fonts/FoxitSymbol.pfb',
  './lib/standard_fonts/LiberationSans-Bold.ttf',
  './lib/standard_fonts/LiberationSans-BoldItalic.ttf',
  './lib/standard_fonts/LiberationSans-Italic.ttf',
  './lib/standard_fonts/LiberationSans-Regular.ttf',
  './manifest.webmanifest',
  './web.css',
  './web.js'
];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('library-bodard-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put('./', c)); return r; }).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request)));
});
