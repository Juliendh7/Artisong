// The page is requested while this worker starts, so it never delays a launch.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(Promise.all([self.clients.claim(),self.registration.navigationPreload?.enable()])));
self.addEventListener('fetch',e=>{
 if(e.request.mode!=='navigate'||new URL(e.request.url).origin!==self.location.origin)return;
 e.respondWith((async()=>{
  try{return await e.preloadResponse||await fetch(e.request)}
  catch{return new Response('<h1>Artisong</h1><p>Une connexion Internet est nécessaire.</p>',{headers:{'Content-Type':'text/html; charset=utf-8'}})}
 })());
});
