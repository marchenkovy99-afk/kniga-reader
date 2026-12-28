const BASE=new URL('./',self.registration.scope);
// The build replaces all markers with the exact emitted release.
const BUILD_ID="f8985e0dd8a3123ff1af";
const BUILD_ASSETS=["assets/index-DJKYwVk3.js","assets/index-MzLx0qMQ.css","assets/legacy-pagination-C5OUKI-k.js","index.html"];
const INDEX_HASH="4b4418024017abb762c71c0e6d7e344b3804d2e8a10b75a2f9c9051f053192fd";
const PREFIX='kniga-release:'+encodeURIComponent(BASE.pathname)+':';
const VERSION=PREFIX+BUILD_ID;
const core=['./','index.html','sample.fb2','icon.svg','icon-192.png','icon-192.png?v=3','apple-touch-icon-v3.png','manifest.webmanifest','manifest.webmanifest?v=3'];
const urls=[...new Set([...core,...BUILD_ASSETS].map(p=>new URL(p,BASE).href))];
const known=new Set(urls);
const index=new URL('index.html',BASE).href;
const ownCache=key=>key.startsWith(PREFIX)||(/^kniga-v\d+-/.test(key)&&key.replace(/^kniga-v\d+-/,'')===BASE.pathname);
self.addEventListener('install',event=>{
 // A failed/interrupted upgrade must leave the previously working worker intact.
 event.waitUntil((async()=>{
  try{
   const cache=await caches.open(VERSION);
   await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));
   const shell=await cache.match(index);
   const digest=await crypto.subtle.digest('SHA-256',await shell.arrayBuffer());
   const actual=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   if(actual!==INDEX_HASH)throw Error('The offline shell belongs to another release');
  }catch(error){await caches.delete(VERSION);throw error;}
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=(await caches.keys()).filter(ownCache);
  const previous=keys.filter(key=>key!==VERSION).at(-1);
  // One previous release supports tabs still running older application code.
  await Promise.all(keys.filter(key=>key!==VERSION&&key!==previous).map(key=>caches.delete(key)));
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==BASE.origin||!url.pathname.startsWith(BASE.pathname))return;
 const navigation=request.mode==='navigate'&&(url.pathname===BASE.pathname||url.pathname===new URL('index.html',BASE).pathname);
 if(navigation){
  // Cached shell and its chunks are from one verified build.
  event.respondWith(caches.open(VERSION).then(cache=>cache.match(index)).then(response=>response||fetch(request)));
  return;
 }
 if(known.has(url.href)){
  event.respondWith(caches.open(VERSION).then(cache=>cache.match(request)).then(response=>response||fetch(request)));
  return;
 }
 // Only hashed build assets may be fetched from older caches, never APIs.
 if(url.pathname.startsWith(new URL('assets/',BASE).pathname)&&/\.(?:m?js|css|woff2?|png|svg|webp)$/.test(url.pathname)){
  event.respondWith((async()=>{
   const keys=(await caches.keys()).filter(ownCache).reverse();
   for(const key of keys){const response=await (await caches.open(key)).match(request);if(response)return response;}
   return fetch(request);
  })());
 }
});
