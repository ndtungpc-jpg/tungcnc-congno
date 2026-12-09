'use strict';
// Self-contained fixture: no database, auth, service worker, or network calls.
let state={partners:[],orders:[],payments:[],audit:[]};
const unsupported=()=>{throw Error('Bản thử chỉ đọc.');};
var printSupplier=unsupported,paymentsCardsView=unsupported,formPayment=unsupported,removePayment=unsupported,restoreTrash=unsupported,trashView=unsupported;
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'});
const excelDate=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const a=new Date(s+'T00:00:00Z');return Number.isFinite(+a)&&a.toISOString().slice(0,10)===s?s:'';};
const date=s=>excelDate(s)?s.split('-').reverse().join('/'):'Chưa rõ ngày';
const money=n=>new Intl.NumberFormat('vi-VN').format(n)+' đ';
const partner=id=>state.partners.find(x=>x.id===id);
const balance=o=>Math.max(0,o.amount-state.payments.filter(p=>p.orderId===o.id).reduce((n,p)=>n+p.amount,0));
const friendlyPaymentNote=p=>String(p.note||'').trim();
function scrollFixture(which){
 const p={id:'mock-customer',type:'customer',name:'Khách hàng mẫu · '+({few:'Ít đơn',many:'Nhiều đơn',long:'Rất nhiều đơn'})[which]};
 const count={few:3,many:21,long:88}[which],orders=[],payments=[];
 const area=(name,w,h,count,price)=>{const quantity=w*h*count/1e6;return {name,type:'m2',unit:'m²',quantity,unitPrice:price,amount:Math.round(quantity*price),sizes:[{widthMm:w,heightMm:h,count}]};};
 const fixed=(name,unit,q,price)=>({name,type:unit==='bộ'?'set':'piece',unit,quantity:q,unitPrice:price,amount:q*price,sizes:[]});
 for(let i=0;i<count;i++){
  const id='mock-'+i,created=(which==='long'&&i<10?'2025-12-':'2026-11-')+String(1+Math.floor(i/3)%28).padStart(2,'0');
  if(i%4===2){const name='Nền vân vải mẫu – 1220×2440 mm';orders.push({id,partnerId:p.id,created,title:name,amount:1440000,quoteItems:[fixed(name,'tấm',3,480000)]});continue;}
  if(i%4===3){const name='Vách CNC hoa cúc từ Excel · 450×2450 mm',item=area(name,450,2450,2,600000);orders.push({id,partnerId:p.id,created,title:name,monthExcelVersion:1,amount:item.amount,quoteItems:[{...item,excelSource:{title:name,basisQuantity:item.quantity}}]});continue;}
  const items=i%4===0?[area('Vách sen CNC',600,2585,2,500000),fixed('Khung trang trí','bộ',1,820000)]:i%4===1?[fixed('Cặp đôn gỗ sơn PU','bộ',1,1450000)]:[area('Vách CNC hoa cúc',450,2450,2,600000)];
  orders.push({id,partnerId:p.id,created,quoteTransferId:'sample-quote-'+i,quoteBundleName:i%4===1?'Bộ bàn thờ':'Bộ phòng thờ',title:items[0].name,amount:items.reduce((n,x)=>n+x.amount,0),quoteItems:items});
 }
 orders.push({id:'mock-paid',partnerId:p.id,created:'2026-11-01',title:'Đơn mẫu đã thanh toán đủ',unit:'bộ',quantity:1,amount:450000});
 const pay=(id,orderId,amount,day,method,link)=>({id:'receipt-'+id,orderId,amount,date:day,method,...(link?{paymentGroupId:link,paymentGroupSize:2}:{})});
 payments.push(pay(1,'mock-0',500000,'2026-11-08','Chuyển khoản','group-A'),pay(2,'mock-1',250000,'2026-11-08','Chuyển khoản','group-A'),pay(3,'mock-2',300000,'2026-11-15','Tiền mặt','group-B'),pay(4,'mock-paid',450000,'2026-11-15','Tiền mặt','group-B'));
 if(which!=='few')payments.push(pay(5,'mock-4',350000,'2026-11-23','Chuyển khoản'),pay(6,'mock-7',200000,'2026-11-28',''));
 return {partners:[p],orders,payments,audit:[]};
}
