(function(root){'use strict';
const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLowerCase();
function selectRows(rows,query={}){const {q='',sort='new',debt='any',overdue='any',reminded='any'}=query;const list=rows.filter(r=>normalize(r.search).includes(normalize(q))&&(debt==='any'||(debt==='open'?r.debt>0:r.debt<=0&&r.count>0))&&(overdue==='any'||(overdue==='yes'?r.overdue:!r.overdue))&&(reminded==='any'||(reminded==='yes'?r.reminded:!r.reminded)));const cmp={new:(a,b)=>b.at-a.at,old:(a,b)=>a.at-b.at,az:(a,b)=>a.name.localeCompare(b.name,'vi'),za:(a,b)=>b.name.localeCompare(a.name,'vi'),valueDesc:(a,b)=>b.value-a.value,valueAsc:(a,b)=>a.value-b.value,debtDesc:(a,b)=>b.debt-a.debt,debtAsc:(a,b)=>a.debt-b.debt}[sort]||((a,b)=>b.at-a.at);return list.sort((a,b)=>cmp(a,b)||String(a.id).localeCompare(String(b.id)));}
root.TGUIR4={normalize,selectRows};if(typeof module!=='undefined')module.exports=root.TGUIR4;if(typeof document==='undefined')return;
document.body.classList.add('ui-r4');const configs=new Map();let debtTab='all';

let qpMode=false,qpReview=null,qpOwner=null,qpChecking=false;
function qpCustomer(){return current==='customer-detail'&&partner(selectedCustomer)?.type==='customer'?selectedCustomer:null;}
const qpSelected=new Set();
const qpMethods=['Chuyển khoản','Tiền mặt','Khác'];
const qpMoney=amount=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:8}).format(amount)+'đ';
function qpOrder(id){const o=order(id),p=o&&partner(o.partnerId),amount=o?balance(o):0;return p?.type==='customer'&&p.id===qpCustomer()&&!o.cancelled&&Number.isFinite(amount)&&amount>0?{id:o.id,owner:o.partnerId,code:o.code||'',title:o.title||'Đơn hàng',customer:p.name,amount}:null;}
function qpReset(){qpMode=false;qpOwner=null;qpSelected.clear();qpReview=null;}
function qpTools(){
 if(!qpMode)return '';
 const picks=[...qpSelected].map(qpOrder).filter(Boolean),total=picks.reduce((sum,r)=>sum+r.amount,0);
 return `<div class="qp-tools"><div class="qp-summary" role="status"><strong>${picks.length?picks.length+' đơn · '+qpMoney(total):'Chưa chọn đơn'}</strong></div><button type="button" class="btn primary" ${picks.length?'':'disabled'} onclick="uiQPReview()">Tiếp</button></div>`;
}
function qpRow(r,html,summary){
 if(!qpMode||qpOwner!==qpCustomer())return html;
 const eligible=qpOrder(r.id);
 if(!eligible)return '';
 return `<label class="qp-row customer-order-card"><input type="checkbox" data-qp-order="${esc(r.id)}" aria-label="${esc('Chọn '+eligible.title)}" ${qpSelected.has(r.id)?'checked':''} onchange="uiQPChange(this)">${summary}</label>`;
}
root.uiQPActive=pid=>qpMode&&qpOwner===pid&&qpCustomer()===pid;
root.uiQPLeave=pid=>{if(root.uiQPActive(pid)){qpReset();root.tgNavLayerChanged?.();}};
root.uiQPCustomerTools=pid=>qpCustomer()===pid?qpTools():'';
root.uiQPCustomerCard=(pid,o,html,summary)=>qpCustomer()===pid?qpRow(o,html,summary):html;
root.uiQPStart=()=>{const pid=qpCustomer();if(!pid||saving||!ready)return;qpOwner=pid;qpMode=true;render();root.tgNavLayerChanged?.();};
root.uiQPCancel=()=>{qpReset();render();root.tgNavLayerChanged?.();};
root.uiQPChange=input=>{
 const oid=input.dataset.qpOrder;if(!qpMode||qpOwner!==qpCustomer()||!qpOrder(oid))return;
 if(input.checked)qpSelected.add(oid);else qpSelected.delete(oid);
 const toolbar=document.querySelector('.qp-tools');
 if(toolbar)toolbar.outerHTML=qpTools();
};
root.uiQPReview=()=>{
 if(!qpMode||qpOwner!==qpCustomer()||saving||!ready||!qpSelected.size)return;
 const rows=[...qpSelected].map(qpOrder);
 if(rows.some(r=>!r)){alert('Có đơn đã đổi trạng thái. Kiểm tra lại danh sách trước khi ghi sổ.');qpReset();render();return;}
 qpReview=rows;
 modal('Xác nhận các đơn đã thanh toán',`<form data-payment-entry onsubmit="uiQPConfirm(event)"><p><b>${esc(rows[0].customer)}</b> · ${rows.length} đơn</p><ul class="qp-review-list">${rows.map(r=>`<li><span>${esc(r.title)}</span><strong>${qpMoney(r.amount)}</strong></li>`).join('')}</ul><p><b>Tổng ghi thu: ${qpMoney(rows.reduce((n,r)=>n+r.amount,0))}</b></p><div class="fields"><label class="field">Ngày nhận tiền thực tế<input type="date" name="date" required></label><label class="field">Hình thức<select name="method" required><option value="">Chọn hình thức</option>${qpMethods.map(m=>`<option>${m}</option>`).join('')}</select></label></div><p class="hint">Chỉ ghi khoản đã nhận. Khác ngày hoặc hình thức thì ghi riêng.</p><div class="foot"><button class="btn" type="button" onclick="closeModal()">Quay lại</button><button class="btn primary" type="submit">Xác nhận ghi thu</button></div></form>`);
};
root.uiQPConfirm=async event=>{
 event.preventDefault();if(qpChecking||saving||!ready||!qpMode||qpOwner!==qpCustomer()||!qpReview?.length)return;
 const form=event.target,rows=qpReview,fields=new FormData(form),day=fields.get('date'),method=fields.get('method');
 if(typeof day!=='string'||!day||excelDate(day)!==day||day>today()||!qpMethods.includes(method))return alert('Kiểm tra ngày nhận tiền thực tế và hình thức thanh toán.');
 const sync=root.tgDeviceSync;
 if(sync){
  const button=form.querySelector('button[type=submit]');
  qpChecking=true;
  if(button)button.disabled=true;
  try{
   const {meta}=await sync.store.read();
   if(meta?.enabled){
    if(!navigator.onLine||!meta.approved||meta.bootstrapPending||meta.conflict)throw Error('not-ready');
    // Indexed production holds legacy routes; read only the indexed head, not a snapshot page.
    const path=sync.engine.indexedRehearsal?'/api/sync/staged/snapshot-start':'/api/sync/status';
    const remote=await sync.engine.call(meta,path);
    if(!Number.isSafeInteger(remote.sequence))throw Error('bad-sequence');
    if(!form.closest('#modal.open')||rows!==qpReview||qpOwner!==qpCustomer())return;
    if(remote.sequence!==meta.cursor){
     qpReview=null;closeModal(true);
     void sync.engine.tick();
     return alert('Có dữ liệu mới từ thiết bị khác. Chờ đồng bộ xong rồi bấm Xem lại trước khi ghi thu.');
    }
   }
  }catch{
   if(form.closest('#modal.open')&&rows===qpReview)alert('Chưa kiểm tra được dữ liệu đồng bộ. Kiểm tra kết nối và thử lại; chưa ghi thu.');
   return;
  }finally{qpChecking=false;if(button)button.disabled=false;}
 }
 if(saving||!ready||!form.closest('#modal.open')||rows!==qpReview||qpOwner!==qpCustomer())return;
 if(rows.some(r=>{const latest=qpOrder(r.id);return !latest||latest.owner!==r.owner||latest.amount!==r.amount;})){
  qpReview=null;closeModal(true);return alert('Số dư đã thay đổi. Bấm Xem lại để đối chiếu trước khi ghi nhận.');
 }
 if(rows.some(r=>state.payments.some(p=>p.orderId===r.id&&p.date===day&&p.method===method&&p.amount===r.amount))&&!confirm('Có khoản thu trùng ngày, hình thức và số tiền với giao dịch cũ. Chỉ tiếp tục nếu đây là các khoản thu riêng đã đối chiếu.'))return;
 // One atomic ledger save; payments have no grouping ID and stay independent.
 const now=new Date().toISOString();
 state.payments.push(...rows.map(r=>({id:id(),orderId:r.id,amount:r.amount,date:day,method,note:'',enteredAt:now,updatedAt:now})));
 if(await commit()){qpReset();closeModal(true);render();toast('Đã ghi thu đủ '+rows.length+' đơn');}
};

