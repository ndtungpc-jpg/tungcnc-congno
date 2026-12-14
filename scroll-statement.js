'use strict';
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
  return [{key:g.key,day:info.day,rank:info.rank,label:info.day?info.day.split('-').reverse().join('/'):info.label,supplement:rows.every(p=>p.debtCheckpointDay===info.day)&&!!info.day,method:rows.every(p=>p.debtCheckpointDay===info.day)&&!!info.day?'Tổng thu bổ sung':k==='chuyển khoản'?'Khách chuyển khoản':k==='tiền mặt'?'Khách thanh toán tiền mặt':'Khách thanh toán',amount:sum(rows)}];
 });
 const gross=sum(orders),received=sum(payments);
 if(!near(gross-received,d.remaining)||!near(sum(receipts),received))throw Error('Số liệu không khớp. Chưa xuất bảng.');
 return {...d,orders,payments,gross,received,receipts};
}

// Keep undated entries explicit rather than guessing which side of the cutoff they belong to.
function scrollCutoffProjection(d,cutoff){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)||reportDay(cutoff)!==cutoff||cutoff>today())throw Error('Chọn ngày chốt hợp lệ, không sau hôm nay.');
 const atOrBefore=day=>!!day&&day<=cutoff;
 const total=rows=>rows.reduce((sum,r)=>sum+r.amount,0);
 const oldOrders=d.orders.filter(o=>atOrBefore(reportDay(o.created)));
 const oldReceipts=d.receipts.filter(r=>atOrBefore(r.day));
 const orders=d.orders.filter(o=>!atOrBefore(reportDay(o.created)));
 const receipts=d.receipts.filter(r=>!atOrBefore(r.day));
 const before=total(oldOrders)-total(oldReceipts),received=total(receipts),gross=total(orders)+before;
 const transferred=total(oldReceipts.filter(r=>r.day===cutoff&&r.method==='Khách chuyển khoản'));
 const supplement=total(oldReceipts.filter(r=>r.day===cutoff&&r.supplement));
 const paid=total(oldReceipts.filter(r=>r.day===cutoff))-transferred-supplement;
 if(Math.abs(gross-received-d.remaining)>1e-6+8*Number.EPSILON*Math.max(Math.abs(gross),received))throw Error('Số liệu sau khi gộp không khớp. Chưa xuất bảng.');
 return {...d,orders,receipts,gross,received,carry:{cutoff,before,transferred,paid,supplement,ordersTotal:total(orders),unknown:orders.some(o=>!reportDay(o.created))||receipts.some(r=>!r.day)}};
}
function scrollStatementModel(d,src=state,cutoff=""){
 const cycle=scrollCycle(d,src),projected=cutoff?scrollCutoffProjection(cycle,cutoff):cycle;
 const expected=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0});
 const cash=a=>(a<0?'−':'')+expected.format(Math.abs(a))+' ₫';
 const orders=reportBlocks({...projected,payments:[],omittedPaidPayments:[]},{quantityDigits:2,includeBundle:true,unitForDisplay:scrollTrimUnit});
 const actual=orders.flatMap(x=>x.rows).reduce((s,x)=>s+x.amount,0);
 if(Math.abs(actual-(projected.carry?.ordersTotal??projected.gross))>1e-6+Number.EPSILON*Math.abs(actual)*8)throw Error('Thành tiền các dòng không khớp. Chưa xuất bảng.');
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
 if(!orders.length&&!model.d.carry)orders.push([row('empty','',[[],['Không có đơn còn nợ'],[],[]])]);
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
 if(model.d.carry){
  const {cutoff,before,transferred,paid,supplement}=model.d.carry;
  // Abbreviate only exact millions with at most two decimal digits. The amount column stays unchanged.
  const shortCash=n=>Number.isSafeInteger(n)&&n>=1000000&&n%10000===0
   ?new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(n/1000000)+'tr':model.cash(n);
  const parts=[transferred>0?'Chuyển khoản '+shortCash(transferred):'',paid>0?'Thanh toán '+shortCash(paid):'',supplement>0?'Thu bổ sung '+shortCash(supplement):''].filter(Boolean);
  const result=before>0?'Còn nợ':before<0?'Còn dư':'Hết nợ cũ';
  const label=parts.length?parts.join(' + ')+' · '+result:(before>0?'Nợ chuyển sang':before<0?'Dư chuyển sang':result);
  push([row('carry',cutoff,[model.dateLines(cutoff),wrap(label,tableW(1),body,true),[],[model.cash(before)]],true)]);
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
    const carry=r.type==='carry',shown=(p||carry)?r.lines[0]:shouldDate?model.dateLines(r.day):[];
    const cells=[shown,...r.lines.slice(1)];
    const actualH=Math.max(rowH,shown.length*L+15);
    // Rows stay white; grid lines are enough to follow the amounts.
    line(M,y,inner);
    const xs=columns;
    for(const x of xs)line(x,y,1,actualH);
    cells.forEach((ls,j)=>ls.forEach((v,k)=>{
     const align=j===0?'center':j===1?'left':'right',x=j===0?(xs[0]+xs[1])/2:j===1?xs[1]+P:xs[j+1]-P;
     const maxW=xs[j+1]-xs[j]-(j===0?8:2*P);
     text(v,x,y+(actualH-ls.length*L)/2+21+k*L,body,p||carry,align,p?palette.teal:palette.ink,false,maxW);
    }));
    if(shouldDate)day=r.day;y+=actualH;
   }
  }
  line(M,y,inner);
  const final=pageIndex===pages.length-1;
  if(final){
   const c=model.d.carry;
   const totals=[[c?'Nợ chuyển sang + đơn liệt kê':'Tổng tiền các đơn trong bảng',model.d.gross],[c?'Các khoản thu còn liệt kê':'Tổng tiền đã thanh toán',model.d.received],['CÒN PHẢI THANH TOÁN',model.d.remaining]];
   line(M,y+85,inner);
   totals.forEach(([label,value],i)=>{const last=i===2,at=y+[33,72,121][i];
    const amount=model.cash(value),regular=last?37:32;ctx.font='700 '+regular+'px "TG Scroll Roboto"';
    const fit=Math.min(regular,Math.floor(regular*325/Math.max(1,ctx.measureText(amount).width)));
    text(label,M+P,at,last?32:29,i!==1,'left',last?palette.red:palette.ink);
    text(amount,W-M-P,at,fit,true,'right',last?palette.red:palette.ink);
   });
   if(c?.unknown){text('Mục chưa rõ ngày vẫn được liệt kê riêng, không gộp vào nợ cũ.',M+P,y+151,22,false,'left',palette.muted);y+=27;}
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
 if(!scrollFontReady){scrollFontReady=new FontFace('TG Scroll Roboto','url(./report-fonts/Roboto.woff)',{weight:'400 700'}).load().then(f=>document.fonts.add(f)).catch(e=>{scrollFontReady=null;throw Error('Chưa tải được Roboto. Kiểm tra mạng hoặc chọn Mẫu hiện tại.');});}
 return scrollFontReady;
}
async function scrollStatementPNGs(d,src=state,cutoff=""){
 const model=scrollStatementModel(d,src,cutoff);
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

