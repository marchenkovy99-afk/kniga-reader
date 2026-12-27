import {sha256} from 'js-sha256';
import {restoreSettings,compareAnchors} from './anchors.js';
import {mergeMarks} from './sync-model.js';
import {mergeAnnotations} from './reading-features.js';
import {hasBoundary} from './document-model.js';

export const BACKUP_VERSION=3;
export const MAX_BACKUP_SIZE=130*1024*1024;
export const MAX_BACKUP_BOOKS=200;
const stamp=value=>Number.isFinite(Number(value))&&Number(value)>0?Number(value):0;
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const rows=value=>Array.isArray(value)?value:[];

/** Identity of synchronized UTF-16 block coordinates, independent of layout. */
export function coordinateSignature(blocks){
 const hash=sha256.create();for(const block of blocks)hash.update(JSON.stringify(block.text));
 return hash.hex();
}
export function validSourceAnchor(blocks,anchor){
  if(!Number.isInteger(anchor?.block)||anchor.block<0||anchor.block>=blocks.length||!Number.isInteger(anchor.offset)||anchor.offset<0||anchor.offset>blocks[anchor.block].text.length)return false;
 return anchor.offset===0||anchor.offset===blocks[anchor.block].text.length||hasBoundary(blocks[anchor.block],anchor.offset);
}
export function validateBackup(data){
 if(data?.format!=='kniga-backup'||![2,BACKUP_VERSION].includes(data.version)||!Array.isArray(data.books)||data.books.length>MAX_BACKUP_BOOKS)throw Error('Неверный формат или слишком много книг в архиве.');
 for(const item of data.books){
  if(!object(item)||typeof item.name!=='string'||item.name.length>500||!/[.](fb2|zip|fbz|epub|txt)$/i.test(item.name)||typeof item.file!=='string'||!item.file.length||item.file.length>Math.ceil(20*1024*1024/3)*4)throw Error('Недопустимый файл книги.');
  if(data.version===BACKUP_VERSION&&!/^[a-f0-9]{64}$/.test(item.sourceCoordinateHash||''))throw Error('В архиве отсутствует контрольная сумма структуры книги.');
 }
 return data;
}

/** Never replace newer local data. Record invalid/mismatched coordinates as
 * recoverable archive metadata instead of silently pointing into other text. */
export function mergeBackupProgress(blocks,local,archived,{compatible=true}={}){
 if(!object(archived))return {progress:local||null,recovery:false};
 if(!compatible)return {progress:local||null,recovery:true};
 const valid=anchor=>validSourceAnchor(blocks,anchor);
 const marks=rows(archived.marks),notes=rows(archived.annotations);
 const validMarks=compatible?marks.filter(mark=>valid(mark?.anchor)):[];
 const validNotes=compatible?notes.filter(note=>valid(note?.start)&&valid(note?.end)&&compareAnchors(note.start,note.end)<0):[];
 const goodAnchor=compatible&&valid(archived.anchor);
 const recovery=Boolean((archived.anchor&&!goodAnchor)||validMarks.length!==marks.length||validNotes.length!==notes.length);
 const old=object(local)?local:{},incoming={};
 if(goodAnchor)incoming.anchor={block:archived.anchor.block,offset:archived.anchor.offset};
 if(['reading','planned','finished'].includes(archived.status))incoming.status=archived.status;
 if(typeof archived.collection==='string')incoming.collection=archived.collection.slice(0,48);
 if(archived.coverImage===null||typeof archived.coverImage==='string'&&archived.coverImage.length<=180000&&/^data:image\/(?:png|jpe?g|webp|gif);base64,[a-z\d+/=\s]+$/i.test(archived.coverImage))incoming.coverImage=archived.coverImage;
 if(object(archived.bookSettings))incoming.bookSettings=restoreSettings(archived.bookSettings);
 if(stamp(archived.appearanceUpdatedAt))incoming.appearanceUpdatedAt=stamp(archived.appearanceUpdatedAt);
 const newer=!local||stamp(archived.updatedAt)>stamp(old.updatedAt);
 // An absent or invalid incoming anchor must not erase a valid local anchor.
 const merged={...old,...(newer?incoming:{}),marks:mergeMarks(rows(old.marks),validMarks),annotations:mergeAnnotations(rows(old.annotations),validNotes),updatedAt:Math.max(stamp(old.updatedAt),newer?stamp(archived.updatedAt):0)};
 if(!local&&!Object.keys(incoming).length&&!merged.marks.length&&!merged.annotations.length)return {progress:null,recovery};
 return {progress:merged,recovery};
}
export function backupAppearance(item){
 const value=object(item?.appearance)?item.appearance:item?.progress?.bookSettings?{settings:item.progress.bookSettings,updatedAt:item.progress.appearanceUpdatedAt}:null;
 return object(value?.settings)?{settings:restoreSettings(value.settings),updatedAt:stamp(value.updatedAt)}:null;
}
