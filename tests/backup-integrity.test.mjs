import test from 'node:test';
import assert from 'node:assert/strict';
import {coordinateSignature,mergeBackupProgress,validateBackup,backupAppearance} from '../reader/src/backup.js';
const blocks=[{text:'Начало.'},{text:'Другая строка.'}];
const mark={anchor:{block:0,offset:2},changedAt:10,label:'Закладка'};
const note={id:'n',start:{block:1,offset:0},end:{block:1,offset:6},text:'Другая',note:'Текст',changedAt:10};
test('source coordinate signature detects split blocks even when full text matches',()=>{
 assert.notEqual(coordinateSignature(blocks),coordinateSignature([{text:'Начало.Другая строка.'}]));
 assert.equal(coordinateSignature(blocks),coordinateSignature(blocks.map(b=>({...b,html:'not hashed'}))));
});
test('restoring an existing book merges missing notes and keeps newer position and tombstones',()=>{
 const local={anchor:{block:1,offset:4},updatedAt:100,marks:[{...mark,changedAt:90,deleted:true}],status:'finished'};
 const saved={anchor:{block:0,offset:1},updatedAt:20,marks:[mark],annotations:[note],status:'reading'};
 const r=mergeBackupProgress(blocks,local,saved);
 assert.deepEqual(r.progress.anchor,local.anchor);assert.equal(r.progress.status,'finished');
 assert.equal(r.progress.marks[0].deleted,true);assert.equal(r.progress.annotations[0].note,'Текст');assert.equal(r.recovery,false);
});
test('different source coordinates keep original archived annotations recoverable without applying them',()=>{
 const local={anchor:{block:1,offset:4},updatedAt:100};
 const r=mergeBackupProgress(blocks,local,{anchor:{block:0,offset:1},updatedAt:200,marks:[mark],annotations:[note]},{compatible:false});
 assert.ok(r.recovery);assert.deepEqual(r.progress.anchor,local.anchor);assert.deepEqual(r.progress,local);
});
test('malformed endpoints and out-of-range bookmarks do not corrupt restored reader',()=>{
 const r=mergeBackupProgress(blocks,null,{anchor:{block:9,offset:0},updatedAt:100,marks:[{anchor:{block:1,offset:999}}],annotations:[{...note,end:{block:1,offset:0}}]});
 assert.equal(r.progress,null);assert.ok(r.recovery);
});
test('new backups require coordinate signatures, older format remains readable',()=>{
 const data={format:'kniga-backup',version:2,books:[{name:'a.fb2',file:'AQID'}]};
 assert.equal(validateBackup(data),data);assert.throws(()=>validateBackup({...data,version:3}),/контрольная сумма/);
 data.books[0].sourceCoordinateHash=coordinateSignature(blocks);assert.equal(validateBackup({...data,version:3}).version,3);
});
test('per-book typography restores from independent data rather than progress timestamp',()=>{
 const a=backupAppearance({appearance:{settings:{fontSize:31,paragraphSpacingVersion:1},updatedAt:5},progress:{bookSettings:{fontSize:12},appearanceUpdatedAt:100}});
 assert.equal(a.settings.fontSize,31);assert.equal(a.updatedAt,5);
});

test('backup offsets cannot split a combining character or emoji',()=>{
 const source=[{text:'е\u0308😀'}];
 const r=mergeBackupProgress(source,null,{anchor:{block:0,offset:1},updatedAt:10,marks:[{anchor:{block:0,offset:3},changedAt:1}]});
 assert.equal(r.progress,null);assert.ok(r.recovery);
});
