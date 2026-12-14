(function(){
'use strict';
const review=window.TG_UI_REVIEW===true;
const icons='<svg class="tg-theme-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13.2a8.9 8.9 0 0 1-10-10 9 9 0 1 0 10 10Z"/></svg><svg class="tg-theme-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
Object.assign(WORKSHOP_THEMES,{
 light:['Sáng','#f5f3ee','#ffffff','#1b2634','#4f5e70','#d9dce2','#f9f7f2','#916224','#ffffff','#284b78','#982d35','#205c41'],
 graphite:['Tối','#121720','#1d2632','#f4f6fa','#bac7d7','#3a4657','#171e28','#f2cc86','#22190e','#c4dafa','#ffb6b8','#a9e2bd']
});
const oldTheme=setWorkshopTheme;
function applyLabel(){
 const light=document.body.dataset.theme==='light';
 document.documentElement.style.colorScheme=light?'light':'dark';
 const b=document.getElementById('tg-quick-theme');
 if(b){b.setAttribute('aria-label',light?'Bật giao diện tối':'Bật giao diện sáng');b.title=b.getAttribute('aria-label');}
}
setWorkshopTheme=function(...args){oldTheme(...args);applyLabel()};
function mountHeader(){
 const container=document.querySelector('.ov11-header-actions')||document.querySelector('body>header');
 if(container&&!document.getElementById('tg-quick-theme')){
  const b=document.createElement('button');b.type='button';b.id='tg-quick-theme';b.innerHTML=icons;
  b.addEventListener('click',()=>setWorkshopTheme(document.body.dataset.theme==='light'?'graphite':'light',true));
  container.append(b);
 }
 applyLabel();
}
let chosen;
try{chosen=localStorage.getItem('tg-theme-v219')}catch{}
setWorkshopTheme(Object.hasOwn(WORKSHOP_THEMES,chosen)?chosen:(matchMedia('(prefers-color-scheme: light)').matches?'light':'graphite'));
mountHeader();
const tile=(title,hint,action,primary=false)=>'<button type="button" class="btn tg-data-tile '+(primary?'primary':'')+'" onclick="'+action+'"><b>'+title+'</b><small>'+hint+'</small></button>';
const btn=(title,action)=>'<button type="button" class="btn" onclick="'+action+'">'+title+'</button>';
const pick=id=>"document.getElementById('"+id+"').click()";
dataSettingsView=function(){
 const syncText=review?'Đồng bộ tắt ở bản thử':(document.querySelector('#headerSync b')?.textContent?.trim()||'Chưa xác nhận trạng thái đồng bộ');
 const syncControl=typeof showDeviceManager==='function'?btn('Chi tiết','showDeviceManager(\'sync\')'):'';
 return '<div class="data-home tg-data"><section class="panel"><h2>Dữ liệu</h2><p class="muted">Nhập đơn, xuất báo cáo và bảo vệ sổ Công Nợ.</p>'+
 '<div class="tg-data-sync"><div class="split"><strong>'+esc(syncText)+'</strong>'+syncControl+'</div><div class="tg-data-metrics">'+[[state.partners.length,'Đối tác'],[state.orders.length,'Đơn / phiếu'],[state.payments.length,'Thu / chi']].map(([value,label])=>'<div><strong>'+value+'</strong><small>'+label+'</small></div>').join('')+'</div></div>'+
 '<h3>Làm việc với Excel</h3><div class="tg-data-pair">'+tile('Nhập Excel','Xem trước các đơn trước khi thêm',pick('excelImportFile'),true)+tile('Xuất Excel','Chọn báo cáo hoặc mẫu nhập','tgReviewExcel()')+'</div>'+
 '<h3>Sao lưu &amp; khôi phục</h3><div class="tg-data-pair">'+tile('Tạo bản sao','Giữ một bản ở nơi an toàn','tgReviewBackup()')+tile('Khôi phục','Xem mục còn thiếu trước khi thêm',pick('importFile'))+'</div>'+
 '<details class="tg-data-card"><summary><b>Kiểm tra dữ liệu</b><small>Tìm bất thường; không tự sửa sổ.</small></summary><div id="automaticDataCheck" data-integrity-readonly>'+dataCheckHTML()+'</div>'+btn('Báo cáo kiểm tra','showIntegrityReport()')+'</details>'+
 '<details class="tg-data-card"><summary><b>Công cụ khác</b></summary><div class="tg-data-menu">'+
 btn('Tải Excel mẫu','exportExcelTemplate()')+btn('Xuất CSV','exportCSV()')+btn('Nhập báo giá từ JSON',pick('quoteInboxFile'))+
 btn('Kiểm tra tệp sao lưu',pick('backupCheckFile'))+btn('Xuất báo cáo đối soát','exportIntegrityReport()')+btn('Tìm dữ liệu cũ trên máy này','scanLegacyData()')+btn('Kiểm tra kỹ thuật','showTrialReadiness()')+
 '<details><summary>Bản phục hồi trước lần nhập</summary>'+safetySettings()+'</details></div></details></section></div>';
};
window.tgReviewExcel=()=>modal('Xuất Excel','<div class="tg-data-menu">'+btn('Xuất báo cáo Excel','exportExcel()')+btn('Xuất Excel theo mẫu nhập','closeModal(true);showMonthExcelExport()')+btn('Tải Excel mẫu','exportExcelTemplate()')+'</div>');
window.tgReviewBackup=()=>modal('Tạo bản sao','<p>Tệp sao lưu chưa mã hóa. Anh giữ ở nơi riêng.</p><p class="muted">'+backupStatusText()+'</p><div class="tg-data-menu">'+btn('Bản sao đầy đủ (JSON)','exportData()')+btn('Gói sao lưu JSON + Excel','exportIndependentBackup()')+'</div>');
let trashKey='any',trashQuery='';
const trashKinds={any:'Tất cả',partners:'Đối tác',orders:'Đơn / phiếu',payments:'Thu / chi'};
function trashName(t){
 const r=t.record;
 return t.kind==='partners'?r.name:t.kind==='orders'?(r.title||r.code):(r.note||order(r.orderId)?.title||'Giao dịch');
}
function trashRows(){
 const q=TGUIR4.normalize(trashQuery);
 const rs=state.trash.slice().sort((a,b)=>String(b.deletedAt).localeCompare(String(a.deletedAt))).filter(t=>(trashKey==='any'||t.kind===trashKey)&&TGUIR4.normalize([trashName(t),t.record.code,t.record.orderId,trashKinds[t.kind]].join(' ')).includes(q));
 return '<p class="muted" role="status">'+rs.length+' / '+state.trash.length+' mục</p>'+rs.map(t=>'<article class="tg-trash-row"><div><small>'+esc(trashKinds[t.kind]||'Bản ghi')+' · '+esc(new Date(t.deletedAt).toLocaleDateString('vi-VN'))+'</small><b>'+esc(trashName(t)||'Bản ghi')+'</b>'+(t.record.amount==null?'':'<span>'+money(t.record.amount)+'</span>')+'</div><button class="btn" type="button" data-tg-restore="'+esc(t.id)+'">Khôi phục</button></article>').join('')+(rs.length?'':'<p class="muted">Không có mục phù hợp.</p>');
}
trashView=function(){
 return '<section class="panel tg-trash"><h2>Thùng rác</h2><p class="muted">Xem trước mục cần khôi phục. Không tự xóa vĩnh viễn.</p><input id="tg-trash-search" type="search" class="search" placeholder="Tìm tên, mã đơn hoặc nội dung…" aria-label="Tìm trong Thùng rác" value="'+esc(trashQuery)+'"><div class="tg-trash-tabs" role="group" aria-label="Loại bản ghi">'+Object.entries(trashKinds).map(([k,label])=>'<button type="button" class="btn" aria-pressed="'+(trashKey===k)+'" data-tg-trash-kind="'+k+'">'+label+'</button>').join('')+'</div><div id="tg-trash-rows">'+trashRows()+'</div></section>';
};
document.addEventListener('input',e=>{if(e.target.id==='tg-trash-search'){trashQuery=e.target.value;document.getElementById('tg-trash-rows').innerHTML=trashRows()}});
document.addEventListener('click',e=>{
 const k=e.target.closest('[data-tg-trash-kind]');
 if(k){trashKey=k.dataset.tgTrashKind;for(const b of document.querySelectorAll('[data-tg-trash-kind]'))b.setAttribute('aria-pressed',String(k===b));document.getElementById('tg-trash-rows').innerHTML=trashRows();return}
 const b=e.target.closest('[data-tg-restore]');
 if(b){
  const item=state.trash.find(x=>x.id===b.dataset.tgRestore);if(!item)return;
  try{TGSafety.restore(structuredClone(state),item.id)}catch(err){return modal('Chưa thể khôi phục','<p>'+esc(err.message)+'</p>')}
  modal('Xem trước khôi phục','<p><b>'+esc(trashName(item)||'Bản ghi')+'</b></p><p>'+esc(trashKinds[item.kind]||'')+(item.record.amount==null?'':' · '+money(item.record.amount))+'</p><p>Khoản phải thu hoặc phải trả sẽ được tính lại theo sổ.</p><div class="foot">'+btn('Quay lại','closeModal()')+'<button type="button" class="btn primary" data-tg-restore-yes="'+esc(item.id)+'">Xác nhận khôi phục</button></div>');
 }
 const yes=e.target.closest('[data-tg-restore-yes]');
 if(yes){const tid=yes.dataset.tgRestore;if(closeModal(true)!==false)void restoreTrash(tid,true)}
});
if(review){
 const h=document.querySelector('body>header small');
 if(h)h.textContent='Bản thử · sổ mẫu riêng';
}
})();
