import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {sha256} from 'js-sha256';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE});
const root=fileURLToPath(new URL('../docs/',import.meta.url));
const checks=[],errors=[];
const check=(condition,label)=>{checks.push({condition:!!condition,label});console.log(condition?'PASS':'FAIL',label);};
try{
 const page=await browser.newPage({viewport:{width:390,height:790},hasTouch:true,serviceWorkers:'block'});
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
 await page.route('https://reader.test/**',r=>{const path=new URL(r.request().url()).pathname.replace(/^\/kniga-reader\//,'')||'index.html';if(path==='empty')return r.fulfill({contentType:'text/html',body:'<html></html>'});try{return r.fulfill({body:readFileSync(root+path),contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html'});}catch{return r.fulfill({status:404,body:''});}});
 await page.route('**/*.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{"message":"guest"}'}));
 await page.goto('https://reader.test/kniga-reader/');
 await page.locator('#file-input').waitFor({state:'attached'});
 const original=Buffer.from('<FictionBook><description><title-info><book-title>Глубокая проверка</book-title></title-info></description><body><section><title><p>Начало</p></title><p>Ссылка на <a href="#n">примечание</a>.</p>'+Array.from({length:10},(_,i)=>'<p>Абзац '+i+'. '+('Читаем без пропущенных слов. '.repeat(8))+'</p>').join('')+'<section><title><p>Финальная глава</p></title><p>До <strong id="n">Уникальная сноска.</strong> После.</p><p>КОНЕЦ_ТЕКСТА</p></section></section></body></FictionBook>');
 const id=sha256(original);
 await page.locator('#file-input').setInputFiles({name:'audit.fb2',mimeType:'application/xml',buffer:original});
 await page.locator(`[data-book="${id}"]`).click();
 const ready=()=>page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.paginationComplete==='true'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');
 await ready();
 const chrome=()=>page.locator('.reader').evaluate(e=>e.classList.remove('chrome-hidden'));
 await chrome();
 await page.locator('#search-book').click();
 await page.evaluate(()=>{const input=document.querySelector('#book-search');input.value='Абзац';input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('#close-sheet').click();document.querySelector('#contents').click();});
 await page.waitForTimeout(300);
 check(errors.length===0,'close search during debounce does not throw');
 check(await page.locator('.chapter-page').count()===2,'table of contents contains a page number for each chapter');
 if(await page.locator('.chapter-page').count()){
  const numbers=await page.locator('.chapter-page').allTextContents();
  check(numbers[0]==='1'&&Number(numbers[1])>1,'chapter pages are calculated for current geometry');
 }
 await page.locator('#close-sheet').click();
 // Trigger by DOM click: the link is a source fragment and must open its actual note.
 await page.locator('.book-page[aria-hidden="false"] [data-note="n"]').evaluate(e=>e.click());
 check(await page.locator('#sheet[open] .note-text').count()===1,'nested note link opens its target');
 if(await page.locator('#sheet[open] .note-text').count()){
  check((await page.locator('.note-text').innerText()).includes('Уникальная сноска.'),'note contains the full referenced text');
  await page.locator('#go-note').click();await ready();
 }else{
  await chrome();await page.locator('#contents').click();await page.getByRole('button',{name:/Финальная глава/}).click();await ready();
 }
 await chrome();await page.locator('#search-book').click();await page.locator('#book-search').fill('КОНЕЦ_ТЕКСТА');
 await page.locator('.search-result').first().click();await ready();
 const final=await page.locator('.book-page[aria-hidden="false"] .book-text').textContent();
 check(final.includes('КОНЕЦ_ТЕКСТА'),'jump to last source text renders the final sentence');
 await page.setViewportSize({width:790,height:390});await ready();await page.waitForTimeout(350);await ready();
 check((await page.locator('.book-page[aria-hidden="false"] .book-text').textContent()).includes('КОНЕЦ_ТЕКСТА'),'rotating at the end retains last source anchor');
 await chrome();await page.locator('#to-library').click();await page.locator('#book-grid').waitFor();
 // Simulate an existing, older imported book with a known omitted source block.
 await page.evaluate(async()=>{
  const text='<FictionBook><body><p>'+('Пропущено. '.repeat(400))+'</p><p>Финал.</p></body></FictionBook>';
  const book={id:'legacy-audit-test',title:'Старый импорт',author:'Тест',format:'FB2',fileName:'legacy.fb2',original:new TextEncoder().encode(text).buffer,blocks:[{id:'b0',type:'p',text:'Финал.',html:'Финал.',sourceId:null}],chars:6,chapters:[{title:'Начало книги',block:0}],warnings:[],marks:[],presentationVersion:1,addedAt:Date.now()};
  await new Promise((resolve,reject)=>{const r=indexedDB.open('kniga-reader',1);r.onsuccess=()=>{const db=r.result,tx=db.transaction(['books','preferences'],'readwrite');tx.objectStore('books').put(book);tx.objectStore('preferences').put({anchor:{block:0,offset:2},marks:[{anchor:{block:0,offset:1},label:'Закладка',changedAt:100}],updatedAt:123},'account-state:guest:position:legacy-audit-test');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};r.onerror=()=>reject(r.error);});
 });
 await page.reload();await page.locator('[data-book="legacy-audit-test"]').click();await ready();
 check(await page.locator('#sheet[open] #source-audit-continue').count()===1,'legacy text mismatch is explicitly disclosed before reading');
 if(await page.locator('#source-audit-read').count()){
  await page.locator('#source-audit-read').click();
  const original=page.locator('.source-original-stage .book-text');await original.waitFor();
  const expected='Пропущено. '.repeat(400)+'Финал.';
  check(await original.textContent()===expected,'full original preview restores omitted text without replacing saved model');
  await page.setViewportSize({width:688,height:856});await page.waitForTimeout(300);
  check(await original.textContent()===expected,'full original preview retains complete text after fold rotation');
  const scroll=page.locator('.source-original-stage .reading-scroll');await scroll.evaluate(e=>{e.scrollTop=e.scrollHeight;});await page.waitForTimeout(100);
  check(await scroll.evaluate(e=>{const end=e.querySelector('.paragraph:last-child').getBoundingClientRect(),view=e.getBoundingClientRect();return e.scrollHeight>e.clientHeight&&end.top>=view.top-1&&end.bottom<=view.bottom+1;}),'complete original remains scrollable to its final visible line');
  await page.locator('#close-sheet').click();
 }else if(await page.locator('#source-audit-continue').count())await page.locator('#source-audit-continue').click();
 const saved=await page.evaluate(()=>new Promise(resolve=>{const r=indexedDB.open('kniga-reader',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('books').objectStore('books').get('legacy-audit-test');q.onsuccess=()=>{resolve(q.result);db.close();};};}));
 check(saved.sourceIntegrity==='different'&&saved.blocks.length===1&&saved.blocks[0].text==='Финал.','legacy original and coordinate model remain intact');
 const position=await page.evaluate(()=>new Promise(resolve=>{const r=indexedDB.open('kniga-reader',1);r.onsuccess=()=>{const db=r.result,q=db.transaction('preferences').objectStore('preferences').get('account-state:guest:position:legacy-audit-test');q.onsuccess=()=>{resolve(q.result);db.close();};};}));
 check(position?.anchor?.offset===2&&position?.marks?.[0]?.anchor?.offset===1&&position.updatedAt===123,'reading the original never overwrites synchronized position or bookmarks');
 assert.deepEqual(errors,[],'no unhandled UI errors');
 assert.ok(checks.every(c=>c.condition),checks.filter(c=>!c.condition).map(c=>c.label).join('; '));
 console.log(`PASS: ${checks.length} deep reader checks.`);
}finally{await browser.close();}
