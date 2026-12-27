import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE});
const root=fileURLToPath(new URL('../docs/',import.meta.url));
try{
 const page=await browser.newPage({viewport:{width:390,height:790},hasTouch:true,serviceWorkers:'block'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>Object.defineProperty(document,'fullscreenEnabled',{value:false}));
 await page.route('https://reader.test/**',r=>{const path=new URL(r.request().url()).pathname.replace(/^\/kniga-reader\//,'')||'index.html';try{return r.fulfill({body:readFileSync(root+path),contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html'});}catch{return r.fulfill({status:404,body:''});}});
 await page.route('**/*.supabase.co/**',r=>r.fulfill({status:401,contentType:'application/json',body:'{"message":"guest"}'}));
 await page.goto('https://reader.test/kniga-reader/?reading=scroll');await page.locator('#file-input').waitFor({state:'attached'});
 const text='Мерцание звёзд. '+('Текст страницы без потерянных букв. '.repeat(250));
 await page.locator('#file-input').setInputFiles({name:'selection.fb2',mimeType:'application/xml',buffer:Buffer.from('<FictionBook><description><title-info><book-title>Выделение</book-title></title-info></description><body><p>'+text+'</p></body></FictionBook>')});
 await page.getByRole('button',{name:'Открыть книгу Выделение'}).click();
 const ready=()=>page.waitForFunction(()=>document.querySelector('#book-stage')?.dataset.readingMode==='scroll'&&document.querySelector('#book-stage')?.dataset.layoutState==='ready');await ready();
 const paragraph=page.locator('.reading-scroll .paragraph').first(),client=await page.context().newCDPSession(page);
 const press=async()=>{
  const point=await paragraph.evaluate(e=>{const r=document.createRange(),n=e.firstChild;r.setStart(n,2);r.setEnd(n,5);const b=r.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};});
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y,id:1}]});
  await page.waitForTimeout(475);await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.locator('#quote-actions').waitFor({timeout:3000});
 };
 await press();assert.equal(await page.locator('.selection-handle').count(),2);
 await page.locator('#quote-save').click();await page.locator('.reading-scroll mark[data-annotation]').waitFor();
 assert.equal(await page.locator('.reading-scroll mark[data-annotation]').first().textContent(),'Мерцание');
 // Selection is not a permanent floating overlay; scrolling must dismiss it.
 // Use the unhighlighted next word for long press after creating a highlight.
 const nextPoint=await paragraph.evaluate(e=>{const walker=document.createTreeWalker(e,4);let n;while(n=walker.nextNode()){const at=n.nodeValue.indexOf('звёзд');if(at<0)continue;const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+4);const b=r.getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2};}});
 const holdNext=async()=>{await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...nextPoint,id:1}]});await page.waitForTimeout(475);await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.locator('#quote-actions').waitFor({timeout:3000});};
 await holdNext();await page.locator('.reading-scroll').evaluate(e=>{e.scrollTop=500;});await page.locator('#quote-actions').waitFor({state:'detached'});
 assert.equal(await page.locator('#quote-selection').count(),0);
 await page.locator('.reading-scroll').evaluate(e=>{e.scrollTop=0;});await page.waitForTimeout(180);await holdNext();
 await page.setViewportSize({width:790,height:390});await ready();await page.waitForTimeout(300);
 assert.equal(await page.locator('#quote-selection').count(),0);assert.equal(await page.locator('#quote-actions').count(),0);
 assert.equal(await page.locator('.reading-scroll .book-text').textContent(),text);
 assert.equal(await page.locator('.reading-scroll mark[data-annotation]').first().textContent(),'Мерцание');
 assert.deepEqual(errors,[]);
 console.log('PASS: touch long press, exact quote, dismissal on scroll and Fold rotation, preserved source text and highlight.');
}finally{await browser.close();}
