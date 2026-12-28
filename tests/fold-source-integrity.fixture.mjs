import {zipSync,strToU8} from 'fflate';
import {importBook} from '../reader/src/importer.js';
import {paginate,applyTypography} from '../reader/src/pagination.js';
import {assertPageIntegrity} from '../reader/src/page-integrity.js';
import {visibleContentFits} from '../reader/src/pagination-geometry.js';
import {compareAnchors,pageForAnchor,defaults} from '../reader/src/anchors.js';
const sizes=[[390,790],[790,390],[688,856],[856,688]];
const prose='В этом испытательном абзаце есть длинные слова, тире — и символы № 17, е́, 👋🏽. ';
const long=prose.repeat(45),middle='Таблица не должна исчезнуть.',end='КОНЕЦ_ТЕСТОВОЙ_КНИГИ';
const fb2=strToU8(`<FictionBook><body><section><title>Пролог<p>Глава 1</p></title><p>${long}</p><p><emphasis>Выделение</emphasis> <![CDATA[после выделения.]]></p><table><tr><td>${middle}</td></tr></table><poem><stanza><v>Строка А</v><v>Строка Б</v></stanza></poem><p>${end}</p></section></body></FictionBook>`);
const epub=zipSync({
 'META-INF/container.xml':strToU8('<container><rootfile full-path="book.opf"/></container>'),
 'book.opf':strToU8('<package><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/><item id="n" href="notes.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>'),
 'c.xhtml':strToU8(`<html><body><h1>Пролог</h1><p>${long}</p><div>До <em>выделения</em><p>Абзац.</p><![CDATA[После абзаца.]]></div><table><tr><td>${middle}</td></tr></table><p>Формула: <math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi><mo>+</mo><mn>8</mn></math>. <a href="notes.xhtml#n">Примечание</a>.</p><p>${end}</p></body></html>`),
 'notes.xhtml':strToU8('<html><body><p id="n">ПОЛНЫЙ_ТЕКСТ_СНОСКИ: всё на месте.</p></body></html>')
});
const settings={...defaults,fontSize:22,lineHeight:1.2,margin:14,hyphens:true};
const report=document.querySelector('#results'),results=[];
const check=(condition,message)=>{if(!condition)throw Error(message);};
for(const [format,bytes] of [['fb2',fb2],['epub',epub]]){
 const book=await importBook(bytes,`fold.${format}`),expected=book.blocks.map(b=>b.text).join('');
 check(expected.includes(long),'long paragraph corrupted at import');
 const original=format==='fb2'?['ПрологГлава 1',long,'Выделение после выделения.',middle,'Строка АСтрока Б',end].join(''):['Пролог',long,'До выделения','Абзац.','После абзаца.',middle,'Формула: x+8. Примечание.',end,'ПОЛНЫЙ_ТЕКСТ_СНОСКИ: всё на месте.'].join('');
 check(expected===original,'imported text differs from original fixture: '+format);
 const anchor={block:book.blocks.findIndex(b=>b.text===long),offset:long.indexOf('№',750)};
 for(const [width,height] of sizes){
  for(const fontSize of [22,38]){
   const config={width,height,settings:{...settings,fontSize}};
   try{
    const pages=await paginate(book.blocks,config);assertPageIntegrity(book.blocks,pages);
    let joined='';
    for(const [i,page] of pages.entries()){
     const el=document.createElement('div');el.className='book-text qa-page';el.dataset.engine='dom';
     Object.assign(el.style,{width:`${width}px`,height:`${height}px`});
     applyTypography(el,config.settings,width);el.innerHTML=page.html;document.querySelector('#preview').append(el);
     check(visibleContentFits(el),`page ${i+1} clips glyphs`);
     joined+=el.textContent;el.remove();
    }
    check(joined===expected,'page text is incomplete, reordered or repeated');
    const page=pages[pageForAnchor(pages,anchor)];
    check(compareAnchors(page.start,anchor)<=0&&compareAnchors(page.end,anchor)>0,'restored anchor is outside the visible page');
    results.push({format,width,height,fontSize,pages:pages.length,characters:joined.length,status:'PASS'});
   }catch(error){results.push({format,width,height,fontSize,status:'FAIL',error:error.message});}
   report.textContent=JSON.stringify(results,null,2);
  }
 }
}
document.body.dataset.result=results.every(r=>r.status==='PASS')?'pass':'fail';
