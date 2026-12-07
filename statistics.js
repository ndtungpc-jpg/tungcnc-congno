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
 return {day,ym,bins,unknown,totals,datedOrders:rows,datedReceipts:receipts,current,currentReceipts,monthly:sum(current),received:sum(currentReceipts),prevEnd,
  change:previous>0?(sum(current)/previous-1)*100:null,
  top:[...debts].map(([id,value])=>({id,value,name:partners.get(id).name})).sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name,'vi')).slice(0,5)};
}
// Periods are calendar months in Vietnam. Active periods align by month offset
// and day of month, with shorter months clamped to their last real day.
const monthIndex=d=>Number(d.slice(0,4))*12+Number(d.slice(5,7))-1;
const monthKey=i=>Math.floor(i/12)+'-'+pad(i%12+1);
const lastDay=i=>new Date(Date.UTC(Math.floor(i/12),i%12+1,0)).getUTCDate();
const spans={month:1,quarter:3,year:12};
const periodStart=(i,span)=>i-i%span;
function comparePeriods(d,kind,aKey,bKey){
 const active=monthIndex(d.day), span=spans[kind];
 if(!span||![aKey,bKey].every(k=>iso(k+'-01')&&monthIndex(k)<=active&&monthIndex(k)%span===0))return null;
 const starts=[monthIndex(aKey),monthIndex(bKey)];
 const activeStart=periodStart(active,span);
 const partial=starts.includes(activeStart)&&(active!==activeStart+span-1||Number(d.day.slice(8))<lastDay(active));
 const results=starts.map(start=>{
  const endMonth=partial?start+active-activeStart:start+span-1;
  const endDay=partial?Math.min(Number(d.day.slice(8)),lastDay(endMonth)):lastDay(endMonth);
  const from=monthKey(start)+'-01',to=monthKey(endMonth)+'-'+pad(endDay);
  const inRange=r=>r.day>=from&&r.day<=to;
  const orders=d.datedOrders.filter(inRange), payments=d.datedReceipts.filter(inRange);
  const sum=list=>list.reduce((s,r)=>s+r.value,0);
  return {from,to,value:orders.length?sum(orders):null,count:orders.length||null,received:payments.length?sum(payments):null};
 });
 return {results,partial,same:aKey===bKey};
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
 // Fill complete historical periods so month, quarter and year demos can all be tried.
 for(let back=37;back>=6;back--){
  const key=monthKey(y*12+m-1-back), v=back===12?160:[92,101,106,111,122,142,136,153,198,251,355,386][Number(key.slice(5))-1];
  add(key+'-01',[Math.round(v*.52),v-Math.round(v*.52)],Math.round(v*.8));
  add(key+'-16',[Math.round(v*.24)],Math.round(v*.18));
 }
 [125,185,255,350,515,200].forEach((v,i)=>{
  const key=new Date(Date.UTC(y,m-6+i,1)).toISOString().slice(0,10);
  add(key,i===5?[35,32,29,26,24,22,18,14]:[Math.round(v*.51),v-Math.round(v*.51)],Math.round(v*.8));
 });
 s.orders.push({id:'ncc-1',partnerId:'ncc',created:day,amount:210000000});
 return s;
}
// Both bars in one metric must share a zero baseline and scale; null is unknown, not zero.
function barWidths(a,b){
 const scale=Math.max(0,a??0,b??0);
 return [a,b].map(v=>v===null?null:scale>0?Math.max(0,100*(v/scale)):0);
}
const api={model,demo,comparePeriods,barWidths};
if(typeof module!=='undefined'&&module.exports){module.exports=api;return;}
root.TGStatistics=Object.freeze(api);
const demoHost=location.hostname==='feature-statistics-preview.tungcnc-congno.pages.dev'||/^(localhost|127\.0\.0\.1)$/.test(location.hostname)||/^[a-f0-9]+\.tungcnc-congno\.pages\.dev$/.test(location.hostname);
const sample=demoHost&&new URLSearchParams(location.search).get('stats-demo')==='1';
let range=6, viewModel=null, compareOpen=false, compareKind='month',compareA='',compareB='';
const compact=v=>Math.abs(v)>=1e9?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(v/1e9)+' tỷ':Math.abs(v)>=1e6?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1}).format(v/1e6)+' tr':money(v);
const metric=(label,v,detail='',kind='')=>'<div class="tgstats-metric '+kind+'"><span>'+label+'</span><strong title="'+esc(money(v))+'">'+compact(v)+'</strong>'+detail+'</div>';
const period=k=>k.slice(5)+'/'+k.slice(0,4);
const dateOpts={timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'};
const calendar=new Intl.DateTimeFormat('en-CA',dateOpts);
const currentDay=()=>{const p=Object.fromEntries(calendar.formatToParts(new Date()).map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;};
const metrics=[['value','Giá trị đơn'],['count','Số đơn'],['received','Tiền đã thu']];
const labels={month:'Tháng',quarter:'Quý',year:'Năm'};
const percent=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:1});
const whole=new Intl.NumberFormat('vi-VN');
function compareView(d){
 const span=spans[compareKind], active=monthIndex(d.day), start=periodStart(active,span);
 let earliest=start-48;
 for(const r of [...d.datedOrders,...d.datedReceipts])earliest=Math.min(earliest,periodStart(monthIndex(r.day),span));
 const periods=[];for(let i=start;i>=earliest;i-=span)periods.push(monthKey(i));
 const left=periods.includes(compareA)?compareA:periods[0],right=periods.includes(compareB)?compareB:monthKey(monthIndex(left)-12);
 compareA=left;compareB=periods.includes(right)?right:periods[1];
 const cmp=comparePeriods(d,compareKind,compareA,compareB);
 const [a,b]=cmp.results;
 const label=k=>compareKind==='year'?k.slice(0,4):compareKind==='quarter'?'Quý '+Math.ceil(Number(k.slice(5,7))/3)+'/'+k.slice(0,4):'Tháng '+period(k);
 const dateRange=o=>formatDay(o.from)+' – '+formatDay(o.to);
 const select=(which,title,key)=>'<label>'+title+'<select data-compare-period="'+which+'">'+periods.map(k=>'<option value="'+k+'" '+(k===key?'selected':'')+'>'+label(k)+'</option>').join('')+'</select></label>';
 const display=(n,k,short=true)=>n===null?'—':k==='count'?whole.format(n):short?compact(n):money(n);
 const rows=metrics.map(([k,label])=>{
  const now=a[k],base=b[k],delta=now===null||base===null||cmp.same?null:now-base;
  const sign=delta>0?'+':delta<0?'−':'';
  const difference=delta===null?'':sign+display(Math.abs(delta),k,false);
  const badge=delta===null?'':base>0?sign+percent.format(Math.abs(delta/base*100))+'%':difference;
  const trend=delta>0?'gain':delta<0?'loss':'steady';
  const widths=barWidths(now,base);
  const bars=[now,base].map((value,i)=>{
   const style=widths[i]===null?' missing':'', key=i===0?'Kỳ xem':'So với';
   return '<div class="tgstats-compare-bar-row '+(i===0?'primary-period':'baseline-period')+'"><span class="tgstats-sr">'+key+': </span><span class="tgstats-compare-track'+style+'" aria-hidden="true">'+(widths[i]===null?'':'<i style="width:'+widths[i]+'%"></i>')+'</span><strong title="'+esc(display(value,k,false))+'">'+display(value,k)+'</strong></div>';
  }).join('');
  return '<article class="tgstats-compare-row"><div class="tgstats-compare-label"><b>'+label+'</b>'+(badge?'<span class="tgstats-compare-badge '+trend+'"><span class="tgstats-sr">Chênh lệch: </span>'+badge+'</span>':'')+'</div>'+bars+(badge&&base>0?'<small class="tgstats-compare-delta">Chênh '+difference+'</small>':'')+'</article>';
 }).join('');
 const incomplete=metrics.some(([k])=>a[k]===null||b[k]===null);
 return '<section id="tgstats-compare-panel" class="tgstats-compare-panel" aria-label="Biểu đồ so sánh">'+
 '<div class="tgstats-filter" role="group" aria-label="Loại kỳ so sánh">'+Object.entries(labels).map(([k,l])=>'<button class="btn" type="button" data-compare-kind="'+k+'" aria-pressed="'+(compareKind===k)+'">'+l+'</button>').join('')+'</div>'+
 '<div class="tgstats-compare-select">'+select('a','Kỳ xem',compareA)+select('b','So với',compareB)+'</div>'+
 '<div class="tgstats-compare-dates" aria-label="Khoảng ngày thực tính"><span>'+dateRange(a)+'</span><span>'+dateRange(b)+'</span></div>'+
 '<div class="tgstats-compare-key"><span>Kỳ xem</span><span>So với</span></div>'+
 (cmp.same?'<p class="tgstats-note" role="status">Chọn hai kỳ khác nhau để xem chênh lệch.</p>':rows)+
 (cmp.partial?'<p class="tgstats-note">Kỳ đang chạy: cả hai kỳ được tính đến cùng mốc.</p>':'')+
 (incomplete&&!cmp.same?'<p class="tgstats-note">Chưa đủ dữ liệu cho các ô “—”; không coi là 0.</p>':'')+
 '<p class="tgstats-note">Chỉ tính bản ghi có ngày xác định trong khoảng trên.</p></section>';
}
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
 '<section class="tgstats-card"><div class="tgstats-charthead"><h3>'+(compareOpen?'So sánh theo kỳ':'Đơn và tiền thu theo tháng')+'</h3><button type="button" class="btn" data-compare-toggle aria-controls="tgstats-compare-panel" aria-expanded="'+compareOpen+'">'+(compareOpen?'Về biểu đồ tháng':'So sánh')+'</button></div>'+
 (compareOpen?compareView(d):'<div class="tgstats-filter" role="group" aria-label="Kỳ thống kê">'+[[6,'6 tháng'],[12,'12 tháng qua'],['year','Từ đầu năm']].map(([k,l])=>'<button class="btn" type="button" data-range="'+k+'" aria-pressed="'+(range===k)+'">'+l+'</button>').join('')+'</div><p class="tgstats-legend"><span>Giá trị đơn</span><span>Đã thu</span></p><div class="tgstats-chart"><div class="tgstats-axis">'+[cap,step*2,step,0].map(v=>'<span>'+ (v?compact(v):'0')+'</span>').join('')+'</div><div class="tgstats-bars">'+chart+'</div></div><p class="tgstats-note">* Tháng hiện tại tính đến '+formatDay(day)+'</p>'+(missing?'<button class="btn tgstats-unknown" type="button" data-unknown>Chưa xếp theo tháng · '+d.unknown.orders.length+' đơn, '+d.unknown.receipts.length+' dòng thu</button>':''))+'</section>'+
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
 if(btn.hasAttribute('data-compare-toggle')){
  compareOpen=!compareOpen;render();document.querySelector('[data-compare-toggle]')?.focus({preventScroll:true});
 }else if(btn.dataset.compareKind){
  compareKind=btn.dataset.compareKind;compareA=compareB='';render();
  document.querySelector('[data-compare-kind="'+compareKind+'"]')?.focus({preventScroll:true});
 }else if(btn.dataset.range){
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
document.addEventListener('change',event=>{
 const el=event.target.closest('.tgstats [data-compare-period]');
 if(!el)return;
 if(el.dataset.comparePeriod==='a')compareA=el.value;else compareB=el.value;
 render();document.querySelector('[data-compare-period="'+el.dataset.comparePeriod+'"]')?.focus({preventScroll:true});
});
if(sample)root.addEventListener('load',()=>tab('statistics'),{once:true});
})(globalThis);
