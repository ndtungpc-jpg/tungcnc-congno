'use strict';
const {Miniflare}=require('miniflare'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const root=require('node:path').resolve(__dirname,'../..');const C=require(root+'/sync/core.js');
const origin='https://tungcnc-congno.pages.dev',hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const mf=new Miniflare({modules:true,modulesRoot:root,scriptPath:root+'/sync/worker.js',compatibilityDate:'2026-11-21',d1Databases:{DB:'tungc-local-synthetic'},bindings:{PUBLIC_INITIAL_BOOTSTRAP:'disabled',TG_PAGED_LEDGER:'true'}});
(async()=>{
 const db=await mf.getD1Database('DB');
 for(const f of ['schema','schema-paged-ledger']){
  const sql=fs.readFileSync(root+'/sync/'+f+'.sql','utf8').split(';').map(x=>x.trim()).filter(Boolean);
  await db.batch(sql.map(q=>db.prepare(q)));
 }
 const snapshots=fs.readFileSync(root+'/sync/tests/paged-ledger-incident.cjs','utf8');
 const testFixture=snapshots.slice(snapshots.indexOf('const oid='),snapshots.indexOf('const stateRow='));
 const {oid,pair,op}=new Function('crypto',testFixture+';return {oid,pair,op}')(crypto);
 const old=await db.prepare('SELECT data FROM sync_state').first();
 const empty=JSON.parse(old.data);empty.partners=[{id:'c',name:'Khách giả lập',type:'customer'}];
 const seed=C.apply(empty,Array.from({length:725},(_,i)=>i).flatMap(pair));
 await db.prepare('UPDATE sync_state SET version=3,data=?,versions=? WHERE id=1').bind(JSON.stringify(seed),JSON.stringify(C.initialVersions(seed))).run();
 async function device(){const id=crypto.randomUUID(),keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});await db.prepare('INSERT INTO sync_devices VALUES(?,?,?,?,?,?)').bind(id,JSON.stringify(keys.publicKey.export({format:'jwk'})),origin,'ISOLATED', 'approved',Date.now()).run();return {id,keys};}
 async function call(dev,p,data){const method=data?'POST':'GET',raw=data?JSON.stringify(data):'',time=String(Date.now()),nonce=crypto.randomBytes(24).toString('hex'),msg=[method,p,time,nonce,hash(raw)].join('\n');const signature=crypto.sign('sha256',Buffer.from(msg),{key:dev.keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');const resp=await mf.dispatchFetch(origin+p,{method,body:data?raw:undefined,headers:{Origin:origin,'X-Device-Id':dev.id,'X-Time':time,'X-Nonce':nonce,'X-Signature':signature}});const out=await resp.text();try{return [resp.status,JSON.parse(out)];}catch{throw Error(out.slice(0,1000));}}
 const a=await device(),b=await device(),req=op(a,Array.from({length:275},(_,i)=>i+725).flatMap(pair));
 const [code,good]=await call(a,'/api/sync/push',req);assert.equal(code,201,JSON.stringify(good));
 const [again,replay]=await call(a,'/api/sync/push',req);assert.equal(again,200);assert.equal(replay.status,'duplicate');
 const [r,snap]=await call(b,'/api/sync/snapshot');assert.equal(r,200);assert.equal(snap.sequence,4);assert(C.same(snap.data,C.apply(seed,req.changes)));
 const [d,tail]=await call(b,'/api/sync/pull?after=3');assert.equal(d,200);assert.equal(tail.operations.length,1);assert(C.same(C.apply(seed,tail.operations[0].changes),snap.data));
 const [z,status]=await call(b,'/api/sync/status');assert.equal(z,200);assert(C.same(status.summary,C.summary(snap.data)));
 console.log(JSON.stringify({pass:true,environment:'local Cloudflare workerd/D1',requestBytes:Buffer.byteLength(JSON.stringify(req)),ledgerBytes:Buffer.byteLength(JSON.stringify(snap.data)),noDuplicate:true,phoneReceiptExact:true}));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>mf.dispose());
