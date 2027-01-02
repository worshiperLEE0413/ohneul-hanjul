// 한 줄 큐티 오프라인 저장 파일: 한 번 열어 두면 인터넷 없이도 열려요.
// 앱을 업데이트할 때는 아래 VERSION 숫자를 올려 주세요.
const VERSION = 'ohneul-v46';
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
  if (r.method !== 'GET' || new URL(r.url).pathname.includes('/api/')) return;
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

// 매일 알림: 서버는 '지금이에요'라는 신호만 보내고, 글은 폰 안에서 골라 보여 줘요.
const SAY = ['오늘 말씀 앞에 5분, 한 줄이면 충분해요.', '등불을 들고 기다리고 있어요. 오늘도 한 걸음 걸어요.', '오늘 말씀이 도착했어요. 천천히 읽어 볼까요?', '잠깐 멈추고, 말씀 한 단락 읽어요.', '어제 못 했어도 괜찮아요. 오늘 다시 한 줄로 시작해요.', '오늘 길을 비춰 줄 말씀이 있어요.', '분주해지기 전에, 말씀 먼저 만나요.'];
self.addEventListener('push', (e) => {
  e.waitUntil(self.registration.showNotification('한 줄 큐티', { body: SAY[new Date().getDay()], icon: './icons/icon-192.png', badge: './icons/badge-96.png', tag: 'daily', renotify: true, lang: 'ko' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l.length ? l[0].focus() : self.clients.openWindow('./'))));
});
