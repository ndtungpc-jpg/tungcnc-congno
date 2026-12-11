(function(root){'use strict';const C=root.TGSyncCore,R=root.TGSyncReview,enc=new TextEncoder(),clone=x=>structuredClone(x),hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
class SyncEngine{
 constructor({store,api,origin,canApply=()=>true,onApply=()=>{},onStatus=()=>{},fetcher=(...args)=>fetch(...args),cryptoProvider=crypto,retryBackoff=false,indexedRehearsal=false,now=Date.now}){Object.assign(this,{store,api,origin,canApply,onApply,onStatus,fetcher,crypto:cryptoProvider,retryBackoff,indexedRehearsal,now});this.busy=false;}
 async sha(s){return hex(await this.crypto.subtle.digest('SHA-256',enc.encode(s)))}
 op(changes,meta){return {schemaVersion:1,operationId:this.crypto.randomUUID(),deviceId:meta.deviceId,occurredAt:new Date().toISOString(),changes}}
 projected(meta){const v={...(meta.bootstrapJob?C.initialVersions(meta.bootstrapJob.snapshot):meta.versions)};for(const op of meta.outbox)for(const c of op.changes)v[C.key(c.kind,c.id)]=(v[C.key(c.kind,c.id)]||0)+1;return v}
 async enable(label){const r=await this.store.read();if(r.meta?.enabled)return r.meta;C.validate(r.main);if(!R.bootstrapMetrics(r.main).snapshotFits)throw Error('Snapshot vượt 5.000.000 byte; chưa bật đồng bộ, dữ liệu giữ nguyên');const keys=await this.crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);const meta={schemaVersion:1,serial:1,enabled:true,deviceId:this.crypto.randomUUID(),label,privateKey:keys.privateKey,publicJwk:await this.crypto.subtle.exportKey('jwk',keys.publicKey),cursor:0,versions:{},outbox:[],conflict:null,error:null,registered:false,approved:false,api:this.api,backups:[{at:new Date().toISOString(),reason:'before-first-sync',data:clone(r.main)}]};const changes=C.diff({partners:[],orders:[],payments:[]},r.main,{});meta.bootstrapPending=changes.length>0;await this.store.write(r.main,r.meta?.serial||0,null,meta);return meta;}
 async saveLocal(before,candidate){const r=await this.store.read();if(!C.same(r.main,before))throw Error('Kho đã thay đổi ở cửa sổ khác');const meta=r.meta;if(!meta?.enabled)return false;const changes=C.diff(before,candidate,this.projected(meta));const next=clone(meta);if(changes.length)next.outbox.push(this.op(changes,next));next.serial++;await this.store.write(before,meta.serial,candidate,next);return true;}
 async call(meta,path,{method='GET',body}={}){const raw=body===undefined?'':JSON.stringify(body),time=String(Date.now()),nonce=hex(this.crypto.getRandomValues(new Uint8Array(24)));const headers={Origin:this.origin,'Content-Type':'application/json'};
 if(path!=='/api/devices/register'){headers['X-Device-Id']=meta.deviceId;headers['X-Time']=time;headers['X-Nonce']=nonce;headers['X-Signature']=hex(await this.crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},meta.privateKey,enc.encode([method,path,time,nonce,await this.sha(raw)].join('\n'))));}
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),20000);try{const r=await this.fetcher((meta.api||this.api)+path,{method,headers,body:method==='GET'?undefined:raw,cache:'no-store',credentials:'omit',signal:ac.signal});const retryAfter=r.headers?.get('Retry-After');let value;try{value=await r.json()}catch{throw Object.assign(Error('Máy chủ không trả dữ liệu đồng bộ hợp lệ (HTTP '+r.status+'); giữ nguyên dữ liệu và hàng đợi'),{status:r.status,retryAfter})}if(!r.ok)throw Object.assign(Error(value.error||('HTTP '+r.status)),{status:r.status,data:value,retryAfter});return value;}finally{clearTimeout(timer)}}
 nextRetry(previous,e){if(!this.retryBackoff||!(e?.name==='AbortError'||e instanceof TypeError||[429,500,502,503,504].includes(e?.status)))return null;
 const now=this.now(),attempt=Math.min(10,(Number.isSafeInteger(previous?.attempt)&&previous.attempt>=0?previous.attempt:0)+1),base=Math.min(1800000,60000*2**(attempt-1));
 const header=e.retryAfter;const hint=typeof header==='string'&&/^\d+$/.test(header)?Number(header)*1000:typeof header==='string'?Date.parse(header)-now:0;
 const seconds=e.data?.retryAfterSeconds,bodyHint=Number.isInteger(seconds)&&seconds>0?seconds*1000:0;
 const delay=Math.max(base,Math.min(86400000,Math.max(0,Number.isFinite(hint)?hint:0,bodyHint)));
 return {attempt,at:now+delay};}
 async metaUpdate(fn){const r=await this.store.read();const m=clone(r.meta);fn(m);m.serial++;await this.store.write(r.main,r.meta.serial,null,m);return m}
 async initialPreview(){if(this.busy)throw Error('Đang đồng bộ; thử lại sau');this.reviewing=true;try{const r=await this.store.read();if(!r.meta?.enabled||!r.meta.approved||!r.meta.bootstrapPending||r.meta.outbox.length||r.meta.bootstrapJob)throw Error('Cần thiết bị đã duyệt, chưa gửi và hàng đợi trống');const remote=await this.call(r.meta,'/api/sync/bootstrap/status');if(!remote.empty||remote.target!=='production-v23')throw Error('D1 nghiệm thu không trống hoặc sai đích');const snapshot=C.initialSnapshot(r.main),text=JSON.stringify(snapshot),snapshotHash=await this.sha(text),versions=C.initialVersions(snapshot),stream=new Blob([text]).stream().pipeThrough(new CompressionStream('gzip')),compressedBytes=new Uint8Array(await new Response(stream).arrayBuffer());let binary='';for(const b of compressedBytes)binary+=String.fromCharCode(b);const compressed=btoa(binary);const request={schemaVersion:1,operationId:this.crypto.randomUUID(),deviceId:r.meta.deviceId,expectedSequence:0,ownerConfirmed:true,backupConfirmed:true,encoding:'gzip-base64',snapshotHash,compressed};
 if(enc.encode(text).length>5000000||enc.encode(text+JSON.stringify(versions)+request.operationId).length>1900000||compressed.length>800000||R.bytes(request)>1000000||R.bytes({schemaVersion:1,type:'initial-snapshot',operationId:request.operationId,deviceId:r.meta.deviceId,snapshotHash,snapshot})+200>1900000)throw Error('Snapshot/versions/biên nhận hoặc request nén vượt giới hạn; chưa thay đổi dữ liệu');
 return {main:clone(r.main),serial:r.meta.serial,snapshot,request,remote,summary:C.summary(snapshot),bytes:enc.encode(text).length,requestBytes:R.bytes(request),stateRowBytes:enc.encode(text+JSON.stringify(versions)+request.operationId).length};}catch(e){this.reviewing=false;throw e;}}
 async initialConfirm(preview,{ownerConfirmed=false,backupConfirmed=false}={}){if(this.busy)throw Error('Đang đồng bộ');this.busy=true;try{if(!ownerConfirmed||!backupConfirmed)throw Error('Cần xác nhận chủ xưởng và bản sao lưu độc lập');const r=await this.store.read();if(r.meta.serial!==preview.serial||!C.same(r.main,preview.main))throw Error('Dữ liệu đổi sau xem trước; kiểm tra lại');const remote=await this.call(r.meta,'/api/sync/bootstrap/status');if(!remote.empty||remote.grant?.deviceId!==r.meta.deviceId||remote.grant?.hash!==preview.request.snapshotHash||!remote.grant?.backupConfirmed)throw Error('Chờ chủ xưởng duyệt đúng mã thiết bị/hash/sao lưu trên D1 nghiệm thu');const m=clone(r.meta);m.backups.push({at:new Date().toISOString(),reason:'before-atomic-initial-snapshot',data:clone(r.main),pending:clone(m.outbox)});m.bootstrapJob={request:clone(preview.request),snapshot:clone(preview.snapshot)};m.serial++;m.error=null;await this.store.write(r.main,r.meta.serial,null,m);return {operationId:m.bootstrapJob.request.operationId};}finally{this.busy=false;this.reviewing=false;}}
 async receiveInitial(op,r){const m=clone(r.meta);if(op.sequence!==1||op.type!=='initial-snapshot'||await this.sha(JSON.stringify(op.snapshot))!==op.snapshotHash)throw Error('Biên nhận snapshot không hợp lệ');C.validate(op.snapshot);if(!C.same(op.snapshot,C.initialSnapshot(op.snapshot)))throw Error('Snapshot có dữ liệu ngoài phạm vi');const own=m.bootstrapJob?.request.operationId===op.operationId;
 if(own&&m.bootstrapJob.request.snapshotHash!==op.snapshotHash)throw Error('Biên nhận khác snapshot đã duyệt');
 if(!own&&(m.outbox.length||!C.isEmpty(r.main)&&!C.same(C.initialSnapshot(r.main),op.snapshot))){m.conflict={reason:'Snapshot khởi tạo khác dữ liệu cục bộ; cần đối chiếu rõ ràng',remote:{sequence:1,operationId:op.operationId,snapshotHash:op.snapshotHash},local:m.outbox};m.serial++;await this.store.write(r.main,r.meta.serial,null,m);return false;}
 let next=null;if(!own){if(!this.canApply()){this.deferred=true;return false;}next={...clone(r.main),...clone(op.snapshot),recovery:clone(r.main.recovery||[]),revision:(r.main.revision||0)+1};C.validate(next);m.backups.push({at:new Date().toISOString(),reason:'before-receive-initial-snapshot',data:clone(r.main)});}
 m.versions=C.initialVersions(op.snapshot);m.cursor=1;m.bootstrapPending=false;m.bootstrapJob=null;m.error=null;m.serial++;await this.store.write(r.main,r.meta.serial,next,m);if(next)await this.onApply(next);return true;}
 async receive(op){const r=await this.store.read(),m=clone(r.meta);if(op.sequence<=m.cursor)return;if(op.sequence!==m.cursor+1)throw Error('Cursor không liên tục; không tự bỏ qua dữ liệu');const own=m.outbox.find(x=>x.operationId===op.operationId);let next=null;
 if(op.type==='initial-snapshot')return this.receiveInitial(op,r);
 if(!own){const touched=new Set(op.changes.map(c=>C.key(c.kind,c.id)));if(m.outbox.some(x=>x.changes.some(c=>touched.has(C.key(c.kind,c.id))))){m.conflict={reason:'Thiết bị khác sửa bản ghi đang chờ gửi',remote:op,local:m.outbox,summary:C.summary(r.main)};m.serial++;await this.store.write(r.main,r.meta.serial,null,m);return false;}
 if(!this.canApply()){this.deferred=true;return false;}next=C.apply(r.main,op.changes);next.revision=(r.main.revision||0)+1;try{C.validate(next)}catch(e){m.conflict={reason:e.message,remote:op,local:m.outbox,summary:C.summary(r.main)};m.serial++;await this.store.write(r.main,r.meta.serial,null,m);return false;}m.backups.push({at:new Date().toISOString(),reason:'before-pull-'+op.sequence,data:clone(r.main)});
 }
 for(const c of op.changes)m.versions[C.key(c.kind,c.id)]=c.version;m.cursor=op.sequence;m.outbox=m.outbox.filter(x=>x.operationId!==op.operationId);m.error=null;m.serial++;await this.store.write(r.main,r.meta.serial,next,m);if(next)await this.onApply(next);return true;}
 stagedPreflight(op){
  const changes=Array.isArray(op?.changes)?op.changes:[],id=op?.operationId;
  const envelope={schemaVersion:op?.schemaVersion,deviceId:op?.deviceId,operationId:id,occurredAt:op?.occurredAt,n:127,changes:[]};
  const bytes=enc.encode(JSON.stringify({...envelope,changes})).byteLength;
  const largest=changes.reduce((max,c)=>Math.max(max,enc.encode(JSON.stringify({...envelope,changes:[c]})).byteLength),0);
  return {operationId:id,changes:changes.length,bytes,largest,wirePartBytes:30000,ready:changes.length>0&&changes.length<=2000&&largest<=30000};
 }
 async stagedPush(meta,op){
  const check=this.stagedPreflight(op);
  if(!check.ready)throw Object.assign(Error('Lô có bản ghi hoặc số mục vượt giới hạn gửi; đã giữ dữ liệu và hàng đợi, không cần nhập lại Excel'),{status:413,data:{reason:'staged-preflight',...check}});
  const {schemaVersion,deviceId,operationId,occurredAt}=op, common={schemaVersion,deviceId,operationId,occurredAt};
  const parts=[],bytes=c=>enc.encode(JSON.stringify(c)).byteLength;
  const make=(changes,n)=>({...common,n,changes});
  let changes=[];
  for(const c of op.changes){
   if(changes.length&&(changes.length>=100||bytes(make([...changes,c],parts.length))>22000)){parts.push(make(changes,parts.length));changes=[];}
   if(bytes(make([c],parts.length))>30000)throw Error('Bản ghi vượt kích thước phần; giữ nguyên hàng đợi');
   changes.push(c);
  }
  if(changes.length)parts.push(make(changes,parts.length));
  if(!parts.length||parts.length>128||op.changes.length>2000)throw Error('Lô vượt giới hạn số phần; giữ nguyên hàng đợi');
  const post=(q,body)=>this.call(meta,'/api/sync/staged/'+q,{method:'POST',body});
  const hashes=await Promise.all(parts.map(p=>this.sha(JSON.stringify(p))));
  const current=await this.call(meta,'/api/sync/staged/status?op='+encodeURIComponent(operationId));
  if(current.committed){if(!C.same(current.hashes,hashes))throw Error('Biên nhận không khớp lô gốc');return current;}
  for(const p of parts){
   const expected=hashes[p.n],old=current.received?.find(x=>x.n===p.n);
   if(old){if(old.hash!==expected)throw Error('Phần đã gửi khác dữ liệu gốc');continue;}
   const ack=await post('part',{...p,sha256:expected});if(ack.hash!==expected)throw Error('Xác nhận phần không khớp');
  }
  const ack=await post('commit',{...common,rows:op.changes.length,hashes});
  if(!ack.committed||!C.same(ack.hashes,hashes))throw Error('Chưa xác nhận được lô gốc');
  return ack; // Only receive() clears the same operation from outbox after the pull.
 }
 async snapshot(meta){
  if(!this.indexedRehearsal)return this.call(meta,'/api/sync/snapshot');
  const first=await this.call(meta,'/api/sync/staged/snapshot-start'),data=Object.create(null),versions=Object.create(null),seen=new Set();
  if(!Number.isSafeInteger(first.sequence)||!Array.isArray(first.fields))throw Error('Snapshot không hợp lệ');
  for(const e of first.fields){
   if(!Array.isArray(e)||e.length!==3||typeof e[0]!=='string'||['__proto__','constructor','prototype'].includes(e[0])||Object.hasOwn(data,e[0])||!!e[1]!==C.kinds.includes(e[0]))throw Error('Trường snapshot không hợp lệ');
   data[e[0]]=e[1]?[]:e[2];
  }
  let after=-1;
  for(let i=0;i<5000;i++){
   const p=await this.call(meta,'/api/sync/staged/snapshot-page?seq='+first.sequence+'&after='+after);
   if(p.sequence!==first.sequence||!Array.isArray(p.rows))throw Error('Trang snapshot không hợp lệ');
   for(const r of p.rows){
    const k=C.key(r.kind,r.id);
    if(!C.kinds.includes(r.kind)||typeof r.id!=='string'||!r.id||seen.has(k)||!Number.isSafeInteger(r.pos)||r.pos<=after||!Number.isSafeInteger(r.v)||r.v<0||![0,1].includes(r.missing_version))throw Error('Bản ghi snapshot không hợp lệ');
    after=r.pos;seen.add(k);
    if(!r.missing_version)versions[k]=r.v;
    if(r.body!==null){const value=JSON.parse(r.body);if(C.rid(value)!==r.id)throw Error('Sai mã bản ghi snapshot');(data[r.kind]??=[]).push(value);}
   }
   if(p.next===null&&!p.rows.length){const snapshot={sequence:first.sequence,data,versions,...(first.environment?{environment:first.environment}:{})};C.validate(snapshot.data);return snapshot;}
   if(!p.rows.length||p.next!==after)throw Error('Mốc trang snapshot không liên tục');
  }
  throw Error('Snapshot vượt giới hạn kiểm tra; giữ nguyên dữ liệu');
 }
 async stagedPull(meta){
  const r=await this.call(meta,'/api/sync/staged/pull?after='+meta.cursor),operations=[];
  for(const x of r.operations){
   if(!Array.isArray(x.hashes)||x.hashes.length<1||x.hashes.length>128||!Number.isInteger(x.rows)||x.rows<1||x.rows>2000)throw Error('Manifest lô nhận không hợp lệ');
   const parts=[];
   for(let n=0;n<x.hashes.length;n++){
    const part=await this.call(meta,'/api/sync/staged/read-part?op='+encodeURIComponent(x.operationId)+'&n='+n);
    if(typeof part.body!=='string'||enc.encode(part.body).byteLength>32000||part.hash!==x.hashes[n]||await this.sha(part.body)!==x.hashes[n])throw Error('Dữ liệu phần nhận không khớp biên nhận; giữ nguyên sổ');
    const p=JSON.parse(part.body);
    if(p.n!==n||p.operationId!==x.operationId||p.deviceId!==x.deviceId||p.occurredAt!==x.occurredAt||p.schemaVersion!==1||!Array.isArray(p.changes)||p.changes.length<1||p.changes.length>100)throw Error('Phần nhận không thuộc lô này');
    parts.push(...p.changes);
   }
   if(parts.length!==x.rows||new Set(parts.map(c=>C.key(c.kind,c.id))).size!==parts.length||parts.some(c=>!Number.isSafeInteger(c.baseVersion)||c.baseVersion<0||c.baseVersion>=Number.MAX_SAFE_INTEGER))throw Error('Bản ghi nhận không khớp lô');
   operations.push({operationId:x.operationId,sequence:x.sequence,schemaVersion:1,deviceId:x.deviceId,occurredAt:x.occurredAt,changes:parts.map(c=>({...c,version:c.baseVersion+1}))});
  }
  return {operations,hasMore:r.hasMore};
 }
 async pull(){for(let i=0;i<20;i++){const {meta}=await this.store.read(),r=this.indexedRehearsal?await this.stagedPull(meta):await this.call(meta,'/api/sync/pull?after='+meta.cursor);for(const op of r.operations)if(!await this.receive(op))return false;if(!r.hasMore)return true;}throw Error('Còn nhiều dữ liệu; tiếp tục ở lượt sau')}
 async tick(){if(this.busy||this.reviewing)return;this.busy=true;this.deferred=false;let failure=null,observedMeta=null,waiting=false;try{let r=await this.store.read();observedMeta=r.meta;if(!r.meta?.enabled||r.meta.conflict)return;if(this.retryBackoff&&r.meta.retry?.at>this.now()){waiting=true;return;}this.onStatus('Đang đồng bộ');
 if(!r.meta.registered){await this.call(r.meta,'/api/devices/register',{method:'POST',body:{id:r.meta.deviceId,label:r.meta.label,publicJwk:r.meta.publicJwk}});await this.metaUpdate(m=>{m.registered=true});}
 r=await this.store.read();const d=await this.call(r.meta,'/api/device');if(d.status!=='approved'){await this.metaUpdate(m=>{m.approved=false;m.error='Thiết bị chờ chủ sở hữu duyệt: '+d.id});return;}await this.metaUpdate(m=>{m.approved=true;m.error=null});
 r=await this.store.read();if(r.meta.bootstrapJob){await this.call(r.meta,'/api/sync/bootstrap',{method:'POST',body:r.meta.bootstrapJob.request});if(!await this.pull())return;r=await this.store.read();}
 if(r.meta.bootstrapPending){await this.metaUpdate(m=>{m.error='Cần xem trước tiếp nhận dữ liệu cũ trước khi gửi';});return;}
 if(!await this.pull())return;
 for(let i=0;i<20;i++){r=await this.store.read();if(r.meta.conflict||!r.meta.outbox.length)break;if(this.indexedRehearsal)await this.stagedPush(r.meta,r.meta.outbox[0]);else await this.call(r.meta,'/api/sync/push',{method:'POST',body:r.meta.outbox[0]});if(!await this.pull())break;}
 if(this.retryBackoff&&(await this.store.read()).meta.retry)await this.metaUpdate(m=>{m.retry=null});
 }catch(e){failure=e.message||String(e);try{await this.metaUpdate(m=>{m.error=e.message;if(this.retryBackoff)m.retry=this.nextRetry(observedMeta?.retry,e);if(e.status===409)m.conflict={reason:e.message,server:e.data,local:m.outbox};});}catch{} }finally{this.busy=false;let r;try{r=await this.store.read()}catch(e){failure=failure||e.message||String(e);r={meta:observedMeta};}const displayMeta=failure?{...(r.meta||{}),error:failure}:r.meta;this.onStatus((waiting||(this.retryBackoff&&r.meta?.retry?.at>this.now()))?'Chờ gửi lại':failure?'Lỗi đồng bộ':r.meta?.conflict?'Lỗi đồng bộ':r.meta?.bootstrapPending?'Chờ đồng bộ':r.meta?.error?(r.meta.approved?'Lỗi đồng bộ':'Chờ đồng bộ'):r.meta?.enabled&&!r.meta.outbox.length&&!this.deferred?'Đã đồng bộ':'Chờ đồng bộ',displayMeta);}}
 async preview(){if(this.busy)throw Error('Đang đồng bộ; thử lại khi hoàn tất');this.reviewing=true;try{const r=await this.store.read();if(!r.meta?.enabled)throw Error('Chưa bật đồng bộ');const snapshot=await this.snapshot(r.meta);return {main:clone(r.main),serial:r.meta.serial,snapshot,review:R.plan(r.main,snapshot,r.meta)};}catch(e){this.reviewing=false;throw e;}}
 async resolve(preview,choices,{acknowledgeDuplicates=false}={}){if(this.busy)throw Error('Đang đồng bộ; chưa áp dụng');this.busy=true;try{const r=await this.store.read();if(r.meta.serial!==preview.serial||!C.same(r.main,preview.main))throw Error('Dữ liệu đã đổi sau xem trước; xem trước lại');const latest=await this.snapshot(r.meta);if(!C.same(latest,preview.snapshot))throw Error('Máy chủ đã đổi sau xem trước; xem trước lại');const target=R.choose(r.main,latest,preview.review,choices),m=clone(r.meta);m.backups.push({at:new Date().toISOString(),reason:'before-explicit-reconciliation',data:clone(r.main),pending:clone(m.outbox),conflict:clone(m.conflict),cursor:m.cursor,versions:clone(m.versions)});if(R.warnings(target).length&&!acknowledgeDuplicates)throw Error('Có đối tác/đơn/thanh toán nghi trùng; cần xác nhận đã đối chiếu, không tự gộp');const changes=C.diff(latest.data,target,latest.versions);m.outbox=R.batches(latest.data,changes,c=>this.op(c,m));m.cursor=latest.sequence;m.versions=clone(latest.versions);m.bootstrapPending=false;m.conflict=null;m.error=null;m.serial++;target.revision=(r.main.revision||0)+1;await this.store.write(r.main,r.meta.serial,target,m);await this.onApply(target);return {summary:C.summary(target),batches:m.outbox.length};}finally{this.busy=false;this.reviewing=false;}}
 async revoke(){const r=await this.store.read();await this.call(r.meta,'/api/device/revoke',{method:'POST',body:{}});await this.metaUpdate(m=>{m.approved=false;m.error='Thiết bị đã thu hồi';});}
}
root.TGSyncEngine=SyncEngine;if(typeof module!=='undefined')module.exports=SyncEngine;
})(globalThis);
