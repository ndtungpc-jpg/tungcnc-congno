'use strict';
let state={partners:[],orders:[],payments:[],audit:[]},ticket=0,urls=[];
const byId=id=>document.getElementById(id),customer=byId('customer'),mode=byId('mode'),statusLine=byId('status'),images=byId('images');
const money=n=>new Intl.NumberFormat('vi-VN').format(Math.round(Number(n)||0))+'đ';
const partner=id=>state.partners.find(x=>x.id===id);
const balance=o=>o.cancelled?0:o.amount-state.payments.filter(p=>p.orderId===o.id).reduce((v,p)=>v+p.amount,0);
const friendlyPaymentNote=p=>String(p.note??'').replace(/\s*·\s*(?:Phân bổ|Chi NCC)\s+[a-z0-9-]+\s*$/i,'').trim();
const excelDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s:'';
const date=s=>excelDate(s)?s.split('-').reverse().join('/'):'—';
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const usable=s=>s&&['partners','orders','payments'].every(k=>Array.isArray(s[k]))&&s.partners.length>0;
function readDevice(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('tunggiang-congno-v2');
  request.onupgradeneeded=()=>request.transaction.abort();
  request.onerror=()=>reject(Error('Không có sổ chính trong trình duyệt này.'));
  request.onblocked=()=>reject(Error('Sổ trên thiết bị đang bận.'));
  request.onsuccess=()=>{
   const db=request.result;
   if(!db.objectStoreNames.contains('state')){db.close();return reject(Error('Không tìm thấy sổ chính.'));}
   const tx=db.transaction('state','readonly'),get=tx.objectStore('state').get('main');
   tx.oncomplete=()=>{db.close();resolve(get.result);};
   tx.onerror=tx.onabort=()=>{db.close();reject(Error('Không đọc được sổ trên thiết bị.'));};
  };
 });
}
function clearImages(){images.replaceChildren();for(const url of urls)URL.revokeObjectURL(url);urls=[];}
async function selectCustomer(){
 const seq=++ticket;clearImages();
 if(!customer.value){statusLine.textContent='Chọn khách hàng để xem ảnh.';return;}
 statusLine.textContent='Đang tạo ảnh thử…';
 try{
  const d=customerStatementData(customer.value),result=await scrollStatementPNGs(d,state);
  if(seq!==ticket)return;
  for(const [i,blob] of result.files.entries()){
   const url=URL.createObjectURL(blob);urls.push(url);
   const fig=document.createElement('figure'),img=document.createElement('img'),cap=document.createElement('figcaption'),save=document.createElement('a');
   img.src=url;img.alt='Bảng cuộn, ảnh '+(i+1)+'/'+result.files.length;
   save.href=url;save.download='Bang_Cuon_Thu_'+(i+1)+'.png';save.textContent='Tải ảnh '+(i+1);
   cap.append(save);fig.append(img,cap);images.append(fig);
  }
  statusLine.textContent='Bản thử · '+result.files.length+' ảnh. Đối chiếu trước khi gửi khách.';
 }catch(e){if(seq===ticket)statusLine.textContent=e.message||'Chưa tạo được bảng thử.';}
}
async function loadSnapshot(){
 const seq=++ticket,previous=customer.value;clearImages();customer.replaceChildren();customer.disabled=true;
 mode.textContent='Đang đọc sổ trên thiết bị…';statusLine.textContent='';
 let s;
 try{s=await readDevice()}catch{}
 if(seq!==ticket)return;
 if(!usable(s)){
  state={partners:[],orders:[],payments:[],audit:[]};
  mode.textContent='Chưa thấy sổ trên trình duyệt này.';
  statusLine.textContent='Mở Công Nợ bản chính và kiểm tra đã thấy khách hàng. Sau đó mở lại trang thử trong cùng trình duyệt/hồ sơ. Không cần nhập lại tệp.';
  return;
 }
 state={partners:s.partners,orders:s.orders,payments:s.payments,audit:Array.isArray(s.audit)?s.audit:[]};
 const options=state.partners.filter(x=>x.type==='customer').sort((a,b)=>String(a.name).localeCompare(String(b.name),'vi'));
 customer.add(new Option('Chọn khách hàng',''));
 for(const p of options)customer.add(new Option(p.name,p.id));
 if(previous&&options.some(p=>p.id===previous))customer.value=previous;
 customer.disabled=!options.length;
 mode.textContent='Đã lấy bản sao sổ trên thiết bị lúc '+new Date().toLocaleTimeString('vi-VN');
 await selectCustomer();
}
customer.addEventListener('change',selectCustomer);
byId('refresh').addEventListener('click',loadSnapshot);
void loadSnapshot();
