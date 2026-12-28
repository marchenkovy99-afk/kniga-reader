import {createHash} from 'node:crypto';

// Hash the emitted release instead of relying on a manually increased cache version.
export function releaseIdentity(template,files){
 const hash=createHash('sha256');hash.update(template);
 for(const [name,content] of [...files].sort(([a],[b])=>a.localeCompare(b))){
  hash.update(name);hash.update('\0');hash.update(content);hash.update('\0');
 }
 return hash.digest('hex').slice(0,20);
}
export const sha256Bytes=contents=>createHash('sha256').update(contents).digest('hex');
export function renderReleaseWorker(template,id,assets,indexHash){
 return template
  .replace("'__LIBRA_BUILD_ID__'",JSON.stringify(id))
  .replace('["__LIBRA_BUILD_ASSETS__"]',JSON.stringify([...new Set(assets)].sort()))
  .replace("'__LIBRA_INDEX_HASH__'",JSON.stringify(indexHash));
}
