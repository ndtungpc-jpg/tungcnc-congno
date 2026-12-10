'use strict';
// Synthetic-only release rehearsal. No secrets, endpoints, or real ledger inputs.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
globalThis.TGSafety=require('../../safety.js');globalThis.TGReminderHistory=require('../../../reminder-history.js');const C=require('../../core.js');
const P='ex261209_ix3_',db=new DatabaseSync(':memory:'),H=x=>crypto.createHash('sha256').update(x).digest('hex'),js=JSON.stringify;
for(const f of ['runtime-schema.sql','runtime-snapshot.sql','cutover-gate.sql'])db.exec(fs.readFileSync(path.join(__dirname,f),'utf8').replaceAll('ex261209_ix2_',P));
const one=(q,...p)=>db.prepare(q).get(...p),all=(q,...p)=>db.prepare(q).all(...p),run=(q,...p)=>db.prepare(q).run(...p);
const opRow=(kind,id,baseVersion,payload)=>({kind,id,baseVersion,payload});
const old=TGSafety.normalize({partners:[{id:'customer',type:'customer',name:'Dữ liệu giả lập'}],orders:[],payments:[],revision:3});
function order(i,prefix,repeat){return {id:prefix+i,partnerId:'customer',amount:100000.25+i,date:'2026-12-01',code:prefix+i,title:'Giả lập '+i,note:'Gỗ NFC ơư 🪵 '.repeat(repeat)};}
for(let i=0;i<685;i++){
 const o=order(i,'legacy-',57);old.orders.push(o);old.audit.push({id:'old-a-'+i,at:'2026-12-01T00:00:00Z',action:'create',kind:'orders',recordId:o.id,after:o});
}
C.validate(old);
const v={...C.initialVersions(old),[C.key('orders','deleted-legacy')]:4};
const sourceBytes=Buffer.byteLength(js(old))+Buffer.byteLength(js(v));
assert(sourceBytes>=1650000&&sourceBytes<=1920000,`fixture legacy bytes ${sourceBytes}`);
const oldReceipts=Array.from({length:3},(_,i)=>({seq:i+1,operation_id:'old-'+(i+1),body:js({archive:'old-'+(i+1)}),payload_hash:H('fixture-'+i)}));
for(const r of oldReceipts)run(`INSERT INTO ${P}demo_legacy_log VALUES(?,?,?,?)`,r.seq,r.operation_id,r.body,r.payload_hash);
const seedRoot=H(js({old,v,receipts:oldReceipts}));
run(`INSERT INTO ${P}demo_legacy_state VALUES(1,3,?,?,?,?)`,js(old),js(v),'old-3',seedRoot);
const fields=Object.entries(old).map(([k,x])=>[k,C.kinds.includes(k),C.kinds.includes(k)?null:x]);
const expectedRows=new Set([...Object.keys(C.records(old)),...Object.keys(v)]).size;
const archiveRoot=H(C.canonical({data:old,versions:v,receipts:oldReceipts.map(r=>Object.values(r))}));
const frozen=()=>run(`UPDATE ${P}cutover SET phase='frozen',pinned_seq=?,pinned_root=?,archive_root=?,archived_rows=?,epoch=epoch+1`,3,seedRoot,archiveRoot,expectedRows);
db.exec('SAVEPOINT stale');
run(`UPDATE ${P}demo_legacy_state SET seq=4,source_root=?`,H('actual source moved'));
assert.throws(frozen,/changed since archive/);
db.exec('ROLLBACK TO stale; RELEASE stale');
frozen();
assert.throws(()=>run(`UPDATE ${P}demo_legacy_state SET seq=4`),/legacy writes locked/);
assert.throws(()=>run(`INSERT INTO ${P}demo_legacy_log VALUES(4,'other','{}','x')`),/legacy receipts locked/);
const activate=(a,b)=>run(`UPDATE ${P}cutover SET phase='indexed',replica_a=?,replica_b=?,epoch=epoch+1`,a,b);
assert.throws(()=>activate(archiveRoot,archiveRoot),/not reconciled/);
db.exec('BEGIN');
const arr=C.records(old);
let pos=0;
for(const k of new Set([...Object.keys(arr),...Object.keys(v)])){
 const [kind,id]=JSON.parse(k),body=arr[k]?js(arr[k]):null;
 run(`INSERT INTO ${P}record VALUES(?,?,?,?)`,kind,id,v[k]??0,body);
 run(`INSERT INTO ${P}ordering VALUES(?,?,?,?)`,kind,id,pos++,Object.hasOwn(v,k)?0:1);
 if(kind==='orders'&&arr[k]?.code)run(`INSERT INTO ${P}quote_key VALUES('o',?,?)`,arr[k].code,id);
}
run(`INSERT INTO ${P}snapshot_meta VALUES(1,?)`,js(fields));db.exec('COMMIT');
function rebuild(pageSize=24){
 const data={},versions={};for(const [k,n,x] of fields)data[k]=n?[]:x;
 let last=-1;for(;;){
  const rows=all(`SELECT o.pos,o.kind,o.id,o.missing_version,r.v,r.body FROM ${P}ordering o JOIN ${P}record r ON r.kind=o.kind AND r.id=o.id WHERE o.pos>? ORDER BY o.pos LIMIT ?`,last,pageSize);
  if(!rows.length)break;
  for(const r of rows){last=r.pos;if(!r.missing_version)versions[C.key(r.kind,r.id)]=r.v;if(r.body)(data[r.kind]??=[]).push(JSON.parse(r.body));}
 }
 C.validate(data);return {data,versions};
}
const preA=rebuild(17),preB=rebuild(24);
const liveArchived=()=>all(`SELECT seq,operation_id,body,payload_hash FROM ${P}demo_legacy_log ORDER BY seq`).map(r=>Object.values(r));
const hashArchive=r=>H(C.canonical({...r,receipts:liveArchived()}));
assert.equal(hashArchive(preA),archiveRoot);assert.equal(hashArchive(preB),archiveRoot);
assert.throws(()=>activate(archiveRoot,H('conflict')),/not reconciled/);
activate(archiveRoot,archiveRoot);
function staged(op,changes){
 const hashes=[];let rows=[],seq=0;
 function push(arr){
  const body=js(arr),projection=js(arr.map(c=>({kind:c.kind,id:c.id,base:c.baseVersion,payload:c.payload,normalizedQuoteCode:c.payload?.quoteSourceCode?.normalize('NFC').trim().toLocaleLowerCase('vi')})));
  const h=H(body);assert(Buffer.byteLength(body)<=30000);hashes.push(h);
  run(`INSERT INTO ${P}part(op,n,hash,projection,body) VALUES(?,?,?,?,?)`,op,seq++,h,projection,body);
 }
 for(const c of changes){
  if(Buffer.byteLength(js([...rows,c]))>30000){assert(rows.length);push(rows);rows=[];}
  rows.push(c);
 }
 if(rows.length)push(rows);
 return [op,hashes.length,changes.length,js(hashes)];
}
const changes=[];
for(let i=0;i<380;i++){
 const o=order(i,'new-',42);changes.push(opRow('orders',o.id,0,o));
 const id='new-a-'+i;changes.push(opRow('audit',id,0,{id,at:'2026-12-10T00:00:00Z',action:'create',kind:'orders',recordId:o.id,after:o}));
}
const add=(kind,id,x)=>changes.push(opRow(kind,id,0,{id,...x}));
for(const [n,o] of ['new-0','legacy-0'].entries())add('payments','ng-'+n,{orderId:o,amount:30000.125,date:'2026-12-10',method:'Chuyển khoản',paymentGroupId:'group',paymentGroupSize:2});
add('reminderEvents','ev-src',{partnerId:'customer',kind:'export',type:'copy',at:'2026-12-10T00:00:00Z'});
add('reminderEvents','ev-done',{partnerId:'customer',kind:'sent',exportId:'ev-src',at:'2026-12-10T00:00:00Z'});
const requestBytes=Buffer.byteLength(js(changes)),largestChange=changes.reduce((m,c)=>Math.max(m,Buffer.byteLength(js(c))),0);
assert(requestBytes>613961&&requestBytes<=900000,`fixture op bytes ${requestBytes}`);
const txn='stable-excel-operation';
run(`INSERT INTO ${P}job VALUES(?,?,?,?)`,txn,'device-a','2026-12-10T00:00:00Z',1);
const [id,parts,count,manifest]=staged(txn,changes);
assert.throws(()=>run(`INSERT INTO ${P}receipt VALUES(?,?,?,?,?)`,id,4,parts,count+1,manifest),/incomplete batch/);
assert.equal(one(`SELECT seq FROM ${P}head`).seq,3);
assert.equal(one(`SELECT COUNT(*) n FROM ${P}receipt`).n,0);
run(`INSERT INTO ${P}receipt VALUES(?,?,?,?,?)`,id,4,parts,count,manifest);
assert.equal(run(`INSERT OR IGNORE INTO ${P}receipt VALUES(?,?,?,?,?)`,id,4,parts,count,manifest).changes,0);
const afterA=rebuild(19);assert(C.same(afterA.data,C.apply(old,changes)));assert(C.same(afterA.versions,{...v,...Object.fromEntries(changes.map(c=>[C.key(c.kind,c.id),1]))}));
assert(Buffer.byteLength(js(afterA.data))>2000000,'old single-row storage must be incompatible with rollback');
run(`UPDATE ${P}cutover SET phase='recovery',epoch=epoch+1`);
assert.throws(()=>run(`UPDATE ${P}demo_legacy_state SET seq=4`),/legacy writes locked/);
assert.throws(()=>activate(archiveRoot,archiveRoot),/freshly reconciled/);
assert.throws(()=>run(`INSERT INTO ${P}receipt VALUES('other',5,1,1,'["n"]')`),/indexed writes locked/);
// Recover independently from the immutable archive plus the signed/reconciled receipt portions; not from shadow records.
let replay={data:JSON.parse(one(`SELECT body FROM ${P}demo_legacy_state`).body),versions:JSON.parse(one(`SELECT versions FROM ${P}demo_legacy_state`).versions)},cursor=3;
for(const r of all(`SELECT * FROM ${P}receipt ORDER BY seq`)){
 assert.equal(r.seq,++cursor);const pieces=all(`SELECT n,hash,body FROM ${P}part WHERE op=? ORDER BY n`,r.op);
 assert.equal(pieces.length,r.expected_parts);assert.deepEqual(pieces.map((x,i)=>{assert.equal(x.n,i);assert.equal(x.hash,H(x.body));return x.hash}),JSON.parse(r.manifest));
 const payload=pieces.flatMap(x=>JSON.parse(x.body));assert.equal(payload.length,r.expected_rows);
 for(const x of payload){const k=C.key(x.kind,x.id);assert.equal(replay.versions[k]||0,x.baseVersion);replay.versions[k]=x.baseVersion+1;}
 replay.data=C.apply(replay.data,payload);
}
assert.equal(cursor,4);C.validate(replay.data);const afterB=rebuild(27);assert(C.same(replay,afterB));
const recoveryRoot=hashArchive(replay);activate(recoveryRoot,hashArchive(afterB));
assert.equal(one(`SELECT seq FROM ${P}head`).seq,4);
assert.equal(one(`SELECT phase FROM ${P}cutover`).phase,'indexed');
assert.deepEqual(liveArchived(),oldReceipts.map(r=>Object.values(r)));
console.log(JSON.stringify({pass:true,sourceBytes,requestBytes,largestChange,parts,orders:afterB.data.orders.length,oldReceipts:oldReceipts.length,newReceipts:1,rollbackPreservesRecordVersions:true,staleBackupRejected:true,totals:C.summary(afterB.data)}));
