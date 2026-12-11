'use strict';
// Offline transform only. Does not connect to Cloudflare or write a ledger.
// The caller must hold the independently verified write freeze before extraction.
const {createHash}=require('node:crypto');
globalThis.TGSafety=require('../../safety.js');
globalThis.TGReminderHistory=require('../../../reminder-history.js');
const C=require('../../core.js'), kinds=new Set(C.kinds);
const sha=x=>createHash('sha256').update(x).digest('hex'), json=JSON.stringify, bytes=x=>Buffer.byteLength(x);
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function project({ state, receipts, expectedCursor, expectedLastOperation }){
 if(!state||!Array.isArray(receipts)||!Number.isSafeInteger(expectedCursor)||expectedCursor<0||
  state.version!==expectedCursor||state.last_op!==expectedLastOperation||receipts.length!==expectedCursor)
  throw Error('Frozen cursor or receipt count mismatch');
 for(let i=0;i<receipts.length;i++){
  const r=receipts[i];
  if(r.sequence!==i+1||typeof r.operation_id!=='string'||!r.operation_id||typeof r.body!=='string'||!hex64(r.payload_hash))
   throw Error('Legacy receipt metadata is inconsistent');
 }
 if((receipts.at(-1)?.operation_id??null)!==expectedLastOperation||new Set(receipts.map(r=>r.operation_id)).size!==receipts.length)
  throw Error('Legacy receipt sequence is inconsistent');
 const data=JSON.parse(state.data),versions=JSON.parse(state.versions);
 if(!versions||Array.isArray(versions)||typeof versions!=='object')throw Error('Invalid legacy versions');
 C.validate(data);
 const fields=[],records=new Map(),quoteKeys=[],unique=new Set();
 for(const [kind,value] of Object.entries(data)){
  if(['__proto__','constructor','prototype'].includes(kind))throw Error('Unsafe source field name');
  const collection=kinds.has(kind);
  fields.push([kind,collection,collection?null:value]);
  if(!collection)continue;
  if(!Array.isArray(value))throw Error('Invalid legacy collection');
  for(const row of value){
   const id=C.rid(row), key=C.key(kind,id), body=json(row);
   if(typeof id!=='string'||!id||id.length>250||records.has(key)||bytes(body)>1800000)throw Error('Unmigratable legacy record');
   records.set(key,[kind,id,0,body,records.size,1]);
   if(kind==='orders'){
    for(const [domain,raw] of [['x',row.quoteTransferId],['x',row.quoteDirectFingerprint],['c',row.quoteSourceCode],['o',row.code]]){
     if(!raw)continue;
     if(typeof raw!=='string')throw Error('Invalid order identity');
     const v=domain==='c'?raw.normalize('NFC').trim().toLocaleLowerCase('vi'):raw;
     const k=C.key(domain,v);
     if(unique.has(k))throw Error('Legacy order identity needs reconciliation');
     unique.add(k);quoteKeys.push([domain,v,id]);
    }
   }
  }
 }
 for(const [key,v] of Object.entries(versions)){
  const [kind,id]=JSON.parse(key);
  if(!kinds.has(kind)||typeof id!=='string'||!id||id.length>250||C.key(kind,id)!==key||!Number.isSafeInteger(v)||v<0||v===Number.MAX_SAFE_INTEGER)
   throw Error('Invalid legacy version');
  if(records.has(key)){const row=records.get(key);row[2]=v;row[5]=0;}
  else records.set(key,[kind,id,v,null,records.size,0]);
 }
 if(!Number.isSafeInteger((expectedCursor+1)*16384)||records.size>(expectedCursor+1)*16384||bytes(json(fields))>1800000)
  throw Error('Legacy snapshot exceeds safe transfer constraints');
 const root=sha(C.canonical({cursor:expectedCursor,data,versions,receipts}));
 return {cursor:expectedCursor,lastOperation:expectedLastOperation,root,fields,records:[...records.values()],quoteKeys,manifest:{rowCount:records.size,receiptCount:receipts.length}};
}
function verify(plan,{fields,ordered,quoteKeys,receipts}){
 const data=Object.create(null),versions=Object.create(null),seen=new Set();
 if(!C.same(fields,plan.fields))throw Error('Shadow fields disagree');
 for(const [k,a,v] of fields)data[k]=a?[]:v;
 let pos=0;
 for(const [kind,id,v,body,p,missing] of ordered){
  const k=C.key(kind,id);
  if(!kinds.has(kind)||seen.has(k)||p!==pos++||![0,1].includes(missing))throw Error('Shadow record order or version differs');
  seen.add(k);
  if(!missing)versions[k]=v;
  if(body!==null){
   const row=JSON.parse(body);if(C.rid(row)!==id||!Array.isArray(data[kind]))throw Error('Shadow row identity differs');data[kind].push(row);
  }
 }
 if(pos!==plan.manifest.rowCount||!C.same(quoteKeys.map(json).sort(),plan.quoteKeys.map(json).sort()))
  throw Error('Shadow record/key count disagrees');
 C.validate(data);
 const root=sha(C.canonical({cursor:plan.cursor,data,versions,receipts}));
 if(root!==plan.root)throw Error('Shadow content/receipts differ from frozen anchor');
 return {root,cursor:plan.cursor,rowCount:pos};
}
module.exports={project,verify};
