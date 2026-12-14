'use strict';
// Exact deployment origins only. No wildcard, null/file origin or arbitrary return URL.
const TG_DIRECT_SENDERS=["https://tungcnc-congno.pages.dev", "https://baogia-tungcnc.pages.dev"];
let directConnection=null,directConfirming=false;
const receiverNonce=tgNonce(),directOpenedAt=Date.now();
function directReply(connection,type,extra={}){try{connection.source.postMessage({protocol:TG_DIRECT_PROTOCOL,type,receiverNonce,sourceNonce:connection.sourceNonce,...extra},connection.origin);}catch{}}
function directHello(){if(!ready||saving)return;if(!window.opener||directConnection||Date.now()-directOpenedAt>60000)return;for(const origin of TG_DIRECT_SENDERS)if(origin.startsWith('https://')){try{window.opener.postMessage({protocol:TG_DIRECT_PROTOCOL,type:'hello',receiverNonce},origin);}catch{}}}
window.addEventListener('message',async e=>{
 if(e.source!==window.opener||!TG_DIRECT_SENDERS.includes(e.origin)||!e.origin.startsWith('https://')||!tgMessageSafe(e.data))return;
 const m=e.data;if(!['quote','queue-quote'].includes(m.type)||m.receiverNonce!==receiverNonce||!/^\w{48}$/.test(m.sourceNonce||'')||directConnection)return;
 const c={source:e.source,origin:e.origin,sourceNonce:m.sourceNonce,transferId:m.payload?.transferId};directConnection=c;
 try{
  if(!ready||saving)throw Error('Ứng dụng đang tải/lưu. Hãy thử lại.');
  if(pendingQuoteTransfer||document.querySelector('#modal.open'))throw Error('Đang có biểu mẫu chưa đóng. Hãy hoàn tất rồi chuyển lại.');
  const digest=await tgQuoteDigest(m.payload);if(m.payload.transferId!=='tgq-v1-'+digest)throw Error('Mã chuyển không khớp dấu vân tay nội dung');
  const data=validateQuoteTransfer(m.payload);
  const old=committed.orders.find(o=>quoteOrderBlocksImport(o)&&(o.quoteTransferId===data.transferId||o.quoteDirectFingerprint===digest||(data.source.quoteCode&&normalizeName(o.quoteSourceCode)===normalizeName(data.source.quoteCode))));
  if(old){directReply(c,'duplicate',{transferId:data.transferId,orderId:old.id});directConnection=null;alert('Báo giá này đã được nhập vào Công Nợ. Không tạo thêm đơn trùng. Vui lòng mở đơn đã có để đối chiếu.');return;}
  if(m.type==='queue-quote'){
   const result=await addQuoteToInbox(m.payload,{idempotent:true});
   directReply(c,'queued',{transferId:data.transferId,alreadyQueued:result.alreadyQueued});directConnection=null;return;
  }
  // Legacy sender opens the confirm dialog without writing anything.
  if(directConnection!==c||pendingQuoteTransfer||document.querySelector('#modal.open'))throw Error('Biểu mẫu đã thay đổi trong khi kết nối. Hãy chuyển lại.');
  await previewQuoteTransfer({target:{files:[new File([JSON.stringify(m.payload)],'direct-quote.json',{type:'application/json'})],value:''}});
  if(pendingQuoteTransfer?.data.transferId!==data.transferId)throw Error('Không mở được xem trước hoặc báo giá đã được nhập');
  pendingQuoteTransfer.directFingerprint=digest;c.transferId=data.transferId;directReply(c,'preview',{transferId:data.transferId});
 }catch(err){directReply(c,'error',{message:String(err.message).slice(0,300)});directConnection=null;}
});
const directOriginalConfirm=confirmQuoteTransfer;
confirmQuoteTransfer=async function(){const c=directConnection;if(!c||pendingQuoteTransfer?.data.transferId!==c.transferId)return directOriginalConfirm();directConfirming=true;try{await directOriginalConfirm();const order=committed.orders.find(o=>!o.cancelled&&o.quoteTransferId===c.transferId);if(order){directReply(c,'saved',{transferId:c.transferId,orderId:order.id});directConnection=null;}else directReply(c,'error',{message:'Chưa lưu được đơn. Hãy kiểm tra lỗi tại Công Nợ.'});}finally{directConfirming=false;}};
const directOriginalQueue=queuePendingQuoteTransfer;
queuePendingQuoteTransfer=async function(){
 const c=directConnection;if(!c||pendingQuoteTransfer?.data.transferId!==c.transferId)return directOriginalQueue();
 directConfirming=true;
 try{
  const saved=await directOriginalQueue();
  if(saved){directReply(c,'queued',{transferId:c.transferId});directConnection=null;}
  return saved;
 }finally{directConfirming=false;}
};
const directOriginalClose=closeModal;
closeModal=function(...args){const result=directOriginalClose(...args);if(result!==false&&!directConfirming&&directConnection){directReply(directConnection,'cancelled',{transferId:directConnection.transferId});directConnection=null;pendingQuoteTransfer=null;}return result;};
setInterval(directHello,500);window.addEventListener('load',directHello);window.addEventListener('pagehide',()=>{if(directConnection&&!directConfirming)directReply(directConnection,'cancelled',{transferId:directConnection.transferId});});

