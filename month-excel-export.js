'use strict';
// Read-only projection: never change item amounts or ledger payment allocation.
function monthExportLines(o){
 const items=o.quoteItems?.length?o.quoteItems:null;
 if(!items)return [{title:o.title||o.code||'Đơn hàng',material:o.material||'',width:o.widthMm??null,height:o.heightMm??null,count:o.quantity??null,basis:o.basisQuantity??null,price:o.unitPrice??null,amount:o.amount,source:null}];
 const rows=items.map(x=>{
  if((x.sizes?.length||0)>1&&!x.excelSource)throw Error('Hạng mục '+(x.name||o.code)+' có nhiều kích thước; hãy dùng xuất Excel đầy đủ để giữ đủ chi tiết.');
  const s=x.excelSource,dim=x.sourceDimensions||{},size=x.sizes?.[0]||{},title=s?.title||((items.length>1&&o.title&&!(x.name||'').startsWith(o.title))?o.title+' - '+x.name:x.name||o.title);
  return {title,material:[x.core,x.finish].filter(Boolean).join(' / '),width:dim.widthMm??size.widthMm??null,height:dim.heightMm??size.heightMm??null,count:s?s.quantity:dim.count??(x.sizes?.length===1?size.count:null)??null,basis:s?s.basisQuantity:x.quantity??null,price:s?s.unitPrice:x.unitPrice??null,amount:x.amount,source:s};
 });
 if(rows.some(r=>!Number.isFinite(r.amount)||r.amount<0))throw Error('Đơn có hạng mục sai số tiền: '+o.code);
 const sum=rows.reduce((n,r)=>n+r.amount,0),difference=o.amount-sum;
 if(Math.abs(difference)>0.000001){
  if(difference<0)throw Error('Đơn '+o.code+' có giảm giá/điều chỉnh tổng. Không thể biểu diễn đúng từng dòng theo mẫu này; hãy xuất Excel đầy đủ.');
  rows.push({title:(o.title||o.code)+' - Điều chỉnh tổng đơn',material:'',width:null,height:null,count:null,basis:null,price:null,amount:difference,source:null});
 }
 return rows;
}
function monthExportPaid(rows,payments){
 const allocations=rows.map(()=>0);let general=0;
 for(const p of payments){
  if(!Number.isFinite(p.amount)||p.amount<0)throw Error('Thanh toán không hợp lệ');
  const index=p.excelSource?rows.findIndex(r=>r.source&&r.source.row===p.excelSource.row&&r.source.sheet===p.excelSource.sheet):-1;
  if(index<0)general+=p.amount;else{const take=Math.min(p.amount,Math.max(0,rows[index].amount-allocations[index]));allocations[index]+=take;general+=p.amount-take;}
 }
 for(let i=0;i<rows.length;i++){const take=Math.min(general,Math.max(0,rows[i].amount-allocations[i]));allocations[i]+=take;general-=take;}
 if(general>0.000001)throw Error('Thanh toán vượt tổng đơn');
 return allocations;
}
function monthExportModel(source,{partnerId='',from='',to=''}={}){
 const partners=new Map(source.partners.filter(p=>p.type==='customer').map(p=>[p.id,p])),orders=source.orders.filter(o=>partners.has(o.partnerId)&&!o.cancelled&&(!partnerId||o.partnerId===partnerId)&&(!from||(o.created&&o.created>=from))&&(!to||(o.created&&o.created<=to))).sort((a,b)=>partners.get(a.partnerId).name.localeCompare(partners.get(b.partnerId).name,'vi')||String(a.created||'').localeCompare(String(b.created||'')));
 const rows=[['ĐƠN HÀNG'],['Tên khách hàng','Nội dung','Ngày','Loại hàng','Rộng','Cao','Số lượng','ĐVT','Đơn giá (đồng)','Thành tiền','Đã Thanh Toán','Tiền đã trả']],units=[];let total=0,paidTotal=0,missingDate=0;
 for(const o of orders){
  const lines=monthExportLines(o),payments=source.payments.filter(p=>p.orderId===o.id),allocation=monthExportPaid(lines,payments);
  lines.forEach((r,i)=>{if(!o.created)missingDate++;const paid=allocation[i],full=paid>0&&Math.abs(paid-r.amount)<=0.000001,unit=MonthImport.unitFor({title:r.title,widthMm:r.width,heightMm:r.height,basisQuantity:r.basis});units.push(unit);const basis=['m²','md'].includes(unit)?r.basis:r.count>0?r.count:r.basis>0?r.basis:null;rows.push([partners.get(o.partnerId).name,r.title,o.created||'',r.material,r.width,r.height,r.count,basis,r.price??null,r.amount,full?'x':paid||'',paid]);total+=r.amount;paidTotal+=paid;});
 }
 const day=s=>s.split('-').reverse().join('/');
 const period=from&&to?'TỪ '+day(from)+' ĐẾN '+day(to):from?'TỪ NGÀY '+day(from):to?'ĐẾN NGÀY '+day(to):'TỔNG TẤT CẢ DỮ LIỆU';
 const title=period+(partnerId?' · KHÁCH HÀNG: '+(partners.get(partnerId)?.name||''):'');
 return {rows,units,title,orders:orders.length,items:rows.length-2,total,paid:paidTotal,missingDate};
}
function showMonthExcelExport(){
 modal('Xuất Excel theo mẫu nhập',`<form id="monthExportForm" onsubmit="exportMonthExcel(event)"><p>Một sheet theo bố cục Excel đang nhập, có công thức diện tích, thành tiền, thanh toán và tổng bên phải. Xuất đơn khách hàng, gồm đơn đã trả và còn nợ; không gồm đơn hủy hoặc phiếu NCC.</p><div class="fields"><label class="field wide">Khách hàng<select name="partnerId"><option value="">Tất cả khách hàng</option>${state.partners.filter(p=>p.type==='customer').map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label><label class="field">Nhận đơn từ ngày<input type="date" name="from"></label><label class="field">Đến ngày<input type="date" name="to"></label></div><p class="hint">Đơn giá, thành tiền và thanh toán đều theo đồng, giữ phần lẻ. Ngày nhận được ghi ở mỗi dòng để đọc lại đúng. Các khoản thu chung được phân bổ lần lượt vào hạng mục còn thiếu, chỉ trong file xuất.</p><button class="btn primary" type="submit">Tải Excel theo mẫu nhập</button><button class="btn" type="button" onclick="closeModal()">Đóng</button><p id="monthExportStatus" role="status"></p></form>`);
}
function monthFormulaSheet(model){
 const rows=model.rows.map(r=>[...r]);
 const cellFormats={},cellAppearance={A1:{large:true,bold:true,align:'left'},M7:{bold:true,align:'center'},M8:{bold:true,align:'center'},M10:{bold:true,align:'center'},M11:{bold:true,align:'center'}};
 rows[0]=[model.title||'TỔNG TẤT CẢ DỮ LIỆU',null,null,null,null,null,null,null,null,null,null,null,null,null];
 rows[1]=['Tên khách hàng','Nội dung','Ngày','Loại hàng','Rộng','Cao','Số lượng','ĐVT','Đơn giá (đồng)','Thành tiền','Đã Thanh Toán',null,null,null];
 for(let i=2;i<rows.length;i++){
  const r=rows[i],n=i+1,area=Number(r[4])*Number(r[5])*Number(r[6])/1e6;
  const unit=model.units?.[i-2]||MonthImport.unitFor({title:r[1],widthMm:r[4],heightMm:r[5],basisQuantity:r[7]});cellAppearance['D'+n]={align:'center'};
  for(const col of ['E','F'])cellFormats[col+n]='#,##0.###" mm"';
  cellFormats['G'+n]='#,##0.###';
  cellFormats['H'+n]='#,##0.######'+(['m²','md'].includes(unit)?'" '+unit+'"':'');
  cellFormats['I'+n]='#,##0.##" đ"';
  for(const col of ['J','K','L'])cellFormats[col+n]='#,##0.##" đ"';
  if(r[4]>0&&r[5]>0&&r[6]>0&&typeof r[7]==='number'&&Math.abs(area-r[7])<0.000001)r[7]={formula:`G${n}*F${n}*E${n}/1000000`,value:r[7]};
  const quantity=r[7]&&typeof r[7]==='object'?r[7].value:r[7];
  if(typeof quantity==='number'&&quantity>0&&typeof r[8]==='number'&&Math.abs(quantity*r[8]-r[9])<0.000001)r[9]={formula:`I${n}*H${n}`,value:r[9]};
  r[11]={formula:`IF(K${n}="X",J${n},K${n})`,value:r[11]};
 }
 while(rows.length<11)rows.push(Array(14).fill(null));
 rows[6][12]='TỔNG TIỀN';rows[7][12]={formula:`SUM(J3:J${model.rows.length})`,value:model.total};
 rows[9][12]='ĐÃ THANH TOÁN';rows[10][12]={formula:`SUM(L3:L${model.rows.length})`,value:model.paid};
 cellFormats.M8=cellFormats.M11='#,##0.##" đ"';
 return {name:'Đơn hàng',rows,cellFormats,cellAppearance,rowHeights:{1:30},compact:true,headerRow:2,dateColumns:[2],decimalColumns:[4,5,6,7,8,9,11,12],widths:[21,48,12,15,12,12,9,16,21,21,18,21,18,8],autoFilter:true,filterLastRow:model.rows.length,mergeRanges:['A1:L1','M7:N7','M8:N8','M10:N10','M11:N11']};
}
async function exportMonthExcel(e){
 e.preventDefault();try{
  const f=new FormData(e.target),options=Object.fromEntries(['partnerId','from','to'].map(k=>[k,String(f.get(k)||'')]));if(options.from&&options.to&&options.from>options.to)throw Error('Ngày bắt đầu phải trước ngày kết thúc');
  const snapshot=structuredClone(state),model=monthExportModel(snapshot,options);if(!model.items)throw Error('Không có đơn phù hợp để xuất');
  const bytes=TGExcel.encode([monthFormulaSheet(model)]);
  const result=await download('TungGiang_DonHang_TheoMauNhap_'+today()+'.xlsx',bytes,TGExcel.mime);
  if(result?.requested===false){document.getElementById('monthExportStatus').textContent='Đã hủy xuất file.';return;}
  document.getElementById('monthExportStatus').textContent=`Đã yêu cầu tải ${model.orders} đơn / ${model.items} hạng mục. Tổng ${monthMoney(model.total)}, đã trả ${monthMoney(model.paid)}.${model.missingDate?' Có '+model.missingDate+' dòng không có ngày nhận, sẽ bị bỏ qua nếu nhập lại.':''}`;
 }catch(err){const status=document.getElementById('monthExportStatus');if(status)status.textContent='Chưa xuất: '+err.message;else alert('Chưa xuất: '+err.message);}
}
