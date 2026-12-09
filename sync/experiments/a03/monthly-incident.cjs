'use strict';
// Annual growth acceptance for the existing per-record design model, not a production deployment.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{Ledger,checkpoint,restore}=require('./model.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'tg-monthly-growth-'));try{
 const s=new Ledger(path.join(root,'synthetic.sqlite'));
 const name='Mẫu tổng hợp CNC · gỗ ơư 🪵',partner={id:'customer-01',type:'customer',name};
 s.bootstrap([{kind:'partners',id:partner.id,payload:partner}]);
 let gross=0,received=0,maxBytes=0;
 for(let month=1;month<=12;month++){
  const changes=[],day='2026-'+String(month).padStart(2,'0')+'-15';
  for(let no=1;no<=350;no++){
    const id='month-'+month+'-order-'+no;
    const order={id,partnerId:partner.id,title:name,code:id,amount:2500000+no,created:day,details:'Vách đứng · Số đo mẫu '+('450×2670 mm, veneer '.repeat(27))};
    const a={id:'audit-'+id,at:day+'T00:00:00Z',action:'create',kind:'orders',recordId:id,before:null,after:order};
    const actual={id:'pay-'+id,orderId:id,amount:700000,date:day,method:'Chuyển khoản'};
    changes.push({kind:'orders',id,base:0,payload:order},{kind:'audit',id:a.id,base:0,payload:a},{kind:'payments',id:actual.id,base:0,payload:actual});
    gross+=order.amount;received+=actual.amount;
  }
  const op={id:'month-'+month,changes};maxBytes=Math.max(maxBytes,Buffer.byteLength(JSON.stringify(op)));
  const ack=s.apply(op),retry=s.apply(op);
  assert.equal(retry.duplicate,true);assert.equal(retry.sequence,ack.sequence);assert.equal(s.totals().receivable,gross-received);assert.equal(s.totals().received,received);
 }
 const rootHash=s.root(),cpDir=path.join(root,'pages');
 const m=checkpoint(s,cpDir,['PC-fixture','S24-fixture']);
 const pc=restore(cpDir,path.join(root,'pc.sqlite')).ledger;const phone=restore(cpDir,path.join(root,'s24.sqlite')).ledger;
 for(const r of [pc,phone]){assert.equal(r.root(),rootHash);assert.deepEqual(r.totals(),s.totals());}
 assert(m.pages.length>1);assert.equal(m.version,2);
 const discarded=fs.readFileSync(path.join(cpDir,m.technical.operations[1].name));fs.appendFileSync(path.join(cpDir,m.technical.operations[1].name),'\n');
 assert.throws(()=>restore(cpDir,path.join(root,'tampered.sqlite')),/page hash/);fs.writeFileSync(path.join(cpDir,m.technical.operations[1].name),discarded);
 console.log(JSON.stringify({synthetic:true,months:12,orders:4200,payments:4200,maxRequestBytes:maxBytes,checkpointPages:m.pages.length,sameHashOnTwoRestores:true,retryNoDuplicate:true,totals:s.totals()},null,2));
 for(const r of [pc,phone,s])r.db.close();
}finally{fs.rmSync(root,{recursive:true,force:true});}
