'use strict';
// Synthetic SQLite only. No live endpoints, authentication secrets, or business files.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),{DatabaseSync}=require('node:sqlite');
process.chdir(path.resolve(__dirname,'../..'));
const C=require('../core.js');global.TGSafety=require('../safety.js');global.TGReminderHistory=require('../../reminder-history.js');
const db=new DatabaseSync(':memory:');for(const f of ['schema','schema-paged-ledger'])db.exec(fs.readFileSync('sync/'+f+'.sql','utf8'));
const origin='https://tungcnc-congno.pages.dev',stub='https://isolated.invalid',hash=s=>crypto.createHash('sha256').update(s).digest('hex');
let failPage=false;
function statement(q,params=[]){const stmt=()=>db.prepare(q);return {bind(...p){return statement(q,p)},async first(){return stmt().get(...params)||null},async all(){return {results:stmt().all(...params)}},async run(){return this.runSync()},runSync(){if(failPage&&q.startsWith('INSERT INTO sync_ledger_pages')&&params[1]===3)throw Error('injected interrupted write');return {meta:{changes:Number(stmt().run(...params).changes)}}}}}
const env={DB:{prepare:statement,async batch(stmts){db.exec('BEGIN');try{const r=stmts.map(s=>s.runSync());db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}},PUBLIC_INITIAL_BOOTSTRAP:'disabled',TG_PAGED_LEDGER:'true'};
const ctx={TGSyncCore:C,TGReminderHistory,crypto:crypto.webcrypto,TextEncoder,TextDecoder,URL,Response,Date};vm.createContext(ctx);vm.runInContext(fs.readFileSync('sync/worker.js','utf8').replace(/import '[^']+';/g,'').replace('export default','globalThis.worker='),ctx);
function device(){const id=crypto.randomUUID(),keys=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});db.prepare('INSERT INTO sync_devices VALUES(?,?,?,?,?,?)').run(id,JSON.stringify(keys.publicKey.export({format:'jwk'})),origin,'ISOLATED','approved',Date.now());return {id,keys}}
const pc=device(),phone=device();
async function call(device,p,body,opts=env){const method=body?'POST':'GET',raw=body?JSON.stringify(body):'',time=String(Date.now()),nonce=crypto.randomBytes(24).toString('hex'),msg=[method,p,time,nonce,hash(raw)].join('\n'),signature=crypto.sign('sha256',Buffer.from(msg),{key:device.keys.privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
 const r=await ctx.worker.fetch(new Request(stub+p,{method,headers:{Origin:origin,'X-Device-Id':device.id,'X-Time':time,'X-Nonce':nonce,'X-Signature':signature},...(body?{body:raw}:{})}),opts);return [r.status,await r.json()];}
const empty=JSON.parse(db.prepare('SELECT data FROM sync_state').get().data);
empty.partners=[{id:'c',name:'Khách giả lập',type:'customer'}];
const oid=(i)=>'o-'+i;
const order=(i)=>({id:oid(i),partnerId:'c',title:'Vách thờ giả lập ơư công thức '+i+' 🪵',code:'MOCK-'+i,amount:150000.25+(i%1000),created:'2026-12-02',details:'Ghi chú thử đầy đủ '+('MDF—Vân gỗ '.repeat(55)),quoteItems:[{name:'Vách mẫu',unit:'bộ',quantity:1,unitPrice:150000,amount:150000}]});
const pair=(i)=>{const o=order(i),a={id:'audit-'+i,kind:'orders',action:'create',recordId:o.id,at:'2026-12-02T00:00:00Z',before:null,after:o};return [{kind:'orders',id:o.id,baseVersion:0,payload:o},{kind:'audit',id:a.id,baseVersion:0,payload:a}]};
const op=(dev,changes)=>({deviceId:dev.id,operationId:crypto.randomUUID(),schemaVersion:1,occurredAt:'2026-12-09T03:20:00Z',changes});
const stateRow=()=>db.prepare('SELECT * FROM sync_state').get(),receiptCount=()=>db.prepare('SELECT count(*) AS n FROM sync_operations').get().n;
(async()=>{
 const first=Array.from({length:725},(_,i)=>i).flatMap(pair),seed=C.apply(empty,first),oldVersions=C.initialVersions(seed);
 db.prepare('UPDATE sync_state SET version=3,data=?,versions=? WHERE id=1').run(JSON.stringify(seed),JSON.stringify(oldVersions));
 const source=stateRow();assert(Buffer.byteLength(source.data)+Buffer.byteLength(source.versions)<1900000);
 const batch=op(pc,Array.from({length:275},(_,i)=>i+725).flatMap(pair));assert(Buffer.byteLength(JSON.stringify(batch))<1000000);
 const expected=C.apply(seed,batch.changes);assert(Buffer.byteLength(JSON.stringify(expected))>2000000);
 assert.equal((await call(pc,'/api/sync/push',batch,{...env,TG_PAGED_LEDGER:'false'}))[0],413);
 assert.deepEqual(stateRow(),source);assert.equal(receiptCount(),0);
 failPage=true;assert.equal((await call(pc,'/api/sync/push',batch))[0],500);failPage=false;
 assert.deepEqual(stateRow(),source);assert.equal(receiptCount(),0);assert.equal(db.prepare('SELECT count(*) n FROM sync_ledger_pages').get().n,0);assert.equal(db.prepare('SELECT count(*) n FROM sync_ledger_legacy_checkpoint').get().n,0);
 const [accepted,ack]=await call(pc,'/api/sync/push',batch);assert.equal(accepted,201,JSON.stringify(ack));assert.equal(ack.sequence,4);
 const [retry,rbody]=await call(pc,'/api/sync/push',batch);assert.equal(retry,200);assert.equal(rbody.status,'duplicate');assert.equal(receiptCount(),1);
 const [snapshot,cold]=await call(phone,'/api/sync/snapshot');assert.equal(snapshot,200);assert(C.same(cold.data,expected));assert.equal(cold.sequence,4);assert.equal(cold.versions[C.key('orders',oid(999))],1);
 const [pull,tail]=await call(phone,'/api/sync/pull?after=3');assert.equal(pull,200);assert.equal(tail.operations.length,1);assert(C.same(C.apply(seed,tail.operations[0].changes),cold.data));
 const [status,amount]=await call(phone,'/api/sync/status');assert.equal(status,200);assert(C.same(amount.summary,C.summary(expected)));
 const backup=db.prepare('SELECT * FROM sync_ledger_legacy_checkpoint').get();assert.equal(backup.data,source.data);assert.equal(backup.versions,source.versions);assert.equal(backup.version,3);
 const wrong=op(phone,[{kind:'orders',id:oid(999),baseVersion:0,payload:{...order(999),amount:555}}]);assert.equal((await call(phone,'/api/sync/push',wrong))[0],409);assert.equal(receiptCount(),1);
 let current=expected;
 for(let j=0;j<3;j++){const month=op(pc,Array.from({length:180},(_,i)=>1000+j*180+i).flatMap(pair));const [ok,detail]=await call(pc,'/api/sync/push',month);assert.equal(ok,201,JSON.stringify(detail));current=C.apply(current,month.changes);const [out,pairState]=await call(phone,'/api/sync/snapshot');assert.equal(out,200);assert(C.same(pairState.data,current));}
 const bodyBytes=Buffer.byteLength(JSON.stringify(current));
 const maxPage=db.prepare('SELECT max(length(CAST(body AS BLOB))) n FROM sync_ledger_pages').get().n;
 assert(maxPage<400000);assert.equal(receiptCount(),4);assert.equal(stateRow().version,7);
 db.prepare('DELETE FROM sync_ledger_pages WHERE generation=7 AND part=0').run();assert.equal((await call(phone,'/api/sync/snapshot'))[0],500);
 console.log(JSON.stringify({pass:true,synthetic:true,initialExcelBytes:Buffer.byteLength(JSON.stringify(batch)),initialSQLRejection:413,ordersAfter:current.orders.length,cloudJsonBytes:bodyBytes,maxPageBytes:maxPage,ackRetryNoDuplicate:true,interruptedWriteRollsBack:true,replicaExact:true,oldSnapshotRetained:true,corruptPagesFailClosed:true},null,2));
})().catch(e=>{console.error(e);process.exit(1)});
