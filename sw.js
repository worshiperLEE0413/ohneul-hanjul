// 한 줄 큐티 오프라인 저장 파일: 한 번 열어 두면 인터넷 없이도 열려요.
// 앱을 업데이트할 때는 아래 VERSION 숫자를 올려 주세요.
const VERSION = 'ohneul-v40';
const CORE = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});
// 저장해 둔 것을 먼저 보여 주고, 뒤에서 새 것을 받아 두었다가 다음에 열 때 반영해요.
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(r, { ignoreSearch: true });
      const fresh = fetch(r)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) cache.put(r, res.clone());
          return res;
        })
        .catch(() => hit);
      if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
      const res = await fresh;
      return res || (r.mode === 'navigate' ? cache.match('./index.html') : Response.error());
    })
  );
});
