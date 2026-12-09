'use strict';
// Sketch → draft only. No buyer or price fields, server calls, or saved-quote imports.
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
  if(payload?.v!==1||!Array.isArray(payload.i)||payload.i.length<1||payload.i.length>24)throw Error('Liên kết phác thảo không hợp lệ (tối đa 24 hạng mục).');
  return {v:1,b:clean(payload.b,120,'Tên bộ'),i:payload.i.map((x,i)=>{
   const field='Hạng mục '+(i+1)+': ';
   const kind=x?.t??'m2';
   if(!['m2','meter','frame','piece','set'].includes(kind))throw Error(field+'đơn vị không hỗ trợ.');
   const n=clean(x?.n,100,field+'tên'),w=measure(x?.w,50000,field+'rộng/dài'),q=measure(x?.q,10000,field+'số lượng');
   if(!Number.isInteger(q))throw Error(field+'số lượng phải nguyên.');
   const h=kind==='meter'?0:measure(x?.h,50000,field+'cao/sâu');
   return {n,t:kind,w,h,q};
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
  return normalize(d).i.map((r,i)=>({id:i+1,name:r.n,type:r.t,price:'',core:'',finish:'',manualUnit:'cái',sizes:[{
   w:String(r.w),h:r.h?String(r.h):'',qty:r.q,desc:r.t==='piece'||r.t==='set'?r.w+' × '+r.h+' mm':''
  }]}));
 }
 const api={prefix,normalize,encode,decode,draftItems};
 if(typeof module!=='undefined')module.exports=api;
 root.TGSketchQuote=api;
})(globalThis);
