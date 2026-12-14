(function(root){'use strict';
const Core=root.TGDebtCheckpoint;
let draft=null,busy=false;
const fmt=n=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(n)+' ₫';
const el=id=>document.getElementById(id);
const active=d=>draft===d&&Boolean(el('tgDebtCheckpointForm')?.closest('#modal.open'));
const snapshot=()=>canonicalRecord(committed);
const summarize=(d,day,target)=>Core.plan(state,d.pid,day,target,today(),{paymentDay:p=>paymentDateInfo(p).day});
const row=(label,value)=>'<div class="split" style="gap:12px;margin:6px 0"><span>'+esc(label)+'</span><b style="text-align:right;white-space:nowrap">'+esc(value)+'</b></div>';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(s)))),v=>v.toString(16).padStart(2,'0')).join('').slice(0,40);
root.openDebtCheckpoint=function(pid){
 const p=partner(pid);if(busy||!ready||!p||p.type!=='customer')return;
 const saved=p.debtCheckpoint,usable=saved&&Core.validDay(saved.day)&&saved.day<=today()&&Number.isFinite(saved.target)&&saved.target>=0;
 draft={pid,review:null};
 modal('Chốt số dư theo ngày · '+p.name,`<form id="tgDebtCheckpointForm" onsubmit="tgPreviewDebtCheckpoint(event)">
 <p class="muted">Dùng số còn nợ anh đã chốt với khách. Chỉ lưu mốc không thay đổi số dư.</p>
 <div class="fields"><label class="field">Ngày chốt (tính đến hết ngày)<input name="day" type="date" max="${today()}" required value="${usable?esc(saved.day):''}"></label><label class="field">Khách còn nợ (₫)<input name="amount" type="text" inputmode="decimal" autocomplete="off" required placeholder="Ví dụ 8.000.000" value="${usable?esc(new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(saved.target)):''}"></label></div>
 ${usable?'<p class="hint">Mốc gần nhất: '+esc(date(saved.day))+' · '+esc(fmt(saved.target))+' · '+(saved.kind==='recorded'?'Đã ghi thu bổ sung':'Chỉ đối chiếu')+'</p>':''}
 <button type="submit" class="btn">Xem chênh lệch</button><div id="tgDebtCheckpointResult" aria-live="polite"></div>
 <p id="tgDebtCheckpointStatus" role="status"></p><div class="foot"><button type="button" class="btn" onclick="closeModal()">Đóng</button></div></form>`);
 el('tgDebtCheckpointForm').addEventListener('input',e=>{
  if(e.target.name==='day'||e.target.name==='amount'){draft.review=null;el('tgDebtCheckpointResult').replaceChildren();el('tgDebtCheckpointStatus').textContent='';}
  else if(e.target.id==='tgDebtCheckpointAck'){el('tgDebtCheckpointRecord').disabled=!e.target.checked||busy;}
 });
};
root.tgPreviewDebtCheckpoint=function(e){
 e.preventDefault();const d=draft;if(!d||!active(d)||busy)return;
 const out=el('tgDebtCheckpointResult');d.review=null;out.replaceChildren();el('tgDebtCheckpointStatus').textContent='';
 try{
  groupSnapshotCheck(snapshot());
  const data=new FormData(e.target),m=summarize(d,data.get('day'),Core.amount(data.get('amount')));
  d.review={m,version:snapshot()};
  const kind=m.delta>0?'Chênh lệch cần đối chiếu':m.delta<0?'Số anh nhập cao hơn sổ':'Chênh lệch';
  const reported=m.reasons.some(v=>v.includes('chưa rõ ngày'))?'Nợ tính từ mục đủ ngày':'Nợ trong sổ đến '+date(m.day);
  out.innerHTML='<section class="panel" style="margin-top:10px">'+row(reported,fmt(m.historical))+row('Số anh chốt',fmt(m.target))+row(kind,fmt(Math.abs(m.delta)))+row('Nợ hiện tại',fmt(m.now))+
   (m.canRecord?row('Nợ hiện tại sau khi ghi thu',fmt(m.projected)):'')+
   (m.reasons.length?'<ul>'+m.reasons.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'')+
   (!m.canRecord&&m.delta<0?'<p>Kiểm tra đơn, giảm trừ hoặc mốc đã chốt. Không tự tạo khoản thu.</p>':'')+
   (m.canRecord?'<details><summary>Xem phân bổ vào '+m.allocations.length+' đơn trước mốc</summary>'+m.allocations.map(a=>row(a.title,fmt(a.amount))).join('')+'</details><p class="hint">App ghi một lần thu bổ sung vào ngày chốt, không ghi là ngày nhận tiền thực tế hay gán hình thức.</p><label><input type="checkbox" id="tgDebtCheckpointAck"> Toàn bộ khoản chênh là tiền khách đã trả mà chưa ghi sổ.</label>':'')+
   '<div class="actions"><button type="button" class="btn" onclick="tgSaveDebtCheckpoint(false)">Chỉ lưu mốc</button>'+
   (m.canRecord?'<button type="button" id="tgDebtCheckpointRecord" disabled class="btn primary" onclick="tgSaveDebtCheckpoint(true)">Ghi thu bổ sung</button>':'')+'</div></section>';
 }catch(err){el('tgDebtCheckpointStatus').textContent='Chưa xem được: '+err.message;}
};
async function checkCloud(){
 const sync=root.tgDeviceSync;
 if(!root.TG_ACCESS_MODE&&!sync)return;
 if(!sync||!navigator.onLine||sync.engine.busy||sync.engine.reviewing)throw Error('Chờ đồng bộ xong hoặc kiểm tra mạng rồi mở lại.');
 const {meta,main}=await sync.store.read();
 if(!meta?.enabled||!meta.approved||meta.bootstrapPending||meta.conflict||meta.outbox?.length||!root.TGSyncCore.same(main,committed))throw Error('Chờ máy báo Đã đồng bộ trước khi ghi thu bổ sung.');
 const path=sync.engine.indexedRehearsal?'/api/sync/staged/snapshot-start':'/api/sync/status';
 const remote=await sync.engine.call(meta,path);
 if(!Number.isSafeInteger(remote.sequence)||remote.sequence!==meta.cursor)throw Error('Sổ trên Cloud đã đổi. Đồng bộ lại rồi xem lại mốc.');
 const after=await sync.store.read();
 if(after.meta?.serial!==meta.serial||!root.TGSyncCore.same(after.main,main))throw Error('Sổ vừa đổi khi kiểm tra. Mở lại để đối chiếu.');
}
root.tgSaveDebtCheckpoint=async function(record){
 const d=draft;if(busy||!d?.review||!active(d)||!ready||saving)return;
 if(record&&(!d.review.m.canRecord||!el('tgDebtCheckpointAck')?.checked))return;
 const {m,version}=d.review;busy=true;
 const form=el('tgDebtCheckpointForm'),able=[...form.querySelectorAll('button,input')].filter(e=>!e.disabled);
 able.forEach(e=>e.disabled=true);
 const status=el('tgDebtCheckpointStatus');status.textContent=record?'Đang kiểm tra sổ trước khi ghi…':'Đang lưu mốc đối chiếu…';
 try{
  groupSnapshotCheck(version);
  let group=null;
  if(record){
   group=await hash([d.pid,m.day]);
   await checkCloud();
  }
  if(!active(d))return;
  groupSnapshotCheck(version);
  const latest=summarize(d,m.day,m.target);
  if(record){
   if(!latest.canRecord||latest.delta!==m.delta||canonicalRecord(latest.allocations)!==canonicalRecord(m.allocations))throw Error('Khoản chênh hoặc phân bổ đã đổi. Bấm Xem chênh lệch lại.');
   for(const a of latest.allocations)a.orderIdHash=await hash(a.orderId);
  }
  if(!active(d))return;
  groupSnapshotCheck(version);
  const saved=latest.customer.debtCheckpoint;
  if(!record&&saved?.day===m.day&&saved?.target===m.target){status.textContent='Mốc này đã được lưu. Số dư không đổi.';return;}
  const next=Core.change(committed,latest,{hash:group,at:new Date().toISOString()});
  TGSafety.validate(next);
  if(record&&root.TG_ACCESS_MODE){const R=root.TGSyncReview;if(!R?.batches)throw Error('Chưa kiểm được khả năng đồng bộ khoản thu.');if(next.payments.length-committed.payments.length>350)throw Error('Khoản thu liên quan quá nhiều đơn. Chưa ghi; hãy đối chiếu theo các mốc nhỏ hơn.');}
  state=next;
  if(await commit(record?'debt-checkpoint-receipt':'debt-checkpoint-memo')){
   draft=null;closeModal(true);toast(record?'Đã ghi một khoản thu bổ sung: '+fmt(latest.delta):'Đã lưu mốc đối chiếu. Số dư không đổi.');
  }else if(active(d)){status.textContent='Chưa lưu. Kiểm tra đồng bộ rồi bấm Xem chênh lệch lại.';d.review=null;}
 }catch(err){if(active(d)){status.textContent='Chưa ghi thay đổi: '+err.message;d.review=null;}}
 finally{busy=false;for(const e of able)if(e.isConnected)e.disabled=false;if(active(d)&&el('tgDebtCheckpointRecord'))el('tgDebtCheckpointRecord').disabled=!d.review||!el('tgDebtCheckpointAck')?.checked;}
};
})(globalThis);