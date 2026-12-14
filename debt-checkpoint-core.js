(function(root){'use strict';
const validDay=d=>{if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;const x=new Date(d+'T00:00:00Z');return Number.isFinite(+x)&&x.toISOString().slice(0,10)===d;};
const close=(a,b)=>Math.abs(a-b)<=1e-6+4*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b));
const hundred=n=>Math.round(n*100)/100;
const orderFor=(a,b)=>a.created.localeCompare(b.created)||(a.id<b.id?-1:a.id>b.id?1:0);
function amount(text){const raw=String(text??'').trim();if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?: \d{3})+)(?:,\d{1,2})?$/.test(raw))throw Error('Nhập số tiền, ví dụ 8.000.000.');const value=Number(raw.replace(/[. ]/g,'').replace(',','.'));if(!Number.isSafeInteger(Math.round(value*100)))throw Error('Số tiền quá lớn.');return value;}
function plan(source,pid,day,target,today,{paymentDay=p=>p.date}={}){
 const customer=source.partners.find(p=>p.id===pid&&p.type==='customer');
 if(!customer)throw Error('Không tìm thấy khách hàng.');
 if(!validDay(day)||day>today)throw Error('Ngày chốt chưa hợp lệ hoặc sau hôm nay.');
 if(!Number.isFinite(target)||target<0||!Number.isSafeInteger(Math.round(target*100))||!close(hundred(target),target))throw Error('Số dư đã chốt không hợp lệ.');
 const orders=source.orders.filter(o=>o.partnerId===pid), map=new Map(orders.map(o=>[o.id,{o,paid:0,asOf:0}]));
 let unknown=0,bad=0,advances=0,existing=false;
 for(const p of source.payments){
  const r=map.get(p.orderId);if(!r)continue;
  if(r.o.cancelled){bad++;continue;}
  r.paid+=p.amount;
  const date=paymentDay(p);
  if(!validDay(date))unknown++;
  else if(date<=day){r.asOf+=p.amount;if(validDay(r.o.created)&&r.o.created>day)advances++;}
  if(p.debtCheckpointDay===day)existing=true;
 }
 let historical=0,now=0,capacity=0; const eligible=[];
 for(const {o,paid,asOf} of map.values()){
  if(o.cancelled)continue;
  if(!Number.isFinite(o.amount)||!Number.isFinite(paid)||paid>o.amount&&!close(paid,o.amount))bad++;
  const remaining=o.amount-paid;
  now+=remaining;
  if(!validDay(o.created)){unknown++;continue;}
  if(o.created<=day){historical+=o.amount-asOf;if(remaining>0&&!close(remaining,0)){capacity+=remaining;eligible.push({o,remaining});}}
 }
 const reasons=[];
 if(unknown)reasons.push('Có '+unknown+' đơn/khoản thu chưa rõ ngày. Không tự đoán để ghi thu.');
 if(bad)reasons.push('Có đơn hoặc khoản thu bất thường; cần kiểm tra sổ trước.');
 if(advances)reasons.push('Có khoản nhận trước mốc nhưng gắn vào đơn sau mốc; cần đối chiếu riêng.');
 if(existing)reasons.push('Mốc này đã có khoản thu bổ sung. Xem Lịch sử thu tiền trước khi điều chỉnh.');
 const difference=historical-target, delta=close(difference,0)?0:hundred(difference);
 const precise=close(difference,delta)&&(!close(delta,0)||close(historical,target));
 if(!precise)reasons.push('Sổ có phần lẻ nhỏ hơn mức ghi thu. Không tự làm tròn để ghi.');
 const allocations=[];
 if(delta>0&&!reasons.length){
  if(delta>capacity&&!close(delta,capacity))reasons.push('Các đơn trước mốc hiện không còn đủ dư nợ, có thể do khoản thu sau mốc. Không chuyển sang đơn mới.');
  else {
   let left=delta;
   for(const {o,remaining} of eligible.sort((a,b)=>orderFor(a.o,b.o))){
    const cents=Math.floor((remaining+1e-7)*100)/100;
    const take=hundred(Math.min(left,cents));
    if(take>0){allocations.push({orderId:o.id,title:o.title||o.code||'Đơn hàng',amount:take});left=hundred(left-take);}
    if(left===0)break;
   }
   if(left!==0)reasons.push('Không phân bổ đủ mà vẫn giữ nguyên các khoản đã ghi.');
  }
 }
 return {customer,day,target,historical,now,delta,projected:now-delta,reasons,canRecord:delta>0&&!reasons.length&&allocations.length>0,allocations};
}
function change(source,m,{hash,at}){
 const next=structuredClone(source);
 const i=next.partners.findIndex(p=>p.id===m.customer.id&&p.type==='customer');
 if(i<0)throw Error('Không tìm thấy hồ sơ khách.');
 next.partners[i].debtCheckpoint={day:m.day,target:m.target,savedAt:at,kind:hash?'recorded':'memo'};
 if(!hash)return next;
 if(!m.canRecord)throw Error('Khoản chênh này chưa đủ điều kiện ghi thu.');
 const tag='debt-checkpoint-'+hash;
 if(next.payments.some(p=>p.paymentGroupId===tag))throw Error('Mốc này đã ghi thu bổ sung.');
 const note='Tổng thu bổ sung đến '+m.day.split('-').reverse().join('/'), method='Chưa rõ hình thức';
 for(const a of m.allocations){next.payments.push({id:tag+'-'+a.orderIdHash,orderId:a.orderId,amount:a.amount,date:m.day,method,note,paymentGroupId:tag,paymentGroupSize:m.allocations.length,debtCheckpointDay:m.day,enteredAt:at,updatedAt:at});}
 return next;
}
root.TGDebtCheckpoint={validDay,amount,plan,change};
})(globalThis);