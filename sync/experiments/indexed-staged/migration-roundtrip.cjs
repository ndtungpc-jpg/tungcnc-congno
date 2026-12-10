// Isolated legacy extraction proof. Does not accept a user ledger, open files, or deploy.
const assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const kinds=['partners','orders','payments','audit','trash','excelImports','reminderTemplates','reminderEvents'];
const kv=(k,id)=>JSON.stringify([k,id]), rid=r=>r.id||r.sha256;
function project(legacy){
 const data=JSON.parse(legacy.data),vv=JSON.parse(legacy.versions),rows=new Map();
 const fields=Object.entries(data).map(([k,v])=>kinds.includes(k)?[k,true,null]:[k,false,v]);
 for(const [k,arr] of Object.entries(data)){
  if(!kinds.includes(k))continue;
  if(!Array.isArray(arr))throw Error('invalid record field');
  arr.forEach((row,position)=>{const id=rid(row),key=kv(k,id);
   if(typeof id!=='string'||!id.length||rows.has(key))throw Error('invalid or duplicate active id');
   rows.set(key,[k,id,vv[key]??null,position,JSON.stringify(row)]);
  });
 }
 for(const [key,version] of Object.entries(vv)){
  const [k,id]=JSON.parse(key);
  if(kv(k,id)!==key||!kinds.includes(k)||typeof id!=='string'||!id.length||!Number.isSafeInteger(version)||version<0)throw Error('invalid version');
  if(!rows.has(key))rows.set(key,[k,id,version,null,null]);
 }
 return {fields,rows:[...rows.values()]};
}
function restore(db,fields){
 const data={},versions={};const list=db.prepare('SELECT id,kind,version,pos,body FROM migration_order ORDER BY kind,pos');
 for(const [k,isList,value] of fields)data[k]=isList?[]:value;
 for(const row of list.iterate()){
  if(row.body!==null)data[row.kind].push(JSON.parse(row.body));
  if(row.version!==null)versions[kv(row.kind,row.id)]=row.version;
 }
 return {data,versions};
}
const db=new DatabaseSync(':memory:');
db.exec('CREATE TABLE migration_order (kind TEXT,id TEXT,version INTEGER,pos INTEGER,body TEXT,PRIMARY KEY(kind,id))');
const snap={
 schemaVersion:2,revision:13,partners:[{id:'c1',name:'Tùng–mẫu'}],orders:[
  {id:'b',partnerId:'c1',amount:80156.25},{id:'a',partnerId:'c1',amount:57000.125}],
 payments:[{id:'p',orderId:'b',amount:23000.25}],audit:[{id:'z'}],trash:[],recovery:[{label:'metadata'}],
 excelImports:[{sha256:'simulated-hash'}],reminderEvents:[],unknownField:{preserve:true}
};
const versions={[kv('partners','c1')]:2,[kv('orders','a')]:1,[kv('orders','b')]:4,[kv('orders','deleted')]:9,[kv('payments','p')]:1,[kv('excelImports','simulated-hash')]:1,[kv('reminderTemplates','old')]:2};
const p=project({data:JSON.stringify(snap),versions:JSON.stringify(versions)});
for(const row of p.rows)db.prepare('INSERT INTO migration_order VALUES(?,?,?,?,?)').run(...row);
const r=restore(db,p.fields);assert.equal(JSON.stringify(r.data),JSON.stringify(snap));assert.deepEqual(r.versions,versions);
assert.equal(db.prepare('SELECT body FROM migration_order WHERE id=?').get('deleted').body,null);
assert.equal(db.prepare('SELECT version FROM migration_order WHERE id=?').get('z').version,null);
assert.throws(()=>project({data:JSON.stringify({...snap,orders:[...snap.orders,snap.orders[0]]}),versions:'{}'}),/duplicate/);
console.log('PASS exact snapshot order and fields, fractional amounts, version tombstones and missing versions');
