(function(root){
'use strict';
const norm=s=>String(s??'').trim().replace(/\s+/g,' ');
const key=s=>norm(s).toLocaleLowerCase('vi');
function unitFor(r){
 const text=norm(r.sourceTitle||r.title);
 if(/(?:^|[^\p{L}])(?:md|mđ|m\s*dài|mét\s*dài)(?!\p{L})/iu.test(text))return 'md';
 if(Number(r.widthMm)>0&&Number(r.heightMm)>0&&Number(r.basisQuantity)>0)return 'm²';
 const detail=text.replace(/^bộ\s+.+?\s+[-–—]\s+/iu,'');
 return /^bộ(?:$|[^\p{L}])/iu.test(detail)?'bộ':'cái';
}
function itemUnit(x){if(!x.excelSource)return x.unit;return unitFor({...x.excelSource,widthMm:x.sourceDimensions?.widthMm??x.sizes?.[0]?.widthMm,heightMm:x.sourceDimensions?.heightMm??x.sizes?.[0]?.heightMm});}
function date(v){let s='';if(v instanceof Date&&!isNaN(v))s=v.toISOString().slice(0,10);else if(typeof v==='number'){const d=XLSX.SSF.parse_date_code(v);if(d)s=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;}else if(typeof v==='string'){s=v.trim();const m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)s=`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;}return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s:'';}
function parse(wb){
 const out={rows:[],skipped:[],errors:[]};
 for(const sheet of wb.SheetNames){const grid=XLSX.utils.sheet_to_json(wb.Sheets[sheet],{header:1,defval:null,raw:true});
 const head=grid.findIndex(r=>key(r[0])==='tên khách hàng'&&key(r[2])==='ngày');if(head<0)continue;
 const priceScale=key(grid[head][8]).includes('(đồng)')?1:1000;
 for(let i=head+1;i<grid.length;i++){const r=grid[i],line=i+1;if(!norm(r[0])&&!norm(r[1]))continue;
 if(r[2]==null||norm(r[2])===''){out.skipped.push({sheet,line,reason:'Không có ngày nhận đơn'});continue;}
 const errors=[],amount=r[9],l=r[11],k=r[10];const created=date(r[2]);
 if(!norm(r[0])||!norm(r[1]))errors.push('Thiếu khách hoặc nội dung');if(!created)errors.push('Ngày không hợp lệ');if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount>Number.MAX_SAFE_INTEGER)errors.push('Thành tiền không hợp lệ');
 for(const j of [4,5,6,7,8])if(r[j]!=null&&r[j]!==''&&(typeof r[j]!=='number'||!Number.isFinite(r[j])||r[j]<0))errors.push('Kích thước, số lượng hoặc đơn giá không hợp lệ');
 let paid=0;if(key(k)==='x'){paid=amount;if(l!=null&&l!==''&&(typeof l!=='number'||Math.abs(l-amount)>0.000001))errors.push('K đánh x nhưng L khác thành tiền');}
 else if(k==null||k===''||k===0){if(l!=null&&l!==''&&l!==0)errors.push('K trống/0 nhưng L có thanh toán');}
 else if(typeof k==='number'&&Number.isFinite(k)){paid=k;if(l!=null&&l!==''&&(typeof l!=='number'||Math.abs(l-k)>0.000001))errors.push('K/L không khớp');}else errors.push('K chưa nhận diện');
 if(!Number.isFinite(paid)||paid<0||paid>amount)errors.push('Thanh toán không hợp lệ');
 const title=norm(r[1]),match=title.match(/^(Bộ\s+.+?)\s+[-–—]\s+/i);
 const row={sheet,line,customer:norm(r[0]),title,created,material:norm(r[3]),widthMm:r[4],heightMm:r[5],quantity:r[6],basisQuantity:r[7],unitPrice:typeof r[8]==='number'?r[8]*priceScale:null,amount,paid,paymentDate:null,group:match?match[1]:`Riêng dòng ${line}`,selected:!errors.length,errors,raw:r.slice(0,12)};
 out.rows.push(row);if(errors.length)out.errors.push({sheet,line,errors});
 }}return out;
}
function grouped(rows){const map=new Map();for(const r of rows.filter(r=>r.selected&&!r.errors.length)){const k=JSON.stringify([key(r.customer),r.created,key(r.group)]);if(!map.has(k))map.set(k,{customer:r.customer,created:r.created,title:r.group.startsWith('Riêng dòng ')?r.title:r.group,items:[],amount:0,paid:0});const g=map.get(k);g.items.push({...r,sourceTitle:r.title});g.amount+=r.amount;g.paid+=r.paid;}for(const g of map.values())if(g.items.length>1)for(const r of g.items){const match=r.title.match(/^(.+?)\s+[-–—]\s+(.+)$/);if(match&&key(match[1])===key(g.title))r.title=norm(match[2]);}return [...map.values()];}
root.MonthImport={parse,grouped,norm,unitFor,itemUnit};if(typeof module!=='undefined')module.exports=root.MonthImport;
})(globalThis);

'use strict';
// All transformations below are read-only views. Payment records and links are never rewritten.
function customerStatementData(pid){
 const pt=partner(pid);if(!pt||pt.type!=='customer')return null;
 const allOrders=state.orders.filter(o=>o.partnerId===pid),ids=new Set();for(const o of allOrders){if(ids.has(o.id))throw Error('Đơn trùng ID; cần đối soát trước khi xuất');ids.add(o.id);if(typeof o.amount!=='number'||!Number.isFinite(o.amount)||o.amount<0)throw Error('Giá trị đơn không hợp lệ')}
 const allOrderMap=new Map(allOrders.map(o=>[o.id,o]));const linked=state.payments.filter(p=>ids.has(p.orderId)),paymentIds=new Set();for(const p of linked){if(paymentIds.has(p.id))throw Error('Thanh toán trùng ID; cần đối soát trước khi xuất');paymentIds.add(p.id);if(typeof p.amount!=='number'||!Number.isFinite(p.amount)||p.amount<=0)throw Error('Số tiền thanh toán không hợp lệ');if(allOrderMap.get(p.orderId)?.cancelled)throw Error('Đơn đã hủy còn thanh toán. Cần đối soát, không tự bỏ giao dịch khỏi ảnh')}
 const orders=allOrders.filter(o=>!o.cancelled).slice().sort((a,b)=>String(a.created||'').localeCompare(String(b.created||''))||String(a.id).localeCompare(String(b.id)));
 const payments=linked.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||''))||String(a.id).localeCompare(String(b.id)));
 const gross=orders.reduce((s,o)=>s+o.amount,0),received=payments.reduce((s,p)=>s+p.amount,0),remaining=orders.reduce((s,o)=>s+balance(o),0);if(![gross,received,remaining].every(Number.isFinite))throw Error('Tổng tiền không hợp lệ');
 return {pt,orders,payments,gross,received,remaining,discrepancy:Math.abs(gross-received-remaining)>0.01+Number.EPSILON*Math.max(gross,received)*8};
}

'use strict';
// Report-only models. Never distribute or mutate payments/order totals.
function reportData(pid,kind='debt'){
 const pt=partner(pid);if(!pt)return null;let d;
 if(pt.type==='customer')d=customerStatementData(pid);else{const orders=state.orders.filter(o=>o.partnerId===pid&&!o.cancelled),ids=new Set(orders.map(o=>o.id)),payments=state.payments.filter(p=>ids.has(p.orderId));d={pt,orders,payments,gross:orders.reduce((a,o)=>a+o.amount,0),received:payments.reduce((a,p)=>a+p.amount,0),remaining:orders.reduce((a,o)=>a+balance(o),0)}}
 if(d.discrepancy||![d.gross,d.received,d.remaining].every(Number.isFinite)||Math.abs(d.gross-d.received-d.remaining)>.01+Number.EPSILON*Math.max(d.gross,d.received)*8)throw Error('Số liệu không khớp. Kiểm tra dữ liệu trước khi xuất.');
 if(pt.type==='customer'){
  const orders=d.orders.filter(o=>balance(o)>0.000001),ids=new Set(orders.map(o=>o.id));
  const payments=[],omittedPaidPayments=[];
  for(const p of d.payments)(ids.has(p.orderId)?payments:omittedPaidPayments).push(p);
  // Retain the full allocation group only for read-only grouping; display only the debt portions.
  const gross=orders.reduce((n,o)=>n+o.amount,0),received=payments.reduce((n,p)=>n+p.amount,0),remaining=orders.reduce((n,o)=>n+balance(o),0);
  if(Math.abs(d.remaining-remaining)>.01+Number.EPSILON*Math.max(d.gross,d.received)*8)throw Error('Có khoản thu vượt tiền đơn. Kiểm tra dữ liệu trước khi xuất.');
  d={...d,orders,payments,omittedPaidPayments,gross,received,remaining,openOnly:true};
 }
 return {...d,orientation:'landscape',kind:'orders',orders:[...d.orders].sort((a,b)=>String(a.created||'').localeCompare(String(b.created||''))),payments:[...d.payments].sort((a,b)=>comparePaymentDates(a,b))};
}
function reportTitle(){return 'BẢNG THỐNG KÊ ĐƠN HÀNG'}
// Read-only billing projection. Product counts never replace a stored billing basis.
function reportQuantity(x,item=false){
 const valid=v=>v!==null&&v!==undefined&&v!==''&&typeof v!=='boolean'&&Number.isFinite(Number(v))&&Number(v)>=0;
 const unit=String((typeof MonthImport!=='undefined'?MonthImport.itemUnit(x):x.unit)||'').trim().replace(/^m2$/i,'m²').replace(/^(m dài|mét dài)$/i,'md');
 const measured=['m²','md'].includes(unit),manual=x.type==='manual';
 const q=item?x.quantity:measured?x.basisQuantity:(manual?x.quantity:(x.quantity??x.basisQuantity));
 const warnings=[];
 if(!unit)warnings.push('Thiếu ĐVT');
 if(item&&valid(x.basisQuantity)&&valid(x.quantity)&&Math.abs(Number(x.quantity)-Number(x.basisQuantity))>0.000001)warnings.push('Hai khối lượng đã lưu mâu thuẫn');
 const typeUnit={m2:'m²',meter:'md',piece:'cái',set:'bộ',frame:'khung'}[x.type];
 if(typeUnit&&unit.toLocaleLowerCase('vi')!==typeUnit)warnings.push('Loại tính giá lệch ĐVT đã lưu');
 if(!valid(q))warnings.push('Thiếu khối lượng tính giá');
 if(valid(q)&&valid(x.unitPrice)&&valid(x.amount)&&Math.abs(Number(q)*Number(x.unitPrice)-Number(x.amount))>1)warnings.push('Khối lượng × đơn giá lệch thành tiền');
 if(!manual&&measured&&valid(q)){
  const sizes=item?x.sizes:[{widthMm:x.widthMm,heightMm:x.heightMm,count:x.quantity}];
  if(Array.isArray(sizes)&&sizes.length&&sizes.every(z=>valid(z.widthMm)&&valid(z.count)&&(unit==='md'||valid(z.heightMm)))){
   const calculated=sizes.reduce((n,z)=>n+Number(z.widthMm)*(unit==='md'?1/1000:Number(z.heightMm)/1e6)*Number(z.count),0);
   if(Math.abs(calculated-Number(q))>0.000001)warnings.push('Kích thước lệch khối lượng đã lưu');
  }
 }
 const value=valid(q)?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:6}).format(Number(q))+(unit?' '+unit:''):'—';
 return value+(warnings.length?'\nCần kiểm tra: '+warnings.join('; '):'');
}
// Official customer report: read-only event blocks, never import/update timestamps.
const REPORT_HEADERS=['STT','Ngày','Nội dung','Khối lượng/ĐVT','Đơn giá','Thành tiền'];
const REPORT_COLUMNS={widths:[5,11,41,15,14,14],padding:10};
const REPORT_COLORS={navy:'#102643',ink:'#18212b',header:'#e2ecef',stripe:'#f0f5f8',paid:'#f2faeb',green:'#356c3e',line:'#a9c1ce',summary:'#edf3f6'};
function reportDay(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&excelDate(value)===value?value:'';}
// Report-only fix for a free-text Excel item; never guess a piece count.
function scrollTrimUnit(x,unit){
 const normal=s=>String(s??'').normalize('NFC').toLocaleLowerCase('vi').replace(/[\s\u00a0]+/gu,' ').trim();
 const title=normal(x.excelSource?.title||x.name||x.title);
 const words=s=>s.replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const item='phào nẹp góc chỉ mộc';
 const matches=s=>(' '+s+' ').includes(' '+item+' ');
 if(!matches(words(title)))return unit;
 const saved=normal(x.unit);
 if(saved&&saved!=='cái')return saved==='m2'?'m²':/^(m dài|mét dài)$/.test(saved)?'md':saved;
 if(unit&&unit!=='cái')return unit;
 if(saved==='cái'&&!x.excelSource)return unit; // explicit piece unit outside monthly import
 const packaged=s=>s==='bộ '+item||s.startsWith('bộ '+item+' ');
 const detail=title.replace(/^bộ\s+.+?\s+[-–—]\s+/u,'');
 return packaged(words(title))||packaged(words(detail))?'bộ':'';
}
function reportDisplayQuantity(x,item=false,digits=3){let unit=String((typeof MonthImport!=='undefined'?MonthImport.itemUnit(x):x.unit)||'').trim().replace(/^m2$/i,'m²').replace(/^(m dài|mét dài)$/i,'md');unit=scrollTrimUnit(x,unit);if(!unit)return '–';const suffix=digits!==2&&unit.toLocaleLowerCase('vi')==='cái'?'':' '+unit;const measured=['m²','md'].includes(unit),raw=item?x.quantity:measured?x.basisQuantity:(x.quantity??x.basisQuantity),empty=raw==null||typeof raw==='string'&&!raw.trim();if(empty)return '1'+suffix;if(typeof raw==='boolean'||!Number.isFinite(Number(raw)))return '–';return new Intl.NumberFormat('vi-VN',{maximumFractionDigits:digits,minimumFractionDigits:digits===2&&!Number.isInteger(Number(raw))?2:0}).format(Number(raw))+suffix;}
function reportDisplayPrice(x){return x.unitPrice==null||String(x.unitPrice).trim()===''||!Number.isFinite(Number(x.unitPrice))?'–':money(x.unitPrice);}
function reportNegative(amount){return '−'+money(Math.abs(amount));}
function reportSummary(d){return [[d.openOnly?'Tổng tiền các đơn còn nợ':'Tổng giá trị đơn hàng',money(d.gross)],[d.openOnly?'Tổng tiền đã thanh toán':'Tổng đã thanh toán',d.openOnly&&!d.received?money(0):reportNegative(d.received)],['CÒN PHẢI THANH TOÁN',money(d.remaining)]];}
function reportItemContent(o,x,index=0){
 const name=x.name||o.title;
 if(o.monthExcelVersion===1||x.excelSource)return x.excelSource?.title||name;
 if(o.quoteTransferId||o.quoteImportedAt){
  const flat=v=>String(v??'').replace(/\s+/g,' ').trim();
  const valid=v=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Number.isFinite(Number(v))&&Number(v)>=0;
  const fmt=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:6,useGrouping:false});
  const sizes=(Array.isArray(x.sizes)?x.sizes:[]).map(z=>{
   if(!z)return '';
   const dims=(x.type==='meter'?[z.widthMm]:[z.widthMm,z.heightMm]).filter(v=>valid(v)&&Number(v)>0).map(v=>fmt.format(Number(v)));
   const spec=dims.length?dims.join('×')+' mm':flat(z.description);
   return spec;
  }).filter(Boolean).join('; ');
  const bundle=flat(o.quoteBundleName),item=flat(name);
  return [[bundle,item].filter(Boolean).join(' - '),sizes].filter(Boolean).join(' · ');
 }
 const size=(x.sizes||[]).filter(z=>z.widthMm!==''&&z.widthMm!=null||z.heightMm!==''&&z.heightMm!=null).map(z=>[z.widthMm,z.heightMm].filter(v=>v!==''&&v!=null).join('×')+' mm'+(z.count!=null?' · SL '+z.count:'')).join('; ');
 return [name,[x.core,x.finish].filter(Boolean).join(' / '),size].filter(Boolean).join('\n');
}
function reportBlocks(d,{quantityDigits=3,includeBundle=false}={}){
 const blocks=d.orders.map((o,index)=>{const day=reportDay(o.created),items=o.quoteItems?.length?o.quoteItems:o.purchaseItems?.length?o.purchaseItems:null,rows=[];
  if(items){let subtotal=0;items.forEach((x,i)=>{if(x.amount==null||!Number.isFinite(Number(x.amount)))throw Error('Hạng mục thiếu thành tiền đã lưu. Kiểm tra đơn '+(o.code||o.title));subtotal+=Number(x.amount);rows.push({type:'order',orderId:o.id,day:i?'':day,content:reportItemContent(o,x,i),compactQuote:!!(o.quoteTransferId||o.quoteImportedAt)&&o.monthExcelVersion!==1&&!x.excelSource,...(includeBundle?{bundleName:o.monthExcelVersion===1||x.excelSource?/^Bộ\s+/iu.test(o.title||'')?o.title:'':o.quoteTransferId||o.quoteImportedAt?String(o.quoteBundleName||'').replace(/\s+/gu,' ').trim():''}:{}),quantity:reportDisplayQuantity(x,true,quantityDigits),price:reportDisplayPrice(x),amount:Number(x.amount)});});const adjustment=o.amount-subtotal;if(Math.abs(adjustment)>.000001)rows.push({type:'adjustment',orderId:o.id,day:'',content:'Điều chỉnh theo tổng đơn đã lưu'+(o.code?' · '+o.code:''),quantity:'–',price:'–',amount:adjustment});
  }else rows.push({type:'order',orderId:o.id,day,content:o.title||o.code||'Đơn hàng',quantity:reportDisplayQuantity(o,false,quantityDigits),price:reportDisplayPrice(o),amount:o.amount});
  return {id:'order:'+o.id,day,rank:day?0:-1,order:index,type:'order',rows};});
 const groups=typeof paymentGroups==='function'?paymentGroups({...state,payments:[...d.payments,...(d.omittedPaidPayments||[])]}):d.payments.map(p=>({rows:[p]}));
 const visiblePayments=new Set(d.payments.map(p=>p.id));
 groups.forEach((g,index)=>{
  const rows=g.rows.filter(p=>visiblePayments.has(p.id));if(!rows.length)return;
  const p=rows[0],info=paymentDateInfo(p),amount=rows.reduce((n,x)=>n+x.amount,0);
  const content=rows.length<g.rows.length?'Thu tiền (phần của đơn còn nợ)':friendlyPaymentNote(p)||'Thu tiền';
  blocks.push({id:'payment:'+rows.map(x=>x.id).sort().join('|'),day:info.day,rank:info.rank,order:index,type:'payment',rows:[{type:'payment',day:info.day,dateLabel:info.label,content,quantity:'–',price:'–',amount:-amount}]});
 });
 return blocks.sort((a,b)=>a.rank-b.rank||a.day.localeCompare(b.day)||((a.type==='order'?0:1)-(b.type==='order'?0:1))||a.id.localeCompare(b.id,'vi'));
}

'use strict';
// Optional linkage only; legacy accounting records are never rewritten for display.
// Display-only exception confirmed by the owner; never persisted back to a payment.
function paymentDateInfo(p){
 if(p.id==='legacy-thanhtoan-479')return {day:'',rank:-2,label:'Thu trước năm 2022 · Sổ cũ'};
 const day=typeof p.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(p.date)&&excelDate(p.date)===p.date?p.date:'';
 return {day,rank:day?0:-1,label:day?date(day):'Chưa rõ ngày thu/chi'};
}
function comparePaymentDates(a,b){const x=paymentDateInfo(a),y=paymentDateInfo(b);return x.rank-y.rank||x.day.localeCompare(y.day)||String(a.id).localeCompare(String(b.id));}
function paymentDateLabel(p){return paymentDateInfo(p).label;}
function paymentLink(p){
 if(typeof p.paymentGroupId==='string'&&p.paymentGroupId)return {key:'group:'+p.paymentGroupId,explicit:true,id:p.paymentGroupId};
 const m=String(p.note||'').match(/ · (Phân bổ|Chi NCC) ([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i);
 return m?{key:'legacy:'+m[1]+':'+m[2],explicit:false,id:m[2]}:null;
}
function paymentGroups(source=state){
 const buckets=new Map(),singles=[];
 for(const p of source.payments){const link=paymentLink(p);if(!link){singles.push({key:'single:'+p.id,rows:[p],linked:false});continue;}if(!buckets.has(link.key))buckets.set(link.key,{...link,rows:[]});buckets.get(link.key).rows.push(p);}
 const groups=[];
 for(const b of buckets.values()){
  const first=b.rows[0],orders=b.rows.map(p=>source.orders.find(o=>o.id===p.orderId)),owner=orders[0]?.partnerId;
  const notes=b.rows.map(p=>friendlyPaymentNote(p));let reason='';if(!first.date||excelDate(first.date)!==first.date||!String(first.method||'').trim())reason='Thiếu ngày thực tế hoặc hình thức thanh toán để đối chiếu';
  if(!owner||orders.some(o=>!o||o.partnerId!==owner)||new Set(b.rows.map(p=>p.orderId)).size!==b.rows.length)reason='Liên kết đơn/đối tác không nhất quán';
  if(b.rows.some((p,i)=>p.date!==first.date||String(p.method||'')!==String(first.method||'')||notes[i]!==notes[0]))reason='Ngày, hình thức hoặc nội dung các phân bổ không khớp';
  if(b.explicit){if(b.rows.some(p=>!Number.isInteger(p.paymentGroupSize)||p.paymentGroupSize!==b.rows.length))reason='Thiếu phân bổ hoặc số lượng liên kết không khớp';}
  else {
   // A UUID marker alone may have been typed by a user. Require the original common create audit event too.
   const proofs=b.rows.map(p=>source.audit.find(a=>a.kind==='payments'&&a.action==='create'&&a.recordId===p.id&&a.after?.note===p.note&&a.after?.orderId===p.orderId));
   const createdIds=new Set(source.audit.filter(a=>a.kind==='payments'&&a.action==='create'&&paymentLink(a.after||{})?.key===b.key&&a.at===proofs[0]?.at&&a.device===proofs[0]?.device).map(a=>a.recordId));if(createdIds.size!==b.rows.length||b.rows.some(p=>!createdIds.has(p.id)))reason='Thiếu thành phần so với nhật ký phân bổ gốc';
   if(proofs.some(a=>!a||!a.at||!a.device)||proofs.some(a=>a?.at!==proofs[0]?.at||a?.device!==proofs[0]?.device))reason='Thiếu bằng chứng nhật ký tạo cùng lần thanh toán';
  }
  if(reason){for(const p of b.rows)singles.push({key:'single:'+p.id,rows:[p],linked:false,blocked:reason});}
  else groups.push({key:b.key,rows:b.rows,linked:true});
 }
 return [...groups,...singles].sort((a,b)=>String(b.rows[0].date||'').localeCompare(String(a.rows[0].date||'')));
}

'use strict';
// A read-only visual projection of the existing official report model.
// All filtering is for the outgoing image; allocations and saved ledger stay intact.
function scrollCycle(d,src=state){
 const sum=rows=>rows.reduce((s,x)=>s+x.amount,0),near=(a,b)=>Math.abs(a-b)<=1e-6+8*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
 if(d.discrepancy||![d.gross,d.received,d.remaining].every(Number.isFinite)||!near(d.gross-d.received,d.remaining))throw Error('Số liệu không khớp. Chưa xuất bảng.');
 const byOrder=new Map(d.orders.map(o=>[o.id,[]]));
 for(const p of d.payments)byOrder.get(p.orderId)?.push(p);
 const groups=paymentGroups({...src,payments:d.payments});
 const grouped=new Set(groups.filter(g=>g.linked||g.blocked).flatMap(g=>g.rows.map(p=>p.id)));
 const individuallySettled=p=>!grouped.has(p.id)&&!paymentLink(p)&&(
  (p.excelSource&&p.paymentDateUnknown===true&&p.excelImportBatchId)||
  (!p.excelSource&&!/^legacy-/i.test(p.id)&&!!p.enteredAt&&!!paymentDateInfo(p).day)
 );
 const intervals=[];
 for(const o of d.orders){
  const rows=byOrder.get(o.id),received=sum(rows),open=!near(o.amount,received);
  if(received>o.amount&&!near(received,o.amount))throw Error('Có khoản thu vượt tiền đơn. Chưa xuất bảng.');
  if(!open&&(!rows.length||rows.every(individuallySettled)))continue;
  const day=reportDay(o.created),days=rows.map(p=>paymentDateInfo(p).day),bounds=[day,...days].sort();
  // Unknown dates cannot prove that a historical cycle was closed before the next one.
  intervals.push({id:o.id,from:bounds[0]||'',to:open||days.some(x=>!x)||!day?'9999-12-31':bounds.at(-1)});
 }
 intervals.sort((a,b)=>a.from.localeCompare(b.from)||a.to.localeCompare(b.to));
 const retained=new Set();let end='';
 if(!near(d.remaining,0)){
  for(const i of intervals){if(end&&i.from>end)retained.clear();retained.add(i.id);end=i.to>end?i.to:end;}
 }
 const orders=d.orders.filter(o=>retained.has(o.id)), payments=d.payments.filter(p=>retained.has(p.orderId));
 const receipts=groups.flatMap(g=>{
  const rows=g.rows.filter(p=>retained.has(p.orderId));
  if(!rows.length)return [];
  if(rows.length!==g.rows.length)throw Error('Không thể tách khoản thu chung mà vẫn khớp số tiền.');
  const info=paymentDateInfo(rows[0]),k=String(rows[0].method||'').normalize('NFC').trim().toLocaleLowerCase('vi');
  return [{key:g.key,day:info.day,rank:info.rank,label:info.day?info.day.split('-').reverse().join('/'):info.label,method:k==='chuyển khoản'?'Khách chuyển khoản':k==='tiền mặt'?'Khách thanh toán tiền mặt':'Khách thanh toán',amount:sum(rows)}];
 });
 const gross=sum(orders),received=sum(payments);
 if(!near(gross-received,d.remaining)||!near(sum(receipts),received))throw Error('Số liệu không khớp. Chưa xuất bảng.');
 return {...d,orders,payments,gross,received,receipts};
}
function scrollStatementModel(d,src=state){
 const projected=scrollCycle(d,src);
 const expected=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0});
 const cash=a=>(a<0?'−':'')+expected.format(Math.abs(a))+' ₫';
 const orders=reportBlocks({...projected,payments:[],omittedPaidPayments:[]},{quantityDigits:2,includeBundle:true});
 const actual=orders.flatMap(x=>x.rows).reduce((s,x)=>s+x.amount,0);
 if(Math.abs(actual-projected.gross)>1e-6+Number.EPSILON*Math.abs(actual)*8)throw Error('Thành tiền các dòng không khớp. Chưa xuất bảng.');
 const dateLines=day=>[day?day.split('-').reverse().join('/'):'Chưa rõ ngày'];
 return {orders,receipts:projected.receipts,dateLines,cash,d:projected};
}
function scrollStatementPlan(model,ctx,{maxHeight=3640}={}){
 const W=1080,M=12,P=10,L=29,body=26,inner=W-2*M,columns=[M,180,740,838,W-M],maxOrderRows=40;
 const palette={ink:'#222222',line:'#a4a4a4',head:'#e3e3e3',stripe:'#f3f3f3',muted:'#484848',red:'#a51e20',teal:'#176051'};
 const wrap=(v,w,size=body,bold=false)=>{ctx.font=(bold?'700 ':'400 ')+size+'px "TG Scroll Roboto"';const lines=[];for(const s of String(v??'').split('\n')){let line='';for(const word of s.split(/\s+/u)){if(ctx.measureText(line?line+' '+word:word).width<=w){line=line?line+' '+word:word;continue}if(line){lines.push(line);line=''}for(const ch of word){if(line&&ctx.measureText(line+ch).width>w){lines.push(line);line=''}line+=ch;}}lines.push(line);}return lines;};
 const tableW=i=>columns[i+1]-columns[i]-P*2;
 const names=wrap((model.d.pt.type==='supplier'?'Nhà cung cấp: ':'Khách hàng: ')+model.d.pt.name,inner-265,34,true);
 const headerH=148+names.length*33;
 const row=(type,day,lines,first=false)=>({type,day,lines,first,height:Math.max(1,...lines.map(ls=>ls.length),first&&type!=='payment'?model.dateLines(day).length:1)*L+15});
 const orders=model.orders.map(block=>block.rows.flatMap((r,i)=>{
  const bundle=r.bundleName,dash=r.content.slice(bundle?.length||0).match(/^\s+[-–—]\s+/u);
  const flat=String(r.content).replace(/\s+/gu,' ').trim(),width=tableW(1);
  let content=wrap(flat,width);
  if(content.length>1&&bundle&&dash&&r.content.startsWith(bundle)){
   content=[...wrap(bundle,width),...wrap(r.content.slice(bundle.length+dash[0].length),width)];
  }
  const qty=[r.quantity],amount=[model.cash(r.amount)],out=[];
  for(let at=0;at<content.length;at+=37)out.push(row('order',block.day,[[],(at?['(tiếp theo)']:[]).concat(content.slice(at,at+37)),at?[]:qty,at?[]:amount],i===0&&at===0));return out;
 }));
 if(!orders.length)orders.push([row('empty','',[[],['Không có đơn còn nợ'],[],[]])]);
 const receipts=model.receipts.map(r=>[{...row('payment',r.day,[wrap(r.label,tableW(0),body,true),wrap(r.method,tableW(1),body,true),[],[model.cash(-r.amount)]],true),rank:r.rank}]);
 const h=rows=>rows.reduce((n,r)=>n+r.height,0),nRows=rows=>rows[0].type==='order'?rows.length:0;
 const limit=maxHeight-headerH-390,newPage=()=>({blocks:[],used:0,orderRows:0}),pages=[newPage()];let page=pages[0];
 function push(rows){
  const needed=h(rows),count=nRows(rows);
  if(count>maxOrderRows||needed>limit){
   if(rows.length===1)throw Error('Một dòng vượt chiều cao ảnh cho phép.');
   for(const r of rows)push([r]);return;
  }
  if(page.used&&(page.used+needed>limit||page.orderRows+count>maxOrderRows)){page=newPage();pages.push(page);}
  page.used+=needed;page.blocks.push(rows);page.orderRows+=count;
 }
 [...orders,...receipts].sort((a,b)=>{
  const x=a[0],y=b[0],rank=r=>r.rank??(r.day?0:-1);
  return rank(x)-rank(y)||x.day.localeCompare(y.day)||(x.type==='payment')-(y.type==='payment');
 }).forEach(push);
 // Avoid a nearly empty last image when the previous one can give up a whole order.
 if(pages.length>1){const a=pages.at(-2),b=pages.at(-1);while(b.used<limit*.27&&a.blocks.length>2){
  const last=a.blocks.at(-1);if(last[0].type!=='order'||b.used+h(last)>limit||a.used-h(last)<limit*.46||b.orderRows+nRows(last)>maxOrderRows)break;
  a.blocks.pop();b.blocks.unshift(last);a.used-=h(last);b.used+=h(last);a.orderRows-=nRows(last);b.orderRows+=nRows(last);
 }}
 return {width:W,maxHeight,pages:pages.map((page,pageIndex)=>{
  const ops=[];let y=127,day=null;
  const rect=(x,y,w,h,color)=>ops.push({kind:'rect',x,y,w,h,color});
  const text=(value,x,y,size=body,bold=false,align='left',color=palette.ink,italic=false,maxW)=>ops.push({kind:'text',value:String(value),x,y,size,bold,align,color,italic,maxW});
  const line=(x,y,w,h=1)=>rect(x,y,w,h,palette.line);
  text('TÙNG GIANG CNC',M,36,26,true);
  text('BẢNG THỐNG KÊ CÔNG NỢ',M,75,34,true);
  rect(M,95,inner,1,palette.ink);
  text(date(today()),W-M,134,27,false,'right');
  for(const n of names){text(n,M,y+7,34,true);y+=33;}
  y-=8;
  {
   const hi=53;rect(M,y,inner,hi,palette.head);line(M,y,inner);
   for(const x of columns)line(x,y,1,hi);
   ['Ngày','Nội dung','ĐVT','Thành tiền'].forEach((v,i)=>text(v,(columns[i]+columns[i+1])/2,y+34,body,true,'center'));
   y+=hi;
  }
  for(const group of page.blocks){
   const p=group[0].type==='payment';
   for(let i=0;i<group.length;i++){
    const r=group[i],rowH=r.height;
    const firstOnPage=page.blocks[0]===group&&i===0;
    const shouldDate=!p&&r.type!=='empty'&&(r.first||firstOnPage)&&(day!==r.day||!r.day||firstOnPage);
    const shown=p?r.lines[0]:shouldDate?model.dateLines(r.day):[];
    const cells=[shown,...r.lines.slice(1)];
    const actualH=Math.max(rowH,shown.length*L+15);
    // Rows stay white; grid lines are enough to follow the amounts.
    line(M,y,inner);
    const xs=columns;
    for(const x of xs)line(x,y,1,actualH);
    cells.forEach((ls,j)=>ls.forEach((v,k)=>{
     const align=j===0?'center':j===1?'left':'right',x=j===0?(xs[0]+xs[1])/2:j===1?xs[1]+P:xs[j+1]-P;
     const maxW=xs[j+1]-xs[j]-(j===0?8:2*P);
     text(v,x,y+(actualH-ls.length*L)/2+21+k*L,body,p,align,p?palette.teal:palette.ink,false,maxW);
    }));
    if(shouldDate)day=r.day;y+=actualH;
   }
  }
  line(M,y,inner);
  const final=pageIndex===pages.length-1;
  if(final){
   const totals=[['Tổng tiền các đơn trong bảng',model.d.gross],['Tổng tiền đã thanh toán',model.d.received],['CÒN PHẢI THANH TOÁN',model.d.remaining]];
   line(M,y+85,inner);
   totals.forEach(([label,value],i)=>{const last=i===2,at=y+[33,72,121][i];
    const amount=model.cash(value),regular=last?37:32;ctx.font='700 '+regular+'px "TG Scroll Roboto"';
    const fit=Math.min(regular,Math.floor(regular*325/Math.max(1,ctx.measureText(amount).width)));
    text(label,M+P,at,last?32:29,i!==1,'left',last?palette.red:palette.ink);
    text(amount,W-M-P,at,fit,true,'right',last?palette.red:palette.ink);
   });
   text('Cảm ơn Quý khách đã tin tưởng và hợp tác.',M+P,y+151,22,false,'left','#626262',true);
   y+=152;
  }
  if(pages.length>1){text('Ảnh '+(pageIndex+1)+'/'+pages.length,W-M-P,y+23,22,true,'right',palette.muted);y+=30;}
  const height=y+10;if(height>maxHeight)throw Error('Ảnh vượt giới hạn chiều cao.');
  return {height,ops,orders:page.orderRows,summary:final};
 })};
}
let scrollFontReady=null;
function loadScrollFont(){
 if(!scrollFontReady){scrollFontReady=new FontFace('TG Scroll Roboto','url(/report-fonts/Roboto.woff)',{weight:'400 700'}).load().then(f=>document.fonts.add(f)).catch(e=>{scrollFontReady=null;throw Error('Chưa tải được Roboto. Kiểm tra mạng hoặc chọn Mẫu hiện tại.');});}
 return scrollFontReady;
}
async function scrollStatementPNGs(d,src=state){
 const model=scrollStatementModel(d,src);
 await loadScrollFont();
 const ctx=document.createElement('canvas').getContext('2d');if(!ctx)throw Error('Thiết bị không hỗ trợ xuất ảnh.');
 const layout=scrollStatementPlan(model,ctx);
 const files=[];
 for(const page of layout.pages){
  const cv=document.createElement('canvas');cv.width=layout.width;cv.height=page.height;const c=cv.getContext('2d');
  c.fillStyle='#fff';c.fillRect(0,0,cv.width,cv.height);
  for(const op of page.ops){
   c.fillStyle=op.color;
   if(op.kind==='rect')c.fillRect(op.x,op.y,op.w,op.h);else{c.font=(op.italic?'italic ':'')+(op.bold?'700 ':'400 ')+op.size+'px "TG Scroll Roboto"';c.textAlign=op.align;if(op.maxW)c.fillText(op.value,op.x,op.y,op.maxW);else c.fillText(op.value,op.x,op.y);}
  }
  files.push(await new Promise((resolve,reject)=>cv.toBlob(b=>b?resolve(b):reject(Error('Không tạo được ảnh PNG.')),'image/png')));
  cv.width=cv.height=1;
 }
 return {files,layout};
}

