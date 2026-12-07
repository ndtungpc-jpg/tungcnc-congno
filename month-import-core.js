(function(root){
'use strict';
const norm=s=>String(s??'').trim().replace(/\s+/g,' ');
const key=s=>norm(s).toLocaleLowerCase('vi');
function unitFor(r){
 const text=norm(r.sourceTitle||r.title);
 if(/(?:^|[^\p{L}])(?:md|mđ|m\s*dài|mét\s*dài)(?!\p{L})/iu.test(text))return 'md';
 if(Number(r.widthMm)>0&&Number(r.heightMm)>0&&Number(r.basisQuantity)>0)return 'm²';
 const detail=text.replace(/^bộ\s+.+?\s+[-–—]\s+/iu,'');
 return /^bộ(?:$|[^\p{L}])/iu.test(detail)?'bộ':'cái';
}
function itemUnit(x){if(!x.excelSource)return x.unit;return unitFor({...x.excelSource,widthMm:x.sourceDimensions?.widthMm??x.sizes?.[0]?.widthMm,heightMm:x.sourceDimensions?.heightMm??x.sizes?.[0]?.heightMm});}
function date(v){let s='';if(v instanceof Date&&!isNaN(v))s=v.toISOString().slice(0,10);else if(typeof v==='number'){const d=XLSX.SSF.parse_date_code(v);if(d)s=`${d.y}-${String(d.m).padStart(2,'0')}-${String(d.d).padStart(2,'0')}`;}else if(typeof v==='string'){s=v.trim();const m=s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);if(m)s=`${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;}return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s?s:'';}
function parse(wb){
 const out={rows:[],skipped:[],errors:[]};
 for(const sheet of wb.SheetNames){const grid=XLSX.utils.sheet_to_json(wb.Sheets[sheet],{header:1,defval:null,raw:true});
 const head=grid.findIndex(r=>key(r[0])==='tên khách hàng'&&key(r[2])==='ngày');if(head<0)continue;
 const priceScale=key(grid[head][8]).includes('(đồng)')?1:1000;
 for(let i=head+1;i<grid.length;i++){const r=grid[i],line=i+1;if(!norm(r[0])&&!norm(r[1]))continue;
 if(r[2]==null||norm(r[2])===''){out.skipped.push({sheet,line,reason:'Không có ngày nhận đơn'});continue;}
 const errors=[],amount=r[9],l=r[11],k=r[10];const created=date(r[2]);
 if(!norm(r[0])||!norm(r[1]))errors.push('Thiếu khách hoặc nội dung');if(!created)errors.push('Ngày không hợp lệ');if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount>Number.MAX_SAFE_INTEGER)errors.push('Thành tiền không hợp lệ');
 for(const j of [4,5,6,7,8])if(r[j]!=null&&r[j]!==''&&(typeof r[j]!=='number'||!Number.isFinite(r[j])||r[j]<0))errors.push('Kích thước, số lượng hoặc đơn giá không hợp lệ');
 let paid=0;if(key(k)==='x'){paid=amount;if(l!=null&&l!==''&&(typeof l!=='number'||Math.abs(l-amount)>0.000001))errors.push('K đánh x nhưng L khác thành tiền');}
 else if(k==null||k===''||k===0){if(l!=null&&l!==''&&l!==0)errors.push('K trống/0 nhưng L có thanh toán');}
 else if(typeof k==='number'&&Number.isFinite(k)){paid=k;if(l!=null&&l!==''&&(typeof l!=='number'||Math.abs(l-k)>0.000001))errors.push('K/L không khớp');}else errors.push('K chưa nhận diện');
 if(!Number.isFinite(paid)||paid<0||paid>amount)errors.push('Thanh toán không hợp lệ');
 const title=norm(r[1]),match=title.match(/^(Bộ\s+.+?)\s+[-–—]\s+/i);
 const row={sheet,line,customer:norm(r[0]),title,created,material:norm(r[3]),widthMm:r[4],heightMm:r[5],quantity:r[6],basisQuantity:r[7],unitPrice:typeof r[8]==='number'?r[8]*priceScale:null,amount,paid,paymentDate:null,group:match?match[1]:`Riêng dòng ${line}`,selected:!errors.length,errors,raw:r.slice(0,12)};
 out.rows.push(row);if(errors.length)out.errors.push({sheet,line,errors});
 }}return out;
}
function grouped(rows){const map=new Map();for(const r of rows.filter(r=>r.selected&&!r.errors.length)){const k=JSON.stringify([key(r.customer),r.created,key(r.group)]);if(!map.has(k))map.set(k,{customer:r.customer,created:r.created,title:r.group.startsWith('Riêng dòng ')?r.title:r.group,items:[],amount:0,paid:0});const g=map.get(k);g.items.push({...r,sourceTitle:r.title});g.amount+=r.amount;g.paid+=r.paid;}for(const g of map.values())if(g.items.length>1)for(const r of g.items){const match=r.title.match(/^(.+?)\s+[-–—]\s+(.+)$/);if(match&&key(match[1])===key(g.title))r.title=norm(match[2]);}return [...map.values()];}
root.MonthImport={parse,grouped,norm,unitFor,itemUnit};if(typeof module!=='undefined')module.exports=root.MonthImport;
})(globalThis);
