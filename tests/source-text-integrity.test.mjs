import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser} from '@xmldom/xmldom';
import {strToU8,zipSync} from 'fflate';
import {importBook} from '../reader/src/importer.js';
globalThis.DOMParser=DOMParser;
const fb2=s=>importBook(strToU8('<FictionBook><body>'+s+'</body></FictionBook>'),'qa.fb2');
const epub=s=>importBook(zipSync({
 'META-INF/container.xml':strToU8('<container><rootfile full-path="book.opf"/></container>'),
 'book.opf':strToU8('<package><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'),
 'c.xhtml':strToU8('<html><body>'+s+'</body></html>'),
}),'qa.epub');
test('FB2 preserves plain and mixed title text, including CDATA',async()=>{
 const b=await fb2('<section><title>Пролог <![CDATA[и начало]]><p>Первая часть</p> конец</title><p>Последняя строка.</p></section>');
 assert.equal(b.blocks[0].type,'h2');
 assert.equal(b.blocks[0].text.replace(/\s/g,''),'ПрологиначалоПерваячастьконец');
 assert.equal(b.blocks.at(-1).text,'Последняя строка.');
});
test('EPUB preserves mixed text, inline links, line breaks and CDATA around block elements',async()=>{
 const b=await epub('<div>Первое <em>слово</em> и <a href="#n">ссылка</a><br/> конец.<p>Абзац.</p><![CDATA[После абзаца.]]><span> Финал.</span></div><p id="n">Примечание.</p>');
 assert.equal(b.blocks.map(x=>x.text.replace(/\s/g,'')).join('|'),'Первоесловоиссылкаконец.|Абзац.|Послеабзаца.Финал.|Примечание.');
 assert.match(b.blocks[0].html,/<em>слово<\/em>/);
 assert.match(b.blocks[0].html,/data-note="c.xhtml#n"/);
 assert.match(b.blocks[0].html,/<br\/>/);
});
test('FB2 stanza retains direct text and CDATA instead of dropping them',async()=>{
 const b=await fb2('<poem><stanza>Вступление<v>Строка 1</v><![CDATA[Продолжение]]><v>Строка 2</v></stanza></poem>');
 assert.equal(b.blocks.map(x=>x.text.replace(/\s/g,'')).join(''),'ВступлениеСтрока1ПродолжениеСтрока2');
});
test('large accepted content is imported entirely, including the final sentinel',async()=>{
 const content=Array.from({length:4000},(_,i)=>'Абзац '+i+'. Текст.').join(' ');
 const b=await fb2('<p>'+content+'</p><p>НЕПОТЕРЯННЫЙ_КОНЕЦ</p>');
 assert.equal(b.blocks[0].text,content);
 assert.equal(b.blocks.at(-1).text,'НЕПОТЕРЯННЫЙ_КОНЕЦ');
});

test('unavailable image notice is allowed without sacrificing surrounding source text',async()=>{
 const b=await epub('<p>До<img src="missing.png"/>После</p><p>КОНЕЦ</p>');
 assert.equal(b.blocks[0].text,'До[Изображение недоступно]После');
 assert.equal(b.blocks[1].text,'КОНЕЦ');
});
test('mixed text does not duplicate the container anchor',async()=>{
 const b=await epub('<section id="s">Первая <em>строка</em><p>Абзац</p>Последняя <em>строка</em></section>');
 assert.equal(b.blocks.filter(x=>x.sourceId==='c.xhtml#s').length,1);
});
