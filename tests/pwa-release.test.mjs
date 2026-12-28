import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {renderReleaseWorker,sha256Bytes} from '../reader/release-worker.js';

const template=await readFile(new URL('../reader/public/sw.js',import.meta.url),'utf8');
const scope='https://reader.test/kniga-reader/';
const files=['index.html','assets/main-abc.js','assets/style-def.css','assets/lazy-ghi.js'];
const core=['./','index.html','sample.fb2','icon.svg','icon-192.png','icon-192.png?v=3','apple-touch-icon-v3.png','manifest.webmanifest','manifest.webmanifest?v=3'];
const url=path=>new URL(path,scope).href;

function worker({buildId='test-release',missing=[],initial=[],offline=false,wrongIndex=false}={}){
 const handlers={},storage=new Map(initial.map(key=>[key,new Map()])),calls=[];
 let skip=0,claim=0,network=0;
 const unavailable=new Set(missing.map(url));
 const requestURL=input=>typeof input==='string'?input:input.url;
 const networkFetch=async request=>{
  network++;const href=requestURL(request);
  if(offline||unavailable.has(href))throw Error('offline or file missing: '+href);
  return new Response(wrongIndex&&href===url('index.html')?'a different release':'body:'+href);
 };
 const caches={
  keys:async()=>[...storage.keys()],
  delete:async key=>storage.delete(key),
  open:async key=>{
   if(!storage.has(key))storage.set(key,new Map());
   const contents=storage.get(key);
   return {
    addAll:async requests=>{calls.push(...requests.map(requestURL));const values=await Promise.all(requests.map(async request=>[requestURL(request),await networkFetch(request)]));for(const [href,response] of values)contents.set(href,response);},
    match:async request=>contents.get(requestURL(request))?.clone(),
   };
  }
 };
 const self={registration:{scope},addEventListener:(name,handler)=>handlers[name]=handler,skipWaiting:async()=>{skip++;},clients:{claim:async()=>{claim++;}}};
 runInNewContext(renderReleaseWorker(template,buildId,files,sha256Bytes('body:'+url('index.html'))),{self,caches,URL,fetch:networkFetch,Request,Response,crypto:globalThis.crypto});
 const lifecycle=async name=>{let pending;handlers[name]({waitUntil:value=>{pending=value;}});assert.ok(pending,name+' must extend worker lifetime');await pending;};
 const request=async (path,mode='same-origin')=>{let response;handlers.fetch({request:{url:url(path),method:'GET',mode},respondWith:value=>{response=value;}});return response?await response:undefined;};
 return {storage,calls,lifecycle,request,setOffline:value=>{offline=value;},counts:()=>({skip,claim,network})};
}
test('first service-worker install precaches shell, styles and all application chunks before taking control',async()=>{
 const w=worker();await w.lifecycle('install');
 assert.deepEqual(new Set(w.calls),new Set([...core,...files].map(url)));
 assert.equal(w.counts().skip,1);
 await w.lifecycle('activate');
 assert.equal(w.counts().claim,1);
 w.setOffline(true);
 const count=w.counts().network;
 for(const path of files)assert.equal(await (await w.request(path)).text(),'body:'+url(path));
 assert.equal(await (await w.request('?reading=scroll','navigate')).text(),'body:'+url('index.html'));
 assert.equal(w.counts().network,count);
});
test('failed installation does not activate a half-downloaded update',async()=>{
 const old='kniga-release:'+encodeURIComponent('/kniga-reader/')+':old';
 const w=worker({missing:['assets/lazy-ghi.js'],initial:[old]});
 await assert.rejects(w.lifecycle('install'),/missing/);
 assert.equal(w.counts().skip,0);
 assert.deepEqual([...w.storage.keys()],[old]);
});
test('activation keeps previous release, removes only older caches from this exact scope and leaves other apps alone',async()=>{
 const prefix='kniga-release:'+encodeURIComponent('/kniga-reader/')+':';
 const other='kniga-release:'+encodeURIComponent('/')+':unrelated';
 const w=worker({initial:[prefix+'ancient',prefix+'previous',other,'kniga-v49-/other/']});
 await w.lifecycle('install');await w.lifecycle('activate');
 assert.deepEqual([...w.storage.keys()].sort(),[prefix+'previous',prefix+'test-release',other,'kniga-v49-/other/'].sort());
 assert.equal(await w.request('api/private'),undefined);
 assert.equal(await w.request('signin','navigate'),undefined);
});
test('release generation includes chunks and changes identity when build bytes change',()=>{
 const first=renderReleaseWorker(template,'release-1',files,'index1');
 const next=renderReleaseWorker(template,'release-2',files,'index2');
 assert.match(first,/assets\/lazy-ghi\.js/);
 assert.notEqual(first,next);
 assert.ok(!first.includes('__LIBRA_'));
});
test('a concurrent deployment with a mismatched HTML shell cannot activate a mixed release',async()=>{
 const old='kniga-release:'+encodeURIComponent('/kniga-reader/')+':old';
 const w=worker({initial:[old],wrongIndex:true});
 await assert.rejects(w.lifecycle('install'),/belongs to another release/);
 assert.equal(w.counts().skip,0);
 assert.deepEqual([...w.storage.keys()],[old]);
});
