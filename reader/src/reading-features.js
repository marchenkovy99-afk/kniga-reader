import {pageForAnchor} from './anchors.js';

/** Remaining screen pages include the page currently being read. */
export function chapterReadingStatus(pages,pageIndex,chapters=[]){
 if(!pages.length)return null;
 const index=Math.max(0,Math.min(pages.length-1,pageIndex));
 const main=chapters.some(c=>c.level===1)?chapters.filter(c=>c.level===1):chapters;
 const headings=[...main].sort((a,b)=>a.block-b.block),block=pages[index].start.block;
 const active=headings.findLast(c=>c.block<=block),next=headings.find(c=>c.block>block);
 const until=next?pageForAnchor(pages,{block:next.block,offset:0}):pages.length;
 const remainingPages=Math.max(1,until-index);
 const prefix=!headings.length?'До конца книги':active?'До конца главы':'До начала главы';
 return {title:active?.title||'',remainingPages,label:`${prefix} · ${remainingPages} стр.`};
}

/** Merge stable IDs and deletion tombstones for synced quote annotations. */
export function mergeAnnotations(...groups){
 const map=new Map();
 for(const x of groups.flat()){
  if(!x||typeof x.id!=='string'||x.id.length>90||!x.start||!x.end)continue;
  if(!Number.isInteger(x.start.block)||!Number.isInteger(x.end.block)||!Number.isInteger(x.start.offset)||!Number.isInteger(x.end.offset))continue;
  if(x.start.block<0||x.end.block<x.start.block||x.start.offset<0||x.end.offset<0||(x.start.block===x.end.block&&x.end.offset<=x.start.offset))continue;
  const older=map.get(x.id);
  if(!older||(Number(x.changedAt)||0)>=(Number(older.changedAt)||0))map.set(x.id,{
   id:x.id,start:{block:x.start.block,offset:x.start.offset},end:{block:x.end.block,offset:x.end.offset},
   text:String(x.text||''),note:String(x.note||''),
   color:['gold','mint','rose'].includes(x.color)?x.color:'gold',deleted:!!x.deleted,changedAt:Number(x.changedAt)||0
  });
 }
 return [...map.values()];
}

/** Source links may address a nested element or the beginning of a chapter file. */
export function findSourceAnchor(blocks,id){
 for(let block=0;block<blocks.length;block++){
  const source=blocks[block];
  const alias=source.sourceAliases?.find(a=>a.id===id);
  if(alias)return {block,offset:Math.max(0,Math.min(source.text.length,Number(alias.offset)||0))};
  if(source.sourceId===id)return {block,offset:0};
 }
 return null;
}

/** Preserve UTF-16 offsets; repeated lower-casing can expand Unicode characters
 * and make an otherwise correct search jump point into the wrong word. */
export function searchBookText(blocks,query,limit=50){
 const q=String(query).trim();if(q.length<2)return {total:0,matches:[]};
 const expression=new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');
 let total=0;const matches=[];
 for(let block=0;block<blocks.length;block++){
  const text=blocks[block].text;
  for(const match of text.matchAll(expression)){
   total++;
   if(matches.length<limit)matches.push({block,offset:match.index,text:text.slice(Math.max(0,match.index-35),match.index+match[0].length+70)});
  }
 }
 return {total,matches};
}

/** One source unit per UTF-16 code unit, plus one for image/empty blocks. */
export function createSourceProgress(blocks){
 const starts=[0];
 for(const block of blocks)starts.push(starts.at(-1)+Math.max(1,block.text.length));
 const length=starts.at(-1);
 function position(anchor){
  const block=Math.max(0,Math.min(blocks.length-1,anchor.block));
  return starts[block]+Math.max(0,Math.min(blocks[block].text.length,anchor.offset));
 }
 function anchorAt(value){
  const at=Math.max(0,Math.min(length,Math.round(Number(value)||0)));
  let lo=0,hi=blocks.length-1;
  while(lo<hi){const mid=Math.ceil((lo+hi)/2);if(starts[mid]<=at)lo=mid;else hi=mid-1;}
  return {block:lo,offset:Math.min(blocks[lo].text.length,at-starts[lo])};
 }
 return {length,position,anchorAt};
}
