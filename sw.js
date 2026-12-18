// Keeps the app shell working with a weak signal. Dog data is always fetched fresh
// (the page itself saves the last copy for offline use).
const CACHE = 'aloha-ilio-shell-v5';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'lib/qrcode.js', 'push-client.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // photos, sheet data, fonts: straight to network
  // network first so updates show right away, fall back to cache offline
  e.respondWith(
    fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});

/* notifications from the reminders service */
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){d={title:'Notification',body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'',{body:d.body||'',tag:d.tag||undefined,icon:'icons/icon-192.png',badge:'icons/icon-192.png',data:{url:d.url||'./'}}))});
self.addEventListener('notificationclick',e=>{const url=(e.notification.data&&e.notification.data.url)||'./';e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{for(const c of cs){if('navigate' in c&&'focus' in c){return c.focus().then(w=>w&&w.navigate?w.navigate(url).catch(()=>{}):null)}}return clients.openWindow(url)}))});
