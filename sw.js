// Keeps the app opening with weak signal. Client data never goes in this cache.
const C='beast-7',SHELL=['./','app.css','app.js','fig.js','config.js','video.js','manifest.webmanifest?v=3','logo.webp','icons/192.png','vendor/supabase.js','fonts/zilla-slab-latin-700-normal.woff2','fonts/figtree-latin-wght-normal.woff2'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL.map(u=>new Request(u,{cache:'no-cache'})))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!='GET'||u.origin!=location.origin)return;
 const nav=e.request.mode=='navigate',key=nav?'./':e.request,fixed=/\/(vendor|fonts|icons)\//.test(u.pathname);
 const net=()=>fetch(e.request,fixed?{}:{cache:'no-cache'}).then(r=>{if(r.ok){const x=r.clone();caches.open(C).then(c=>c.put(key,x))}return r});
 e.respondWith(fixed?caches.match(key).then(r=>r||net()):net().catch(()=>caches.match(key).then(r=>r||Response.error())))});
