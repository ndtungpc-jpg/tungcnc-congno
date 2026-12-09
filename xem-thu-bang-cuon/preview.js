'use strict';
const pagesEl=document.getElementById('pages'),statusEl=document.getElementById('status');
const actionIds=['download','share','copy'];
let current=[],run=0;
const setStatus=t=>{statusEl.textContent=t;};
function controls(ready){
 for(const id of actionIds)document.getElementById(id).disabled=!ready;
 document.getElementById('copy').disabled=!ready||!navigator.clipboard?.write||typeof ClipboardItem!=='function';
}
async function renderCase(which){
 const version=++run, oldURLs=[...pagesEl.querySelectorAll('img')].map(img=>img.src);
 controls(false);setStatus('Đang dựng ảnh…');
 try{
  const st=scrollFixture(which);state=st;
  const official=reportData('mock-customer');
  const photo=await scrollStatementPNGs(official,{logoSrc:'../icons/icon-192.png'});
  if(version!==run)return;
  current=photo.files.map((blob,i)=>new File([blob],'TungGiang_BangCuon_'+which+'_'+(i+1)+'.png',{type:'image/png'}));
  const figures=current.map((f,i)=>{const figure=document.createElement('figure'),img=new Image(),label=document.createElement('figcaption');label.textContent='Ảnh '+(i+1)+'/'+current.length;img.alt='Bảng thống kê cuộn, ảnh '+(i+1);img.width=photo.layout.width;img.height=photo.layout.pages[i].height;img.src=URL.createObjectURL(f);figure.append(label,img);return figure;});
  pagesEl.replaceChildren(...figures);for(const url of oldURLs)URL.revokeObjectURL(url);
  pagesEl.dataset.ready=which;
  setStatus(official.orders.length+' đơn còn nợ · '+current.length+' ảnh PNG');controls(true);
 }catch(e){if(version!==run)return;pagesEl.replaceChildren();for(const url of oldURLs)URL.revokeObjectURL(url);delete pagesEl.dataset.ready;setStatus('Chưa dựng được ảnh: '+e.message);}
}
for(const button of document.querySelectorAll('[data-case]'))button.addEventListener('click',()=>{for(const b of document.querySelectorAll('[data-case]'))b.setAttribute('aria-pressed',String(b===button));renderCase(button.dataset.case);});
document.getElementById('download').onclick=()=>{for(const f of current){const a=document.createElement('a'),url=URL.createObjectURL(f);a.href=url;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}};
document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':current[0]})]);setStatus(current.length>1?'Đã sao chép ảnh 1. Dùng “Tải ảnh PNG” để lấy đủ ảnh.':'Đã sao chép ảnh.');}catch{setStatus('Trình duyệt chưa cho sao chép. Anh có thể tải ảnh PNG.');}};
document.getElementById('share').onclick=async()=>{try{if(!navigator.share||navigator.canShare&&!navigator.canShare({files:current}))throw Error('unsupported');await navigator.share({files:current});}catch(e){if(e.name!=='AbortError')setStatus('Thiết bị chưa hỗ trợ chia sẻ trực tiếp. Anh tải ảnh rồi mở trong Zalo.');}};
renderCase('few');
