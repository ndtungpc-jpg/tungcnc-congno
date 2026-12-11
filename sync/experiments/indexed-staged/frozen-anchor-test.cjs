'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{DatabaseSync}=require('node:sqlite'),{project,verify}=require('./frozen-anchor.cjs');
const json=JSON.stringify,h=x=>createHash('sha256').update(x).digest('hex');
const k=(a,b)=>json([a,b]);
const data=TGSafety.normalize({schemaVersion:2,revision:14,partners:[{id:'kh',name:'Khách giả',type:'customer'}],orders:[
 {id:'b',partnerId:'kh',amount:80156.25,code:'B',quoteTransferId:'test-x',quoteSourceCode:' BÁO-01 '},
 {id:'a',partnerId:'kh',amount:57000.125,code:'A'}],
 payments:[{id:'p',orderId:'b',partnerId:'kh',amount:23000.125}],audit:[],trash:[],recovery:[]});
const versions={[k('orders','a')]:1,[k('orders','b')]:4,[k('orders','deleted')]:9,[k('payments','p')]:1};
const receipts=Array.from({length:3},(_,i)=>({sequence:i+1,operation_id:'r'+i,payload_hash:h(String(i)),body:json({fixture:i})}));
const input={state:{version:3,last_op:'r2',data:json(data),versions:json(versions)},receipts,expectedCursor:3,expectedLastOperation:'r2'};
const plan=project(input),db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE rows(kind,id,v,body,p PRIMARY KEY,missing);CREATE TABLE idx(domain,val,owner,PRIMARY KEY(domain,val));');
for(const r of plan.records)db.prepare('INSERT INTO rows VALUES(?,?,?,?,?,?)').run(...r);
for(const r of plan.quoteKeys)db.prepare('INSERT INTO idx VALUES(?,?,?)').run(...r);
function read(n){const ordered=[],q=db.prepare('SELECT * FROM rows WHERE p>? ORDER BY p LIMIT ?');let p=-1;for(;;){const part=q.all(p,n);if(!part.length)break;for(const row of part){p=row.p;ordered.push(Object.values(row));}}
return {fields:plan.fields,ordered,quoteKeys:db.prepare('SELECT * FROM idx ORDER BY domain,val').all().map(r=>Object.values(r)),receipts};}
const a=verify(plan,read(2)),b=verify(plan,read(7));assert.deepEqual(a,b);assert.equal(a.root,plan.root);
assert.throws(()=>project({...input,expectedCursor:2}),/cursor/);
assert.throws(()=>project({...input,receipts:[...receipts.slice(0,-1),{...receipts[2],sequence:5}]}),/receipt metadata/);
const alteredReceipt=structuredClone(read(5));alteredReceipt.receipts[0].body='{}';assert.throws(()=>verify(plan,alteredReceipt),/receipts differ/);
const missingKey=read(5);missingKey.quoteKeys.pop();assert.throws(()=>verify(plan,missingKey),/key count/);
const d=structuredClone(data);d.orders[1].code=d.orders[0].code;
assert.throws(()=>project({...input,state:{...input.state,data:json(d)}}),/reconciliation|trùng/i);
db.prepare("UPDATE rows SET body=? WHERE id='p'").run(json({...data.payments[0],amount:23000.25}));
assert.throws(()=>verify(plan,read(5)),/receipts differ/);
console.log(JSON.stringify({pass:true,synthetic:true,anchoredCursor:3,rows:a.rowCount,receiptCount:3,readPageSizes:[2,7],detectsMissingKeysAndModifiedReceipts:true}));
