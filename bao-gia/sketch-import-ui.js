'use strict';
// Runs after the regular editor finishes restoring its local draft.
(function(){
 const api=window.TGSketchQuote,panel=document.getElementById('sketchPanel'),status=document.getElementById('sketchStatus'),input=document.getElementById('sketchPaste'),choices=document.getElementById('sketchChoices');
 if(!api||!panel)return;
 let pending=null;
 const note=()=>document.getElementById('note').defaultValue;
 function dirty(prev){
  return ['customer','phone','bundleName','code'].some(k=>String(prev[k]||'').trim())||
    String(prev.note||'').trim()!==note().trim()||
    ['discount','shipping','vat'].some(k=>Number(prev[k])>0)||
    prev.items.length>1||prev.items.some(x=>x.name||x.price!==''&&x.price!=null||x.core||x.finish||x.type!=='m2'||x.sizes.length!==1||x.sizes.some(z=>z.w||z.h||z.desc||Number(z.qty)!==1));
 }
 function openDraft(d){
  const prepared=api.draftItems(d);
  // Preserve output settings and all saved quotes; a new draft must not carry an old customer or fees.
  restore({...state(),items:prepared,bundleName:d.b,customer:'',phone:'',code:'',date:todayLocal(),discount:'0',shipping:'0',vat:'0',note:note()});
  expandedId=prepared[0]?.id??null;
  drawItems();update();renderPreview();
  pending=null;choices.hidden=true;input.value='';
  status.textContent='Đã mở '+prepared.length+' hạng mục từ ChatGPT. Đây là bản nháp, chưa gửi Công Nợ.';
 }
 function present(data){
  panel.open=true;pending=null;choices.hidden=true;
  try{
   const d=api.normalize(data);
   if(dirty(state())){
    pending=d;choices.hidden=false;
    status.textContent='Có bản đang nhập. Lưu bản đó nếu cần, rồi bấm Mở báo giá nháp để thay nội dung bằng '+d.i.length+' hạng mục của '+d.b+'.';
   }else openDraft(d);
  }catch(e){status.textContent=e.message+' Bản đang nhập không đổi.';}
 }
 function receive(){
  const fragment=location.hash;
  if(!fragment.startsWith(api.prefix))return;
  // Erase the payload from the address without navigating. Reload won't re-import.
  try{history.replaceState(history.state,'',location.pathname+location.search);}catch{}
  try{present(api.decode(fragment));}catch(e){pending=null;choices.hidden=true;panel.open=true;status.textContent=e.message+' Bản đang nhập không đổi.';}
 }
 document.getElementById('sketchRead').addEventListener('click',()=>{
  pending=null;choices.hidden=true;
  try{
   const raw=input.value.trim();
   if(raw.startsWith('{')){present(JSON.parse(raw));return;}
   const at=raw.indexOf(api.prefix);
   if(at<0)throw Error('Không tìm thấy dữ liệu báo giá trong liên kết.');
   present(api.decode(raw.slice(at)));
  }catch(e){status.textContent=e.message+' Bản đang nhập không đổi.';}
 });
 document.getElementById('sketchApply').addEventListener('click',()=>{if(pending)openDraft(pending);});
 document.getElementById('sketchCancel').addEventListener('click',()=>{
  pending=null;choices.hidden=true;input.value='';status.textContent='Đã giữ nguyên báo giá đang nhập.';
 });
 receive();window.addEventListener('hashchange',receive);
})();
