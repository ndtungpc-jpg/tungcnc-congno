'use strict';
// A read-only visual projection of the existing official report model.
function scrollStatementModel(d){
 const expected=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:6});
 const cash=a=>expected.format(a)+' ₫';
 const orders=reportBlocks({...d,payments:[],omittedPaidPayments:[]},{quantityDigits:2,includeBundle:true});
 const full=[...d.payments,...(d.omittedPaidPayments||[])];
 const visible=new Set(d.payments.map(p=>p.id));let scoped=false;
 const grouped=paymentGroups({...state,payments:full});
 const receipts=grouped.flatMap(group=>{
  const rows=group.rows.filter(p=>visible.has(p.id));if(!rows.length)return [];
  scoped||=rows.length<group.rows.length;
  const days=rows.map(p=>paymentDateInfo(p)),day=days.every(x=>x.day===days[0].day)?days[0].day:'';
  const methods=new Set(rows.map(p=>String(p.method||'').normalize('NFC').trim().toLocaleLowerCase('vi')));
  const kind=methods.size===1?[...methods][0]:'';
  const method=kind==='chuyển khoản'?'Chuyển khoản':kind==='tiền mặt'?'Tiền mặt':'Thanh toán';
  return [{day,method,amount:rows.reduce((s,p)=>s+p.amount,0)}];
 }).sort((a,b)=>a.day.localeCompare(b.day));
 const sum=arr=>arr.reduce((s,x)=>s+x.amount,0),matches=(a,b)=>Math.abs(a-b)<=1e-6+Number.EPSILON*Math.max(Math.abs(a),Math.abs(b))*8;
 if(!matches(sum(receipts),d.received)||!matches(sum(orders.flatMap(x=>x.rows)),d.gross)||!matches(d.gross-d.received,d.remaining))throw Error('Số liệu không khớp. Chưa xuất bảng.');
 const dateLines=day=>[day?date(day):'Chưa rõ ngày'];
 return {orders,receipts,scoped,dateLines,cash,d};
}
function scrollStatementPlan(model,ctx,{maxHeight=3640}={}){
 const W=1080,M=12,P=10,L=29,body=26,inner=W-2*M,columns=[M,158,754,870,W-M],maxOrderRows=40;
 const paymentColumns=columns;
 const palette={ink:'#222222',line:'#a4a4a4',head:'#e3e3e3',stripe:'#f3f3f3',muted:'#484848',red:'#a51e20'};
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
 const receipts=model.receipts.map(r=>[row('payment',r.day,[[],wrap(r.method,paymentColumns[3]-paymentColumns[1]-P*2),[],[model.cash(r.amount)]],true)]);
 const h=rows=>rows.reduce((n,r)=>n+r.height,0),nRows=rows=>rows[0].type==='order'?rows.length:0;
 const limit=maxHeight-headerH-390,newPage=()=>({blocks:[],used:0,orderRows:0}),pages=[newPage()];let page=pages[0];
 function push(rows){
  const type=rows[0].type,needed=h(rows),count=nRows(rows);
  const paymentHead=pg=>type==='payment'&&!pg.blocks.some(x=>x[0].type==='payment')?49:0;
  if(count>maxOrderRows||needed+paymentHead(newPage())>limit){
   if(rows.length===1)throw Error('Một dòng vượt chiều cao ảnh cho phép.');
   for(const r of rows)push([r]);return;
  }
  if(page.used&&(page.used+needed+paymentHead(page)>limit||page.orderRows+count>maxOrderRows)){page=newPage();pages.push(page);}
  page.used+=needed+paymentHead(page);page.blocks.push(rows);page.orderRows+=count;
 }
 [...orders,...receipts].forEach(push);
 // Avoid a nearly empty last image when the previous one can give up a whole order.
 if(pages.length>1){const a=pages.at(-2),b=pages.at(-1);while(b.used<limit*.27&&a.blocks.length>2){
  const last=a.blocks.at(-1);if(last[0].type!=='order'||b.used+h(last)>limit||a.used-h(last)<limit*.46||b.orderRows+nRows(last)>maxOrderRows)break;
  a.blocks.pop();b.blocks.unshift(last);a.used-=h(last);b.used+=h(last);a.orderRows-=nRows(last);b.orderRows+=nRows(last);
 }}
 return {width:W,maxHeight,pages:pages.map((page,pageIndex)=>{
  const ops=[];let y=127,day=null,hadPayment=false;
  const rect=(x,y,w,h,color)=>ops.push({kind:'rect',x,y,w,h,color});
  const text=(value,x,y,size=body,bold=false,align='left',color=palette.ink,italic=false,maxW)=>ops.push({kind:'text',value:String(value),x,y,size,bold,align,color,italic,maxW});
  const line=(x,y,w,h=1)=>rect(x,y,w,h,palette.line);
  text('TÙNG GIANG CNC',M,36,26,true);
  text('BẢNG THỐNG KÊ CÔNG NỢ',M,75,34,true);
  rect(M,95,inner,1,palette.ink);
  text(date(today()),W-M,134,27,false,'right');
  for(const n of names){text(n,M,y+7,34,true);y+=33;}
  y-=8;
  if(page.blocks[0]?.[0]?.type!=='payment'){
   const hi=53;rect(M,y,inner,hi,palette.head);line(M,y,inner);
   for(const x of columns)line(x,y,1,hi);
   ['Ngày','Nội dung','ĐVT','Thành tiền'].forEach((v,i)=>text(v,(columns[i]+columns[i+1])/2,y+34,body,true,'center'));
   y+=hi;
  }
  for(const group of page.blocks){
   const p=group[0].type==='payment';
   if(p&&!hadPayment){rect(M,y,inner,49,palette.head);line(M,y,inner);line(M,y,1,49);line(W-M,y,1,49);text('Các khoản đã thanh toán',M+P,y+34,body,true);y+=49;hadPayment=true;day=null;}
   for(let i=0;i<group.length;i++){
    const r=group[i],rowH=r.height;
    const firstOnPage=page.blocks[0]===group&&i===0;
    const shouldDate=r.type!=='empty'&&(p||((r.first||firstOnPage)&&(day!==r.day||!r.day||firstOnPage)));
    const shown=shouldDate?(p?[r.day?date(r.day):'Chưa rõ ngày']:model.dateLines(r.day)):[];
    const cells=[shown,...r.lines.slice(1)];
    const actualH=Math.max(rowH,shown.length*L+15);
    // Rows stay white; grid lines are enough to follow the amounts.
    line(M,y,inner);
    const xs=p?paymentColumns:columns;
    for(const x of (p?xs.filter((_,j)=>j!==2):xs))line(x,y,1,actualH);
    cells.forEach((ls,j)=>ls.forEach((v,k)=>{
     const align=j===0?'center':j===1?'left':'right',x=j===0?(xs[0]+xs[1])/2:j===1?xs[1]+P:xs[j+1]-P;
     const maxW=j===1?(p?xs[3]:xs[2])-xs[1]-2*P:xs[j+1]-xs[j]-(j===0?8:2*P);
     text(v,x,y+(actualH-ls.length*L)/2+21+k*L,body,false,align,palette.ink,false,maxW);
    }));
    if(shouldDate)day=r.day;y+=actualH;
   }
  }
  line(M,y,inner);
  const final=pageIndex===pages.length-1;
  if(final){
   const totals=[['Tổng tiền các đơn còn nợ',model.d.gross],['Tổng tiền đã thanh toán',model.d.received],['CÒN PHẢI THANH TOÁN',model.d.remaining]];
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
 if(!scrollFontReady){scrollFontReady=new FontFace('TG Scroll Roboto','url(./report-fonts/Roboto.woff)',{weight:'400 700'}).load().then(f=>document.fonts.add(f)).catch(e=>{scrollFontReady=null;throw Error('Chưa tải được Roboto. Kiểm tra mạng hoặc chọn Mẫu hiện tại.');});}
 return scrollFontReady;
}
async function scrollStatementPNGs(d){
 const model=scrollStatementModel(d);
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

