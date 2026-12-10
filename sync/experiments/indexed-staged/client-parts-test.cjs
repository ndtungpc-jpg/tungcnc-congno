const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{plannedParts,stageOriginalOperation}=require('./client-parts.cjs');
const sha=s=>createHash('sha256').update(s).digest('hex');
(async()=>{
const op={operationId:'unchanged',deviceId:'pc',schemaVersion:1,occurredAt:'t',changes:Array.from({length:550},(_,i)=>({kind:'orders',id:''+i,baseVersion:0,payload:{id:''+i,details:'Vân gỗ 🪵 Việt Nam '.repeat(75)}}))};
const before=JSON.stringify(op), plan=await plannedParts(op,{sha});let saved=new Map(),receipt=null,networkDrop=true,posted=0;
const send=async(mode,body)=>{
 if(mode==='status')return receipt||{received:[...saved].map(([n,hash])=>({n,hash}))};
 if(mode==='part'){
  assert.equal(body.operationId,op.operationId);assert.equal(body.deviceId,op.deviceId);posted++;
  saved.set(body.n,body.sha256);
  if(networkDrop&&posted===2)throw Error('lost ack');
  return {hash:body.sha256};
 }
 assert.equal(saved.size,plan.parts.length);
 if(receipt)throw Error('recommitted');
 return receipt={committed:true,seq:4,hashes:body.hashes};
};
assert.deepEqual(plan.parts.flatMap(x=>x.body.changes),op.changes);
assert.equal(JSON.stringify(op),before);
await assert.rejects(stageOriginalOperation(op,{sha,send}),/lost ack/);
networkDrop=false;
assert.equal((await stageOriginalOperation(op,{sha,send})).seq,4);
assert.equal((await stageOriginalOperation(op,{sha,send})).seq,4);
assert.equal(posted,plan.parts.length);
assert.equal(JSON.stringify(op),before);
await assert.rejects(plannedParts({...op,changes:[{payload:'á'.repeat(30000)}]},{sha}),/vượt/);
console.log('PASS deterministic UTF-8 batches, unchanged operation ID, no repeat after lost acknowledgements');
})().catch(e=>{console.error(e);process.exitCode=1;});
