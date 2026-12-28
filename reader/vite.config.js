import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {releaseIdentity,renderReleaseWorker,sha256Bytes} from './release-worker.js';

const root=fileURLToPath(new URL('.',import.meta.url));
function atomicOfflineRelease(){
 return {
  name:'libra-atomic-offline-release',
  apply:'build',
  enforce:'post',
  generateBundle:{
   order:'post',
   handler(_options,bundle){
    const publicDir=join(root,'public'),template=readFileSync(join(publicDir,'sw.js'),'utf8');
    const emitted=Object.values(bundle).filter(file=>file.fileName!=='sw.js'&&!file.fileName.endsWith('.map'));
    const entries=emitted.map(file=>[file.fileName,file.type==='chunk'?file.code:file.source]);
    for(const entry of readdirSync(publicDir,{withFileTypes:true})){
     if(entry.isFile()&&entry.name!=='sw.js')entries.push(['public/'+entry.name,readFileSync(join(publicDir,entry.name))]);
    }
    const version=releaseIdentity(template,entries);
    const index=emitted.find(file=>file.fileName==='index.html');
    if(!index||index.type!=='asset')throw Error('Missing built index.html for offline release');
    this.emitFile({type:'asset',fileName:'sw.js',source:renderReleaseWorker(template,version,emitted.map(file=>file.fileName),sha256Bytes(index.source))});
   }
  }
 };
}
export default defineConfig(({mode})=>{
 const portable=mode==='portable',pages=mode==='pages';
 return {root,base:portable?'./':pages?'/kniga-reader/':'/reader/',plugins:[atomicOfflineRelease()],build:{target:'es2022',outDir:portable?'../release':pages?'../docs':'../public/reader',emptyOutDir:!pages}};
});
