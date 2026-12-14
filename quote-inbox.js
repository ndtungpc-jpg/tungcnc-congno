'use strict';
// Inbox uses its own localStorage key. Queuing or changing its status never writes accounting state.
const QUOTE_INBOX_KEY='tungcnc_quote_inbox_v215';
let inboxWritesPending=0;
function readQuoteInbox(){
 const raw=localStorage.getItem(QUOTE_INBOX_KEY);if(!raw)return [];
 let rows;try{rows=JSON.parse(raw)}catch{throw Error('Hộp thư có dữ liệu không đọc được; đã giữ nguyên, không tự đặt lại')}
 if(!Array.isArray(rows)||rows.some(x=>!x||!x.data||typeof x.data.transferId!=='string'||!['pending','later','rejected','accepted'].includes(x.status)))throw Error('Định dạng hộp thư không hợp lệ; không ghi đè dữ liệu cũ');
 if(new Set(rows.map(x=>x.data.transferId)).size!==rows.length)throw Error('Hộp thư có ID trùng; dữ liệu được giữ nguyên để đối chiếu');
 return rows;
}
function inboxSameCustomer(a,b){return normalizeName(a.customer?.name)===normalizeName(b.customer?.name)}
function inboxSameQuote(a,b){return a.data.transferId===b.data.transferId||(inboxSameCustomer(a.data,b.data)&&((a.fingerprint&&b.fingerprint&&a.fingerprint===b.fingerprint)||(a.data.source?.quoteCode&&normalizeName(a.data.source.quoteCode)===normalizeName(b.data.source?.quoteCode))))}
function inboxHasOrder(entry){return quoteAlreadyImported(entry.data,entry.fingerprint)||(entry.data.transferId.startsWith('tgq-v1-')&&state.orders.some(o=>quoteOrderBlocksImport(o)&&((o.quoteDirectFingerprint&&'tgq-v1-'+o.quoteDirectFingerprint===entry.data.transferId)||(entry.data.source?.quoteCode&&normalizeName(o.quoteSourceCode)===normalizeName(entry.data.source.quoteCode)))));}
async function mutateQuoteInbox(change){
 if(!navigator.locks)throw Error('Hộp thư cần Chrome hỗ trợ khóa lưu trên HTTPS; hãy giữ tệp JSON gốc và thử lại bằng Chrome mới');
 inboxWritesPending++;try{await navigator.locks.request(QUOTE_INBOX_KEY,()=>{const rows=readQuoteInbox();change(rows);if(rows.length>500)throw Error('Hộp thư vượt 500 báo giá');localStorage.setItem(QUOTE_INBOX_KEY,JSON.stringify(rows))});updateQuoteInboxBadge()}finally{inboxWritesPending--}
}
function updateQuoteInboxBadge(){
 const el=document.getElementById('quoteInboxCount');if(!el)return;
 try{const n=readQuoteInbox().filter(x=>x.status==='pending'&&!inboxHasOrder(x)).length;el.textContent=n?'('+n+')':'';el.title='Báo giá được thêm qua tệp JSON trên thiết bị này'}catch(err){el.textContent='!';el.title=err.message}
}
async function addQuoteToInbox(input,{idempotent=false}={}){
 const data=validateQuoteTransfer(input);
 if(data.transferId.startsWith('tgq-v1-')&&data.transferId!=='tgq-v1-'+await tgQuoteDigest(input))throw Error('Mã chuyển không khớp nội dung. Hãy xuất lại tệp báo giá.');
 const fingerprint=await quoteFingerprint(data),contentDigest=await tgQuoteDigest(data);
 if(quoteAlreadyImported(data,fingerprint))throw Error('Báo giá đã được tiếp nhận thành đơn');
 const entry={data,fingerprint,contentDigest,status:'pending',receivedAt:new Date().toISOString()};
 let alreadyQueued=false;
 await mutateQuoteInbox(rows=>{
  if(inboxHasOrder(entry))throw Error('Báo giá đã có đơn công nợ còn hiệu lực.');
  const index=rows.findIndex(x=>inboxSameQuote(x,entry)),old=rows[index];
  if(old){
   if(old.status==='accepted'&&!inboxHasOrder(old)){rows[index]={...entry,acceptedAt:old.acceptedAt||old.updatedAt||old.receivedAt||new Date().toISOString()};return;}
   if(idempotent&&old.data.transferId===data.transferId&&old.status==='pending'){alreadyQueued=true;return;}
   throw Error('Báo giá đã có trong hộp thư; hãy xem trạng thái của báo giá cũ');
  }
  rows.push(entry);
 });
 tab('quote-inbox');toast(alreadyQueued?'Báo giá đã có trong Hộp thư.':'Đã lưu báo giá chờ; chưa tạo đơn công nợ');return {alreadyQueued};
}
async function queueQuoteFile(e){
 const file=e.target.files?.[0];e.target.value='';if(!file)return;
 try{
  if(file.size>16*1024*1024)throw Error('Tệp vượt 16 MB');
  const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));
  if(data?.format==='tungcnc-quote-inbox')return await restoreQuoteInbox(data);
  if(file.size>2*1024*1024)throw Error('Tệp báo giá vượt 2 MB');
  await addQuoteToInbox(data);
 }catch(err){alert('Chưa thêm vào hộp thư: '+err.message)}
}
const inboxTabs={pending:'Chờ nhận',later:'Để sau',history:'Lịch sử'};
let inboxTab='pending',inboxHistory='all',inboxSearch='';
function inboxDisplayStatus(x){return inboxHasOrder(x)||x.status==='accepted'?'accepted':x.status}
function inboxPartition(rows){const r={pending:[],later:[],history:[]};for(const x of rows){const status=inboxDisplayStatus(x);r[status==='pending'||status==='later'?status:'history'].push(x);}for(const list of Object.values(r))list.sort((a,b)=>String(b.receivedAt||'').localeCompare(String(a.receivedAt||'')));return r;}
function inboxSearchText(s){return normalizeName(String(s||'')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')}
function changeQuoteInboxTab(t){if(inboxTabs[t]){inboxTab=t;inboxHistory='all';inboxSearch='';render()}}
function changeQuoteInboxHistory(f){if(['all','accepted','rejected'].includes(f)){inboxHistory=f;render()}}
function searchQuoteInbox(q){inboxSearch=q;const list=document.getElementById('tgInboxCards');if(list)list.innerHTML=quoteInboxCards(inboxPartition(readQuoteInbox())[inboxTab]);}
function quoteInboxCards(rows){
 const q=inboxSearchText(inboxSearch);
 const visible=rows.filter(x=>(inboxTab!=='history'||inboxHistory==='all'||inboxDisplayStatus(x)===inboxHistory)&&inboxSearchText([x.data.customer?.name,x.data.source?.quoteCode,x.data.source?.bundleName].join(' ')).includes(q));
 if(!visible.length)return '<div class="qi-empty">'+(q?'Không tìm thấy báo giá theo tên khách hoặc mã.':'Chưa có báo giá ở mục này.')+'</div>';
 return visible.map(x=>{
  const d=x.data,k=jsid(d.transferId),s=inboxDisplayStatus(x),source=d.source||{};
  const button=(label,fn,cls='')=>'<button type="button" class="qi-btn '+cls+'" onclick="'+fn+"('"+k+"')\">"+label+'</button>';
  const title=source.bundleName||d.items?.[0]?.name||'Báo giá';
  const info=[source.quoteCode,source.quoteDate?date(source.quoteDate):'',(d.items?.length||0)+' hạng mục'].filter(Boolean).map(esc).join(' · ');
  const label=s==='accepted'?(inboxHasOrder(x)?'Đã tiếp nhận':'Đơn cũ không còn hiệu lực'):s==='rejected'?'Đã từ chối':s==='later'?'Để sau':'';
  const actions=s==='pending'?button('Xem / Tiếp nhận','previewQueuedQuote','qi-main')+button('Để sau','postponeQueuedQuote')+(x.acceptedAt?'':'<details class="qi-tools"><summary aria-label="Thao tác khác">⋯</summary>'+button('Hủy và xóa hẳn','deleteUnusedQuote','qi-danger')+'</details>'):s==='later'||s==='rejected'?button('Đưa lại vào chờ','restoreQueuedQuote')+(x.acceptedAt?'':button('Hủy và xóa hẳn','deleteUnusedQuote','qi-danger')):!inboxHasOrder(x)?button('Nhập lại báo giá','restoreQueuedQuote'):'';
  return '<article class="qi-card"><div class="qi-title"><strong>'+esc(d.customer?.name||'Chưa có tên khách')+'</strong><b>'+money(d.totals?.grandTotal||0)+'</b></div><p>'+esc(title)+'</p><small>'+info+'</small>'+(label?'<span class="qi-tag">'+label+'</span>':'')+(actions?'<div class="qi-actions">'+actions+'</div>':'')+'</article>';
 }).join('');
}
function quoteInboxView(){
 try{
  const rows=inboxPartition(readQuoteInbox()),tabs=Object.entries(inboxTabs).map(([key,label])=>`<button type="button" role="tab" aria-selected="${key===inboxTab}" onclick="changeQuoteInboxTab('${key}')">${label} <small>${rows[key].length}</small></button>`).join('');
  const filters=inboxTab==='history'?'<div class="qi-actions qi-filter">'+[['all','Tất cả'],['accepted','Đã tiếp nhận'],['rejected','Đã từ chối']].map(([k,label])=>`<button class="qi-btn" type="button" aria-pressed="${inboxHistory===k}" onclick="changeQuoteInboxHistory('${k}')">${label}</button>`).join('')+'</div>':'';
  return `<style>
.q-inbox{max-width:720px;margin:0 auto 14px;color:#f4f5f8}.q-inbox .qi-head,.q-inbox .qi-title,.q-inbox .qi-actions{display:flex;gap:8px;align-items:center}.q-inbox .qi-head,.q-inbox .qi-title{justify-content:space-between;align-items:baseline}.q-inbox h2{font-size:clamp(22px,6vw,32px);margin:0}.q-inbox p{margin:5px 0;color:#b7c1ce;font-size:13px;overflow-wrap:anywhere}.q-inbox .qi-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;padding:4px;border:1px solid #37404d;border-radius:10px;background:#191d24;margin:15px 0 10px}.q-inbox :is(.qi-tabs button,.qi-btn,summary){border:1px solid #465262;border-radius:8px;background:#242d39;color:#ecf1fa;min-height:43px;padding:7px 9px;font-weight:680;font-size:13px;line-height:1.2}.q-inbox .qi-tabs button{border-color:transparent;white-space:nowrap;background:transparent;padding-inline:2px}.q-inbox .qi-tabs button[aria-selected=true],.q-inbox button[aria-pressed=true]{color:#ffe0a5;background:#302719;border-color:#7b6339}.q-inbox .qi-tabs small{background:#354052;border-radius:15px;padding:1px 5px;font-size:11px}.q-inbox input{display:block;width:100%;min-height:44px;background:#1c2028;border:1px solid #465262;color:#fff;border-radius:9px;padding:9px 12px;margin-bottom:10px}.q-inbox .qi-card,.q-inbox .qi-empty{background:#1c2028;border:1px solid #37404d;border-radius:12px;padding:13px;margin-bottom:9px;overflow-wrap:anywhere}.q-inbox .qi-title b{font-size:14px;white-space:nowrap;font-variant-numeric:tabular-nums}.q-inbox .qi-card small{color:#b7c1ce;font-size:12px}.q-inbox .qi-actions{flex-wrap:wrap;margin-top:10px}.q-inbox .qi-filter{margin:0 0 10px}.q-inbox .qi-main{flex:1;background:#f0cd83;color:#251b08;border-color:#f0cd83}.q-inbox .qi-danger{color:#f5b0b0;border-color:#784b52}.q-inbox .qi-tag{color:#d1e0f6;background:#263244;border-radius:5px;font-size:11px;display:inline-block;padding:3px 6px;margin:6px 0 0 6px}.q-inbox summary{display:block;list-style:none;cursor:pointer;min-width:42px;text-align:center}.q-inbox summary::-webkit-details-marker{display:none}.q-inbox .qi-tools[open]{flex-basis:100%}.q-inbox .qi-tools[open] .qi-btn{margin-top:4px}.q-inbox .qi-empty{text-align:center;border-style:dashed;color:#b7c1ce;padding:24px 12px}.q-inbox .qi-head details[open]{max-width:48%}.q-inbox .qi-head details .qi-btn{width:100%;margin-top:5px}.q-inbox button:focus-visible,.q-inbox input:focus-visible,.q-inbox summary:focus-visible{outline:2px solid #f0cd83;outline-offset:2px}
 </style><div class="q-inbox panel"><div class="qi-head"><div><h2>Hộp thư báo giá</h2><p>Chỉ tạo đơn sau khi anh tiếp nhận.</p></div><details class="qi-tools"><summary aria-label="Công cụ hộp thư">⋯</summary><button type="button" class="qi-btn" onclick="document.getElementById('quoteInboxFile').click()">Thêm file JSON</button><button type="button" class="qi-btn" onclick="exportQuoteInbox()">Sao lưu hộp thư</button></details></div><nav class="qi-tabs" role="tablist" aria-label="Trạng thái báo giá">${tabs}</nav><input type="search" aria-label="Tìm khách hoặc mã báo giá" placeholder="Tìm khách hoặc mã báo giá" value="${esc(inboxSearch)}" oninput="searchQuoteInbox(this.value)">${filters}<div id="tgInboxCards">${quoteInboxCards(rows[inboxTab])}</div></div>`;
 }catch(err){return '<div class="panel warn">'+esc(err.message)+'. Dữ liệu hộp thư được giữ nguyên.</div>'}
}
async function withQuoteInboxAction(transferId,action){
 if(!navigator.locks)throw Error('Hãy mở Công Nợ trong Chrome mới để xử lý báo giá.');
 return navigator.locks.request(QUOTE_INBOX_KEY+':action:'+transferId,action);
}
async function deleteUnusedQuote(transferId){
 try{
  const allowed=x=>x&&['pending','later','rejected'].includes(x.status)&&!x.acceptedAt&&!inboxHasOrder(x);
  const candidate=readQuoteInbox().find(x=>x.data.transferId===transferId);
  if(!allowed(candidate))throw Error('Chỉ xóa được báo giá chưa tiếp nhận.');
  const name=candidate.data.customer?.name||'này';
  if(!confirm('Hủy và xóa hẳn báo giá '+name+' khỏi Hộp thư? Không thể hoàn tác. Báo giá gốc trong Báo Giá Nhanh và sổ Công Nợ không thay đổi.'))return;
  await withQuoteInboxAction(transferId,()=>mutateQuoteInbox(rows=>{
   const i=rows.findIndex(x=>x.data.transferId===transferId),x=rows[i];
   if(!allowed(x)||x.receivedAt!==candidate.receivedAt||x.fingerprint!==candidate.fingerprint)throw Error('Báo giá đã đổi trạng thái. Hãy mở lại Hộp thư.');
   rows.splice(i,1);
  }));
  render();toast('Đã hủy và xóa báo giá khỏi Hộp thư.');
 }catch(err){alert('Không xóa báo giá: '+err.message)}
}
async function previewQueuedQuote(transferId){
 try{const entry=readQuoteInbox().find(x=>x.data.transferId===transferId);if(!entry)throw Error('Không tìm thấy báo giá');if(entry.status!=='pending')throw Error('Hãy đưa báo giá lại vào chờ trước khi tiếp nhận');if(inboxHasOrder(entry))throw Error('Báo giá đã có đơn công nợ');await previewQuoteTransfer(null,entry)}catch(err){alert('Không mở được báo giá: '+err.message)}
}
async function setQueuedQuoteStatus(transferId,status){
 try{await mutateQuoteInbox(rows=>{const x=rows.find(x=>x.data.transferId===transferId);if(!x)throw Error('Không tìm thấy báo giá');if(inboxHasOrder(x))throw Error('Báo giá đã có đơn công nợ');if(x.status==='accepted'&&!x.acceptedAt)x.acceptedAt=x.updatedAt||x.receivedAt||new Date().toISOString();x.status=status;x.updatedAt=new Date().toISOString()});render()}catch(err){alert('Chưa lưu trạng thái: '+err.message)}
}
async function postponeQueuedQuote(id){await setQueuedQuoteStatus(id,'later')}
async function restoreQueuedQuote(id){await setQueuedQuoteStatus(id,'pending')}
async function rejectQueuedQuote(id){if(confirm('Từ chối báo giá này? Báo giá được giữ trong danh sách đã xử lý; không xóa dữ liệu và không tạo công nợ.'))await setQueuedQuoteStatus(id,'rejected')}
async function markQuoteAccepted(transferId){
 try{if(!readQuoteInbox().some(x=>x.data.transferId===transferId))return;await mutateQuoteInbox(rows=>{const x=rows.find(x=>x.data.transferId===transferId);if(x){x.status='accepted';x.updatedAt=new Date().toISOString();x.acceptedAt=x.acceptedAt||x.updatedAt}});if(current==='quote-inbox')render()}catch(err){alert('Đơn công nợ đã lưu, nhưng chưa cập nhật được hộp thư: '+err.message+'. Không tiếp nhận lại báo giá; hãy kiểm tra Đơn hàng.')}
}
function exportQuoteInbox(){try{download('TungGiang_HopThuBaoGia_'+today()+'.json',JSON.stringify({format:'tungcnc-quote-inbox',version:1,exportedAt:new Date().toISOString(),rows:readQuoteInbox()},null,2),'application/json')}catch(err){alert('Chưa sao lưu hộp thư: '+err.message)}}
async function restoreQuoteInbox(backup){
 if(backup.version!==1||!Array.isArray(backup.rows)||backup.rows.length>500)throw Error('Bản sao hộp thư không hợp lệ');
 const prepared=[];for(const row of backup.rows){if(!row||!['pending','later','rejected','accepted'].includes(row.status))throw Error('Trạng thái báo giá không hợp lệ');const data=validateQuoteTransfer(row.data),fingerprint=await quoteFingerprint(data),contentDigest=await tgQuoteDigest(data);if(row.contentDigest&&row.contentDigest!==contentDigest)throw Error('Nội dung bản sao hộp thư không khớp');prepared.push({data,fingerprint,contentDigest,status:row.status,...(typeof row.acceptedAt==='string'&&row.acceptedAt?{acceptedAt:row.acceptedAt}:{}),receivedAt:typeof row.receivedAt==='string'?row.receivedAt:new Date().toISOString()})}
 if(!confirm('Bổ sung '+prepared.length+' báo giá từ bản sao hộp thư? Mục đã có được giữ nguyên; chưa tạo công nợ.'))return;
 let added=0;await mutateQuoteInbox(rows=>{for(const entry of prepared)if(!rows.some(x=>inboxSameQuote(x,entry))){rows.push(entry);added++}});tab('quote-inbox');toast('Đã bổ sung '+added+' báo giá; chưa tạo công nợ');
}
window.addEventListener('storage',e=>{if(e.key===QUOTE_INBOX_KEY&&ready){updateQuoteInboxBadge();if(current==='quote-inbox')render()}});
function formQuickOrder(){
 modal('Tạo đơn nhanh',`<form onsubmit="submitQuickOrder(event)"><div class="fields"><label class="field wide">Tên khách hàng<input name="customerName" id="quickCustomer" required oninput="suggestPartners('quickCustomer','quickSuggest','customer')"><span id="quickSuggest" class="suggest"></span></label><label class="field wide">Nội dung<input name="title" required></label><label class="field">Số tiền (VNĐ)<input data-money name="amount" type="number" min="0" step="1" required></label></div><p class="hint">Tự ghi ngày hôm nay; có thể sửa đơn hoặc ghi nhận thu tiền sau.</p>${foot()}</form>`);
}
async function submitQuickOrder(e){
 e.preventDefault();if(!ready||saving)return;const before=structuredClone(state);
 try{const f=new FormData(e.target),name=String(f.get('customerName')||'').trim(),title=String(f.get('title')||'').trim(),amount=Number(f.get('amount'));if(!name||!title||!String(f.get('amount')||'').trim()||!Number.isSafeInteger(amount)||amount<0)throw Error('Kiểm tra tên khách, nội dung và số tiền');const p=getOrCreatePartner(name,'customer');state.orders.push({id:id(),partnerId:p.id,code:'TG-'+Date.now().toString(36).toUpperCase()+'-'+id().slice(0,8),title,amount,created:today(),due:'',note:'',updatedAt:new Date().toISOString()});if(await commit())closeModal(true);else state=before}catch(err){state=before;alert('Chưa tạo đơn nhanh; dữ liệu cũ được giữ nguyên. '+err.message)}
}

function assertQueuedQuoteAcceptable(transferId,expected=null){if(inboxWritesPending)throw Error('Đang lưu trạng thái hộp thư. Hãy thử lại sau.');const x=readQuoteInbox().find(x=>x.data.transferId===transferId);if((expected&&(!x||x.receivedAt!==expected.receivedAt||x.fingerprint!==expected.fingerprint))||(x&&(x.status!=='pending'||inboxHasOrder(x))))throw Error('Báo giá đã bị xóa hoặc đổi trạng thái. Hãy mở lại Hộp thư.')}
