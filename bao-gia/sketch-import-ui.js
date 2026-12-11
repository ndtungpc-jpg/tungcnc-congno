'use strict';
// Runs after the editor restores its saved draft; display changes only.
(function(){
 const api=window.TGSketchQuote,id=k=>document.getElementById(k),banner=id('sketchNotice'),title=id('sketchTitle'),status=id('sketchStatus'),input=id('sketchPaste'),choices=id('sketchChoices'),dismiss=id('sketchDismiss'),manual=id('sketchManual'),pasteError=id('sketchPasteError');
 if(!api||!banner||!manual)return;
 let pending=null;
 const note=()=>id('note').defaultValue;
 function dirty(prev){
  return ['customer','phone','bundleName','code'].some(k=>String(prev[k]||'').trim())||
    String(prev.note||'').trim()!==note().trim()||
    ['discount','shipping','vat'].some(k=>Number(prev[k])>0)||
    prev.items.length>1||prev.items.some(x=>x.name||x.price!==''&&x.price!=null||x.core||x.finish||x.type!=='m2'||x.sizes.length!==1||x.sizes.some(z=>z.w||z.h||z.desc||Number(z.qty)!==1));
 }
 function notify(kind,heading,message){
  banner.dataset.kind=kind;banner.hidden=false;
  choices.hidden=kind!=='pending';dismiss.hidden=kind==='pending';
  title.textContent=heading;status.textContent=message;
 }
 function noticeInView(){if(banner.getBoundingClientRect().top<0)banner.scrollIntoView({block:'start'});}
 function openDraft(d){
  const prepared=api.draftItems(d);
  restore({...state(),items:prepared,bundleName:d.b,customer:'',phone:'',code:'',date:todayLocal(),discount:'0',shipping:'0',vat:'0',note:note()});
  expandedId=prepared[0]?.id??null;
  drawItems();update();renderPreview();
  pending=null;input.value='';
  notify('success','Đã nhận báo giá từ ChatGPT',prepared.length+' hạng mục trong bản nháp. Chưa gửi Công Nợ.');
 }
 function present(d){
  if(!dirty(state())){openDraft(d);return;}
  pending=d;
  notify('pending','Có báo giá từ ChatGPT',d.b+' · '+d.i.length+' hạng mục. Lưu bản đang nhập nếu cần trước khi mở bản mới.');
 }
 function receive(){
  const fragment=location.hash;
  if(!fragment.startsWith(api.prefix))return;
  try{history.replaceState(history.state,'',location.pathname+location.search);}catch{}
  if(manual.open)manual.close();
  try{present(api.decode(fragment));noticeInView();}
  catch(e){pending=null;notify('error','Chưa nhận được báo giá',e.message+' Bản đang nhập không đổi.');noticeInView();}
 }
 id('sketchManualOpen').addEventListener('click',()=>{
  pasteError.textContent='';
  if(!manual.open)manual.showModal();
 });
 id('sketchManualClose').addEventListener('click',()=>manual.close());
 id('sketchRead').addEventListener('click',()=>{
  pasteError.textContent='';
  try{
   const raw=input.value.trim();
   let data;
   if(raw.startsWith('{'))data=api.normalize(JSON.parse(raw));
   else{
    const at=raw.indexOf(api.prefix);
    if(at<0)throw Error('Không tìm thấy dữ liệu báo giá trong liên kết.');
    data=api.decode(raw.slice(at));
   }
   present(data);manual.close();input.value='';noticeInView();
  }catch(e){pasteError.textContent=(e instanceof SyntaxError?'Dữ liệu dán vào không đọc được.':e.message)+' Bản đang nhập không đổi.';}
 });
 id('sketchApply').addEventListener('click',()=>{if(pending){openDraft(pending);dismiss.focus();}});
 id('sketchCancel').addEventListener('click',()=>{pending=null;choices.hidden=true;banner.hidden=true;id('bundleName').focus({preventScroll:true});});
 dismiss.addEventListener('click',()=>{banner.hidden=true;id('bundleName').focus({preventScroll:true});});
 receive();window.addEventListener('hashchange',receive);
})();
