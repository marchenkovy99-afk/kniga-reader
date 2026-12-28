import {importBook,SOURCE_AUDIT_VERSION} from './importer.js';
import {PRESENTATION_VERSION} from './book-presentation.js';

// Whitespace is also source content: older imports could join two words.
const sourceText=blocks=>blocks.map(block=>block.text).join('');

/** Audit the actual original, including books imported by older versions.
 * Never replace incompatible synchronized source coordinates automatically. */
export async function upgradeBookPresentation(book,{saveBook}){
 const needsTextRepair=/\.txt$/i.test(book.fileName||'')&&book.blocks.some(block=>block.text.includes('\n')&&!block.html.includes('\n'));
 if((book.presentationVersion===PRESENTATION_VERSION&&book.sourceAuditVersion===SOURCE_AUDIT_VERSION&&!needsTextRepair)||!book.original||!book.fileName)return false;
 try{
  const parsed=await importBook(book.original,book.fileName);
  const compatible=parsed.blocks.length===book.blocks.length&&parsed.blocks.every((fresh,i)=>{
   const old=book.blocks[i];return fresh.text===old.text&&fresh.type===old.type&&(fresh.sourceId||null)===(old.sourceId||null);
  });
  const sourceIntegrity=sourceText(parsed.blocks)===sourceText(book.blocks)?'verified':'different';
  const blocks=compatible?book.blocks.map((old,i)=>({...old,html:parsed.blocks[i].html,presentation:parsed.blocks[i].presentation,...(parsed.blocks[i].sourceAliases?{sourceAliases:parsed.blocks[i].sourceAliases}:{})})):book.blocks;
  const audit={presentationVersion:PRESENTATION_VERSION,sourceAuditVersion:SOURCE_AUDIT_VERSION,sourceIntegrity};
  await saveBook({...book,blocks,...audit});
  // Assign local presentation/audit fields only: sync may have updated progress while saving.
  Object.assign(book,audit,{blocks});
  return compatible;
 }catch{return false;} // A legacy/corrupt original or storage failure must not stop reading.
}
