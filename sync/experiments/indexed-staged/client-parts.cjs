// Isolated client contract; not wired into the shipping Engine.
'use strict';
const enc=new TextEncoder(),len=value=>enc.encode(JSON.stringify(value)).byteLength;
async function plannedParts(op,{sha,byteLimit=30000,maxChanges=100,maxParts=128}){
 if(typeof sha!=='function'||!Array.isArray(op?.changes)||op.changes.length<1||op.changes.length>2000)throw Error('Invalid operation');
 const meta={schemaVersion:op.schemaVersion,deviceId:op.deviceId,operationId:op.operationId,occurredAt:op.occurredAt};
 let changes=[],rows=[],parts=[];
 for(const c of op.changes){
  if(changes.length&&(changes.length===maxChanges||len({...meta,n:parts.length,changes:[...changes,c]})>byteLimit)){
   parts.push({n:parts.length,changes});changes=[];
  }
  if(len({...meta,n:parts.length,changes:[c]})>byteLimit)throw Error('Một bản ghi vượt giới hạn phần; giữ nguyên hàng đợi');
  changes.push(c);
 }
 if(changes.length)parts.push({n:parts.length,changes});
 if(parts.length>maxParts)throw Error('Lô vượt giới hạn phần; giữ nguyên hàng đợi');
 for(const p of parts){const body={...meta,...p}; rows.push({body,hash:await sha(JSON.stringify(body))});}
 return {parts:rows,manifest:{...meta,rows:op.changes.length,hashes:rows.map(x=>x.hash)}};
}
async function stageOriginalOperation(op,{sha,send,byteLimit}){
 const {parts,manifest}=await plannedParts(op,{sha,byteLimit});
 const server=await send('status',{operationId:op.operationId,deviceId:op.deviceId});
 if(server.committed){if(server.hashes?.join('|')!==manifest.hashes.join('|'))throw Error('Biên nhận không khớp mã lô');return server;}
 const seen=new Map((server.received||[]).map(x=>[x.n,x.hash]));
 for(const {body,hash} of parts){
  if(seen.has(body.n)){if(seen.get(body.n)!==hash)throw Error('Phần đã gửi không khớp');continue;}
  const ack=await send('part',{...body,sha256:hash});
  if(ack.hash!==hash)throw Error('Phần chưa được xác nhận');
 }
 const receipt=await send('commit',manifest);
 if(!receipt.committed||receipt.hashes?.join('|')!==manifest.hashes.join('|'))throw Error('Lô chưa được xác nhận');
 // The caller must still pull and apply/confirm full receipt before clearing outbox.
 return receipt;
}
module.exports={plannedParts,stageOriginalOperation};
