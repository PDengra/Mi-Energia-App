const CACHE='mi-energia-template-v1.0';const ASSETS=['./','./index.html','./style.css','./security-v14.js','./private-config.js','./local-vault-v12.js','./app-v14.js','./permanent-gmail-v12.js','./parser-v5.js','./chart-periods-v14.js','./insights-v11.js','./pdf-text-v4.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('mi-energia-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const url=new URL(e.request.url);if(e.request.method!=='GET'||url.origin!==location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/oauth/')||url.pathname.includes('/auth')||url.pathname.includes('/chatgpt_connectors'))return;
if(e.request.mode==='navigate'){e.respondWith(fetch(e.request,{cache:"no-store"}).catch(()=>caches.match('./index.html')));return}
if(ASSETS.some(path=>new URL(path,self.registration.scope).pathname===url.pathname))e.respondWith(fetch(e.request,{cache:"no-store"}).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{})}return r}).catch(()=>caches.match(e.request)));
});
