// Fabricated legacy archive only. No connection, CLI import, restore to a real device, or deployment.
'use strict';
const {DatabaseSync}=require('node:sqlite'),{createHash}=require('node:crypto'),assert=require('node:assert/strict'),{readFileSync}=require('node:fs'),path=require('node:path');
const C=require('../../core.js'),j=JSON.stringify,H=x=>createHash('sha256').update(x).digest('hex');
const scope='ex261209_ix2_';
function backupProof(legacy){
 const {state,receipts}=legacy;
 if(!state||!Number.isSafeInteger(state.version)||state.version<0||!Array.isArray(receipts)||receipts.length!==state.version)throw Error('Invalid backup head');
 const list=receipts.map((r,i)=>{
  if(r.sequence!==i+1||typeof r.id!=='string'||!r.id||typeof r.body!=='string'||typeof r.payload_hash!=='string')throw Error('Invalid backup receipt sequence');
  return {sequence:r.sequence,hash:H(j(r)),id:r.id};
 });
 if(state.version&&state.last_op!==receipts.at(-1).id)throw Error('Invalid last receipt pointer');
 return {cursor:state.version,stateRoot:H(j(state)),receiptRoot:H(j(list)),count:list.length};
}
function migrate(db,legacy,proof){
 assert.deepEqual(backupProof(legacy),proof);
 const source=JSON.parse(legacy.state.data),versions=JSON.parse(legacy.state.versions),position=new Map(),byKey=new Map();
 const fields=Object.entries(source).map(([k,v])=>[k,C.kinds.includes(k),C.kinds.includes(k)?null:v]);
 for(const [k,n] of fields)if(n){
  for(const r of source[k]){
   const id=C.rid(r),key=C.key(k,id);
   if(typeof id!=='string'||!id||byKey.has(key))throw Error('Invalid or duplicated legacy key');
   byKey.set(key,{kind:k,id,body:j(r),pos:byKey.size});
  }
 }
 for(const [key,v] of Object.entries(versions)){
  const [kind,id]=JSON.parse(key);
  if(C.key(kind,id)!==key||typeof id!=='string'||!id||!C.kinds.includes(kind)||!Number.isSafeInteger(v)||v<0)throw Error('Invalid legacy version');
  if(!byKey.has(key))byKey.set(key,{kind,id,body:null,pos:byKey.size});
 }
 db.exec('BEGIN');
 try{
  assert.equal(db.prepare(`SELECT count(*) n FROM ${scope}record`).get().n,0);
  db.prepare(`INSERT INTO ${scope}snapshot_meta VALUES(1,?)`).run(j(fields));
  const put=db.prepare(`INSERT INTO ${scope}record VALUES(?,?,?,?)`),loc=db.prepare(`INSERT INTO ${scope}ordering VALUES(?,?,?,?)`),quote=db.prepare(`INSERT INTO ${scope}quote_key VALUES(?,?,?)`);
  for(const [key,r] of byKey){
   const has=Object.hasOwn(versions,key);
   put.run(r.kind,r.id,versions[key]??0,r.body);loc.run(r.kind,r.id,r.pos,has?0:1);position.set(key,r.pos);
   if(r.kind==='orders'&&r.body){const o=JSON.parse(r.body);
    if(o.quoteTransferId)quote.run('x',o.quoteTransferId,r.id);
    if(o.quoteDirectFingerprint)quote.run('x',o.quoteDirectFingerprint,r.id);
    if(o.code)quote.run('o',o.code,r.id);
    if(o.quoteSourceCode)quote.run('c',o.quoteSourceCode.normalize('NFC').trim().toLocaleLowerCase('vi'),r.id);
   }
  }
  db.prepare(`UPDATE ${scope}head SET seq=? WHERE key=1`).run(proof.cursor);
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 return position;
}
function recoverPages(db){
 const fields=JSON.parse(db.prepare(`SELECT fields FROM ${scope}snapshot_meta`).get().fields),data={},versions={},rows=[];
 for(const [k,arr,v]of fields)data[k]=arr?[]:v;
 let after=-1;for(;;){
  const page=db.prepare(`SELECT o.pos,o.kind,o.id,o.missing_version,r.v,r.body FROM ${scope}ordering o JOIN ${scope}record r ON r.kind=o.kind AND r.id=o.id WHERE o.pos>? ORDER BY o.pos LIMIT 3`).all(after);
  if(!page.length)break;rows.push(H(j(page)));
  for(const r of page){after=r.pos;if(r.body!==null)data[r.kind].push(JSON.parse(r.body));if(!r.missing_version)versions[C.key(r.kind,r.id)]=r.v;}
 }
 return {data,versions,root:H(j(rows))};
}
const before={schemaVersion:2,revision:19,partners:[{id:'c',type:'customer',name:'Giả lập'}],orders:[
 {id:'first-z',partnerId:'c',amount:280001.25,quoteSourceCode:'  Thử 01 '},
 {id:'then-a',partnerId:'c',amount:152003.125}],payments:[{id:'p1',orderId:'first-z',amount:100000.125}],audit:[],recovery:[],trash:[],excelImports:[],reminderEvents:[]};
const vv={...C.initialVersions(before),[C.key('orders','deleted')]:9};delete vv[C.key('orders','then-a')];
const receipts=Array.from({length:3},(_,i)=>({sequence:i+1,id:'old-'+i,body:j({legacy:'old-'+i}),payload_hash:H('historical bytes '+i),device_id:'synthetic'}));
const old={state:{version:3,data:j(before),versions:j(vv),last_op:'old-2'},receipts};const proof=backupProof(old);
const db=new DatabaseSync(':memory:');for(const file of ['runtime-schema.sql','runtime-snapshot.sql'])db.exec(readFileSync(path.join(__dirname,file),'utf8'));
const tampered=structuredClone(old);tampered.receipts[1].body='altered';
assert.throws(()=>migrate(db,tampered,proof));assert.equal(db.prepare(`SELECT count(*) n FROM ${scope}record`).get().n,0);
migrate(db,old,proof);
const one=recoverPages(db),two=recoverPages(db);
assert.equal(j(one.data),j(before));assert.deepEqual(one.versions,vv);assert.deepEqual(two,one);
assert.equal(db.prepare(`SELECT owner FROM ${scope}quote_key WHERE key='thử 01'`).get().owner,'first-z');
assert.equal(backupProof(old).receiptRoot,proof.receiptRoot);
assert.equal(C.summary(one.data).receivable,C.summary(before).receivable);
console.log(j({pass:true,legacyCursor:proof.cursor,receiptArchivePreserved:true,pagesMatchTwoReaders:true,versionsAndExactMoney:true,corruptArchiveRejected:true}));
