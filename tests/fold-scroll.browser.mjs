import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE});
const root=fileURLToPath(new URL('../docs/',import.meta.url));
const prose='Длинный абзац для проверки полного текста. Ещё строка со знаком № и ё. '.repeat(190);
const sentinel='БЕЗОПАСНЫЙ_КОНЕЦ';
const fb2=strToU8(`<FictionBook><description><title-info><book-title>Тест FB2</book-title></title-info></description><body><section><title><p>Начало</p></title><p>${prose}</p><p>${sentinel}</p></section></body></FictionBook>`);
const epub=zipSync({
 'META-INF/container.xml':strToU8('<container><rootfile full-path="book.opf"/></container>'),
 'book.opf':strToU8('<package><metadata><title>Тест EPUB</title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'),
 'c.xhtml':strToU8(`<html><body><h1>Начало</h1><p>${prose}</p><p>${sentinel}</p></body></html>`)
});
try{
 const page=await browser.newPage({viewport:{width:390,height:790},hasTouch:true,serviceWorkers:'block'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
 await page.route('https://reader.test/**',route=>{
  const rel=new URL(route.request().url()).pathname.replace(/^\/kniga-reader\//,'')||'index.html';
  try{return route.fulfill({body:readFileSync(root+rel),contentType:rel.endsWith('.mjs')||rel.endsWith('.js')?'text/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.fb2')?'application/xml':rel.endsWith('.png')?'image/png':'text/html'});}
  catch{return route.fulfill({status:404,body:''});}
 });
 await page.route('https://**/*.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{"message":"guest"}'}));
 await page.goto('https://reader.test/kniga-reader/?reading=scroll');
 await page.locator('#file-input').waitFor({state:'attached'});
 const results=[];
 for(const [format,bytes,title] of [['fb2',fb2,'Тест FB2'],['epub',epub,'Тест EPUB']]){
  await page.locator('#file-input').setInputFiles({name:`test.${format}`,mimeType:'application/octet-stream',buffer:Buffer.from(bytes)});
  
  const bookButton=page.getByRole('button',{name:`Открыть книгу ${title}`});
  const id=await bookButton.getAttribute('data-book');
  await bookButton.click();
  const savedAnchor=()=>page.evaluate(id=>new Promise((resolve,reject)=>{
   const open=indexedDB.open('kniga-reader',1);
   open.onsuccess=()=>{const db=open.result,tx=db.transaction('preferences'),get=tx.objectStore('preferences').get('account-state:guest:position:'+id);
    get.onsuccess=()=>resolve(get.result?.anchor);get.onerror=reject;tx.oncomplete=()=>db.close();};
   open.onerror=reject;
  }),id);

  await page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
  const expected='Начало'+prose+sentinel;
  const scroll=page.locator('.reading-scroll');
  assert.equal(await scroll.locator('.book-text').textContent(),expected);
  // Search and jump into a long source block: scroll mode should preserve the full text.
  await page.waitForTimeout(100);
  // A single very long paragraph must be seekable inside the paragraph,
  // not treated as one fictitious page/block when dragging the progress slider.
  await page.locator('#reading-progress').evaluate(el=>{el.value=String(Math.floor(Number(el.max)/2));el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));});
  await page.waitForTimeout(350);
  const middle=await savedAnchor();assert.equal(middle?.block,1);assert.ok(middle.offset>prose.length*.4&&middle.offset<prose.length*.6,JSON.stringify(middle));
  await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight*.35;});
  await page.waitForTimeout(300);
  const position=await page.locator('#reading-percent').textContent(),originalAnchor=await savedAnchor();
  assert.ok(originalAnchor?.offset>0,JSON.stringify(originalAnchor));
  assert.ok(parseInt(position)>0&&parseInt(position)<100,position);
  for(const [width,height] of [[790,390],[688,856],[856,688],[390,790]]){
   await page.setViewportSize({width,height});
   await page.waitForFunction(([w,h])=>document.querySelector('.reader')?.clientWidth===w&&document.querySelector('.reader')?.clientHeight===h&&document.querySelector('#book-stage')?.dataset.layoutState==='ready',[width,height]);
   await page.waitForTimeout(350);
   assert.equal(await scroll.locator('.book-text').textContent(),expected);
   assert.equal(await page.locator('#reading-percent').textContent(),position,'source position drifted during resize');
   assert.deepEqual(await savedAnchor(),originalAnchor,'exact stored UTF-16 position drifted during resize');
   results.push({format,width,height,characters:expected.length,position});
  }
  await scroll.evaluate(el=>{el.scrollTop=el.scrollHeight;});
  await page.waitForTimeout(250);
  const final=await scroll.evaluate((el,end)=>{
   const node=Array.from(el.querySelectorAll('.paragraph')).find(n=>n.textContent===end);
   const r=node.getBoundingClientRect(),v=el.getBoundingClientRect();
   return r.top>=v.top-1&&r.bottom<=v.bottom+1;
  },sentinel);
  assert.ok(final,'final line must be visible when scrolling to the end');
  assert.deepEqual(await savedAnchor(),{block:2,offset:sentinel.length},'end of book must persist as the exact final source boundary');
  assert.equal(await page.locator('#reading-percent').textContent(),'100% книги');
  await page.setViewportSize({width:856,height:688});
  await page.waitForFunction(()=>document.querySelector('.reader')?.clientWidth===856&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
  await page.waitForTimeout(350);
  assert.deepEqual(await savedAnchor(),{block:2,offset:sentinel.length},'folding at the end must preserve the final source boundary');
  assert.equal(await page.locator('#reading-percent').textContent(),'100% книги');
  await page.setViewportSize({width:390,height:790});
  await page.locator('#to-library').evaluate(el=>el.click());
 }
 // A multi-column table has to preserve its grid rather than split cells.
 // Even with maximum font and margins the rightmost text remains reachable.
 await page.goto('https://reader.test/kniga-reader/?reading=pages');
 const cells=Array.from({length:24},(_,row)=>Array.from({length:6},(_,col)=>'Ячейка '+row+':'+col+' — полный текст.'));
 const grid='<table><tr><th colspan="6">Таблица</th></tr>'+cells.map(row=>'<tr>'+row.map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('')+'</table>';
 const tail='КОНЕЦ_ШИРОКОЙ_ТАБЛИЦЫ',unbroken='Длинноеслово'.repeat(90);
 const wide=strToU8('<FictionBook><description><title-info><book-title>Табличная книга</book-title></title-info></description><body><p>Начало</p>'+grid+'<p>'+unbroken+'</p><p>'+tail+'</p></body></FictionBook>');
 await page.locator('#file-input').setInputFiles({name:'table.fb2',mimeType:'application/octet-stream',buffer:Buffer.from(wide)});
 await page.getByRole('button',{name:'Открыть книгу Табличная книга'}).click();
 const ready=()=>page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
 await ready();
 await page.locator('.reader').evaluate(e=>e.classList.remove('chrome-hidden'));
 await page.locator('#appearance').click();
 await page.locator('[data-tab="text"]').click();
 for(const [key,value] of [['fontSize',48],['letterSpacing',3],['lineHeight',2.5]])await page.locator('#number-'+key).fill(String(value));
 await page.locator('[data-tab="page"]').click();await page.locator('#number-margin').fill('72');
 await page.locator('#close-sheet').click();await ready();
 const tableExpected='НачалоТаблица'+cells.flat().join('')+unbroken+tail;
 for(const [width,height] of [[390,790],[790,390],[688,856],[856,688]]){
  await page.setViewportSize({width,height});await ready();await page.waitForTimeout(300);
  assert.equal(await page.locator('.reading-scroll .book-text').textContent(),tableExpected);
  assert.equal(await page.locator('.scroll-table th').getAttribute('colspan'),'6');
  const geometry=await page.locator('.scroll-table').evaluate(el=>{
   const reader=el.closest('.reading-scroll');
   el.scrollLeft=el.scrollWidth;
   const cell=el.querySelector('tr:last-child td:last-child'),r=cell.getBoundingClientRect(),box=el.getBoundingClientRect();
   return {scrollable:el.scrollWidth>el.clientWidth,reachable:r.right<=box.right+2&&r.left>=box.left-2,readerFits:reader.scrollWidth<=reader.clientWidth+2,scrollLeft:el.scrollLeft};
  });
  assert.ok(geometry.scrollable&&geometry.reachable&&geometry.readerFits&&geometry.scrollLeft>0,JSON.stringify({width,height,geometry}));
  if(width===390){
   // Verify a real touch gesture, not only script-driven scrollLeft.
   const wrapper=page.locator('.scroll-table');
   const point=await wrapper.evaluate(el=>{
    el.scrollLeft=0;const r=el.getBoundingClientRect(),v=el.closest('.reading-scroll').getBoundingClientRect();
    return {start:r.right-24,end:r.left+24,y:Math.max(r.top,v.top)+60};
   });
   const touch=await page.context().newCDPSession(page);
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.start,y:point.y,id:1}]});
   for(let i=1;i<=8;i++){await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.start+(point.end-point.start)*i/8,y:point.y,id:1}]});await page.waitForTimeout(22);}
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(200);
   assert.ok(await wrapper.evaluate(el=>el.scrollLeft>20),'native horizontal touch swipe must reveal table columns');
   await touch.detach();
  }
  results.push({table:true,width,height,characters:tableExpected.length,wholeGrid:true});
 }
 await page.locator('.reading-scroll').evaluate(el=>{el.scrollTop=el.scrollHeight;});await page.waitForTimeout(350);
 assert.equal(await page.locator('#reading-percent').textContent(),'100% книги');
 // Reset global typography before remaining independent scenarios.
 await page.locator('.reader').evaluate(e=>e.classList.remove('chrome-hidden'));
 await page.locator('#appearance').click();await page.locator('#reset-settings').click();await page.locator('#close-sheet').click();await ready();
 await page.locator('#to-library').evaluate(el=>el.click());await page.setViewportSize({width:390,height:790});
 // Deliberately corrupt stored presentation markup, leaving source text intact.
 // Normal pagination must refuse it and auto-switch to lossless source scrolling.
 await page.evaluate(async({prose,sentinel})=>{
  const blocks=[{id:'b0',type:'p',text:prose,html:'Неполная разметка'},{id:'b1',type:'p',text:sentinel,html:sentinel}];
  await new Promise((resolve,reject)=>{const req=indexedDB.open('kniga-reader',1);
   req.onsuccess=()=>{const db=req.result,tx=db.transaction('books','readwrite');tx.objectStore('books').put({id:'broken-presentation',title:'Проверка аварийного режима',author:'Тест',blocks,format:'FB2',presentationVersion:1,chars:blocks.reduce((n,b)=>n+b.text.length,0),chapters:[],fileName:'broken.fb2',addedAt:Date.now(),marks:[]});tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};req.onerror=reject;
  });
 },{prose,sentinel});
 await page.goto('https://reader.test/kniga-reader/');
 await page.getByRole('button',{name:'Открыть книгу Проверка аварийного режима'}).click();
 await page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
 assert.equal(await page.locator('.reading-scroll .book-text').textContent(),prose+sentinel);
 assert.equal(await page.locator('.scroll-plain-source').count(),1);
 results.push({automaticFallback:true,characters:prose.length+sentinel.length});
 // A user-selected mode survives a full restart; automatic fallback never
 // changes this preference. Explicit debug URL overrides remain possible.
 assert.equal(await page.evaluate(()=>localStorage.getItem('libra:reading-mode')),null);
 await page.goto('https://reader.test/kniga-reader/?reading=pages');
 await page.locator('[data-book="sample"]').click();
 await page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.paginationComplete==='true'&&document.querySelector('#book-stage')?.dataset.readingMode!=='scroll');
 await page.locator('.reader').evaluate(e=>e.classList.remove('chrome-hidden'));
 await page.locator('#appearance').click();
 await page.locator('[data-tab="page"]').click();
 await page.locator('#toggle-reading-mode').click();
 await page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
 const sampleText=await page.locator('.reading-scroll .book-text').textContent();
 assert.equal(await page.evaluate(()=>localStorage.getItem('libra:reading-mode')),'scroll');
 await page.goto('https://reader.test/kniga-reader/');
 await page.locator('[data-book="sample"]').click();
 await page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
 assert.equal(await page.locator('.reading-scroll .book-text').textContent(),sampleText,'remembered scrolling mode changed source text');
 results.push({rememberedReadingMode:true,characters:sampleText.length});
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify(results,null,2));
}finally{await browser.close();}
