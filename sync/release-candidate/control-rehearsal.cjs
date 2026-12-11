'use strict';
// Synthetic test. Exact legacy table names in an in-memory SQLite DB; no credentials.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
const {cloneSchema}=require('./clone-schema.cjs'),{prepare}=require('./prepare-clone-client.cjs'),{project,verify}=require('../experiments/indexed-staged/frozen-anchor.cjs');
globalThis.TGSyncCore=require('../core.js');globalThis.TGSyncReview=require('../reconcile.js');
const C=TGSyncCore, Engine=require('../engine.js');
const root=path.resolve(__dirname,'../..'),sha=x=>createHash('sha256').update(x).digest('hex'),enc=new TextEncoder(),json=JSON.stringify;
const s=new DatabaseSync(':memory:'),raw=(sql,...a)=>s.prepare(sql).get(...a),put=(sql,...a)=>s.prepare(sql).run(...a);
const db={prepare(sql){
 const statement=s.prepare(sql);
 const make=(args=[])=>({bind:(...params)=>make(params),first:async()=>statement.get(...args),all:async()=>({results:statement.all(...args)}),run:async()=>({success:true,meta:{changes:Number(statement.run(...args).changes)}})});
 return make();
},async batch(items){s.exec('SAVEPOINT atomic_batch');try{const rows=[];for(const it of items){try{rows.push(await it.all());}catch(e){throw e;}}s.exec('RELEASE atomic_batch');return rows;}catch(e){s.exec('ROLLBACK TO atomic_batch; RELEASE atomic_batch');throw e;}}};
(async()=>{
 const origin='https://tungcnc-congno.pages.dev',api='https://worker.synthetic.invalid';
 const old=process.env.TG_OLD_RELEASE;if(!old)throw Error('Set TG_OLD_RELEASE to a disposable production baseline checkout');
 const files=prepare(f=>fs.readFileSync(path.join(old,f),'utf8'),fs.readFileSync(path.join(root,'sync/engine.js'),'utf8'));
 assert.equal(Object.keys(files).length,6);
 assert(files['functions/api/[[path]].js'].includes("candidate=HOST==='tungcnc-congno.pages.dev'"));
 assert(files['sw.js'].startsWith("const CACHE='tunggiang-congno-monthly-candidate-1-"));
 assert(files['sync/client.js'].includes('retryBackoff:true,indexedRehearsal:'));
 s.exec(fs.readFileSync(path.join(root,'sync/schema.sql'),'utf8'));
 s.exec(fs.readFileSync(path.join(root,'sync/schema-pairing.sql'),'utf8'));
 const base=TGSafety.normalize({partners:[{id:'p',name:'Khách thử',type:'customer'}],orders:[{id:'existing',partnerId:'p',amount:320000.25,code:'SAMPLE',date:'2026-12-10'}],payments:[],revision:4});
 const versions={...C.initialVersions(base),[C.key('orders','vanished')]:2};
 const state={version:4,last_op:'old-4',data:json(base),versions:json(versions)};
 put('UPDATE sync_state SET version=?,data=?,versions=?,last_op=? WHERE id=1',state.version,state.data,state.versions,state.last_op);
 for(let i=1;i<=4;i++)put('INSERT INTO sync_operations VALUES(?,?,?,?,?,?)','old-'+i,'example',sha(String(i)),i,json({sequence:i}),1);
 const receipts=s.prepare('SELECT * FROM sync_operations ORDER BY sequence').all();
 const plan=project({state,receipts,expectedCursor:4,expectedLastOperation:'old-4'});
 const {default:entry}=await import('./entry.mjs');
 const {OWNER_ORIGIN,syncTraffic}=await import('./traffic.mjs');assert.equal(OWNER_ORIGIN,origin);
 const env={DB:db,PAIRING_ORIGIN:origin,ACCESS_ISSUER:'https://fixture.cloudflareaccess.com',ACCESS_AUD:'synthetic-release-only',ACCESS_OWNER_EMAIL:'owner@example.test'};
 const k=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['sign','verify']);
 const jwk={...(await crypto.subtle.exportKey('jwk',k.publicKey)),kid:'fixture',alg:'RS256'};
 global.fetch=async u=>{assert.equal(u,env.ACCESS_ISSUER+'/cdn-cgi/access/certs');return Response.json({keys:[jwk]});};
 const enc64=x=>Buffer.from(json(x)).toString('base64url'),t=Math.floor(Date.now()/1000);
 const tokenData=enc64({alg:'RS256',kid:'fixture'})+'.'+enc64({sub:'fake-owner',type:'app',email:env.ACCESS_OWNER_EMAIL,aud:[env.ACCESS_AUD],iss:env.ACCESS_ISSUER,iat:t,exp:t+300});
 const token=tokenData+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',k.privateKey,enc.encode(tokenData))).toString('base64url');
 const call=(url,{headers,...opts}={},auth=true)=>{
  const h=new Headers(headers);if(auth)h.set('Cf-Access-Jwt-Assertion',token);
  return entry.fetch(new Request(new URL(url,api),{...opts,headers:h}),env);
 };
 assert.equal((await call('/api/access/session',{headers:{Origin:'https://other.invalid'}})).status,403);
 assert.equal((await call('/api/access/session',{headers:{Origin:origin}},false)).status,401);
 assert.equal((await call('/api/access/session',{headers:{Origin:origin}})).status,200);
 assert.equal((await call('/api/sync/pull',{headers:{Origin:origin}})).status,503);
 assert.equal(raw('SELECT COUNT(*) n FROM sync_nonces').n,0);
 // Initialization must never be exposed even when the state gate is missing.
 assert.equal((await call('/api/sync/initial/begin',{headers:{Origin:origin},method:'POST'})).status,404);
 s.exec(cloneSchema());
 const gate=()=>raw('SELECT mode FROM tg_monthly_idx_switch_gate').mode;
 assert.equal(gate(),'legacy');
 for(const mode of ['frozen','indexed','recovery',null])assert.equal(syncTraffic('/api/sync/push','POST',mode),'hold');
 s.exec("UPDATE tg_monthly_idx_switch_gate SET mode='frozen',cursor=4,last_op='old-4',epoch=epoch+1");
 assert.throws(()=>put("UPDATE sync_state SET data='{}'"),/legacy state frozen/);
 assert.throws(()=>put("INSERT INTO sync_operations VALUES('old-5','fake','none',5,'{}',1)"),/receipts frozen/);
 assert.equal((await call('/api/sync/staged/pull?after=4',{headers:{Origin:origin}})).status,503);
 put('INSERT INTO tg_monthly_idx_head VALUES(4,1)');
 put('INSERT INTO tg_monthly_idx_snapshot_meta VALUES(1,?)',json(plan.fields));
 for(const [kind,id,v,body,pos,missing] of plan.records){
  put('INSERT INTO tg_monthly_idx_record VALUES(?,?,?,?)',kind,id,v,body);
  put('INSERT INTO tg_monthly_idx_ordering VALUES(?,?,?,?)',kind,id,pos,missing);
 }
 for(const k of plan.quoteKeys)put('INSERT INTO tg_monthly_idx_quote_key VALUES(?,?,?)',...k);
 const rebuilt={fields:JSON.parse(raw('SELECT fields FROM tg_monthly_idx_snapshot_meta').fields),ordered:s.prepare('SELECT r.kind,r.id,r.v,r.body,o.pos,o.missing_version FROM tg_monthly_idx_record r JOIN tg_monthly_idx_ordering o USING(kind,id) ORDER BY o.pos').all().map(Object.values),quoteKeys:s.prepare('SELECT * FROM tg_monthly_idx_quote_key').all().map(Object.values),receipts};
 const proof=verify(plan,rebuilt);
 put("UPDATE tg_monthly_idx_switch_gate SET archive_hash=?,archive_rows=?,epoch=epoch+1",proof.root,proof.rowCount);
 assert.throws(()=>put("UPDATE tg_monthly_idx_switch_gate SET mode='indexed',proof_a=?,proof_b=?,epoch=epoch+1",proof.root,sha('wrong')),/proofs required/);
 put("UPDATE tg_monthly_idx_switch_gate SET mode='indexed',proof_a=?,proof_b=?,epoch=epoch+1",proof.root,proof.root);
 assert.equal(gate(),'indexed');

 async function device(label){
  const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']),deviceId=randomUUID(),publicJwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
  put('INSERT INTO sync_devices VALUES(?,?,?,?,?,?)',deviceId,json(publicJwk),origin,label,'approved',Date.now());
  let r={main:structuredClone(base),meta:{enabled:true,deviceId,privateKey:keys.privateKey,publicJwk,registered:true,approved:true,versions,serial:1,cursor:4,outbox:[],backups:[]}};
  const store={read:async()=>structuredClone(r),write:async(main,serial,next,meta)=>{assert.equal(r.meta.serial,serial);assert(C.same(r.main,main));r={main:next||r.main,meta};}};
  const engine=new Engine({store,api,origin,indexedRehearsal:true,retryBackoff:true,fetcher:call});
  return {engine,store};
 }
 const pc=await device('PC'),phone=await device('S24');
 const initial=await phone.engine.snapshot((await phone.store.read()).meta);
 assert.equal(initial.sequence,4);assert.equal(initial.environment.ledger,'production-existing');
 await assert.rejects(phone.engine.stagedPull({...((await phone.store.read()).meta),cursor:3}),e=>e.status===409&&e.data.status==='snapshot-required');
 const pcState=structuredClone(base);for(let i=0;i<241;i++){
  const o={id:'order-'+i,code:'order-'+i,title:'Đơn mẫu '+i,partnerId:'p',date:'2026-12-11',amount:100000.25+i,note:'Vách giả ơư 🪵 '.repeat(i===0?110:39)};
  pcState.orders.push(o);pcState.audit.push({id:'audit-'+i,kind:'orders',recordId:o.id,after:o,action:'create',at:'2026-12-11T00:00:00.000Z'});
 }
 pcState.payments.push({id:'pc-pay',orderId:'order-0',amount:20000.125,date:'2026-12-11',method:'Tiền mặt'});
 const phState=structuredClone(base);
 phState.orders.push({id:'phone-order',code:'PHONE',partnerId:'p',amount:148000.125,date:'2026-12-11'});
 phState.payments.push({id:'phone-pay',orderId:'existing',amount:45000.125,date:'2026-12-11',method:'Chuyển khoản'});
 assert(await pc.engine.saveLocal(base,pcState));const pending=(await pc.store.read()).meta.outbox[0];
 assert.equal(pending.changes.length,483);
 assert(await phone.engine.saveLocal(base,phState));await phone.engine.tick();await pc.engine.tick();await phone.engine.tick();
 const pn=await pc.store.read(),hn=await phone.store.read();
 assert.equal(pn.meta.cursor,6,String(pn.meta.error));assert.equal(hn.meta.cursor,6,String(hn.meta.error));
 assert(C.same(C.records(pn.main),C.records(hn.main)));assert(C.same(pn.meta.versions,hn.meta.versions));assert(C.same(C.summary(pn.main),C.summary(hn.main)));
 assert.equal(raw('SELECT COUNT(*) n FROM tg_monthly_idx_receipt').n,2);
 assert.equal(raw('SELECT COUNT(*) n FROM tg_monthly_idx_receipt WHERE op=?',pending.operationId).n,1);
 assert.equal(raw('SELECT COUNT(*) n FROM sync_operations').n,4);assert.equal(raw('SELECT version FROM sync_state').version,4);
 s.exec("UPDATE tg_monthly_idx_switch_gate SET mode='recovery',epoch=epoch+1");
 assert.equal((await call('/api/sync/staged/commit',{method:'POST',headers:{Origin:origin}})).status,503);
 assert.equal((await phone.engine.snapshot(hn.meta)).sequence,6);
 assert.throws(()=>s.exec("UPDATE tg_monthly_idx_switch_gate SET mode='legacy',epoch=epoch+1"),/invalid mode change/);
 console.log(json({pass:true,synthetic:true,auth:true,frozenFailsClosed:true,certificate:'fixture',anchor:4,migrated:483,pcCursor:6,phoneCursor:6,legacyReceiptsPreserved:4,indexedReceipts:2,readOnlyRecovery:true}));
})().finally(()=>s.close()).catch(e=>{console.error(e);process.exitCode=1});
