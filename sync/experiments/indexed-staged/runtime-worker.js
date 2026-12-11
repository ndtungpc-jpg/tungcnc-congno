// Synthetic rehearsal only; not a release-candidate ledger, no admin or backup writes here.
const P='ex261209_ix2_', enc=new TextEncoder();
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=c=>c?.id||c?.sha256;
const kinds=new Set(['partners','orders','payments','audit','trash','excelImports','reminderTemplates','reminderEvents']);
function header(p,d){
 return p&&p.deviceId===d.id&&uuid(p.operationId)&&p.schemaVersion===1&&typeof p.occurredAt==='string'&&p.occurredAt.length<=30&&Number.isFinite(Date.parse(p.occurredAt));
}
function validateShape(c){
 const r=c.payload;
 if(r===null)return;
 const S=globalThis.TGSafety,C=globalThis.TGSyncCore;
 // Existing validators, but only changed rows. Indexed SQL below checks actual ownership, holds, amounts, and groups.
 const base={partners:[],orders:[],payments:[],audit:[],trash:[],recovery:[]};
 if(['partners','orders','payments','audit','trash'].includes(c.kind)){
  if(c.kind==='orders')base.partners=[{id:r.partnerId,type:'customer',name:'ref'}];
  if(c.kind==='payments'){base.partners=[{id:'__validation',type:'customer',name:'ref'}];base.orders=[{id:r.orderId,partnerId:'__validation',amount:0}];}
  base[c.kind].push(r);S.validate(base);
  if(c.kind==='orders')C.validateDetails({orders:[r]});
 }
 if(c.kind==='reminderTemplates')C.validate({...base,reminderTemplates:[r]});
 if(c.kind==='reminderEvents'){
  const rows=[r];
  if(r.kind==='sent'){
   if(typeof r.exportId!=='string'||!r.exportId||r.exportId===r.id)throw Error('Lịch sử nhắc nợ thiếu mã lần xuất');
   rows.push({id:r.exportId,partnerId:r.partnerId,kind:'export',type:'copy',at:r.at});
  }
  globalThis.TGReminderHistory.validate(rows);
 }
}
function projection(changes){
 if(!Array.isArray(changes)||changes.length<1||changes.length>100)throw Error('Số bản ghi trong phần không hợp lệ');
 return changes.map(c=>{
  if(!kinds.has(c.kind)||typeof c.id!=='string'||!c.id||c.id.length>250||!Number.isSafeInteger(c.baseVersion)||c.baseVersion<0||c.baseVersion>=Number.MAX_SAFE_INTEGER||Object.keys(c).sort().join('|')!=='baseVersion|id|kind|payload'||(c.payload!==null&&(!c.payload||typeof c.payload!=='object'||Array.isArray(c.payload)||key(c.payload)!==c.id)))throw Error('Bản ghi không hợp lệ');
  validateShape(c);
  const src=c.kind==='orders'?c.payload?.quoteSourceCode:null;
  if(src!=null&&typeof src!=='string')throw Error('Mã báo giá không hợp lệ');
  return {kind:c.kind,id:c.id,base:c.baseVersion,payload:c.payload,...(src?{normalizedQuoteCode:src.normalize('NFC').trim().toLocaleLowerCase('vi')}:{})};
 });
}
async function routeIndexed({db,device:d,url,method,raw,out,hash,switchTest,anchorSequence}){
 const anchor=Number.isSafeInteger(anchorSequence)&&anchorSequence>=0?anchorSequence:3;
 const run=(sql,...params)=>db.prepare(sql).bind(...params);
 if(switchTest&&url.pathname.startsWith('/api/sync/')){
  const phase=(await run(`SELECT mode FROM ${P}switch_gate WHERE id=1`).first())?.mode;
  const staged=url.pathname.startsWith('/api/sync/staged/');
  if(!staged||phase==='frozen'||!['indexed','recovery'].includes(phase)||phase==='recovery'&&method!=='GET')
   return out({error:'Tạm dừng đồng bộ khi chuyển bản. Giữ nguyên dữ liệu và lô chờ.'},503);
 }
 const op=url.searchParams.get('op');
 const jobBy=id=>run(`SELECT * FROM ${P}job WHERE op=?`,id).first();
 const receipt=id=>run(`SELECT * FROM ${P}receipt WHERE op=?`,id).first();
 const head=async()=>+(await run(`SELECT seq FROM ${P}head WHERE key=1`).first()).seq;
 const owner=(job,p)=>job?.device===d.id&&job.occurred===p.occurredAt&&job.revision===p.schemaVersion;
 if(url.pathname==='/api/sync/staged/status'&&method==='GET'){
  if(!uuid(op))return out({error:'Mã lô không hợp lệ'},400);
  const j=await jobBy(op);if(!j)return out({received:[]});
  if(j.device!==d.id)return out({error:'Mã lô đã được dùng'},409);
  const r=await receipt(op);if(r)return out({committed:true,seq:r.seq,hashes:JSON.parse(r.manifest)});
  return out({received:(await run(`SELECT n,hash FROM ${P}part WHERE op=? ORDER BY n`,op).all()).results});
 }
 if(url.pathname==='/api/sync/staged/part'&&method==='POST'){
  if(enc.encode(raw).length>32000)return out({error:'Phần vượt giới hạn'},413);
  const p=JSON.parse(raw);
  if(!header(p,d)||!Number.isInteger(p.n)||p.n<0||p.n>=128||!digest(p.sha256))return out({error:'Phần không hợp lệ'},400);
  const {sha256,...body}=p, packed=JSON.stringify(body);
  if(await hash(packed)!==sha256)return out({error:'Mã kiểm tra phần không khớp'},409);
  let changes;try{changes=projection(p.changes);}catch(e){return out({error:e.message},400);}
  const res=await db.batch([
   run(`INSERT OR IGNORE INTO ${P}job VALUES(?,?,?,?)`,p.operationId,d.id,p.occurredAt,p.schemaVersion),
   run(`INSERT INTO ${P}part (op,n,hash,projection,body) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM ${P}job WHERE op=? AND device=? AND occurred=? AND revision=?) AND NOT EXISTS(SELECT 1 FROM ${P}receipt WHERE op=?) ON CONFLICT(op,n) DO NOTHING`,p.operationId,p.n,sha256,JSON.stringify(changes),packed,p.operationId,d.id,p.occurredAt,p.schemaVersion,p.operationId),
   run(`SELECT p.hash,j.device,j.occurred,j.revision FROM ${P}part p JOIN ${P}job j ON j.op=p.op WHERE p.op=? AND p.n=?`,p.operationId,p.n),
  ]);
  const saved=res[2].results[0];return owner(saved,p)&&saved.hash===sha256?out({hash:sha256}):out({error:'Phần đã dùng hoặc thuộc thiết bị khác'},409);
 }
 if(url.pathname==='/api/sync/staged/commit'&&method==='POST'){
  if(enc.encode(raw).length>12000)return out({error:'Biên nhận vượt giới hạn'},413);
  const p=JSON.parse(raw);
  if(!header(p,d)||!Array.isArray(p.hashes)||p.hashes.length<1||p.hashes.length>128||!p.hashes.every(digest)||!Number.isInteger(p.rows)||p.rows<1||p.rows>2000)return out({error:'Biên nhận không hợp lệ'},400);
  if(!owner(await jobBy(p.operationId),p))return out({error:'Mã lô không tồn tại hoặc không thuộc thiết bị'},409);
  const manifest=JSON.stringify(p.hashes), prev=await receipt(p.operationId);
  if(prev)return (prev.manifest===manifest&&prev.expected_rows===p.rows)?out({committed:true,seq:prev.seq,hashes:p.hashes}):out({error:'Lô đã ghi với nội dung khác'},409);
  try{
   const r=await run(`INSERT INTO ${P}receipt (op,seq,expected_parts,expected_rows,manifest) SELECT ?,seq+1,?,?,? FROM ${P}head WHERE key=1 ON CONFLICT(op) DO NOTHING`,p.operationId,p.hashes.length,p.rows,manifest).run();
   const saved=await receipt(p.operationId);
   if(saved?.manifest!==manifest||saved.expected_rows!==p.rows)return out({error:'Lô đã ghi với nội dung khác'},409);
   return out({committed:true,seq:saved.seq,hashes:p.hashes},r.meta.changes?201:200);
  }catch(e){
   const reason=String(e);
   // Never report D1 availability/quotas as a version or business conflict.
   if(/incomplete batch|manifest mismatch|stale record|invalid row|invalid reminder export link|orphan|payment |quote code|UNIQUE constraint/i.test(reason))return out({error:'Lô chưa được ghi; cần đối chiếu dữ liệu'},409);
   throw e;
  }
 }
 if(url.pathname==='/api/sync/staged/snapshot-start'&&method==='GET'){
  const r=await run(`SELECT h.seq,m.fields FROM ${P}head h JOIN ${P}snapshot_meta m ON m.id=1 WHERE h.key=1`).first();
  return r?out({sequence:r.seq,fields:JSON.parse(r.fields)}):out({error:'Kho thử chưa có snapshot chuẩn'},503);
 }
 if(url.pathname==='/api/sync/staged/snapshot-page'&&method==='GET'){
  const seq=Number(url.searchParams.get('seq')),after=Number(url.searchParams.get('after'));
  if(!Number.isSafeInteger(seq)||seq<anchor||!Number.isSafeInteger(after)||after< -1)return out({error:'Trang snapshot không hợp lệ'},400);
  const r=await run(`WITH candidates AS (
    SELECT o.pos,o.kind,o.id,o.missing_version,r.v,r.body FROM ${P}ordering o JOIN ${P}record r ON r.kind=o.kind AND r.id=o.id
    WHERE o.pos>? AND (SELECT seq FROM ${P}head WHERE key=1)=? ORDER BY o.pos LIMIT 24
  ), budget AS (SELECT *,SUM(COALESCE(length(CAST(body AS BLOB)),0)+300) OVER(ORDER BY pos) total_bytes,ROW_NUMBER() OVER(ORDER BY pos) item FROM candidates)
   SELECT pos,kind,id,missing_version,v,body FROM budget WHERE total_bytes<=28000 OR item=1 ORDER BY pos`,after,seq).all();
  if(!r.results.length&&await head()!==seq)return out({error:'Sổ đã đổi; mở xem trước lại'},409);
  const next=r.results.at(-1)?.pos??null;
  return out({sequence:seq,rows:r.results,next});
 }
 if(url.pathname==='/api/sync/staged/pull'&&method==='GET'){
  const after=Number(url.searchParams.get('after'));
  const at=await head();
  if(!Number.isSafeInteger(after)||after<0||after>at)return out({error:'Mốc máy không khớp kho thử'},409);
  if(after<anchor)return out({status:'snapshot-required',sequence:at,error:'Thiết bị cần đối chiếu với bản sao sổ trước khi nhận; không ghi đè tự động'},409);
  const rows=(await run(`SELECT r.op,r.seq,r.manifest AS hashes,r.expected_rows AS rows,j.device AS deviceId,j.occurred AS occurredAt FROM ${P}receipt r JOIN ${P}job j ON r.op=j.op WHERE r.seq>? ORDER BY r.seq LIMIT 10`,after).all()).results;
  return out({operations:rows.map(r=>({operationId:r.op,sequence:r.seq,hashes:JSON.parse(r.hashes),rows:r.rows,deviceId:r.deviceId,occurredAt:r.occurredAt})),hasMore:rows.length===10});
 }
 if(url.pathname==='/api/sync/staged/read-part'&&method==='GET'){
  const n=Number(url.searchParams.get('n'));
  if(!uuid(op)||!Number.isInteger(n)||n<0||n>=128)return out({error:'Phần không hợp lệ'},400);
  const r=await run(`SELECT p.body,p.hash FROM ${P}part p JOIN ${P}receipt r ON r.op=p.op WHERE p.op=? AND p.n=?`,op,n).first();
  return r?out(r):out({error:'Phần chưa được ghi vào sổ'},404);
 }
 if(url.pathname.startsWith('/api/sync/'))return out({error:'Kho thử yêu cầu giao thức theo phần; không ghi qua lối cũ'},503);
 return null;
}

globalThis.TGIndexedRehearsalRoute=routeIndexed;
