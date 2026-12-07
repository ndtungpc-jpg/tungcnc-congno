(function(root){
'use strict';
const iso=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v?v:'';
const amount=v=>Number.isFinite(Number(v))?Number(v):0;
const pad=n=>String(n).padStart(2,'0');
const formatDay=d=>d.slice(8)+'/'+d.slice(5,7)+'/'+d.slice(0,4);
function model(s,day,range=6,dateForPayment=p=>iso(p.date)){
 const ym=day.slice(0,7), [y,m,n]=day.split('-').map(Number);
 const last=Math.min(n,new Date(Date.UTC(y-1,m,0)).getUTCDate()), prior=(y-1)+'-'+pad(m), prevEnd=prior+'-'+pad(last);
 // For older imports, a date equal to the batch creation day can be the app's fallback.
 // Do not guess whether that day was actually on the source invoice.
 const verifiedBatches=new Set((s.recovery||[]).filter(b=>b.source==='excel-month').map(b=>b.id));
 const batches=new Map((s.excelImports||[]).filter(b=>!verifiedBatches.has(b.id)).map(b=>[b.id,b.at]));
 const partners=new Map(s.partners.map(p=>[p.id,p])), orders=new Map(s.orders.map(o=>[o.id,o]));
 const paid=new Map(), debts=new Map(), totals={customer:0,supplier:0};
 const rows=[], receipts=[], unknown={orders:[],receipts:[]};
 function orderDay(o){
  const d=iso(o.created), stamp=batches.get(o.excelImportBatchId);
  if(d&&stamp&&Number.isFinite(Date.parse(stamp))){
   const t=new Date(Date.parse(stamp)+7*3600000).toISOString().slice(0,10);
   if(d===t||d===stamp.slice(0,10))return '';
  }
  return d;
 }
 for(const p of s.payments){
  const value=amount(p.amount), o=orders.get(p.orderId), partner=partners.get(o?.partnerId);
  paid.set(p.orderId,(paid.get(p.orderId)||0)+value);
  if(partner?.type!=='customer')continue;
  const d=iso(dateForPayment(p));
  const row={id:p.id,group:p.paymentGroupId,code:o.code,name:partner.name,title:o.title,value,day:d};
  // Legacy receipt rows were excluded by the existing Overview's cash KPI.
  if(!d||String(p.id).startsWith('legacy-'))unknown.receipts.push(row);else if(d<=day)receipts.push(row);
 }
 for(const o of s.orders){
  const p=partners.get(o.partnerId);
  if(o.cancelled||!p||!Object.hasOwn(totals,p.type))continue;
  const value=amount(o.amount), due=value-(paid.get(o.id)||0);
  totals[p.type]+=due;
  if(p.type!=='customer')continue;
  if(due>0)debts.set(p.id,(debts.get(p.id)||0)+due);
  const d=orderDay(o), row={id:o.id,code:o.code,name:p.name,title:o.title,value,day:d};
  if(!d)unknown.orders.push(row);else if(d<=day)rows.push(row);
 }
 const sum=a=>a.reduce((t,r)=>t+r.value,0);
 const bucket=(key,list)=>list.filter(r=>r.day.startsWith(key));
 const current=bucket(ym,rows), currentReceipts=bucket(ym,receipts);
 const earlier=bucket(prior,rows).filter(r=>r.day<=prevEnd), previous=sum(earlier);
 const bins=Array.from({length:range==='year'?m:range},(_,i)=>{
  const d=new Date(Date.UTC(y,m-(range==='year'?m:range)+i,1)), key=d.toISOString().slice(0,7);
  const orders=bucket(key,rows), payments=bucket(key,receipts);
  return {key,orders,payments,value:sum(orders),received:sum(payments)};
 });
 return {day,ym,bins,unknown,totals,current,currentReceipts,monthly:sum(current),received:sum(currentReceipts),prevEnd,
  change:previous>0?(sum(current)/previous-1)*100:null,
  top:[...debts].map(([id,value])=>({id,value,name:partners.get(id).name})).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'vi')).slice(0,5)};
}
function demo(day){
 const s={partners:'ABCDE'.split('').map(x=>({id:x,name:'Khách '+x,type:'customer'})).concat([{id:'ncc',name:'Nhà cung cấp A',type:'supplier'}]),orders:[],payments:[]};
 const [y,m]=day.split('-').map(Number);
 const add=(date,values,received)=>{
  const id='demo-'+s.orders.length;
  values.forEach((v,i)=>s.orders.push({id:id+i,partnerId:'ABCDE'[i%5],created:date,code:'Mẫu '+(s.orders.length+1),title:'Đơn minh họa',amount:v*1e6}));
  let left=received;
  values.forEach((v,i)=>{
   const alloc=Math.min(left,v);left-=alloc;
   if(alloc>0)s.payments.push({id:id+'-p'+i,orderId:id+i,date,amount:alloc*1e6});
  });
 };
 add((y-1)+'-'+pad(m)+'-01',[80,80],0);
 [125,185,255,350,515,200].forEach((v,i)=>{
  const key=new Date(Date.UTC(y,m-6+i,1)).toISOString().slice(0,10);
  add(key,i===5?[35,32,29,26,24,22,18,14]:[Math.round(v*.51),v-Math.round(v*.51)],Math.round(v*.8));
 });
 s.orders.push({id:'ncc-1',partnerId:'ncc',created:day,amount:210000000});
 return s;
}
const api={model,demo};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return;}
root.TGStatistics=Object.freeze(api);
const demoHost=location.hostname==='feature-statistics-preview.tungcnc-congno.pages.dev'||/^(localhost|127\.0\.0\.1)$/.test(location.hostname)||/^[a-f0-9]+\.tungcnc-congno\.pages\.dev$/.test(location.hostname);
const sample=demoHost&&new URLSearchParams(location.search).get('stats-demo')==='1';
let range=6, viewModel=null;
const compact=v=>Math.abs(v)>=1e9?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(v/1e9)+' tỷ':Math.abs(v)>=1e6?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(v/1e6)+' tr':money(v);
const metric=(label,v,detail='',kind='')=>'<div class="tgstats-metric '+kind+'"><span>'+label+'</span><strong title="'+esc(money(v))+'">'+compact(v)+'</strong>'+detail+'</div>';
const period=k=>k.slice(5)+'/'+k.slice(0,4);
const dateOpts={timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'};
const calendar=new Intl.DateTimeFormat('en-CA',dateOpts);
const currentDay=()=>{const p=Object.fromEntries(calendar.formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
function renderStats(){
 const day=currentDay(), d=viewModel=model(sample?demo(day):state,day,range,p=>paymentDateInfo(p).day);
 const max=Math.max(1,...d.bins.flatMap(b=>[b.value,b.received]));
 const unit=10**Math.floor(Math.log10(max/3));
 const step=Math.ceil(max/3/unit)*unit, cap=step*3;
 const chart=d.bins.map((b,i)=>'<div class="tgstats-col"><div class="tgstats-pair">'+[['orders',b.value,'Giá trị đơn'],['payments',b.received,'Tiền đã thu']].map(([key,v,label])=>'<button type="button" class="tgstats-bar '+key+'" data-bin="'+i+'" data-kind="'+key+'" title="'+esc(label+' '+period(b.key)+': '+money(v))+'" aria-label="'+esc(label+' '+period(b.key)+': '+money(v))+'"><i style="height:'+Math.max(0,100*v/cap)+'%"></i></button>').join('')+'</div><span>T'+Number(b.key.slice(5))+(b.key===d.ym?'*':'')+'</span></div>').join('');
 const c=d.change, compare=c===null?'Chưa đủ dữ liệu cùng kỳ năm trước':'<b>'+(c>0?'+':'')+new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(c)+'% giá trị đơn</b> · so với 01–'+formatDay(d.prevEnd);
 const missing=d.unknown.orders.length+d.unknown.receipts.length;
 const top=d.top.map((p,i)=>'<button type="button" class="tgstats-debtor" data-debtor="'+i+'" title="'+esc(money(p.value))+'"><span>'+esc(p.name)+'</span><span class="tgstats-track"><i style="width:'+(100*p.value/d.top[0].value)+'%"></i></span><b>'+compact(p.value)+'</b></button>').join('');
 return '<section class="tgstats"><header><button type="button" class="btn" onclick="tab(\'more\')" aria-label="Quay lại mục Thêm">‹</button><h2>Thống kê</h2>'+(sample?'<span class="tgstats-demo">Số liệu minh họa</span>':'')+'</header>'+
 '<section class="tgstats-card"><div class="tgstats-head"><h3>Tháng này</h3><small>01–'+formatDay(day)+'</small></div><div class="tgstats-metrics">'+metric('Giá trị đơn',d.monthly,'<small>'+d.current.length+' đơn mới</small>','gold')+metric('Tiền đã thu',d.received,'','mint')+'</div><p class="tgstats-compare">'+compare+'</p></section>'+
 '<section class="tgstats-card"><h3>Đơn và tiền thu theo tháng</h3><div class="tgstats-filter" role="group" aria-label="Kỳ thống kê">'+[[6,'6 tháng'],[12,'12 tháng'],['year','Năm nay']].map(([k,l])=>'<button class="btn" type="button" data-range="'+k+'" aria-pressed="'+(range===k)+'">'+l+'</button>').join('')+'</div><p class="tgstats-legend"><span>Giá trị đơn</span><span>Đã thu</span></p><div class="tgstats-chart"><div class="tgstats-axis">'+[cap,step*2,step,0].map(v=>'<span>'+ (v?compact(v):'0')+'</span>').join('')+'</div><div class="tgstats-bars">'+chart+'</div></div><p class="tgstats-note">* Tháng hiện tại tính đến '+formatDay(day)+'</p>'+(missing?'<button class="btn tgstats-unknown" type="button" data-unknown>Chưa xếp theo tháng · '+d.unknown.orders.length+' đơn, '+d.unknown.receipts.length+' dòng thu</button>':'')+'</section>'+
 '<section><h3>Công nợ hiện tại</h3><div class="tgstats-metrics">'+metric('Tổng phải thu',d.totals.customer,'','gold')+metric('Nợ nhà cung cấp',d.totals.supplier)+'</div><p class="tgstats-note">Số dư trên thiết bị, không đổi theo bộ lọc kỳ.</p></section>'+
 '<section class="tgstats-card"><h3>5 khách còn nợ nhiều nhất</h3>'+ (top||'<p class="tgstats-note">Chưa có khách còn nợ.</p>')+'</section></section>';
}
function details(title,items,warning='',showTotal=true){
 const total=items.reduce((s,p)=>s+p.value,0);
 modal(title,(warning?'<p class="muted">'+esc(warning)+'</p>':'')+(showTotal?'<p><b>'+esc(money(total))+'</b></p>':'')+'<div class="tgstats-detail">'+(items.map(r=>'<article><b>'+esc(r.name||'Chưa rõ khách')+'</b><span>'+esc([r.code,r.title,r.day&&formatDay(r.day)].filter(Boolean).join(' · '))+'</span><strong>'+esc(money(r.value))+'</strong></article>').join('')||'<p>Chưa có dữ liệu trong kỳ.</p>')+'</div><button type="button" class="btn" onclick="closeModal()">Đóng</button>');
}
const previousMore=moreView;
moreView=()=>previousMore().replace('<div class="menu-grid">','<div class="menu-grid"><button class="btn" type="button" onclick="tab(\'statistics\')">Thống kê</button>');
root.tgStatisticsView=renderStats;
document.addEventListener('click',event=>{
 const btn=event.target.closest('.tgstats button');
 if(!btn||!viewModel)return;
 if(btn.dataset.range){
  range=btn.dataset.range==='year'?'year':Number(btn.dataset.range);
  render(); document.querySelector('.tgstats [data-range="'+btn.dataset.range+'"]')?.focus({preventScroll:true});
 }else if(btn.dataset.bin!==undefined){
  const b=viewModel.bins[Number(btn.dataset.bin)], orders=btn.dataset.kind==='orders';
  if(b)details((orders?'Đơn phát sinh · ':'Tiền đã thu · ')+period(b.key),orders?b.orders:b.payments,orders?'':'Mỗi dòng là tiền phân bổ cho đơn. Tổng bằng số tiền thu, không cộng lại tổng phiếu.');
 }else if(btn.dataset.debtor!==undefined){
  const p=viewModel.top[Number(btn.dataset.debtor)];
  if(p){if(sample)details('Hồ sơ minh họa · '+p.name,[{name:'Dư nợ hiện tại',value:p.value}]);else openCustomer(p.id);}
 }else if(btn.hasAttribute('data-unknown')){
  details('Dữ liệu chưa xếp theo tháng',[...viewModel.unknown.orders.map(r=>({...r,title:'Đơn · '+(r.title||'')})),...viewModel.unknown.receipts.map(r=>({...r,title:'Khoản thu · '+(r.title||'')}))],'Đơn thiếu ngày hoặc trùng ngày nhập chưa xác minh, và khoản thu sổ cũ. Các khoản này không được gán vào biểu đồ tháng; số dư vẫn lấy từ sổ công nợ.',false);
 }
});
if(sample)root.addEventListener('load',()=>tab('statistics'),{once:true});
})(globalThis);
