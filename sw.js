// Mantém o sistema abrindo mesmo com a internet oscilando.
// Arquivos do próprio site: tenta a rede primeiro (para receber atualizações) e usa a cópia guardada se cair.
// Dados do banco (Supabase) NÃO passam por aqui.
const CACHE = 'culto-adm-v20';
const ARQUIVOS = ['./', 'index.html', 'css/app.css', 'css/print.css', 'js/app.js', 'js/calendario.js', 'js/logic.js', 'js/store.js',
  'js/print.js', 'js/nativo.js', 'js/backend-supabase.js', 'js/backend-demo.js', 'vendor/supabase.js', 'config.js', 'img/logo.png', 'img/icone-192.png', 'manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
