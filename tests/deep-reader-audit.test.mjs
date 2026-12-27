import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from '@xmldom/xmldom';
import {strToU8,zipSync} from 'fflate';
import {importBook} from '../reader/src/importer.js';
import {upgradeBookPresentation} from '../reader/src/book-upgrade.js';
globalThis.DOMParser=DOMParser;
const fb2=s=>importBook(strToU8('<FictionBook><body>'+s+'</body></FictionBook>'),'audit.fb2');
test('FB2 UTF-16BE with a BOM retains all characters',async()=>{
 const source='<FictionBook><body><p>Точный текст 😀</p></body></FictionBook>';
 const bytes=new Uint8Array(2+source.length*2);bytes.set([254,255]);
 for(let i=0;i<source.length;i++){bytes[2+i*2]=source.charCodeAt(i)>>8;bytes[3+i*2]=source.charCodeAt(i)&255;}
 assert.equal((await importBook(bytes,'be.fb2')).blocks[0].text,'Точный текст 😀');
});
test('EPUB resolves encoded filenames, fragment links and file-only chapter links',async()=>{
 const book=await importBook(zipSync({
  'META-INF/container.xml':strToU8('<container><rootfile full-path="OPS/book.opf"/></container>'),
  'OPS/book.opf':strToU8('<package><manifest><item id="a" href="Глава%201.xhtml" media-type="application/xhtml+xml"/><item id="b" href="Глава%202.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'),
  'OPS/Глава 1.xhtml':strToU8('<html><body><p>Начало <a href="Глава%202.xhtml#note%20one">сноска</a> <a href="Глава%202.xhtml">глава</a>.</p></body></html>'),
  'OPS/Глава 2.xhtml':strToU8('<html><body><p id="first">Глава.<span id="note one">Сноска.</span> Конец.</p></body></html>')
 }),'encoded.epub');
 assert.equal(book.blocks.map(b=>b.text).join(''),'Начало сноска глава.Глава.Сноска. Конец.');
 assert.match(book.blocks[0].html,/data-note="OPS\/Глава 2.xhtml#note one"/);
 assert.match(book.blocks[0].html,/data-note="OPS\/Глава 2.xhtml#top"/);
 const target=book.blocks[1];
 assert.equal(target.sourceAliases.find(x=>x.id==='OPS/Глава 2.xhtml#note one').offset,6);
 assert.equal(target.sourceAliases.find(x=>x.id==='OPS/Глава 2.xhtml#top').offset,0);
});
test('FB2 nested reference IDs preserve their precise text position',async()=>{
 const b=await fb2('<section><p>Ссылка <a href="#n">1</a>.</p><p>До <strong id="n">Примечание.</strong> После.</p></section>');
 assert.equal(b.blocks[1].sourceAliases.find(x=>x.id==='n').offset,3);
 assert.equal(b.blocks[1].text,'До Примечание. После.');
});
test('previously imported current-presentation book is audited against its original without changing its anchors',async()=>{
 const original=strToU8('<FictionBook><body><section><title><p>Глава.</p></title><p>Пропущенный фрагмент.</p><p>Конец.</p></section></body></FictionBook>').buffer;
 const book={id:'legacy',original,fileName:'legacy.fb2',presentationVersion:1,blocks:[{id:'b0',type:'h2',text:'Глава.',html:'Глава.'},{id:'b1',type:'p',text:'Конец.',html:'Конец.'}],progress:{anchor:{block:1,offset:2},updatedAt:123},marks:[{anchor:{block:1,offset:1},changedAt:9}]};
 const before=structuredClone(book);let written;
 await upgradeBookPresentation(book,{saveBook:async b=>written=structuredClone(b)});
 assert.equal(book.sourceIntegrity,'different');assert.equal(written.sourceIntegrity,'different');
 assert.deepEqual(book.blocks,before.blocks);assert.deepEqual(book.progress,before.progress);assert.deepEqual(book.marks,before.marks);
 let writes=0;await upgradeBookPresentation(book,{saveBook:async()=>writes++});assert.equal(writes,0);
});
test('standalone empty source anchors resolve to the next visible block',async()=>{
 const b=await fb2('<section><p>До.</p><div id="n"></div><p>Примечание.</p><div id="end"></div></section>');
 const {findSourceAnchor}=await import('../reader/src/reading-features.js');
 assert.deepEqual(findSourceAnchor(b.blocks,'n'),{block:1,offset:0});
 assert.deepEqual(findSourceAnchor(b.blocks,'end'),{block:1,offset:'Примечание.'.length});
 assert.equal(b.blocks.map(b=>b.text).join(''),'До.Примечание.');
});
test('search returns exact source offsets, even after Unicode characters that expand under lowercasing',async()=>{
 const {searchBookText,findSourceAnchor}=await import('../reader/src/reading-features.js');
 const blocks=[{text:'İЯ Фраза [a] фраза',sourceId:'n',sourceAliases:[{id:'n',offset:3}]}];
 const result=searchBookText(blocks,'фраза');
 assert.equal(result.total,2);assert.equal(result.matches[0].offset,3);
 assert.equal(searchBookText(blocks,'[a]').total,1);
 assert.equal(searchBookText([{text:'слово '.repeat(100)}],'слово').total,100);
 assert.equal(searchBookText([{text:'слово '.repeat(100)}],'слово').matches.length,50);
 assert.deepEqual(findSourceAnchor(blocks,'n'),{block:0,offset:3});
});
test('source progress seeks inside long paragraphs and accounts for image blocks',async()=>{
 const {createSourceProgress}=await import('../reader/src/reading-features.js');
 const progress=createSourceProgress([{text:'abc'},{text:''},{text:'0123456789'}]);
 assert.equal(progress.length,14);
 assert.deepEqual(progress.anchorAt(3),{block:1,offset:0});
 assert.deepEqual(progress.anchorAt(9),{block:2,offset:5});
 assert.equal(progress.position({block:2,offset:5}),9);
 assert.deepEqual(progress.anchorAt(14),{block:2,offset:10});
});
