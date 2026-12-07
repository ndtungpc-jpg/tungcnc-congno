'use strict';
(function(){
 const transfer=document.getElementById('qTransfer');
 const inboxPreview=location.hostname==='feature-quote-inbox-one-tap.tungcnc-congno.pages.dev';
 const preview=location.hostname!=='baogia-tungcnc.pages.dev'&&!inboxPreview;
 if(inboxPreview){const status=document.getElementById('directTransferStatus'); if(status)status.textContent='Bản thử: chỉ gửi sang sổ Công Nợ thử, không đồng bộ dữ liệu thật.';}
 if(transfer&&preview)transfer.disabled=true;
 let selectionFrame=0;
 document.addEventListener('input',event=>{if(event.target.matches?.('[data-q-qty]'))cancelAnimationFrame(selectionFrame);},true);
 document.addEventListener('focusin',event=>{
  const field=event.target;
  if(!field.matches?.('[data-q-qty]')||!field.value)return;
  cancelAnimationFrame(selectionFrame);
  const value=field.value;
  const select=()=>{if(document.activeElement===field&&field.value===value)field.setSelectionRange(0,value.length);};
  select();
  selectionFrame=requestAnimationFrame(select);
 });
 document.addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.isComposing||event.keyCode===229||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  const field=event.target;
  if(!field.matches?.('[data-q-entry]'))return;
  const item=field.closest('.item:not(.collapsed)');
  if(!item)return;
  const sequence=Array.from(item.querySelectorAll('[data-q-entry]:not([disabled])'));
  const idx=sequence.indexOf(field);
  if(idx<0)return;
  event.preventDefault();
  if(event.repeat)return;
  if(sequence[idx+1]){
   const next=sequence[idx+1];
   next.focus();
   if(next.type==='number'&&next.value!=='')next.select();
  }else{
   field.blur();
  }
 });
 const vv=window.visualViewport;
 function viewport(){
  // Hide the fixed bar when the mobile keyboard reduces the visual viewport.
  document.body.classList.toggle('q-keyboard',!!(vv&&vv.scale<=1.05&&window.innerHeight-vv.height>120));
 }
 vv?.addEventListener('resize',viewport);
 viewport();
})();
