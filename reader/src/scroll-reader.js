import {createPageRenderer} from './page-renderer.js';
import {applyTypography} from './typography.js';
import {migrateAnchor} from './document-model.js';
import {createSourceProgress} from './reading-features.js';

/** Last-resort reading surface. No truncation, page height or flipbook clipping. */
export function createScrollReader(stage,{model,settings,width,onAnchor=()=>{},onMarkup=()=>{}}){
 const doc=stage.ownerDocument,win=doc.defaultView,renderer=createPageRenderer(model,doc);
 const viewport=doc.createElement('div');viewport.className='reading-scroll';viewport.tabIndex=0;viewport.setAttribute('aria-label','Непрерывная прокрутка книги');
 const article=doc.createElement('article');article.className='book-page scroll-book-page';article.setAttribute('aria-hidden','false');
 const text=doc.createElement('div');text.className='book-text scroll-book-text';text.dataset.engine='dom';
 applyTypography(text,settings,width);
 const pages=[],nodes=[],sourceProgress=createSourceProgress(model.blocks);
 for(const [index,block] of model.blocks.entries()){
  const part={block:index,from:0,to:block.text.length};
  let paragraph;
  try{paragraph=renderer.fragment(part);if(paragraph.textContent!==block.text)throw Error('Source mismatch');}
  catch{
   // If stored HTML and text differ, never trust the HTML or omit the block.
   paragraph=doc.createElement(['h2','h3'].includes(block.type)?block.type:'div');
   paragraph.className='paragraph scroll-plain-source';paragraph.textContent=block.text;
   Object.assign(paragraph.dataset,{block:String(index),from:'0',to:String(block.text.length),blockId:block.id});
  }
  paragraph.querySelectorAll('img').forEach(image=>{image.loading='lazy';});
  // Complex tables must keep their column relationships. Give each outer table
  // its own horizontal viewport, rather than clipping the whole reading area.
  for(const table of paragraph.querySelectorAll('table')){
   if(table.parentElement.closest('table'))continue;
   let columns=1;for(const row of table.rows){let count=0;for(const cell of row.cells)count+=cell.colSpan;columns=Math.max(columns,count);}
   const wrapper=doc.createElement('div');wrapper.className='scroll-table';wrapper.tabIndex=0;
   wrapper.setAttribute('role','region');wrapper.setAttribute('aria-label','Таблица, горизонтальная прокрутка');
   table.style.setProperty('--table-columns',String(columns));table.before(wrapper);wrapper.append(table);
  }
  pages.push({start:{block:index,offset:0},end:{block:index,offset:block.text.length},fragments:[part]});
  nodes.push(paragraph);text.append(paragraph);
 }
 renderer.clear();
 if(text.textContent!==model.blocks.map(block=>block.text).join(''))throw Error('Не удалось показать полный исходный текст.');
 article.append(text);viewport.append(article);stage.append(viewport);onMarkup(article);
 let disposed=false,frame=0,ignoreScroll=false,programmatic=0;
 function blockAt(y){
  let low=0,high=nodes.length-1;
  while(low<high){const mid=(low+high)>>>1;if(nodes[mid].getBoundingClientRect().bottom>y)high=mid;else low=mid+1;}
  return low;
 }
 function positionIn(paragraph,offset){
  const walker=doc.createTreeWalker(paragraph,4);let node,last;
  while(node=walker.nextNode()){last=node;if(offset<node.length)return {node,offset};offset-=node.length;}
  return last?{node:last,offset:last.length}:null;
 }
 function rangeAt(point){
  if(!point)return null;const range=doc.createRange();
  range.setStart(point.node,point.offset);
  range.setEnd(point.node,Math.min(point.offset+1,point.node.length));
  return range.getBoundingClientRect();
 }
 function atEnd(){return viewport.scrollHeight-viewport.clientHeight-viewport.scrollTop<=2;}
 function getAnchor(){
  if(viewport.scrollHeight>viewport.clientHeight+2&&atEnd())return {block:nodes.length-1,offset:model.blocks.at(-1).text.length};
  const y=viewport.getBoundingClientRect().top+Math.min(8,viewport.clientHeight/4),block=blockAt(y),paragraph=nodes[block];
  let offset=0;
  if(paragraph.getBoundingClientRect().top<y&&model.blocks[block].text.length){
   // Locate the first glyph whose row intersects the top of the viewport.
   // Binary search keeps even very long paragraphs inexpensive.
   let low=0,high=model.blocks[block].text.length-1;
   while(low<high){
    const mid=(low+high)>>>1,rect=rangeAt(positionIn(paragraph,mid));
    if(rect&&rect.bottom>y)high=mid;else low=mid+1;
   }
   offset=low;
  }
  return migrateAnchor(model,{block,offset});
 }
 function scrollToAnchor(target){
  if(disposed)return;
  const position=migrateAnchor(model,target),paragraph=nodes[position.block];
  const point=positionIn(paragraph,position.offset),rect=rangeAt(point)||paragraph.getBoundingClientRect();
  const table=point?.node.parentElement?.closest('.scroll-table');
  if(table){const bounds=table.getBoundingClientRect();if(rect.left<bounds.left||rect.right>bounds.right)table.scrollLeft+=rect.left-bounds.left-8;}
  const top=viewport.getBoundingClientRect().top,revision=++programmatic;ignoreScroll=true;
  if(position.block===nodes.length-1&&position.offset===model.blocks[position.block].text.length)viewport.scrollTop=viewport.scrollHeight;
  else viewport.scrollTop+=rect.top-top-Math.min(8,viewport.clientHeight/4);
  win.requestAnimationFrame(()=>win.requestAnimationFrame(()=>{if(revision===programmatic)ignoreScroll=false;}));
 }
 function handleScroll(){
  if(disposed||ignoreScroll||frame)return;
  frame=win.requestAnimationFrame(()=>{frame=0;if(!disposed&&!ignoreScroll)onAnchor(getAnchor());});
 }
 viewport.addEventListener('scroll',handleScroll,{passive:true});
 function turn(direction){viewport.scrollBy({top:direction*Math.max(1,viewport.clientHeight*.85),behavior:'auto'});}
 function refreshMarkup(){
  for(const mark of article.querySelectorAll('mark[data-annotation]'))mark.replaceWith(doc.createTextNode(mark.textContent));
  text.normalize();onMarkup(article);
 }
 function destroy(){disposed=true;win.cancelAnimationFrame(frame);viewport.removeEventListener('scroll',handleScroll);viewport.remove();}
 return {pages,viewport,getAnchor,scrollToAnchor,turn,refreshMarkup,destroy,sourceProgress,atEnd};
}
