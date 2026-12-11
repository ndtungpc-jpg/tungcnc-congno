'use strict';
// Synthetic input only. Local SQLite, local archive, no Cloud credentials or endpoints.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{DatabaseSync,backup}=require('node:sqlite');
const root=path.resolve(__dirname,'../../..'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'tg-synthetic-seal-'));
const h=x=>crypto.createHash('sha256').update(x).digest('hex'),json=JSON.stringify;
const sql=p=>fs.readFileSync(path.join(root,p),'utf8'),here=p=>sql('sync/experiments/indexed-staged/'+p);
function extract(db){
 const state=db.prepare('SELECT version,data,versions,last_op FROM sync_state WHERE id=1').get();
 const receipts=db.prepare('SELECT sequence,operation_id,device_id,payload_hash,body,at FROM sync_operations ORDER BY sequence').all();
 return {state,receipts};
}
function testFile(){
 const db=new DatabaseSync(path.join(dir,'source.sqlite'));
 db.exec(sql('sync/schema.sql'));
 db.exec("CREATE TABLE sync_initial_guard(id INTEGER PRIMARY KEY,used_operation TEXT,owner_device_id TEXT,target TEXT,snapshot_hash TEXT,backup_ref TEXT)");
 db.exec(sql('deploy/v2.3/sync/owner-admin-initial.sql'));
 for(const f of ['runtime-schema.sql','runtime-snapshot.sql','legacy-freeze-clone.sql'])db.exec(here(f));
 const audit=Array.from({length:685},(_,i)=>({id:'event-'+i,note:'MDF ơư 🪵 '.repeat(135)}));
 const legacy={id:1,version:3,data:json({partners:[{id:'p',type:'customer'}],orders:[],payments:[],audit}),versions:json({'["orders","removed"]':5}),last_op:'old-3'};
 db.prepare('UPDATE sync_state SET version=?,data=?,versions=?,last_op=? WHERE id=1').run(legacy.version,legacy.data,legacy.versions,legacy.last_op);
 for(let i=1;i<=3;i++)db.prepare('INSERT INTO sync_operations VALUES(?,?,?,?,?,?)').run('old-'+i,'fixture',h('fixture-'+i),i,json({sequence:i}),1000+i);
 return db;
}
(async()=>{
 const db=testFile(), state=()=>extract(db);
 const phase=()=>db.prepare('SELECT * FROM tg_clone_freeze WHERE id=1').get();
 const freeze=(cursor=3,last='old-3')=>db.prepare("UPDATE tg_clone_freeze SET phase='frozen',cursor=?,last_op=?,epoch=epoch+1").run(cursor,last);
 const cancel=()=>db.exec("UPDATE tg_clone_freeze SET phase='legacy',cursor=NULL,last_op=NULL,archive_hash=NULL,archive_rows=NULL,proof_a=NULL,proof_b=NULL,epoch=epoch+1");
 assert.equal(phase().phase,'legacy');
 assert.throws(()=>db.exec("INSERT OR REPLACE INTO sync_operations VALUES('old-3','fixture','h',3,'{}',1)"),/receipt immutable/);
 assert.throws(()=>freeze(3,'wrong'),/head mismatch/);assert.throws(()=>freeze(2,'old-2'),/head mismatch/);
 freeze();assert.throws(()=>db.exec("UPDATE sync_state SET version=4 WHERE id=1"),/legacy state frozen/);
 assert.throws(()=>db.exec("INSERT OR REPLACE INTO sync_state VALUES(1,4,'{}','{}','wrong')"),/legacy state frozen/);
 assert.throws(()=>db.exec('DELETE FROM sync_state'),/legacy state frozen/);
 assert.throws(()=>db.exec("INSERT INTO sync_operations VALUES('race','fixture','h',4,'{}',1)"),/receipts frozen/);
 assert.throws(()=>db.exec("UPDATE sync_operations SET body='{}' WHERE sequence=3"),/receipt immutable/);
 assert.throws(()=>db.exec("DELETE FROM sync_operations WHERE sequence=3"),/receipt immutable/);
 assert.throws(()=>db.exec('DELETE FROM tg_clone_freeze'),/phase cannot be removed/);
 assert.throws(()=>db.exec("INSERT OR REPLACE INTO tg_clone_freeze(id,phase) VALUES(1,'legacy')"),/phase cannot be replaced/);
 assert.throws(()=>db.exec("INSERT INTO ex261209_ix2_receipt VALUES('x',4,1,1,'[\"x\"]')"),/indexed writes held/);
 cancel();assert.equal(phase().phase,'legacy');
 freeze();
 const baseline=state(),sourceRoot=h(json(baseline)),target=path.join(dir,'independent-archive.sqlite');
 await backup(db,target);
 const restored=new DatabaseSync(target,{readOnly:true});
 assert.deepEqual(extract(restored),baseline);
 assert.equal(h(json(extract(restored))),sourceRoot);
 restored.close();
 const copied=fs.readFileSync(target);assert(copied.length>1000000);
 const damaged=JSON.parse(json(baseline));damaged.receipts[1].body='{}';
 const damagedRoot=h(json(damaged));assert.notEqual(damagedRoot,sourceRoot);
 const data=JSON.parse(baseline.state.data),versions=JSON.parse(baseline.state.versions),kinds=['partners','orders','payments','audit'];
 const fields=Object.keys(data).map(k=>[k,Array.isArray(data[k]),null]);
 const rows=new Map();
 for(const kind of kinds)for(const x of data[kind])rows.set(json([kind,x.id]),x);
 for(const k of Object.keys(versions))if(!rows.has(k))rows.set(k,null);
 db.prepare("UPDATE tg_clone_freeze SET archive_hash=?,archive_rows=?,epoch=epoch+1").run(sourceRoot,rows.size);
 const open=(a,b)=>db.prepare("UPDATE tg_clone_freeze SET phase='indexed',proof_a=?,proof_b=?,epoch=epoch+1").run(a,b);
 assert.throws(()=>open(sourceRoot,sourceRoot),/proofs required/);
 db.prepare("INSERT INTO ex261209_ix2_snapshot_meta VALUES(1,?)").run(json(fields));
 assert.throws(()=>open(sourceRoot,sourceRoot),/proofs required/);
 const put=db.prepare('INSERT INTO ex261209_ix2_record VALUES(?,?,?,?)');
 const order=db.prepare('INSERT INTO ex261209_ix2_ordering VALUES(?,?,?,?)');
 let pos=0;
 for(const [k,v] of rows){
  const [kind,id]=JSON.parse(k);put.run(kind,id,versions[k]??0,v===null?null:json(v));order.run(kind,id,pos++,Object.hasOwn(versions,k)?0:1);
 }
 function readShadow(pageSize){
  const fieldList=JSON.parse(db.prepare('SELECT fields FROM ex261209_ix2_snapshot_meta').get().fields);
  const restoredData=Object.fromEntries(fieldList.map(([k,isList,val])=>[k,isList?[]:val])),restoredVersions={};
  const read=db.prepare('SELECT o.pos,o.missing_version,r.* FROM ex261209_ix2_ordering o JOIN ex261209_ix2_record r ON r.kind=o.kind AND r.id=o.id WHERE o.pos>? ORDER BY o.pos LIMIT ?');
  let after=-1;
  for(;;){const page=read.all(after,pageSize);if(!page.length)break;for(const row of page){after=row.pos;if(row.body!==null) restoredData[row.kind].push(JSON.parse(row.body));if(!row.missing_version)restoredVersions[json([row.kind,row.id])]=row.v;}}
  return h(json({state:{...baseline.state,data:json(restoredData),versions:json(restoredVersions)},receipts:baseline.receipts}));
 }
 assert.throws(()=>open(sourceRoot,damagedRoot),/proofs required/);
 const proofA=readShadow(17),proofB=readShadow(24);assert.equal(proofA,sourceRoot);assert.equal(proofB,sourceRoot);
 open(proofA,proofB);assert.equal(phase().phase,'indexed');
 assert.throws(cancel,/invalid phase change/);
 db.exec("UPDATE tg_clone_freeze SET phase='recovery',epoch=epoch+1");
 assert.throws(cancel,/invalid phase change/);
 assert.throws(()=>db.exec("UPDATE sync_state SET version=4"),/legacy state frozen/);
 assert.throws(()=>db.exec("INSERT INTO ex261209_ix2_receipt VALUES('after',4,1,1,'[\"x\"]')"),/indexed writes held/);
 assert.deepEqual(state(),baseline);
 assert.equal(db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name IN ('sync_admin_initial_before','sync_admin_initial_after')").get().n,2);
 db.close();
 console.log(JSON.stringify({pass:true,archiveBytes:copied.length,sourceCursor:3,independentArchiveMatches:true,corruptionDetected:true,oldWritesAndReceiptsHeld:true,legacyReopenBeforeActivationOnly:true,existingOwnerTriggersRetained:true,platform:'local SQLite clone, synthetic only'}));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(dir,{recursive:true,force:true}));
