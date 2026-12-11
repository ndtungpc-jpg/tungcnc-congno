'use strict';
// Sketch → draft only. V1 legacy and V2 grouped sizes, materials and prices.
(function(root){
 const prefix='#phac-thao=',limit=8000;
 function clean(value,limit,label){
  if(typeof value!=='string')throw Error(label+' không hợp lệ.');
  const v=value.trim().replace(/\s+/gu,' ');
  if(!v||v.length>limit||/[\x00-\x1f\x7f<>]/u.test(v))throw Error(label+' không hợp lệ.');
  return v;
 }
 function measure(v,max,label){
  if(typeof v!=='number'||!Number.isFinite(v)||v<=0||v>max)throw Error(label+' phải lớn hơn 0 và đã chốt.');
  return v;
 }
 function normalize(payload){
  if(![1,2].includes(payload?.v)||!Array.isArray(payload.i)||payload.i.length<1||payload.i.length>24)throw Error('Liên kết phác thảo không hợp lệ (tối đa 24 hạng mục).');
  return {v:payload.v,b:clean(payload.b,120,'Tên bộ'),i:payload.i.map((x,i)=>{
   const field='Hạng mục '+(i+1)+': ';
   const kind=x?.t??'m2';
   if(!['m2','meter','frame','piece','set'].includes(kind))throw Error(field+'đơn vị không hỗ trợ.');
   const n=clean(x?.n,100,field+'tên');
   function size(z){
    const onlyCount=kind==='piece'||kind==='set';
    const optional=(v,label)=>onlyCount&&(v==null||v===0||v==='')?0:measure(v,50000,field+label);
    const w=optional(z?.w,'rộng/dài'),q=measure(z?.q,10000,field+'số lượng');
    if(!Number.isInteger(q))throw Error(field+'số lượng phải nguyên.');
    const h=kind==='meter'?0:optional(z?.h,'cao/sâu');
    const desc=z?.desc==null||z.desc===''?'':clean(z.desc,120,field+'quy cách');
    return {w,h,q,...(desc?{desc}:{})};
   }
   if(payload.v===1)return {n,t:kind,...size(x)};
   if(!Array.isArray(x.s)||x.s.length<1||x.s.length>40)throw Error(field+'số dòng kích thước không hợp lệ.');
   const core=x.core==='Cao su'?'Caosu':(x.core??''),finish=x.finish??'',price=x.price??'';
   if(!['','MDF','HDF','Plywood','Caosu'].includes(core)||!['','Veneer Sồi','Veneer Xoan đào','Veneer Gõ','Veneer Hương Đá','Veneer Óc Chó','Melamine','Sơn bệt'].includes(finish))throw Error(field+'vật liệu không hỗ trợ.');
   if(price!==''&&(!Number.isSafeInteger(price)||price<0||price>1000000000000))throw Error(field+'đơn giá không hợp lệ.');
   return {n,t:kind,s:x.s.map(size),core,finish,price};
  })};
 }
 function encode(payload){
  const data=normalize(payload),bytes=new TextEncoder().encode(JSON.stringify(data));
  const token=btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  if(token.length>limit)throw Error('Nội dung phác thảo quá dài để mở qua liên kết.');
  return prefix+token;
 }
 function decode(fragment){
  if(!fragment.startsWith(prefix))return null;
  const key=fragment.slice(prefix.length);
  if(!key||key.length>limit||!/^[A-Za-z0-9_-]+$/u.test(key))throw Error('Liên kết phác thảo không hợp lệ.');
  let raw;
  try{const bytes=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),x=>x.charCodeAt(0));raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{throw Error('Không đọc được liên kết phác thảo.');}
  return normalize(raw);
 }
 function draftItems(d){
  return normalize(d).i.map((r,i)=>({id:i+1,name:r.n,type:r.t,price:r.price??'',core:r.core??'',finish:r.finish??'',manualUnit:'cái',sizes:(r.s||[r]).map(z=>({
   w:z.w?String(z.w):'',h:z.h?String(z.h):'',qty:z.q,desc:z.desc||((r.t==='piece'||r.t==='set')&&z.w&&z.h?z.w+' × '+z.h+' mm':'')
  }))}));
 }
 const api={prefix,normalize,encode,decode,draftItems};
 if(typeof module!=='undefined')module.exports=api;
 root.TGSketchQuote=api;
})(globalThis);
