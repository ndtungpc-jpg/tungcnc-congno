'use strict';
// Same-origin Chromium rehearsal with a disposable profile, local HTTPS, and synthetic Miniflare only.
// Setup: playwright+Chromium, Miniflare, openssl-generated localhost certificate, and an old release tree.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), https=require('node:https'), crypto=require('node:crypto');
const {Miniflare}=require('miniflare'), {chromium}=require('playwright');
const root=path.resolve(__dirname,'../../..'),old=process.env.TG_OLD_RELEASE;
const origin='https://test-monthly-excel-sync-rehe.tungcnc-congno.pages.dev', api='https://tungcnc-sync-ex261209-rehearsal.fixture.workers.dev';
global.TGSafety=require(root+'/sync/safety.js');global.TGReminderHistory=require(root+'/reminder-history.js');
const C=require(root+'/sync/core.js');
function sql(s){let block='',trigger=false;const out=[];for(const l of s.split(/\r?\n/)){if(!l.trim()||l.trimStart().startsWith('--'))continue;if(/^CREATE TRIGGER/.test(l))trigger=true;block+=l+'\n';if(trigger&&/^END;/.test(l)||!trigger&&/;\s*$/.test(l)){out.push(block.trim());block='';trigger=false;}}assert(!block.trim());return out;}
(async()=>{
 assert(old&&process.env.TG_TLS_CERT&&process.env.TG_TLS_KEY);
 const mf=new Miniflare({modules:true,modulesRoot:root,modulesRules:[{type:'ESModule',include:['sync/worker.js'],fallthrough:true}],scriptPath:__dirname+'/runtime-entry.mjs',compatibilityDate:'2025-07-18',d1Databases:{DB:'disposable-browser-sw'},bindings:{PUBLIC_INITIAL_BOOTSTRAP:'disabled',TG_INDEXED_REHEARSAL:'true',PAIRING_ORIGIN:origin,TG_SWITCH_REHEARSAL:'true'}});
 const db=await mf.getD1Database('DB');
 for(const f of [root+'/sync/schema.sql',...['runtime-schema.sql','runtime-snapshot.sql','runtime-switch-test.sql'].map(n=>__dirname+'/'+n)])await db.batch(sql(fs.readFileSync(f,'utf8')).map(q=>db.prepare(q)));
 const base=TGSafety.normalize({partners:[{id:'sample',type:'customer',name:'Khách thử'}],orders:[],payments:[],revision:7});
 const fields=Object.entries(base).map(([k,v])=>[k,C.kinds.includes(k),C.kinds.includes(k)?null:v]);
 await db.batch([db.prepare('INSERT INTO ex261209_ix2_record VALUES(?,?,?,?)').bind('partners','sample',1,JSON.stringify(base.partners[0])),db.prepare('INSERT INTO ex261209_ix2_ordering VALUES(?,?,?,0)').bind('partners','sample',0),db.prepare('INSERT INTO ex261209_ix2_snapshot_meta VALUES(1,?)').bind(JSON.stringify(fields))]);
 const pages=await import(root+'/functions/api/[[path]].js');
 let updated=false, drop=true, lostACK=0, enrolledDevice;const requests=[];
 const owner=fs.readFileSync(root+'/sync/access-ui.js','utf8').match(/session\.email!=='([^']+)'/)[1];
 const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png'};
 const server=https.createServer({cert:fs.readFileSync(process.env.TG_TLS_CERT),key:fs.readFileSync(process.env.TG_TLS_KEY)},async(req,res)=>{
  try{
   const u=new URL(req.url,origin),p=u.pathname;
   if(p.startsWith('/api/')){
    requests.push(p);
    if(p==='/api/access/session'||p==='/api/access/authorize'||p==='/api/access/presence'){
     const ok=p.endsWith('/session')?!!enrolledDevice:req.headers['x-device-id']===enrolledDevice;
     res.writeHead(ok?200:401,{'Content-Type':'application/json'});
     return res.end(JSON.stringify(ok?{verified:true,email:owner,expiresAt:Date.now()+3600000}:{error:'fixture session not ready'}));
    }
    const h=new Headers(req.headers);h.set('Cf-Access-Jwt-Assertion','synthetic-fixture-only');
    const body=[];for await(const b of req)body.push(b);
    const o=await pages.onRequest({request:new Request(u,{headers:h,method:req.method,...(req.method==='POST'?{body:Buffer.concat(body)}:{})}),env:{INDEXED_PREVIEW_ENABLED:'true',INDEXED_PREVIEW_ORIGIN:api}},(url,opts)=>mf.dispatchFetch(url,{...opts,duplex:'half'}));
    if(drop&&p.endsWith('/staged/commit')&&o.ok){lostACK++;res.writeHead(503,{'Content-Type':'application/json'});return res.end('{"error":"synthetic ACK loss"}');}
    res.writeHead(o.status,Object.fromEntries(o.headers));return res.end(Buffer.from(await o.arrayBuffer()));
   }
   const f=path.join(updated?root:old,p==='/'?'index.html':p);
   if(!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end('Not found');}
   let data=fs.readFileSync(f);
   if(p==='/sw.js'&&updated)data=Buffer.from(data.toString().replace(/const CACHE='([^']+)'/,"const CACHE='$1-browser-upgrade-fixture'"));
   if(p==='/sync/device-preview-config.js')data=Buffer.from(data.toString()+"\nwindow.TG_DEVICE_PAIRING_API="+JSON.stringify(api)+";window.TG_ACCESS_MODE=true;window.tgAccessFetch=(url,o)=>{const u=new URL(url);return fetch(u.pathname+u.search,{...o,credentials:'same-origin'});};\n");
   if(p==='/sync/client.js'&&updated)data=Buffer.from(data.toString().replace('retryBackoff:true','retryBackoff:true,indexedRehearsal:true'));
   res.writeHead(200,{'Cache-Control':'no-store','Content-Type':types[path.extname(f)]||'application/octet-stream'});res.end(data);
  }catch(e){res.writeHead(500);res.end(String(e));}
 });
 let browser;
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='https://localhost:'+server.address().port;
  browser=await chromium.launch({executablePath:process.env.TG_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--ignore-certificate-errors']});
  const ctx=await browser.newContext({ignoreHTTPSErrors:true});
  const page=await ctx.newPage();page.setDefaultTimeout(12000);page.on("pageerror",e=>console.error("page error",String(e)));page.on("framenavigated",x=>console.error("nav",x.url()));console.error("starting");await page.goto(url,{waitUntil:'load'});
  await page.waitForFunction(()=>navigator.serviceWorker.controller&&typeof ready!=='undefined'&&ready&&window.tgDeviceSync);
  await page.waitForTimeout(1500);
  await page.waitForFunction(()=>navigator.serviceWorker.controller&&typeof ready!=="undefined"&&ready&&window.tgDeviceSync);
  console.error("old active");await ctx.setOffline(true);
  const deviceId=crypto.randomUUID();
  const fixture=await page.evaluate(async ({base,deviceId,api})=>{
    const s=window.tgDeviceSync.store;
    const keys=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
    const publicJwk=await crypto.subtle.exportKey('jwk',keys.publicKey);
    const meta={enabled:true,deviceId,privateKey:keys.privateKey,publicJwk,registered:true,approved:true,cursor:3,versions:TGSyncCore.initialVersions(base),serial:1,outbox:[],backups:[],api};
    const cur=await s.read();await s.write(cur.main,0,base,meta);
    state=structuredClone(base);committed=structuredClone(base);
    const candidate=structuredClone(base);candidate.revision++;
    for(let i=0;i<241;i++){
      const id='order-'+i,o={id,partnerId:'sample',title:'Vách thử '+id,code:id,amount:170000.25+i,created:'2026-12-09',details:'Gỗ MDF – hoa văn vách 🪵 '.repeat(i===0?150:48)};
      candidate.orders.push(o);candidate.audit.push({id:'audit-'+id,action:'create',kind:'orders',recordId:id,before:null,after:o,at:'2026-12-09T00:00:00Z'});
    }
    candidate.payments.push({id:'pay-1',orderId:'order-0',partnerId:'sample',amount:32000.125,date:'2026-12-09',method:'Chuyển khoản'});
    await save(candidate);
    state=structuredClone(candidate);committed=structuredClone(candidate);
    const row=await s.read();return {publicJwk,op:row.meta.outbox[0],size:new TextEncoder().encode(JSON.stringify(row.meta.outbox[0])).length};
  },{base,deviceId,api});
  assert.equal(fixture.op.changes.length,483);assert(fixture.size>=613961);
  await db.prepare('INSERT INTO sync_devices VALUES (?,?,?,?,?,?)').bind(deviceId,JSON.stringify(fixture.publicJwk),origin,'synthetic Chrome','approved',Date.now()).run();
  enrolledDevice=deviceId;
  console.error("queue saved");await ctx.setOffline(false);
  await page.evaluate(async()=>{const e=window.tgDeviceSync.engine;for(let i=0;i<100&&e.busy;i++)await new Promise(r=>setTimeout(r,20));await e.tick()});
  const raw=()=>page.evaluate(async()=>{let {main,meta}=await window.tgDeviceSync.store.read();return {id:meta.outbox[0]?.operationId,n:meta.outbox.length,cursor:meta.cursor,count:main.orders.length,paid:main.payments[0]?.amount,error:meta.error,retry:meta.retry};});
  const held=await raw();assert.equal(held.id,fixture.op.operationId);assert.equal(held.cursor,3);assert.match(held.error,/Tạm dừng/);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sync_operations').first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM ex261209_ix2_receipt').first()).n,0);
  await db.prepare("UPDATE ex261209_ix2_switch_gate SET mode='indexed' WHERE id=1").run();
  await page.evaluate(()=>window.verifyAccessSession());
  console.error("old held");updated=true;
  await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()});
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);
  await page.getByRole('button',{name:'Cập nhật giao diện'}).click();
  await page.waitForFunction(()=>window.tgDeviceSync?.engine.indexedRehearsal===true&&ready);
  assert.equal(await page.evaluate(()=>location.origin),url);
  console.error("upgraded");const migrated=await raw();assert.equal(migrated.id,fixture.op.operationId);assert.equal(migrated.count,241);assert.equal(migrated.paid,32000.125);
  // Advance the retry clock, not the saved queue or app database. First commit's response is dropped.
  const runTick=()=>page.evaluate(async()=>{const e=window.tgDeviceSync.engine;e.now=()=>Date.now()+30*60*1000;while(e.busy)await new Promise(r=>setTimeout(r,30));await e.tick();});
  await runTick();
  const afterLost=await raw();assert.equal(lostACK,1);assert.equal(afterLost.id,fixture.op.operationId);assert.equal(afterLost.cursor,3);
  drop=false;
  await page.evaluate(async()=>{const e=window.tgDeviceSync.engine;e.now=()=>Date.now()+2*60*60*1000;await e.tick()});
  const final=await raw();
  assert.deepEqual([final.cursor,final.n,final.count,final.paid],[4,0,241,32000.125]);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM sync_operations').first()).n,0);
  const receipts=(await db.prepare('SELECT op,seq FROM ex261209_ix2_receipt').all()).results;
  assert.deepEqual(receipts,[{op:fixture.op.operationId,seq:4}]);
  assert(requests.includes('/api/sync/staged/commit'));
  console.log(JSON.stringify({pass:true,changes:483,wireBytes:fixture.size,localOrders:final.count,partialPayment:final.paid,legacyWrites:0,indexedReceipts:1,lostACK,platform:'Chromium HTTPS real IndexedDB/SW, synthetic Access/D1'}));
 }finally{await browser?.close();await new Promise(r=>server.close(r));await mf.dispose();}
})().catch(e=>{console.error(e);process.exitCode=1});
