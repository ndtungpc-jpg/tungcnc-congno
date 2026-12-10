/* Output only. Quote amounts, drafting, saving and Công Nợ transfer stay in index.html. */
function renderMatchingQuote(){
 const c=$('sheet'),g=c.getContext('2d'),W=1120,P=48,R=W-P,F='"TG Roboto",Arial,sans-serif';
 const ink='#17202a',dim='#4b5563',line='#d1d5db';
 const text=(s,x,y,size=20,weight=400,align='left',color=ink,max)=>{g.fillStyle=color;g.textAlign=align;g.font=weight+' '+size+'px '+F;max?g.fillText(String(s),x,y,max):g.fillText(String(s),x,y);};
 const wrap=(value,width,size=20,weight=400)=>{
  g.font=weight+' '+size+'px '+F;
  return String(value||'').split(/\r?\n/).flatMap(p=>{
   const lines=[];let row='';
   for(const word of p.trim().split(/\s+/).filter(Boolean)){
    if(row&&g.measureText(row+' '+word).width>width){lines.push(row);row='';}
    if(g.measureText(word).width>width){
     for(const letter of word){if(row&&g.measureText(row+letter).width>width){lines.push(row);row='';}row+=letter;}
    }else row+=(row?' ':'')+word;
   }if(row)lines.push(row);return lines;
  });
 };
 const moneyOut=v=>fmt(v)+' ₫';
 const rule=y=>{g.strokeStyle=line;g.beginPath();g.moveTo(P,y+.5);g.lineTo(R,y+.5);g.stroke()};
 const customer=wrap('Khách hàng: '+($('customer').value.trim()||'................................'),R-P,24,700);
 const fields=[$('bundleName').value.trim()?'Tên bộ: '+$('bundleName').value.trim():'',$('phone').value.trim()?'SĐT: '+$('phone').value.trim():''].flatMap(v=>wrap(v,R-P,20));
 const yDate=$('date').value?new Date($('date').value+'T00:00:00'):new Date();
 const outputRows=items.map((x,i)=>{
  const label=wrap((i+1)+'. '+(x.name||'Hạng mục chưa đặt tên'),500,21,700);
  const mat=[x.core,x.finish].filter(Boolean).join(' / ');
  const sizes=x.sizes.map(z=>dimension(x,z).replace(/^[^:]+:\s*/, '').replace(/ · SL /, ' × '));
  const specs=sizes.length?'KT: '+sizes.join('; '):'';
  const detail=[...(mat?wrap(mat,500,19):[]),...wrap(specs,500,19)];
  return {x,label,detail,unit:x.type==='manual'?x.manualUnit:(types[x.type]?.unit||''),height:Math.max(56,26+label.length*27+detail.length*24)};
 });
 const summary=sums(), details=[['Tiền hàng',moneyOut(summary.sub)]];
 if($('showDiscount').checked)details.push(['Giảm giá','− '+moneyOut(summary.discount)]);
 if($('showShipping').checked)details.push(['Vận chuyển',moneyOut(summary.shipping)]);
 if($('showVat').checked)details.push(['Thuế VAT ('+summary.vat+'%)',moneyOut(summary.tax)]);
 const note=wrap($('note').value.trim(),R-P,18);
 const headerTop=131+customer.length*31+fields.length*26;
 c.width=W;c.height=headerTop+44+outputRows.reduce((acc,r)=>acc+r.height,0)+18+details.length*35+66+note.length*24+62;
 g.fillStyle='#fff';g.fillRect(0,0,W,c.height);
 text($('brandText').value.trim(),P,54,22,700,'left',dim,350);
 text($('quoteTitle').value.trim()||'BẢNG BÁO GIÁ',P,96,Number($('titleSize').value)||32,700,'left',ink,700);
 text('Ngày: '+yDate.toLocaleDateString('vi-VN'),R,94,20,400,'right',dim,245);
 let y=130;
 for(const row of customer){text(row,P,y,24,700);y+=31;}
 for(const row of fields){text(row,P,y,20,400,'left',dim);y+=26;}
 y=headerTop;
 g.fillStyle='#f1f3f5';g.fillRect(P,y,R-P,44);
 text('NỘI DUNG',P+14,y+28,17,700);
 text('KL / ĐVT',717,y+28,17,700,'right');
 text('ĐƠN GIÁ',884,y+28,17,700,'right');
 text('THÀNH TIỀN',R-14,y+28,17,700,'right');
 y+=44;rule(y);
 for(const row of outputRows){
  let t=y+29;for(const s of row.label){text(s,P+14,t,21,700);t+=27}
  for(const s of row.detail){text(s,P+14,t,19,400,'left',dim);t+=24}
  text(calc(row.x).toLocaleString('vi-VN',{maximumFractionDigits:3})+' '+row.unit,717,y+29,20,400,'right',ink,153);
  text(moneyOut(row.x.price),884,y+29,20,400,'right',ink,152);
  text(moneyOut(total(row.x)),R-14,y+29,21,700,'right',ink,163);
  y+=row.height;rule(y);
 }
 y+=19;
 for(const [label,amount] of details){text(label,874,y+23,20,400,'right',dim,360);text(amount,R-14,y+23,21,700,'right',ink,165);y+=35}
 rule(y+4);y+=44;
 text('TỔNG CỘNG',P+12,y,25,700);text(moneyOut(summary.grand),R-14,y,33,700,'right',ink,300);
 y+=40;for(const s of note){text(s,P,y,18,400,'left',dim);y+=24;}
 g.textAlign='left';g.fillStyle=dim;g.font='italic 18px '+F;g.fillText('Xin cảm ơn Quý khách!',P,y);
 return c;
}
function chooseQuoteStyle(){
 try{localStorage.setItem('tg_quote_output_style',$('qOutputStyle').value)}catch{}
 renderPreview();
}
function jumpToQuotePreview(){
 renderPreview();
 requestAnimationFrame(()=> $('qPreviewStart').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}));
}
function quotePNGData(){
 const url=$('pngModal').classList.contains('visible')?$('pngFinal').src:renderPreview().toDataURL('image/png');
 if(!url.startsWith('data:image/png;base64,'))throw Error('Không tạo được ảnh PNG');
 return url;
}
function quotePNGBlob(url){
 const b=atob(url.slice(url.indexOf(',')+1)),buf=new Uint8Array(b.length);
 for(let i=0;i<b.length;i++)buf[i]=b.charCodeAt(i);
 return new Blob([buf],{type:'image/png'});
}
function quoteOutputStatus(text){
 const id=$('pngModal').classList.contains('visible')?'qPNGStatus':'qOutputStatus';
 $(id).textContent=text;
}
async function shareQuotePNG(){
 try{
  if(typeof navigator.share!=='function'||typeof navigator.canShare!=='function'){
   quoteOutputStatus('Trình duyệt này không hỗ trợ chia sẻ ảnh trực tiếp. Anh có thể Sao chép ảnh hoặc Tải ảnh.');return;
  }
  const files=[new File([quotePNGBlob(quotePNGData())],'BaoGia_TungCNC_'+todayLocal()+'.png',{type:'image/png'})];
  if(!navigator.canShare({files})){quoteOutputStatus('Máy này không chia sẻ trực tiếp được tệp ảnh. Anh dùng Sao chép ảnh hoặc Tải ảnh.');return;}
  // No await before calling navigator.share: keep the activation from the original tap.
  await navigator.share({files});
  quoteOutputStatus('Đã chuyển ảnh sang bảng chia sẻ.');
 }catch(e){
  if(e.name==='AbortError'){quoteOutputStatus('Đã đóng bảng chia sẻ.');return;}
  quoteOutputStatus('Chưa chia sẻ được ảnh. Anh có thể Sao chép ảnh hoặc Tải ảnh.');
 }
}
async function copyQuotePNG(){
 try{
  if(!navigator.clipboard?.write||typeof ClipboardItem==='undefined')throw Error('Unsupported');
  const blob=quotePNGBlob(quotePNGData());
  await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
  quoteOutputStatus('Đã sao chép ảnh. Anh có thể dán vào ứng dụng nhận ảnh.');
 }catch{quoteOutputStatus('Máy này không sao chép được ảnh. Anh dùng Chia sẻ hoặc Tải ảnh.');}
}
function downloadQuotePreview(){
 try{const a=document.createElement('a');a.href=quotePNGData();a.download='BaoGia_TungCNC_'+todayLocal()+'.png';document.body.appendChild(a);a.click();a.remove();}
 catch{quoteOutputStatus('Chưa tạo được ảnh để tải. Anh thử Xem trước lại.');}
}
function initQuoteOutput(){
 try{
  if(localStorage.getItem('tg_quote_output_style')==='matching')$('qOutputStyle').value='matching';
 }catch{}
 if(document.fonts)Promise.all([document.fonts.load('400 20px "TG Roboto"'),document.fonts.load('700 20px "TG Roboto"')]).then(()=>{if($('qOutputStyle').value==='matching')renderPreview()}).catch(()=>{});
}