const overviewDebt=()=>['receivables','collections','supplier-debts'].includes(current);
const receiptList=()=>current==='received-month';
const supplierList=()=>['suppliers','supplier-debts'].includes(current);
const sorts={new:'Mới nhất',old:'Cũ nhất',az:'Tên A–Z',za:'Tên Z–A',valueDesc:'Giá trị cao–thấp',valueAsc:'Giá trị thấp–cao',debtDesc:'Công nợ cao–thấp',debtAsc:'Công nợ thấp–cao'};
const icon=(kind)=>kind==='person'?'<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 22v-4a8 8 0 0 1 16 0v4M8 20v-3m8 3v-3"/></svg>':kind==='file'?'<svg viewBox="0 0 24 24"><path d="M5 2h9l5 5v15H5zM14 2v6h5M9 12h6m-6 4h6"/></svg>':'<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';
const when=v=>v?new Date(v).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'Chưa có giờ cập nhật';
function context(){const debtRoute=current==='debt-center'||current==='overdue';return {route:current,debtRoute,key:debtRoute?'debt:'+((current==='overdue'||debtTab==='overdue')?'overdue':'all'):current,late:current==='overdue'||debtRoute&&debtTab==='overdue'};}
function config(){const c=context();if(!configs.has(c.key))configs.set(c.key,{q:'',sort:c.debtRoute||overviewDebt()?'debtDesc':'new',debt:current==='orders'?'open':'any',overdue:'any',reminded:'any',kind:'any',method:'any',filters:false,search:false});return configs.get(c.key);}
function businessOrderTime(o){const raw=typeof o.created==='string'?o.created.trim():'';const t=/^\d{4}-\d{2}-\d{2}$/.test(raw)?Date.parse(raw+'T00:00:00Z'):NaN;const dateOnly=Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===raw?raw:null;return {at:null,dateOnly,sortAt:dateOnly?t:-1,status:dateOnly?'Ngày đơn gốc':'Chưa rõ ngày gốc'};}
function orderTimes(){return businessOrderTime;}
function models(ordersMode=false){
 const dateFor=orderTimes(),day=today(),owners=new Map(state.partners.map(p=>[p.id,p])),paidTotals=new Map(),byOwner=new Map(),remindedByOwner=new Map();
 for(const p of state.payments)paidTotals.set(p.orderId,(paidTotals.get(p.orderId)||0)+p.amount);
 const dueFor=(o,debt)=>Boolean(debt>0&&o.due&&o.due<day);
 const owed=o=>o.cancelled?0:o.amount-(paidTotals.get(o.id)||0);
 function reminded(pid){if(!remindedByOwner.has(pid))remindedByOwner.set(pid,!!TGReminderHistory.recent(state.reminderEvents||[],pid));return remindedByOwner.get(pid);}
 if(ordersMode)return state.orders.map(o=>{
  const p=owners.get(o.partnerId),debt=owed(o),time=dateFor(o);
  return {id:o.id,name:o.title||o.code||'Đơn hàng',search:[o.title,o.code,p?.name,p?.phone].join(' '),at:time.sortAt||time.at||0,value:o.amount,debt,overdue:dueFor(o,debt),reminded:reminded(o.partnerId),count:1,p,o,time};
 });
 for(const o of state.orders){if(!byOwner.has(o.partnerId))byOwner.set(o.partnerId,[]);byOwner.get(o.partnerId).push(o);}
 const type=supplierList()?'supplier':'customer';
 return state.partners.filter(p=>p.type===type).map(p=>{
  const os=byOwner.get(p.id)||[],sum={at:Math.max(0,Date.parse(p.updatedAt||p.createdAt||'')||0),value:0,debt:0,open:0,overdue:false};
  for(const o of os){const t=dateFor(o),debt=owed(o);sum.at=Math.max(sum.at,t.sortAt||t.at||0);sum.value+=o.amount;sum.debt+=debt;if(debt>0)sum.open++;if(dueFor(o,debt))sum.overdue=true;}
  return {id:p.id,name:p.name,search:[p.name,p.phone,p.address,...os.flatMap(o=>[o.title,o.code])].join(' '),...sum,reminded:reminded(p.id),count:os.length,p,os};
 });
}
function badge(r){if(r.reminded)return reminderStatusBadge(r.p?.id||r.id);if(r.overdue)return '<span class="r4-badge overdue">Quá hạn</span>';if(r.debt<=0&&r.count)return '<span class="r4-badge paid">Đã thanh toán</span>';return '<span class="r4-badge neutral">Chưa nhắc</span>';}
function action(fn,id){return fn+"('"+jsid(id)+"')";}
function partnerRow(r){const p=r.p,supplier=p.type==='supplier',open=action(supplier?'openSupplier':'openCustomer',p.id);return '<article class="r4-row"><button class="r4-open" onclick="'+open+'"><span class="r4-avatar">'+icon('person')+'</span><span class="r4-body"><strong title="'+esc(p.name)+'">'+esc(p.name)+'</strong><span class="r4-partner-summary" title="'+(supplier?'Phải trả':'Còn nợ')+'"><span>'+(overviewDebt()?r.open:r.count)+(overviewDebt()?(supplier?' phiếu còn nợ ·':' đơn còn nợ ·'):' đơn ·')+'</span><b>'+money(r.debt)+'</b></span>'+ '</span></button><span class="r4-status">'+(supplier?(r.debt>0?'<span class="r4-badge neutral">Còn nợ</span>':'<span class="r4-badge paid">Đã thanh toán</span>'):badge(r))+'</span><details class="r4-actions"><summary aria-label="Thao tác '+esc(p.name)+'">⋮</summary><div><button class="btn" onclick="'+action('formPartner',p.id)+'">Sửa hồ sơ</button><button class="btn danger" onclick="'+action('removePartner',p.id)+'">Xóa</button><button class="btn" onclick="'+action(supplier?'formSupplierOrder':'formQuickOrder',p.id)+'">'+(supplier?'Nhập vật tư':'Tạo đơn')+'</button><button class="btn" onclick="'+action(supplier?'formSupplierPay':'formMultiPaymentFor',p.id)+'">'+(supplier?'Trả tiền':'Thu tiền')+'</button>'+(!supplier?'<button class="btn" onclick="'+action('sendDebtReminder',p.id)+'">Nhắc nợ</button><button class="btn" onclick="'+action('statement',p.id)+'">Bảng thống kê / Xuất ảnh</button>':'')+'</div></details></article>';}
function orderRow(r,compact=false){const o=r.o,pt=r.p,supplier=pt?.type==='supplier',inList=!compact&&current==='orders',stamp=r.time.dateOnly?date(r.time.dateOnly):'Chưa rõ ngày';return '<article class="r4-row r4-order'+(inList&&supplier?' tg-supplier-row':'')+'"><button class="r4-open" onclick="'+action('viewOrderDetails',o.id)+'"><span class="r4-avatar">'+icon('file')+'</span><span class="r4-body"><strong>'+esc(r.name)+'</strong><span class="r4-order-meta">'+(pt?'<span class="r4-order-customer" role="link" tabindex="0" data-customer-id="'+esc(pt.id)+'" onclick="event.preventDefault();event.stopPropagation();'+action(pt.type==='supplier'?'openSupplier':'openCustomer',pt.id)+'" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();event.stopPropagation();'+action(pt.type==='supplier'?'openSupplier':'openCustomer',pt.id)+'}">'+esc(pt.name)+'</span>':esc('Không rõ đối tác'))+' · '+(r.time.dateOnly?'<time datetime="'+esc(r.time.dateOnly)+'">'+esc(stamp)+'</time>':'<span>'+esc(stamp)+'</span>')+'</span>'+((!o.cancelled&&/^(đã tạo đơn|ngày đơn gốc|chưa rõ ngày gốc)$/i.test(String(r.time.status||'').trim()))?'':'<span class="r4-order-status r4-badge '+(o.cancelled?'overdue':'updated')+'">'+(o.cancelled?'Đã hủy':esc(r.time.status))+'</span>')+'</span><span class="r4-money"><b>'+money(o.amount)+'</b><small>'+(o.cancelled?'Còn nợ: 0đ':r.debt<=0?'Đã thanh toán':(supplier?'Phải trả: ':'Còn nợ: ')+money(r.debt))+'</small></span><span class="r4-chevron">'+icon('chevron')+'</span></button>'+(!compact?'<details class="r4-actions"><summary aria-label="Thao tác đơn '+esc(o.code||o.title)+'">⋮</summary><div><button class="btn" onclick="'+action('viewOrderDetails',o.id)+'">Chi tiết</button><button class="btn" onclick="'+(pt?.type==='supplier'?"formSupplierOrder('', '"+jsid(o.id)+"')":action(o.quoteItems?.length?'formDetailedOrder':'formOrder',o.id))+'">Sửa</button>'+(pt?.type==='customer'?'<button class="btn" onclick="'+action('duplicateOrder',o.id)+'">Nhân bản</button>':'')+'<button class="btn" onclick="formPayment(null,\''+jsid(o.id)+'\')">'+(pt?.type==='supplier'?'Chi tiền':'Thu tiền')+'</button><button class="btn danger" onclick="'+action('removeOrder',o.id)+'">Thùng rác</button><button class="btn" onclick="'+action('cancelOrder',o.id)+'">Hủy đơn</button></div></details>':'')+'</article>';}
function legacyControls(q){if(current==='orders')return '<div class="r4-debt-tabs r4-order-tabs" role="group" aria-label="Trạng thái đơn hàng">'+[['open','Còn nợ'],['paid','Đã thanh toán'],['any','Tất cả']].map(([key,label])=>'<button type="button" class="'+(q.debt===key?'active':'')+'" aria-pressed="'+(q.debt===key)+'" onclick="uiR4Set(\'debt\',\''+key+'\')">'+label+'</button>').join('')+'</div>'+orderControls(q);const count=['debt','overdue','reminded'].filter(k=>q[k]!=='any').length;return '<div class="r4-controls"><label class="r4-sort">↕ <select aria-label="Sắp xếp" onchange="uiR4Set(\'sort\',this.value)">'+Object.entries(sorts).map(([k,v])=>'<option value="'+k+'" '+(q.sort===k?'selected':'')+'>Sắp xếp: '+v+'</option>').join('')+'</select></label><button class="r4-filter" onclick="uiR4Set(\'filters\','+!q.filters+')">Lọc'+(count?' ('+count+')':'')+'</button></div>'+(q.search||q.q?'<input id="r4Search" class="search r4-search" aria-label="Tìm kiếm danh sách" placeholder="Tên, số điện thoại, mã đơn..." value="'+esc(q.q)+'" oninput="uiR4Set(\'q\',this.value)">':'')+(q.filters?'<div class="r4-filter-panel">'+[['debt','Công nợ',{any:'Tất cả',open:'Còn nợ',paid:'Đã thanh toán'}],['overdue','Hạn thanh toán',{any:'Tất cả',yes:'Quá hạn',no:'Chưa quá hạn'}],['reminded','Nhắc nợ',{any:'Tất cả',yes:'Đã nhắc',no:'Chưa nhắc'}]].map(([key,label,values])=>'<label>'+label+'<select aria-label="'+label+'" onchange="uiR4Set(\''+key+'\',this.value)">'+Object.entries(values).map(([v,t])=>'<option value="'+v+'" '+(q[key]===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label>').join('')+'<button class="btn" onclick="uiR4Clear()">Xóa bộ lọc</button></div>':'');}
function orderControls(q){return '<div class="r4-controls"><label class="r4-sort">↕ <select aria-label="Sắp xếp" onchange="uiR4Set(\'sort\',this.value)">'+Object.entries(sorts).map(([k,v])=>'<option value="'+k+'" '+(q.sort===k?'selected':'')+'>Sắp xếp: '+v+'</option>').join('')+'</select></label></div>'+(q.search||q.q?'<input id="r4Search" class="search r4-search" aria-label="Tìm kiếm danh sách" placeholder="Tên, số điện thoại, mã đơn..." value="'+esc(q.q)+'" oninput="uiR4Set(\'q\',this.value)">':'');}
const compactList=()=>context().debtRoute||overviewDebt()||receiptList()||['customers','orders','suppliers'].includes(current);
const toolGroups=()=>[['Thời gian',[['new','Mới nhất'],['old','Cũ nhất']]],['Tên',[['az','A–Z'],['za','Z–A']]], [receiptList()?'Số tiền thu':supplierList()?'Tổng nhập':'Giá trị',[['valueDesc','Cao → thấp'],['valueAsc','Thấp → cao']]],...(!receiptList()?[[supplierList()?'Phải trả':'Còn nợ',[['debtDesc','Cao → thấp'],['debtAsc','Thấp → cao']]]]:[])];
function controls(q){
 if(!compactList())return legacyControls(q);
 const supplier=supplierList(),orders=current==='orders',receipts=receiptList(),fixedDebt=overviewDebt()||context().debtRoute;
 const filters=receipts?[['method','Hình thức',[['any','Tất cả'],['bank','Chuyển khoản'],['cash','Tiền mặt'],['other','Khác / chưa rõ']]]]:fixedDebt?[]:[['debt','Trạng thái',[['any','Tất cả'],['open',supplier?'Còn phải trả':'Còn nợ'],['paid','Đã thanh toán']]]];
 if(orders)filters.unshift(['kind','Loại chứng từ',[['any','Tất cả'],['customer','Đơn khách'],['supplier','Phiếu nhập NCC']]]);
 if(!orders&&!receipts)filters.push(['overdue','Hạn thanh toán',[['any','Tất cả'],['yes','Quá hạn'],['no','Chưa quá hạn']]]);
 if(!orders&&!receipts&&(!fixedDebt||!supplier))filters.push(['reminded','Nhắc nợ',[['any','Tất cả'],['yes','Đã nhắc'],['no','Chưa nhắc']]]);
 const count=filters.filter(([k])=>q[k]!==((orders&&k==='debt')?'open':'any')).length;
 const item=(k,v,t)=>'<button type="button" data-review-choice="'+k+'" data-review-value="'+v+'" aria-pressed="'+(q[k]===v)+'" onclick="uiR4Pick(this)">'+(q[k]===v?'✓ ':'')+t+'</button>';
 const groups=toolGroups();
 return '<div class="tg-list-tools"><label class="tg-list-search"><span aria-hidden="true">⌕</span><input type="search" id="r4Search" aria-label="Tìm kiếm '+(receipts?'khoản thu':supplier?'nhà cung cấp':orders?'đơn hàng':'khách hàng')+'" placeholder="'+(receipts?'Tên khách, mã đơn…':supplier?'Tên, SĐT, mã phiếu…':orders?'Mã đơn, tên khách…':'Tên, SĐT, mã đơn…')+'" value="'+esc(q.q)+'" oninput="uiR4Set(\'q\',this.value)"></label><button type="button" id="tg-filter-button" aria-controls="tg-list-filter" aria-expanded="false" onclick="uiR4Dropdown(\'filter\')">Lọc'+(count?' · '+count:'')+' ▾</button><button type="button" title="'+esc(sorts[q.sort]||'')+'" id="tg-sort-button" aria-label="Sắp xếp: '+esc(sorts[q.sort]||'')+'" aria-controls="tg-list-sort" aria-expanded="false" onclick="uiR4Dropdown(\'sort\')">Sắp xếp ▾</button>'+
 '<section id="tg-list-sort" class="tg-list-pop" aria-label="Tùy chọn sắp xếp" hidden>'+groups.map(([title,values])=>'<div class="tg-list-sort-row" role="group" aria-label="'+title+'"><span>'+title+'</span>'+values.map(([v,t])=>item('sort',v,t)).join('')+'</div>').join('')+'</section>'+
 '<section id="tg-list-filter" class="tg-list-pop" aria-label="Tùy chọn lọc" hidden>'+filters.map(([k,title,values])=>'<div role="group" aria-label="'+title+'"><b>'+title+'</b><div class="tg-list-filter-row">'+values.map(([v,t])=>item(k,v,t)).join('')+'</div></div>').join('')+'</section></div>';
}
root.uiR4Dropdown=(type,force)=>{
 const box=document.getElementById('tg-list-'+type),trigger=document.getElementById('tg-'+type+'-button');if(!box||!trigger)return;
 const open=force??box.hidden;const other=type==='sort'?'filter':'sort';if(open)root.uiR4Dropdown(other,false);
 box.hidden=!open;trigger.setAttribute('aria-expanded',String(open));root.tgNavLayerChanged?.();
};
root.uiR4Pick=button=>{
 const {reviewChoice:key,reviewValue:value}=button.dataset;
 if(!compactList()||!['sort','debt','overdue','reminded','kind','method'].includes(key))return;
 root.uiR4Set(key,value);
 if(key==='sort')document.getElementById('tg-sort-button')?.focus({preventScroll:true});
 else {root.uiR4Dropdown('filter',true);document.querySelector('[data-review-choice="'+key+'"][data-review-value="'+value+'"]')?.focus({preventScroll:true});}
};
document.addEventListener('click',e=>{if(!e.target.closest('.tg-list-tools')&&e.target.isConnected){root.uiR4Dropdown('filter',false);root.uiR4Dropdown('sort',false);}});
document.addEventListener('keydown',e=>{if(e.key!=='Escape')return;for(const kind of ['filter','sort']){const box=document.getElementById('tg-list-'+kind);if(box&&!box.hidden){root.uiR4Dropdown(kind,false);document.getElementById('tg-'+kind+'-button')?.focus();break;}}});
function receiptView(){
 const q=config(),month=today().slice(0,7).split('-').reverse().join('/'),all=dashboardReceiptRows().map(({payment,order,customer})=>{
  const raw=normalize(payment.method).trim(),method=raw==='chuyen khoan'?'bank':raw==='tien mat'?'cash':'other';
  return {id:payment.id,name:customer.name,search:[customer.name,customer.phone,order.code,order.title,payment.method].join(' '),at:Date.parse(payment.date+'T00:00:00Z'),value:payment.amount,method,payment,order,customer};
 });
 const rows=selectRows(all.filter(r=>q.method==='any'||r.method===q.method),q);
 return '<section class="r4-list"><div class="r4-heading"><button class="r4-icon" aria-label="Về Tổng quan" onclick="tab(\'dashboard\')">‹</button><h2>Đã thu tháng '+month+'</h2></div>'+controls(q)+
 '<p class="r4-count">'+rows.length+' / '+all.length+' khoản thu · '+money(rows.reduce((n,r)=>n+r.value,0))+'</p><div class="r4-rows">'+rows.map(r=>
 '<article class="r4-row r4-order"><button class="r4-open" onclick="'+action('openCustomer',r.customer.id)+'"><span class="r4-avatar">'+icon('person')+'</span><span class="r4-body"><strong>'+esc(r.customer.name)+'</strong><span class="r4-order-meta">'+esc(r.order.title||r.order.code||'Đơn hàng')+'</span><span class="r4-order-meta"><time datetime="'+esc(r.payment.date)+'">'+esc(date(r.payment.date))+'</time> · '+esc(r.payment.method||'Chưa rõ hình thức')+'</span></span><span class="r4-money"><b>'+money(r.value)+'</b></span><span class="r4-chevron">'+icon('chevron')+'</span></button></article>').join('')+
 (!rows.length?'<p class="r4-empty">Không có khoản thu phù hợp.</p>':'')+'</div></section>';
}
function view(){if(receiptList())return receiptView();const c=context(),q=config(),ordersMode=current==='orders',supplier=current==='suppliers'||current==='supplier-debts',heading=c.debtRoute?'Nhắc nợ':({customers:'Khách hàng',suppliers:'Nhà cung cấp',collections:'Khách cần thu nợ',receivables:'Tổng phải thu','supplier-debts':'Công nợ nhà cung cấp',orders:'Đơn hàng'})[current];let source=models(ordersMode);if(ordersMode&&q.kind!=='any')source=source.filter(r=>r.p?.type===q.kind);if(ordersMode&&q.debt==='paid')source=source.filter(r=>!r.o.cancelled);const debtRows=source.filter(r=>r.debt>0),overdueRows=debtRows.filter(r=>r.overdue);if(c.debtRoute||overviewDebt())source=debtRows;if(c.late)source=source.filter(r=>r.overdue);const rows=selectRows(source,q);return '<section class="r4-list"><div class="r4-heading"><button class="r4-icon" aria-label="Về Tổng quan" onclick="tab(\'dashboard\')">‹</button><h2>'+heading+'</h2>'+(!compactList()?'<button class="r4-icon" aria-label="Tìm kiếm" onclick="uiR4Set(\'search\','+!q.search+')">⌕</button>':'')+(!c.debtRoute?'<button class="r4-icon" aria-label="Thêm mới" onclick="'+(ordersMode?'formQuickOrder()':"formPartner('','"+(supplier?'supplier':'customer')+"')")+'">+</button>':'')+'</div>'+(c.debtRoute?'<div class="r4-debt-tabs"><button class="'+(!c.late?'active':'')+'" onclick="uiR4DebtTab(\'all\')">Tất cả còn nợ ('+debtRows.length+')</button><button class="'+(c.late?'active':'')+'" onclick="uiR4DebtTab(\'overdue\')">Quá hạn ('+overdueRows.length+')</button></div>':'')+controls(q)+(overviewDebt()?'<p class="r4-count"><b>'+money(rows.reduce((sum,r)=>sum+r.debt,0))+'</b> · '+(supplier?'Phải trả':'Phải thu')+(rows.length!==source.length?' theo bộ lọc':'')+'</p>':'')+(supplier?'<div class="actions r4-supplier-entry"><button type="button" class="btn primary" onclick="formSupplierOrder()">+ Nhập hàng</button></div>':'')+'<p class="r4-count">'+rows.length+' / '+source.length+' bản ghi</p><div class="r4-rows">'+rows.map(r=>ordersMode?orderRow(r):partnerRow(r)).join('')+(!rows.length?'<p class="r4-empty">Không có bản ghi phù hợp.</p>':'')+'</div></section>';}
root.uiR4Set=(key,value)=>{
 config()[key]=value;
 if(key==='q'&&modernRoutes.has(current)){
  const existing=document.querySelector('#content .r4-list'), rows=existing?.querySelector('.r4-rows');
  if(rows){const staged=document.createElement('template');staged.innerHTML=view();
   const next=staged.content.querySelector('.r4-rows');
   if(next){
    rows.replaceChildren(...next.childNodes);
    const counts=staged.content.querySelectorAll('.r4-count');
    existing.querySelectorAll('.r4-count').forEach((item,i)=>{if(counts[i])item.innerHTML=counts[i].innerHTML;});
    return;
   }
  }
 }
 render();
};
root.uiR4Clear=()=>{const q=config();Object.assign(q,{q:'',debt:current==='orders'?'open':'any',overdue:'any',reminded:'any',kind:'any',method:'any'});render();};
root.uiR4DebtTab=value=>{debtTab=value;tab('debt-center');};
const modernRoutes=new Set(['customers','suppliers','collections','receivables','supplier-debts','received-month','orders','debt-center','overdue']);
root.tgRenderCurrentList=()=>modernRoutes.has(current)?view():null;
const oldRender=render;render=function(...args){if(qpMode&&qpOwner!==qpCustomer()){if(qpReview&&document.querySelector('#modal.open form[onsubmit="uiQPConfirm(event)"]'))closeModal(true);qpReset();}const result=oldRender(...args); document.getElementById('overdueMenuLink')?.remove();if(current==='dashboard'){const drawings=['<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>','<circle cx="10" cy="7" r="4"/><path d="M2 21v-3a8 8 0 0 1 16 0v3M18 4a4 4 0 0 1 0 8m2 3a5 5 0 0 1 3 5"/>','<path d="M3 7h18v15H3zM4 7V4l14-2v5M15 12h7v6h-7z"/><circle cx="18" cy="15" r=".6"/>','<path d="M2 5h12v13H2zM14 10h5l3 5v3h-8"/><circle cx="6" cy="19" r="3"/><circle cx="18" cy="19" r="3"/>'];document.querySelectorAll('.pilot-stats .stat').forEach((b,i)=>{if(!b.querySelector('.r4-stat-icon'))b.insertAdjacentHTML('afterbegin','<i class="r4-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24">'+drawings[i]+'</svg></i>');});const box=document.querySelector('.recent-orders');if(box){const data=new Map(models(true).map(r=>[r.id,r]));box.classList.add('r4-recent');const list=box.querySelector('.recent-order-list');if(list)list.innerHTML=TGDashboardUI.recentOrders(state).map(r=>data.get(r.order.id)).filter(Boolean).map(r=>orderRow(r,true)).join('');}}return result;};
const oldSync=root.updateSyncHeader;root.updateSyncHeader=function(...args){oldSync?.(...args);const b=document.getElementById('headerSync');if(!b)return;const mode=b.dataset.mode,svg={synced:'<circle cx="12" cy="12" r="9"/><path d="m7 12 3 3 7-7"/>',busy:'<path d="M20 7v5h-5M4 17v-5h5M5 8a7 7 0 0 1 12-3l3 3M4 16l3 3a7 7 0 0 0 12-3"/>',waiting:'<path d="M7 18H5a4 4 0 1 1 1-8 6 6 0 0 1 11-2 4 4 0 0 1 3 6"/><circle cx="16" cy="17" r="5"/><path d="M16 14v3h2"/>',error:'<circle cx="12" cy="12" r="9"/><path d="M12 6v8m0 3v1"/>'}[mode]||'';b.querySelector('svg').innerHTML=svg;b.onclick=()=>{if(root.tgSyncMenuButton){root.tgSyncMenuButton.click();return;}root.showIsolatedSyncPreview('sync');};};root.updateSyncHeader();
// UI only: this exact hotfix host has no Cloud target or authenticated session.
root.showIsolatedSyncPreview=function(tab='devices'){
 if(!['hotfix-v2-4-1-ncc-audit.tungcnc-congno.pages.dev','fix-overview-v1-1-preview.tungcnc-congno.pages.dev'].includes(location.hostname))return alert('Chưa có kết nối đồng bộ trên địa chỉ này.');
 const summary=TGSyncCore.summary(state);
 modal('Thiết bị & Đồng bộ',`<section class="device-screen"><div class="device-tabs" role="tablist" aria-label="Quản lý thiết bị"><button class="btn ${tab==='devices'?'selected':''}" role="tab" aria-selected="${tab==='devices'}" onclick="showIsolatedSyncPreview('devices')">Thiết bị của tôi</button><button class="btn ${tab==='sync'?'selected':''}" role="tab" aria-selected="${tab==='sync'}" onclick="showIsolatedSyncPreview('sync')">Đồng bộ</button></div><p role="status">Preview cách ly · Chưa kết nối Cloud</p>${tab==='devices'?'<p>Chưa có danh sách thiết bị trên bản xem thử này.</p><p>Thiết bị và phiên Gmail đang dùng trên Production được giữ nguyên.</p>':`<p>Dữ liệu trên trình duyệt này:</p><p>Khách ${summary.customers} · NCC ${summary.suppliers} · Đơn ${summary.orders} · Thanh toán ${summary.payments}</p><p>Phải thu <b>${money(summary.receivable)}</b> · Phải trả <b>${money(summary.payable)}</b></p><button class="btn primary device-main" disabled>Đồng bộ ngay</button><p>Chức năng gửi và nhận Cloud đang tắt trên Preview để bảo vệ dữ liệu thật.</p>`}<button class="btn" onclick="closeModal()">Đóng</button></section>`);
};
const beforeIsolatedMore=moreView;
moreView=()=>{const html=beforeIsolatedMore();return ['hotfix-v2-4-1-ncc-audit.tungcnc-congno.pages.dev','fix-overview-v1-1-preview.tungcnc-congno.pages.dev'].includes(location.hostname)?html.replace('</div></div>','<button class="btn device-menu" onclick="showIsolatedSyncPreview()"><span><b>Thiết bị & Đồng bộ</b><small>Phiên xác minh và quản lý thiết bị</small></span><span>›</span></button></div></div>'):html;};
})(globalThis);
