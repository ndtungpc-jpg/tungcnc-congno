'use strict';
let monthExcelPlan=null,monthExcelReadSerial=0;
const monthKey=s=>MonthImport.norm(s).toLocaleLowerCase('vi');
const monthMoney=n=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:8}).format(Number(Number(n).toPrecision(15)))+'đ';
const monthClose=(a,b)=>Math.abs(a-b)<=0.000001;
function monthItem(r,index){
 const qty=Number(r.basisQuantity)>0?Number(r.basisQuantity):Number(r.quantity)>0?Number(r.quantity):1;
 const free=r.unitPrice==null||!monthClose(qty*r.unitPrice,r.amount);
 const unit=MonthImport.unitFor(r);
 return {index:index+1,name:r.title,type:'manual',core:r.material,finish:'',unit,quantity:free?1:qty,unitPrice:free?r.amount:r.unitPrice,amount:r.amount,sizes:[{count:free?1:qty,widthMm:r.widthMm??'',heightMm:r.heightMm??'',description:free?'Giá tự do theo thành tiền Excel':''}],sourceDimensions:{widthMm:r.widthMm,heightMm:r.heightMm,count:r.quantity},excelSource:{sheet:r.sheet,row:r.line,title:r.sourceTitle||r.title,quantity:r.quantity,basisQuantity:r.basisQuantity,unitPrice:r.unitPrice,amount:r.amount,paid:r.paid}};
}
function buildMonthExcel(source,parsed,mapping={},seed='preview'){
 const next=structuredClone(source),errors=[],duplicates=[],added={partners:0,orders:0,payments:0},groups=MonthImport.grouped(parsed.rows),cache=new Map();let seq=0;
 const temp=()=>`month-${seed}-${++seq}`;
 for(const g of groups){
  const k=monthKey(g.customer),selection=mapping[k];let pt=cache.get(k);
  if(!pt){const same=next.partners.filter(p=>p.type==='customer'&&monthKey(p.name)===k);if(selection==='new')pt=null;else if(selection){pt=next.partners.find(p=>p.id===selection&&p.type==='customer');if(!pt){errors.push('Khách đã chọn không còn tồn tại: '+g.customer);continue;}}else if(same.length===1)pt=same[0];else if(same.length>1){errors.push('Có nhiều khách trùng tên, hãy chọn: '+g.customer);continue;}}
  const existing=source.orders.filter(o=>source.partners.find(p=>p.id===o.partnerId)?.type==='customer'&&(pt?o.partnerId===pt.id:monthKey(source.partners.find(p=>p.id===o.partnerId)?.name)===k));
  const suspect=existing.some(o=>o.created===g.created&&(monthKey(o.title)===monthKey(g.title)&&monthClose(o.amount,g.amount)||g.items.some(r=>monthKey(o.title)===monthKey(r.sourceTitle)&&monthClose(o.amount,r.amount))||(o.quoteItems||[]).some(x=>g.items.some(r=>monthKey(x.excelSource?.title||x.name)===monthKey(r.sourceTitle)&&monthClose(x.amount,r.amount)))));
  if(suspect){duplicates.push(`${g.customer} · ${g.created} · ${g.title}: nghi trùng, bỏ cả nhóm để tránh nhập một phần`);continue;}
  if(!pt){pt={id:temp(),name:g.customer,type:'customer',phone:'',address:'',note:''};next.partners.push(pt);added.partners++;}cache.set(k,pt);
  const oid=temp(),items=g.items.map(monthItem),o={id:oid,partnerId:pt.id,code:'XL-AM-'+oid,title:g.title,created:g.created,due:'',amount:g.amount,note:'Nhập Excel tháng âm lịch; ngày nhận đơn theo cột C.',quoteItems:items,quoteTotals:{subtotal:g.amount,discount:0,shipping:0,vatPercent:0,vatAmount:0,grandTotal:g.amount},detailSchemaVersion:1,monthExcelVersion:1};
  next.orders.push(o);added.orders++;
  for(const r of g.items)if(r.paid>0){next.payments.push({id:temp(),orderId:oid,amount:r.paid,date:'',method:'Khác',note:`Thanh toán từ Excel: ${r.sheet} dòng ${r.line}. Chưa xác định ngày/hình thức gốc.`,paymentDateUnknown:true,excelSource:{sheet:r.sheet,row:r.line,title:r.sourceTitle,paid:r.paid}});added.payments++;}
 }
 return {next,errors,duplicates,added,groups};
}
function monthWorkbook(wb){return wb.SheetNames.some(name=>XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true}).some(r=>monthKey(r[0])==='tên khách hàng'&&monthKey(r[2])==='ngày'&&monthKey(r[4])==='rộng'&&monthKey(r[5])==='cao'&&monthKey(r[9])==='thành tiền'));}
const monthPriorPreview=previewExcelImport;
previewExcelImport=async function(event){
 const file=event.target.files?.[0];if(!file)return;const serial=++monthExcelReadSerial;monthExcelPlan=null;unifiedExcelPlan=null;
 try{
  if(file.size>30*1024*1024)throw Error('Excel vượt 30 MB');
  const bytes=await file.arrayBuffer(),wb=XLSX.read(bytes,{type:'array',cellDates:false});
  if(serial!==monthExcelReadSerial)return;
  if(!monthWorkbook(wb))return monthPriorPreview(event);
  event.target.value='';
  if(wb.Workbook?.WBProps?.date1904)throw Error('Mẫu dùng hệ ngày 1904. Hãy chuyển sang hệ ngày 1900 trước khi nhập.');
  const hash=await sha256Backup(bytes);if(serial!==monthExcelReadSerial)return;
  if(state.excelImports?.some(x=>x.sha256===hash))throw Error('Tệp này đã được nhập trước đó');
  const parsed=MonthImport.parse(wb);if(!parsed.rows.length)throw Error('Không có dòng có ngày nhận đơn hợp lệ');
  monthExcelPlan={parsed,mapping:{},seed:id(),hash,fileName:file.name,snapshot:JSON.stringify(state)};showMonthExcelPreview();
 }catch(e){event.target.value='';monthExcelPlan=null;alert('Chưa nhập Excel: '+e.message);}
};
function showMonthExcelPreview(){
 const p=monthExcelPlan;if(!p)return;const plan=buildMonthExcel(state,p.parsed,p.mapping,p.seed);p.preview=plan;
 const names=[...new Set(p.parsed.rows.map(r=>r.customer))],amount=plan.next.orders.slice(state.orders.length).reduce((n,o)=>n+o.amount,0),paidAmount=plan.next.payments.slice(state.payments.length).reduce((n,x)=>n+x.amount,0);
 const mapping=names.map(name=>{const k=monthKey(name),matches=state.partners.filter(x=>x.type==='customer'&&monthKey(x.name)===k),value=p.mapping[k]??(matches.length===1?matches[0].id:'');return `<label class="field">${esc(name)}<select data-month-customer="${esc(k)}"><option value="" ${!value?'selected':''}>${matches.length>1?'Cần chọn khách trùng tên':matches.length===1?'Tự ghép tên khớp duy nhất':'Tạo khách mới'}</option><option value="new" ${value==='new'?'selected':''}>Tạo khách mới riêng</option>${state.partners.filter(x=>x.type==='customer').map(x=>`<option value="${esc(x.id)}" ${value===x.id?'selected':''}>${esc(x.name)} · ${esc(x.phone||'Chưa có SĐT')}</option>`).join('')}</select></label>`;}).join('');
 const problems=[...p.parsed.errors.map(x=>`${x.sheet} dòng ${x.line}: ${x.errors.join('; ')}`),...plan.errors,...plan.duplicates];
 modal('Nhập Excel tháng · Xem trước',`<p><b>${esc(p.fileName)}</b></p><p>${plan.added.partners} khách mới · ${plan.added.orders} đơn · ${plan.next.orders.slice(state.orders.length).reduce((n,o)=>n+o.quoteItems.length,0)} hạng mục</p><p>Giá trị: <b>${monthMoney(amount)}</b> · Đã trả: ${monthMoney(paidAmount)} · Còn nợ: <b>${monthMoney(amount-paidAmount)}</b></p><p class="hint">Ngày C là ngày nhận đơn. Bỏ dòng không có ngày. Giữ phần lẻ; K/L tính cho từng mục; ngày thanh toán cũ chưa biết được để trống. Các mục gộp chỉ hiển thị tên riêng, không lặp tên bộ.</p><details><summary>Ghép khách hàng (${names.length})</summary><div class="fields">${mapping}</div></details><details open><summary>Duyệt đơn và hạng mục</summary>${plan.groups.map(g=>`<details><summary>${esc(g.customer)} · ${esc(g.created)} · ${esc(g.title)} · ${g.items.length} mục · ${monthMoney(g.amount)}</summary>${g.items.map(r=>`<p>Dòng ${r.line}: ${esc(r.title)} · ${monthMoney(r.amount)} · Đã trả ${monthMoney(r.paid)}</p>`).join('')}</details>`).join('')}</details><details><summary>Điều chỉnh nhóm hạng mục</summary><p>Nhập cùng tên nhóm để gộp các dòng cùng khách và ngày. Đổi tên nhóm để tách.</p>${p.parsed.rows.filter(r=>!r.errors.length).map((r,i)=>`<label class="field">${esc(r.customer)} · ${esc(r.title)}<input data-month-row="${r.line}" data-month-sheet="${esc(r.sheet)}" value="${esc(r.group)}"></label>`).join('')}</details><details><summary>Đã bỏ qua ${p.parsed.skipped.length} dòng không có ngày</summary>${p.parsed.skipped.map(x=>`<p>${esc(x.sheet)} dòng ${x.line}: ${esc(x.reason)}</p>`).join('')}</details><details ${problems.length?'open':''}><summary>Lỗi / nghi trùng (${problems.length})</summary>${problems.map(x=>`<p>${esc(x)}</p>`).join('')}</details>${problems.length?'<label><input type="checkbox" id="monthSkipErrors"> Tôi đồng ý bỏ qua lỗi / nhóm nghi trùng đã liệt kê</label>':''}<div class="foot"><button class="btn" onclick="monthExcelPlan=null;closeModal(true)">Hủy</button><button class="btn primary" id="monthConfirm" onclick="confirmMonthExcel()" ${!plan.added.orders?'disabled':''}>Xác nhận nhập vào ứng dụng</button></div>`);
 document.querySelectorAll('[data-month-customer]').forEach(el=>el.onchange=()=>{p.mapping[el.dataset.monthCustomer]=el.value;showMonthExcelPreview();});
 document.querySelectorAll('[data-month-row]').forEach(el=>el.onchange=()=>{const r=p.parsed.rows.find(x=>x.line===Number(el.dataset.monthRow)&&x.sheet===el.dataset.monthSheet);r.group=MonthImport.norm(el.value)||`Riêng dòng ${r.line}`;showMonthExcelPreview();});
}
async function confirmMonthExcel(){
 const p=monthExcelPlan;if(!p||saving||!ready)return;const before=structuredClone(state);
 try{
  if(JSON.stringify(state)!==p.snapshot)throw Error('Dữ liệu đã thay đổi. Chọn lại file để đối chiếu.');
  if(state.excelImports?.some(x=>x.sha256===p.hash))throw Error('Tệp đã được nhập');
  const plan=buildMonthExcel(state,p.parsed,p.mapping,p.seed);
  if((plan.errors.length||plan.duplicates.length||p.parsed.errors.length)&&!document.getElementById('monthSkipErrors')?.checked)throw Error('Cần xem và xác nhận các lỗi / nghi trùng trước khi nhập');
  if(!plan.added.orders)throw Error('Không còn đơn mới hợp lệ');
  const next=plan.next,now=new Date().toISOString(),batch=id(),ids=new Map();
  for(const kind of ['partners','orders','payments'])for(const record of next[kind].slice(before[kind].length)){const old=record.id;record.id=id();ids.set(old,record.id);record.excelImportBatchId=batch;record.updatedAt=now;record.enteredAt=now;}
  for(const o of next.orders.slice(before.orders.length))if(ids.has(o.partnerId))o.partnerId=ids.get(o.partnerId);
  for(const x of next.payments.slice(before.payments.length))x.orderId=ids.get(x.orderId)||x.orderId;
  const backup=structuredClone(before);delete backup.recovery;
  next.recovery.push({id:batch,at:now,source:'excel-month',summary:'Trước nhập '+p.fileName,data:backup});
  next.excelImports=[...(next.excelImports||[]),{id:batch,sha256:p.hash,fileName:p.fileName,at:now,added:plan.added,skipped:p.parsed.skipped,errors:[...p.parsed.errors,...plan.errors],duplicates:plan.duplicates}];
  TGSafety.validate(next);state=next;if(!await commit('excel-month-import'))return;
  monthExcelPlan=null;closeModal(true);modal('Đã nhập Excel tháng',`<p>Đã thêm ${plan.added.orders} đơn, ${plan.added.payments} khoản thanh toán. Đã giữ bản phục hồi trước nhập.</p><p>Ngày thanh toán chưa xác định vẫn để trống; chưa tính các khoản đó vào thu tiền theo tháng.</p><button class="btn" onclick="closeModal()">Đóng</button>`);
 }catch(e){state=before;alert('Chưa nhập Excel: '+e.message);}
}
