'use strict';
const {Miniflare}=require('miniflare'),{indexedDB}=require('fake-indexeddb'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const switchTest=process.env.TG_SWITCH_TEST==='1';
const root=path.resolve(__dirname,'../../..'),origin=switchTest?'https://test-monthly-excel-sync-rehe.tungcnc-congno.pages.dev':'https://tungcnc-congno.pages.dev',api=switchTest?'https://tungcnc-sync-ex261209-rehearsal.fixture.workers.dev':'https://indexed-rehearsal.invalid';
global.TGSafety=require(root+'/sync/safety.js');global.TGReminderHistory=require(root+'/reminder-history.js');const C=global.TGSyncCore=require(root+'/sync/core.js');
global.TGSyncReview=require(root+'/sync/reconcile.js');const Engine=require(root+'/sync/engine.js');
const mf=new Miniflare({modules:true,modulesRoot:root,modulesRules:[{type:'ESModule',include:['sync/worker.js'],fallthrough:true}],scriptPath:__dirname+'/runtime-entry.mjs',compatibilityDate:'2025-07-18',d1Databases:{DB:'only-e2e-synthetic'},bindings:{PUBLIC_INITIAL_BOOTSTRAP:'disabled',TG_INDEXED_REHEARSAL:'true',...(switchTest?{PAIRING_ORIGIN:origin,TG_SWITCH_REHEARSAL:'true'}:{})}});
const read=(db,k)=>new Promise((resolve,reject)=>{const req=db.transaction('s').objectStore('s').get(k);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});
const put=(db,k,v)=>new Promise((resolve,reject)=>{const t=db.transaction('s','readwrite');t.objectStore('s').put(v,k);t.oncomplete=()=>resolve();t.onerror=()=>reject(t.error);});
const open=n=>new Promise((resolve,reject)=>{const q=indexedDB.open(n,1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
function queries(s){
 const out=[];let block='',trigger=false;
 for(const l of s.split(/\r?\n/)){
  if(!l.trim()||l.trimStart().startsWith('--'))continue;
  if(/^CREATE TRIGGER/.test(l))trigger=true;
  block+=l+'\n';if(trigger&&/^END;/.test(l)||!trigger&&/;\s*$/.test(l)){out.push(block.trim());block='';trigger=false;}
 }
 assert(!block.trim());return out;
}
(async()=>{
 const db=await mf.getD1Database('DB');
 for(const f of [root+'/sync/schema.sql',__dirname+'/runtime-schema.sql',__dirname+'/runtime-snapshot.sql',...(switchTest?[__dirname+'/runtime-switch-test.sql']:[])])await db.batch(queries(fs.readFileSync(f,'utf8')).map(q=>db.prepare(q)));
 const pages=switchTest?await import(root+'/functions/api/[[path]].js'):null;
 const policy={INDEXED_PREVIEW_ENABLED:'true',INDEXED_PREVIEW_ORIGIN:api};
 let forwarded=0;
 const viaPages=async(url,options)=>{
   const u=new URL(url),h=new Headers(options.headers);h.set('Cf-Access-Jwt-Assertion','isolated-test-only');
   const request=new Request(origin+u.pathname+u.search,{...options,headers:h,duplex:'half'});
   return pages.onRequest({request,env:policy},async (url,opts)=>{forwarded++;return mf.dispatchFetch(url,{...opts,duplex:'half'});});
 };
 if(switchTest){
   const denied=await pages.onRequest({request:new Request(origin+'/api/device'),env:policy},()=>{throw Error('Forwarded unauthenticated request');});
   assert.equal(denied.status,401);
   await assert.rejects(db.prepare('UPDATE sync_state SET version=1 WHERE id=1').run(),/old ledger read-only/);
 }
 const before=TGSafety.normalize({partners:[{id:'p',type:'customer',name:'Khách giả lập'}],orders:[],payments:[],revision:7});
 const kinds=C.kinds, versions={...C.initialVersions(before),[C.key('orders','deleted-order')]:3};
 const fields=Object.entries(before).map(([k,v])=>[k,kinds.includes(k),kinds.includes(k)?null:v]);
 await db.batch([
  db.prepare('INSERT INTO ex261209_ix2_record VALUES(?,?,?,?)').bind('partners','p',1,JSON.stringify(before.partners[0])),
  db.prepare('INSERT INTO ex261209_ix2_record VALUES(?,?,?,NULL)').bind('orders','deleted-order',3),
  db.prepare('INSERT INTO ex261209_ix2_ordering VALUES(?,?,?,0)').bind('partners','p',0),
  db.prepare('INSERT INTO ex261209_ix2_ordering VALUES(?,?,?,0)').bind('orders','deleted-order',1),
  db.prepare('INSERT INTO ex261209_ix2_snapshot_meta VALUES(1,?)').bind(JSON.stringify(fields))
 ]);
 let now=Date.now(), drop=true, realParts=0, badDelivery=true;const endpoints=[];
 async function device(label){
  const local=await open('synthetic-'+label+'-'+crypto.randomUUID()),deviceId=crypto.randomUUID(),keys=await crypto.webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),publicJwk=await crypto.webcrypto.subtle.exportKey('jwk',keys.publicKey);
  await db.prepare('INSERT INTO sync_devices VALUES (?,?,?,?,?,?)').bind(deviceId,JSON.stringify(publicJwk),origin,label,'approved',Date.now()).run();
  await put(local,'canonical',{main:before,meta:{enabled:true,deviceId,privateKey:keys.privateKey,publicJwk,registered:true,approved:true,cursor:3,versions,serial:1,outbox:[],backups:[]}});
  let status='';
  const store={read:()=>read(local,'canonical'),async write(expected,serial,next,meta){
   // One readwrite transaction: exact same compare/commit shape as the app.
   await new Promise((resolve,reject)=>{const tx=local.transaction('s','readwrite'),os=tx.objectStore('s'),get=os.get('canonical');
    get.onsuccess=()=>{const cur=get.result;if(cur.meta.serial!==serial||!C.same(cur.main,expected)){tx.abort();return;}os.put({meta,main:next||cur.main},'canonical');};
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(Error('Compare-and-swap failed'));});
  }};
  const engine=new Engine({store,api,origin,indexedRehearsal:true,retryBackoff:true,now:()=>now,cryptoProvider:crypto.webcrypto,onStatus:s=>{status=s},fetcher:async(url,options)=>{
   const u=new URL(url),p=u.pathname;endpoints.push(p);
   const reply=switchTest?await viaPages(url,options):await mf.dispatchFetch(url,options);
   if(label==='pc'&&p.endsWith('/part')&&reply.ok){realParts++;if(realParts===2&&drop)return new Response('Mất mạng ngay sau khi Cloud lưu', {status:503});}
   if(label==='phone'&&p.endsWith('/read-part')&&reply.ok&&badDelivery&&u.searchParams.get('n')==='1'){const a=await reply.json();return Response.json({...a,body:a.body+' '});}
   return reply;
  }});
  return {engine,store,status:()=>status}
 }
 const pc=await device('pc'),phone=await device('phone');
 const candidate=structuredClone(before);candidate.revision=8;
 const measuredShape=process.env.TG_PC483==='1',orderCount=measuredShape?241:335;
 for(let i=0;i<orderCount;i++){
  const id='order-'+i, o={id,partnerId:'p',title:'Vách thờ giả '+id,code:id,amount:170000.25+i,created:'2026-12-09',details:'Gỗ MDF – hoa văn vách 🪵 '.repeat(measuredShape?(i===0?150:48):32)};
  candidate.orders.push(o);candidate.audit.push({id:'audit-'+id,action:'create',kind:'orders',recordId:id,before:null,after:o,at:'2026-12-09T00:00:00Z'});
 }
 candidate.payments.push({id:'partial-m001',orderId:'order-0',partnerId:'p',amount:32000.125,date:'2026-12-09',method:'Chuyển khoản'});
 C.validate(candidate);
 assert(await pc.engine.saveLocal(before,candidate));
 const pending=(await pc.store.read()).meta.outbox[0],key=pending.operationId,bytes=Buffer.byteLength(JSON.stringify(pending));
 const preflight=pc.engine.stagedPreflight(pending);
 if(measuredShape)assert(preflight.changes===483&&preflight.ready&&bytes>=613961&&preflight.largest>=4402,JSON.stringify(preflight));
 else assert(bytes>700000&&bytes<900000,JSON.stringify(preflight));
 const unauth=await mf.dispatchFetch(api+'/api/sync/staged/status?op='+key,{headers:{Origin:origin}});assert.equal(unauth.status,401);
 if(switchTest){
  // Represent an already-open cached client: it uses the old wire protocol but the same saved database.
  const cached=new Engine({...pc.engine,indexedRehearsal:false,retryBackoff:false});
  await cached.tick();const held=await pc.store.read();
  assert.equal(pc.status(),'Lỗi đồng bộ');assert.match(held.meta.error,/Tạm dừng/);
  assert.equal(held.meta.cursor,3);assert.deepEqual(held.meta.outbox,[pending]);assert(C.same(held.main,candidate));
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM ex261209_ix2_part').first()).n,0);
  await assert.rejects(pc.engine.stagedPush(held.meta,pending),e=>e.status===503);
  await db.prepare("UPDATE ex261209_ix2_switch_gate SET mode='indexed' WHERE id=1").run();
  await cached.tick();assert.deepEqual((await pc.store.read()).meta.outbox,[pending]);
 }
 await pc.engine.tick();assert.equal(pc.status(),'Chờ gửi lại');assert.deepEqual((await pc.store.read()).meta.outbox[0],pending);assert.equal((await pc.store.read()).meta.cursor,3);
 await phone.engine.tick();assert.equal((await phone.store.read()).main.orders.length,0);
 assert.equal((await db.prepare('SELECT count(*) AS n FROM ex261209_ix2_receipt').first()).n,0);
 assert.equal((await db.prepare('SELECT count(*) AS n FROM ex261209_ix2_part').first()).n,2);
 drop=false;now+=91000;
 await pc.engine.tick();assert.equal(pc.status(),'Đã đồng bộ',JSON.stringify((await pc.store.read()).meta.conflict));
 assert.equal((await pc.store.read()).meta.outbox.length,0);assert.equal((await pc.store.read()).meta.cursor,4);
 await phone.engine.tick();assert.equal(phone.status(),'Lỗi đồng bộ');assert.equal((await phone.store.read()).main.orders.length,0);assert.equal((await phone.store.read()).meta.cursor,3);
 badDelivery=false;await phone.engine.tick();assert.equal(phone.status(),'Đã đồng bộ', (await phone.store.read()).meta.error);
 const p=await pc.store.read(),s=await phone.store.read();assert(C.same(p.main,s.main));assert(C.same(p.meta.versions,s.meta.versions));assert.equal(s.main.payments[0].amount,32000.125);
 const r=(await db.prepare('SELECT op,seq,expected_parts FROM ex261209_ix2_receipt').first());assert.equal(r.op,key);assert.equal(r.seq,4);assert.equal(realParts,r.expected_parts);
 assert(!endpoints.includes('/api/sync/push'));
 const cloud=await phone.engine.snapshot(s.meta);
 assert.equal(cloud.sequence,4);
 assert.equal(cloud.versions[C.key('orders','deleted-order')],3);
 assert(C.same(cloud.data.orders,s.main.orders));
 assert(C.same(cloud.data.payments,s.main.payments));
 assert(C.same(cloud.versions,s.meta.versions));
 assert(C.same(C.summary(cloud.data),C.summary(s.main)));
 const make=(kind,id,payload)=>({kind,id,baseVersion:0,payload:{id,...payload}});
 const reject=async (change,code)=>{
  const op=pc.engine.op([change],p.meta);
  await assert.rejects(pc.engine.stagedPush(p.meta,op),e=>e.status===code);
  assert.equal((await db.prepare('SELECT count(*) n FROM ex261209_ix2_receipt').first()).n,1);
 };
 const countBefore=endpoints.length;
 const oversized=pc.engine.op([make('orders','wide',{partnerId:'p',amount:25000.25,note:'Nốt gỗ 🪵 '.repeat(4000)})],p.meta);
 const size=pc.engine.stagedPreflight(oversized);assert(!size.ready&&size.largest>size.wirePartBytes);
 await assert.rejects(pc.engine.stagedPush(p.meta,oversized),e=>e.status===413&&e.data.reason==='staged-preflight');
 assert.equal(endpoints.length,countBefore);
 await reject(make('orders','invalid-nested',{partnerId:'p',amount:25000.25,quoteItems:[{widthMm:-1}]}),400);
 await reject(make('orders','duplicate-code',{partnerId:'p',amount:30000,code:'order-0'}),409);
 await reject(make('reminderEvents','sent-without-export',{partnerId:'p',kind:'sent',exportId:'absent',at:'2026-12-09T00:00:00Z'}),409);
 const nr=[make('reminderEvents','sent1',{partnerId:'p',kind:'sent',exportId:'actual-export',at:'2026-12-09T00:00:00Z'}),
  make('reminderEvents','actual-export',{partnerId:'p',kind:'export',type:'copy',at:'2026-12-09T00:00:00Z'})];
 const na=await pc.engine.stagedPush(p.meta,pc.engine.op(nr,p.meta));assert.equal(na.seq,5);
 await phone.engine.tick();assert.equal((await phone.store.read()).main.reminderEvents.length,2);
 assert(C.same(C.summary((await phone.store.read()).main),C.summary(s.main)));
 const newcomer=await device('newcomer'),fresh=await newcomer.store.read(),empty=TGSafety.normalize({partners:[],orders:[],payments:[]});
 await newcomer.store.write(fresh.main,fresh.meta.serial,empty,{...fresh.meta,serial:fresh.meta.serial+1,cursor:0,versions:{}});
 await newcomer.engine.tick();const blocked=await newcomer.store.read();
 assert.equal(blocked.meta.cursor,0);assert(C.same(blocked.main,empty));assert.equal(blocked.meta.conflict.server.status,'snapshot-required');
 const staged=await newcomer.engine.preview();assert.equal(staged.snapshot.sequence,5);
 assert.equal(staged.snapshot.data.orders.length,orderCount);
 assert(C.same((await newcomer.store.read()).main,empty)); // preview never applies real-world data.
 const pm=(await pc.store.read()).meta, sm=(await phone.store.read()).meta;
 const base=s.main.orders.find(x=>x.id==='order-0');
 const edit=(title)=>({kind:'orders',id:base.id,baseVersion:1,payload:{...base,title}});
 const collision=await Promise.allSettled([
  pc.engine.stagedPush(pm,pc.engine.op([edit('PC head')],pm)),
  phone.engine.stagedPush(sm,phone.engine.op([edit('S24 head')],sm))
 ]);
 assert.equal(collision.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(collision.find(x=>x.status==='rejected').reason.status,409);
 const inserts=await Promise.all([
  pc.engine.stagedPush(pm,pc.engine.op([make('orders','two-a',{partnerId:'p',amount:300000.125,code:'unique-a'})],pm)),
  phone.engine.stagedPush(sm,phone.engine.op([make('orders','two-b',{partnerId:'p',amount:400000.25,code:'unique-b'})],sm))
 ]);
 assert.deepEqual(inserts.map(x=>x.seq).sort((a,b)=>a-b),[7,8]);
 await pc.engine.tick();await phone.engine.tick();
 const afterPC=await pc.store.read(),afterPhone=await phone.store.read();
 assert.equal(afterPC.meta.cursor,8);assert.equal(afterPhone.meta.cursor,8);assert(C.same(afterPC.meta.versions,afterPhone.meta.versions));assert(C.same(afterPC.main,afterPhone.main));
 const boundary=pc.engine.op([make('orders','large-legal-record',{partnerId:'p',amount:12.5,code:'large-legal-record',note:'ơ'.repeat(14400)})],afterPC.meta);
 const boundaryCheck=pc.engine.stagedPreflight(boundary);assert(boundaryCheck.ready&&boundaryCheck.largest>28000);
 assert.equal((await pc.engine.stagedPush(afterPC.meta,boundary)).seq,9);
 await pc.engine.tick();await phone.engine.tick();
 const pa=(await pc.store.read()).main,pb=(await phone.store.read()).main;
 assert(C.same(pa,pb));assert.equal(pb.orders.find(x=>x.id==='large-legal-record').note.length,14400);



 if(switchTest&&measuredShape){
  // Both devices save while offline. No network is required for either write.
  const A=await pc.store.read(),B=await phone.store.read();assert.equal(A.meta.cursor,9);assert.equal(B.meta.cursor,9);
  const ma=structuredClone(A.main),mb=structuredClone(B.main);
  for(let i=0;i<241;i++){
   const id='pc-next-month-'+i,o={id,partnerId:'p',title:'Tháng sau '+id,code:id,amount:120000.25+i,created:'2026-12-10',details:'Vách gỗ'.repeat(100)};
   ma.orders.push(o);ma.audit.push({id:'audit-'+id,action:'create',kind:'orders',recordId:id,before:null,after:o,at:'2026-12-10T00:00:00Z'});
  }
  ma.payments.push({id:'pc-month-receipt',orderId:'pc-next-month-0',partnerId:'p',amount:22000.25,date:'2026-12-10'});
  mb.orders.push({id:'phone-new-order',partnerId:'p',title:'Đơn lẻ điện thoại',code:'phone-new-order',amount:150000.25});
  mb.payments.push({id:'phone-live-receipt',orderId:'order-0',partnerId:'p',amount:12000.25,date:'2026-12-10'});
  C.validate(ma);C.validate(mb);
  const beforeTraffic=forwarded;
  assert(await pc.engine.saveLocal(A.main,ma));assert(await phone.engine.saveLocal(B.main,mb));assert.equal(forwarded,beforeTraffic);
  const pcOp=(await pc.store.read()).meta.outbox[0],phoneOp=(await phone.store.read()).meta.outbox[0];
  assert.equal(pcOp.changes.length,483);assert.equal(phoneOp.changes.length,2);
  await phone.engine.tick();await pc.engine.tick();await phone.engine.tick();
  const pcFinal=await pc.store.read(),phoneFinal=await phone.store.read();
  assert.equal(pcFinal.meta.cursor,11);assert.equal(phoneFinal.meta.cursor,11);
  assert.equal(pcFinal.meta.outbox.length,0);assert.equal(phoneFinal.meta.outbox.length,0);
  const aRecords=C.records(pcFinal.main),bRecords=C.records(phoneFinal.main);
  assert(C.same(aRecords,bRecords),'Different records: '+JSON.stringify([...new Set([...Object.keys(aRecords),...Object.keys(bRecords)])].filter(k=>!C.same(aRecords[k]??null,bRecords[k]??null)).slice(0,5)));
  assert(C.same(C.summary(pcFinal.main),C.summary(phoneFinal.main)));
  assert(C.same(pcFinal.meta.versions,phoneFinal.meta.versions));
  const cloudFinal=await phone.engine.snapshot(phoneFinal.meta);
  assert(C.same(C.records(cloudFinal.data),bRecords));assert(C.same(C.summary(cloudFinal.data),C.summary(phoneFinal.main)));
  assert.equal(pcFinal.main.orders.filter(x=>x.id.startsWith('pc-next-month-')).length,241);
  assert.equal(pcFinal.main.orders.filter(x=>x.id==='phone-new-order').length,1);
  for(const [id,amount] of [['pc-month-receipt',22000.25],['phone-live-receipt',12000.25]]){
   assert.deepEqual(pcFinal.main.payments.filter(x=>x.id===id).map(x=>x.amount),[amount]);
  }
  const receipts=await db.prepare('SELECT op,seq FROM ex261209_ix2_receipt WHERE seq>9 ORDER BY seq').all();
  assert.deepEqual(receipts.results.map(x=>[x.op,x.seq]),[[phoneOp.operationId,10],[pcOp.operationId,11]]);
  console.log('PASS offline PC batch + phone order/payment: both replicas converge, two receipts, exact decimal amounts');
 }
 if(switchTest){
  const original=await db.prepare('SELECT seq FROM ex261209_ix2_head WHERE key=1').first();
  await db.prepare("UPDATE ex261209_ix2_switch_gate SET mode='recovery' WHERE id=1").run();
  const m=(await pc.store.read()).meta;
  const extra=pc.engine.op([make('orders','blocked-in-recovery',{partnerId:'p',amount:9,code:'blocked-in-recovery'})],m);
  await assert.rejects(pc.engine.stagedPush(m,extra),e=>e.status===503);
  assert.equal((await pc.engine.snapshot(m)).sequence,original.seq);
  assert.equal((await db.prepare('SELECT version FROM sync_state WHERE id=1').first()).version,0);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM sync_operations').first()).n,0);
  assert(forwarded>100);
 }
 console.log(JSON.stringify({pass:true,sameOriginSwitch:switchTest,bytes,changes:preflight.changes,largest:preflight.largest,parts:r.expected_parts,orders:s.main.orders.length,summary:C.summary(s.main),signed:true,indexedDB:true,lossSafe:true,hashRejectSafe:true,oneReceipt:true,pagedSnapshot:true,tombstone:true,concurrentConflictSafe:true,independentCommitsMonotonic:true,nearLimitRecordPreserved:true}));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>mf.dispose());
