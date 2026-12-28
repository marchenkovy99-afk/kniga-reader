import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'vite';
import {sha256Bytes} from '../reader/release-worker.js';

const configFile=fileURLToPath(new URL('../reader/vite.config.js',import.meta.url));
for(const [mode,expected] of [['pages','/kniga-reader/'],['portable','./']]){
 test(`actual ${mode} build contains a consistent offline shell with all emitted modules`,async()=>{
  const output=await mkdtemp(join(tmpdir(),'libra-release-'));
  try{
   await build({configFile,mode,logLevel:'silent',build:{outDir:output,emptyOutDir:true}});
   const [html,worker,manifest]=await Promise.all(['index.html','sw.js','manifest.webmanifest'].map(path=>readFile(join(output,path),'utf8')));
   const list=JSON.parse(worker.match(/const BUILD_ASSETS=(\[[^\n]*\]);/)?.[1]||'null');
   assert.ok(Array.isArray(list));assert.ok(list.includes('index.html'));
   const assets=(await readdir(join(output,'assets'))).filter(name=>!name.endsWith('.map')).map(name=>'assets/'+name);
   assert.deepEqual(list.filter(path=>path.startsWith('assets/')).sort(),assets.sort());
   assert.ok(assets.some(path=>path.includes('legacy-pagination')));
   assert.ok(assets.some(path=>path.endsWith('.css')));
   assert.match(worker,new RegExp('const INDEX_HASH="'+sha256Bytes(html)+'"'));
   assert.ok(html.includes('src="'+expected+'assets/'));
   assert.ok(html.includes('href="'+expected+'assets/'));
   assert.equal(JSON.parse(manifest).scope,'./');
   assert.ok(!worker.includes('__LIBRA_'));
   for(const name of ['sample.fb2','icon.svg','icon-192.png','apple-touch-icon-v3.png'])assert.ok((await readFile(join(output,name))).length);
  }finally{await rm(output,{recursive:true,force:true});}
 });
}
