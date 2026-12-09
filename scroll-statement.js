'use strict';
// A read-only visual projection of the existing official report model.
function scrollStatementModel(d){
 const expected=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:6});
 const cash=a=>expected.format(a)+' đ';
 const orders=reportBlocks({...d,payments:[],omittedPaidPayments:[]});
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
 const years=new Set([...orders,...receipts].map(x=>x.day.slice(0,4)).filter(Boolean));
 const year=years.size===1?[...years][0]:'';
 const dateLines=day=>day?(year?[day.slice(8,10)+'/'+day.slice(5,7)]:[day.slice(8,10)+'/'+day.slice(5,7),day.slice(0,4)]):['Chưa rõ','ngày'];
 return {orders,receipts,scoped,year,dateLines,cash,d};
}
function scrollStatementPlan(model,ctx,{maxHeight=3640}={}){
 const W=960,M=30,P=16,L=44,body=34,inner=W-2*M,columns=[M,M+142,M+550,M+720,W-M];
 const palette={navy:'#132948',ink:'#18232f',line:'#c4d4dc',head:'#e8f0f4',stripe:'#f6f9fb',green:'#285e49',paid:'#f0f7f1',red:'#9a2828'};
 const wrap=(v,w,size=body,bold=false)=>{ctx.font=(bold?'700 ':'400 ')+size+'px Arial';const lines=[];for(const s of String(v??'').split('\n')){let line='';for(const word of s.split(/\s+/u)){if(ctx.measureText(line?line+' '+word:word).width<=w){line=line?line+' '+word:word;continue}if(line){lines.push(line);line=''}for(const ch of word){if(line&&ctx.measureText(line+ch).width>w){lines.push(line);line=''}line+=ch;}}lines.push(line);}return lines;};
 const tableW=i=>columns[i+1]-columns[i]-P*2;
 const names=wrap((model.d.pt.type==='supplier'?'Nhà cung cấp: ':'Khách hàng: ')+model.d.pt.name,inner-2*P,35,true);
 const headerH=250+names.length*43;
 const row=(type,day,lines,first=false)=>({type,day,lines,first,height:Math.max(1,...lines.map(ls=>ls.length),first?model.dateLines(day).length:1)*L+20});
 const orders=model.orders.map(block=>block.rows.flatMap((r,i)=>{
  const content=wrap(r.content,tableW(1)),qty=wrap(r.quantity,tableW(2),30),amount=wrap(model.cash(r.amount).replace(/ đ$/,''),tableW(3),30,true),out=[];
  for(let at=0;at<content.length;at+=37)out.push(row('order',block.day,[[],(at?['(tiếp theo)']:[]).concat(content.slice(at,at+37)),at?[]:qty,at?[]:amount],i===0&&at===0));return out;
 }));
 if(!orders.length)orders.push([row('empty','',[[],['Không có đơn còn nợ'],[],[]])]);
 const receipts=model.receipts.map(r=>[row('payment',r.day,[[],wrap(r.method,columns[3]-columns[1]-P*2),[],wrap(model.cash(r.amount),tableW(3),30,true)],true)]);
 const h=rows=>rows.reduce((n,r)=>n+r.height,0),limit=maxHeight-headerH-390,pages=[{blocks:[],used:0}];let page=pages[0];
 function push(rows){const type=rows[0].type,needed=h(rows),head=type==='payment'&&!page.blocks.some(x=>x[0].type==='payment')?124:0;
  if(page.used&&page.used+needed+head>limit){page={blocks:[],used:0};pages.push(page);}
  const extra=type==='payment'&&!page.blocks.some(x=>x[0].type==='payment')?124:0;
  if(needed+extra<=limit){page.blocks.push(rows);page.used+=needed+extra;return;}
  if(rows.length===1)throw Error('Một dòng vượt chiều cao ảnh cho phép.');
  for(const r of rows)push([r]);
 }
 [...orders,...receipts].forEach(push);
 // Avoid a nearly empty last image when the previous one can give up a whole order.
 if(pages.length>1){const a=pages.at(-2),b=pages.at(-1);while(b.used<limit*.27&&a.blocks.length>2){
  const last=a.blocks.at(-1);if(last[0].type!=='order'||b.used+h(last)>limit||a.used-h(last)<limit*.46)break;
  a.blocks.pop();b.blocks.unshift(last);a.used-=h(last);b.used+=h(last);
 }}
 return {width:W,maxHeight,pages:pages.map((page,pageIndex)=>{
  const ops=[];let y=146,day=null,hadPayment=false,stripe=0;
  const rect=(x,y,w,h,color)=>ops.push({kind:'rect',x,y,w,h,color});
  const text=(value,x,y,size=body,bold=false,align='left',color=palette.ink)=>ops.push({kind:'text',value:String(value),x,y,size,bold,align,color});
  const line=(x,y,w,h=1)=>rect(x,y,w,h,palette.line);
  ops.push({kind:'logo',x:M,y:28,w:80,h:80});
  text('TÙNG GIANG CNC',M+101,60,31,true,'left',palette.navy);
  text('BẢNG THỐNG KÊ CÔNG NỢ',M+101,110,42,true,'left',palette.navy);
  for(const n of names){text(n,M+P,y,35,true);y+=43;}
  text('Ngày lập: '+date(today())+(model.year?'  ·  Năm đơn và khoản thu: '+model.year:''),M+P,y,28);
  y+=26;
  const headings=(pay=false)=>{const hi=62;rect(M,y,inner,hi,palette.head);for(const x of (pay?columns.filter((_,i)=>i!==2):columns))line(x,y,1,hi);
   text(pay?'Ngày thu':'Ngày',(columns[0]+columns[1])/2,y+41,29,true,'center',palette.navy);
   text(pay?'Hình thức thanh toán':'Nội dung',(columns[1]+columns[pay?3:2])/2,y+41,29,true,'center',palette.navy);
   if(!pay)text('KL/ĐVT',(columns[2]+columns[3])/2,y+41,29,true,'center',palette.navy);
   text('Thành tiền',columns[4]-P,y+41,29,true,'right',palette.navy);y+=hi;
  };
  if(page.blocks[0]?.[0]?.type!=='payment')headings();
  for(const group of page.blocks){
   const p=group[0].type==='payment';
   if(p&&!hadPayment){y+=15;text('CÁC KHOẢN ĐÃ THANH TOÁN',M+P,y+34,29,true,'left',palette.green);y+=47;headings(true);hadPayment=true;day=null;}
   ++stripe;
   for(let i=0;i<group.length;i++){
    const r=group[i],rowH=r.height;
    const firstOnPage=page.blocks[0]===group&&i===0;
    const shouldDate=r.type!=='empty'&&(p||((r.first||firstOnPage)&&(day!==r.day||!r.day||firstOnPage)));
    const shown=shouldDate?model.dateLines(r.day):[];
    const cells=[shown,...r.lines.slice(1)];
    const actualH=Math.max(rowH,shown.length*L+20);
    if(p||stripe%2===0)rect(M,y,inner,actualH,p?palette.paid:palette.stripe);
    line(M,y,inner);
    for(const x of (p?columns.filter((_,j)=>j!==2):columns))line(x,y,1,actualH);
    cells.forEach((ls,j)=>ls.forEach((s,k)=>{const align=j===0||j===2?'center':j===3?'right':'left',x=j===3?columns[4]-P:j===1?columns[1]+P:(columns[j]+columns[j+1])/2;
     text(s,x,y+(actualH-ls.length*L)/2+33+k*L,j===1?34:j===0?28:30,j===3,align,p?palette.green:palette.ink);}));
    if(shouldDate)day=r.day;y+=actualH;
   }
  }
  line(M,y,inner);y+=22;
  const final=pageIndex===pages.length-1;
  if(final){
   if(model.scoped){for(const note of wrap('Chỉ tính tiền thu thuộc các đơn trong bảng.',inner-P*2,26)){text(note,M+P,y+28,26,false,'left',palette.green);y+=32;}y+=12;}
   [['Tổng tiền các đơn còn nợ',model.d.gross],['Tổng tiền đã thanh toán',model.d.received],['CÒN PHẢI THANH TOÁN',model.d.remaining]].forEach(([label,value],i)=>{const last=i===2,hh=last?76:61;rect(M,y,inner,hh,last?palette.head:palette.stripe);text(label,M+P,y+(last?49:40),last?35:31,true,'left',last?palette.red:palette.ink);text(model.cash(value),W-M-P,y+(last?49:40),last?40:34,true,'right',last?palette.red:palette.ink);y+=hh;});
  }
  y+=26;text('Tùng Giang CNC · Cảm ơn Quý khách!',M+P,y+24,24,false,'left',palette.navy);
  if(pages.length>1)text('Ảnh '+(pageIndex+1)+'/'+pages.length,W-M-P,y+24,24,true,'right',palette.navy);
  const height=y+48;if(height>maxHeight)throw Error('Ảnh vượt giới hạn chiều cao.');
  return {height,ops,orders:page.blocks.filter(b=>b[0].type==='order').length,summary:final};
 })};
}
async function scrollStatementPNGs(d,{logoSrc='/icons/icon-192.png'}={}){
 const ctx=document.createElement('canvas').getContext('2d');if(!ctx)throw Error('Thiết bị không hỗ trợ xuất ảnh.');
 const layout=scrollStatementPlan(scrollStatementModel(d),ctx);
 const logo=new Image();logo.src=logoSrc;await logo.decode();
 const files=[];
 for(const page of layout.pages){
  const cv=document.createElement('canvas');cv.width=layout.width;cv.height=page.height;const c=cv.getContext('2d');
  c.fillStyle='#fff';c.fillRect(0,0,cv.width,cv.height);
  for(const op of page.ops){
   if(op.kind==='logo'){c.drawImage(logo,op.x,op.y,op.w,op.h);continue;}
   c.fillStyle=op.color;
   if(op.kind==='rect')c.fillRect(op.x,op.y,op.w,op.h);else{c.font=(op.bold?'700 ':'400 ')+op.size+'px Arial';c.textAlign=op.align;c.fillText(op.value,op.x,op.y);}
  }
  files.push(await new Promise((resolve,reject)=>cv.toBlob(b=>b?resolve(b):reject(Error('Không tạo được ảnh PNG.')),'image/png')));
  cv.width=cv.height=1;
 }
 return {files,layout};
}