// Regular mobile handoff: same-tab navigation, using only the URL fragment.
// Untrusted/shared links may stage a preview but cannot enqueue without a user click.
(function receiveNavigatedQuote(){
 const prefix='#nhan-bao-gia=',key='tg_pending_quote_navigation_v2';
 let token='',trusted=false;
 if(location.hash.startsWith(prefix)){
  token=location.hash.slice(prefix.length);
  const clean=new URL(location.href);clean.hash='';clean.searchParams.delete('nhan-bao-gia');
  try{history.replaceState(history.state,'',clean.pathname+clean.search);}catch{return;}
  try{trusted=new URL(document.referrer).origin==='https://baogia-tungcnc.pages.dev';}catch{}
 }else{
  try{
   const saved=JSON.parse(sessionStorage.getItem(key)||'null');
   if(!saved)return;
   if(saved.expires<Date.now()||typeof saved.token!=='string'){sessionStorage.removeItem(key);return;}
   token=saved.token;trusted=saved.trusted===true;
  }catch{return;}
 }
 const gated=()=>!!document.getElementById('tgAccessGate');
 const panel=document.createElement('section');
 panel.className='panel';
 panel.setAttribute('role','status');
 panel.style.margin='12px';
 const message=document.createElement('p');
 const send=document.createElement('button');
 const back=document.createElement('a');
 send.type='button';send.className='btn primary';send.textContent='Đưa vào Hộp thư';send.hidden=true;
 back.href='https://baogia-tungcnc.pages.dev/';back.textContent='Về Báo Giá Nhanh';back.className='btn';
 back.addEventListener('click',()=>{try{sessionStorage.removeItem(key)}catch{}});
 panel.append(message,send,back);
 document.body.prepend(panel);
 message.textContent='Đang kiểm tra báo giá nhận từ Báo Giá Nhanh…';
 let pending=null;
 async function save(){
  if(!pending)return;
  if(!ready||saving||gated()||pendingQuoteTransfer||document.querySelector('#modal.open')){
   message.textContent='Công Nợ đang tải, đang lưu hoặc còn biểu mẫu mở. Hãy thử nút bên dưới sau khi hoàn tất.';
   send.hidden=false;return;
  }
  send.disabled=true;
  try{
   const result=await addQuoteToInbox(pending,{idempotent:true});
   message.textContent=result.alreadyQueued?'Báo giá đã nằm trong Hộp thư. Không tạo bản trùng.':'Đã vào Hộp thư Công Nợ. Chưa tạo đơn.';
   pending=null;send.hidden=true;try{sessionStorage.removeItem(key)}catch{}
  }catch(e){
   message.textContent='Chưa đưa vào Hộp thư: '+e.message;
   send.hidden=false;
  }finally{send.disabled=false;}
 }
 send.addEventListener('click',save);
 (async()=>{
  try{
   if(token.length>48000||!/^[A-Za-z0-9_-]+$/.test(token))throw Error('Dữ liệu chuyển không hợp lệ.');
   const bytes=Uint8Array.from(atob(token.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
   const data=validateQuoteTransfer(raw);
   if(data.transferId!=='tgq-v1-'+await tgQuoteDigest(raw))throw Error('Mã chuyển không khớp nội dung.');
   pending=raw;
   try{sessionStorage.setItem(key,JSON.stringify({token,trusted,expires:Date.now()+15*60000}));}catch{}
   if(!trusted){message.textContent='Kiểm tra trước khi đưa vào Hộp thư: '+data.customer.name+' · '+money(data.totals.grandTotal);send.hidden=false;return;}
   await new Promise(r=>setTimeout(r,300));
   for(let i=0;i<100&&(!ready||saving||gated());i++)await new Promise(r=>setTimeout(r,150));
   await save();
  }catch(e){try{sessionStorage.removeItem(key)}catch{}message.textContent='Chưa nhận được báo giá: '+e.message;}
 })();
})();
