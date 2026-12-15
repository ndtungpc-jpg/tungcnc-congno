/* UI only: preserve original allocation/save commands and existing navigation. */
(function(root){'use strict';
const field=()=>document.querySelector('form.hot02-receipt');
const originalOrders=showMultiOrders;
showMultiOrders=function(...args){
 const form=field(),pid=document.getElementById('multiCustomer')?.value;
 if(form){if(form._hot03Partner!==pid){form._hot03Partner=pid;form._hot03Manual=false;form._hot03Picked=new Set();}else if(form._hot03Manual)form._hot03Picked=new Set([...form.querySelectorAll('[name=allocOrder]:checked')].map(e=>e.value));}
 const result=originalOrders(...args);if(!form)return result;
 const box=document.getElementById('multiOrders'),inputs=[...box.querySelectorAll('[name=allocOrder]')];
 const rows=inputs.map(input=>({input,o:order(input.value)})).filter(r=>r.o);
 box.innerHTML='<section class="hot03-allocation"><p class="hot03-auto"></p><details class="hot03-specific"><summary>Chọn đơn cụ thể</summary><label class="hot03-mode"><input type="checkbox" id="hot03Manual" onchange="hot03SetManual(this.checked)"> Chọn đơn thủ công</label><div class="hot03-cards"></div></details><div class="hot03-estimate" role="status"></div></section>';
 const cards=box.querySelector('.hot03-cards');
 for(const {input,o} of rows){input.checked=!form._hot03Manual||form._hot03Picked.has(o.id);input.setAttribute('onchange','hot03AllocationChanged()');const card=document.createElement('label');card.className='hot03-order';const content=document.createElement('span');content.innerHTML='<b>'+esc(o.title||o.code||'Đơn hàng')+'</b><small></small><strong>Còn nợ: '+money(balance(o))+'</strong><small class="hot03-line-estimate"></small>';content.querySelector('small').textContent=/^\d{4}-\d{2}-\d{2}$/.test(o.created||'')&&Number.isFinite(Date.parse(o.created+'T00:00:00Z'))?date(o.created):'Chưa rõ ngày đơn';card.append(input,content);cards.appendChild(card);}
 box.querySelector('#hot03Manual').checked=!!form._hot03Manual;box.querySelector('.hot03-specific').open=!!form._hot03Manual;hot03AllocationChanged(false);return result;
};
root.hot03SetManual=function(manual){const form=field();if(!form)return;form._hot03Manual=!!manual;form._hot03Picked=new Set();for(const input of form.querySelectorAll('[name=allocOrder]'))input.checked=!manual;modalHasUnsavedInput=true;hot03AllocationChanged(false);};
root.hot03AllocationChanged=function(dirty=true){const form=field();if(!form)return;if(dirty)modalHasUnsavedInput=true;const box=form.querySelector('#multiOrders'),manual=!!form._hot03Manual,amount=Number(form.querySelector('#multiAmount').value)||0;const cards=box.querySelector('.hot03-cards');if(!cards)return;cards.hidden=!manual;let left=Math.max(0,amount),available=0,allocated=0,count=0;
 for(const input of cards.querySelectorAll('[name=allocOrder]')){if(!manual)input.checked=true;const o=order(input.value),due=balance(o);let value=0;if(input.checked){available+=due;value=Math.min(left,due);left-=value;allocated+=value;if(value>0)count++;}input.closest('.hot03-order').querySelector('.hot03-line-estimate').textContent='Dự kiến phân bổ: '+money(value);}
 form._hot03Picked=new Set([...cards.querySelectorAll('[name=allocOrder]:checked')].map(e=>e.value));box.querySelector('.hot03-auto').textContent=manual?'Phân bổ vào các đơn đã chọn, từ cũ đến mới.':'Tự phân bổ từ đơn cũ nhất.';
 const section=box.querySelector('.hot03-allocation');section.hidden=!form.querySelector('#multiCustomer')?.value;
 box.querySelector('.hot03-estimate').innerHTML='<span>'+ (manual?'Nợ các đơn đã chọn':'Còn phải thu')+': <b>'+money(available)+'</b></span>'+(amount>0?'<span>Phân bổ dự kiến: <b>'+money(allocated)+'</b> · '+count+' đơn</span><span>'+(manual?'Nợ còn lại của các đơn đã chọn':'Còn nợ sau thu')+': <b>'+money(Math.max(0,available-allocated))+'</b></span>':'')+(left>0.001?'<p class="hot03-warning">Số tiền vượt tổng nợ '+(manual?'các đơn đã chọn':'của khách')+': '+money(left)+'. Chưa thể lưu; hãy điều chỉnh số tiền hoặc chọn đơn.</p>':manual&&!cards.querySelector('[name=allocOrder]:checked')?'<p class="hot03-warning">Chọn ít nhất một đơn để thanh toán, hoặc tắt chế độ thủ công.</p>':'');
};
const priorDraft=activeDraftSnapshot;activeDraftSnapshot=function(){const snapshot=priorDraft(),form=field();if(snapshot&&form)snapshot.hot03={partner:form.querySelector('#multiCustomer').value,query:form.querySelector('#hot02CustomerSearch').value,amount:form.querySelector('#multiAmount').value,manual:!!form._hot03Manual,picked:[...form.querySelectorAll('[name=allocOrder]:checked')].map(e=>e.value)};return snapshot;};
const priorRestore=restoreWorkingSession;restoreWorkingSession=async function(snapshot=readWorkingSession()){const result=await priorRestore(snapshot),form=field();if(result&&form){const saved=snapshot?.dialog?.hot03;if(saved){form.querySelector('#multiCustomer').value=saved.partner;form.querySelector('#hot02CustomerSearch').value=saved.query;form.querySelector('#multiAmount').value=saved.amount;showMultiOrders();hot03SetManual(!!saved.manual);if(saved.manual){for(const input of form.querySelectorAll('[name=allocOrder]'))input.checked=saved.picked.includes(input.value);form.querySelector('.hot03-specific').open=true;hot03AllocationChanged(false);}modalHasUnsavedInput=!!snapshot.dialog.dirty;}else{sessionStale=true;form.insertAdjacentHTML('afterbegin','<p class="session-warning">Bản nháp thu tiền dùng giao diện cũ. Đóng rồi mở lại để đối chiếu trước khi lưu. Dữ liệu chưa thay đổi.</p>');}}return result;};
/* One browser Back stack for routes and temporary UI; never stores ledger data. */
if(!root.history?.pushState||!root.addEventListener)return;
const h=root.history,restored=h.state?.tgNav3,token=restored?.token||String(Date.now())+'-'+Math.random().toString(36).slice(2);
let step=restored?.step||0,entry=restored||null,applying=false,queued=false,moving=false;
const opened=()=>!!document.querySelector('#modal.open');
const suggestions=()=>!!document.querySelector('#modal.open #hot02CustomerSuggestions:not([hidden])');
const report=()=>!!document.getElementById('r42PNGViewer');
const popover=()=>['filter','sort'].find(x=>document.querySelector('#tg-list-'+x+':not([hidden])'));
const selection=()=>!!root.uiQPActive?.(selectedCustomer);
const route=()=>({route:current,partner:selectedCustomer||null});
const key=v=>v.route+'|'+(v.partner||'');
const same=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);
function layers(){
 const active=[], p=popover(), hasReport=report();
 if(current==='customer-detail'&&typeof customerPanels!=='undefined'&&customerPanels.get(selectedCustomer)==='payments')active.push('customerHistory');
 if(current==='supplier-detail'&&typeof supplierProfileTabs!=='undefined'&&supplierProfileTabs.get(selectedCustomer)==='payments')active.push('supplierHistory');
 if(p)active.push(p);
 if(selection())active.push('quickSelect');
 if(opened()&&!(hasReport&&document.querySelector('#modal.open #officialReportStatus')))active.push('modal');
 if(suggestions())active.push('suggestions');
 if(hasReport)active.push('report');
 return active;
}
function write(stack,replace=false){
 const value={token,step:replace&&entry?entry.step:++step,...route(),stack};
 if(replace)h.replaceState({...h.state,tgNav3:value},'');else h.pushState({...h.state,tgNav3:value},'');
 entry=value;
}
function seed(){if(!entry)write([],true);}
function schedule(){
 if(applying||queued)return;
 queued=true;queueMicrotask(()=>{
  queued=false;if(applying||moving||!ready)return;seed();
  const live=layers(),before=entry.stack||[];
  if(key(entry)!==key(route())){write([],Boolean(sessionRestoring||before.length));for(let i=1;i<=live.length;i++)write(live.slice(0,i));return;}
  if(same(before,live))return;
  if(live.length<before.length&&live.every((x,i)=>x===before[i])){
   moving=true;h.go(live.length-before.length);return;
  }
  const common=before.findIndex((x,i)=>live[i]!==x);
  if(common>-1){
   write(live.slice(0,before.length),true);
   for(let i=before.length+1;i<=live.length;i++)write(live.slice(0,i));return;
  }
  for(let i=before.length+1;i<=live.length;i++)write(live.slice(0,i));
 });
}
root.tgNavLayerChanged=schedule;
const navTab=tab,navCustomer=openCustomer,navSupplier=openSupplier,navRender=render,navModal=modal,navClose=closeModal;
function canLeave(){return !opened()||closeModal()!==false;}
function navAction(fn,args){if(!applying&&!canLeave())return false;const result=fn(...args);schedule();return result;}
tab=function(...args){return navAction(navTab,args);};
openCustomer=function(...args){return navAction(navCustomer,args);};
openSupplier=function(...args){return navAction(navSupplier,args);};
render=function(...args){const r=navRender(...args);schedule();return r;};
modal=function(...args){const r=navModal(...args);schedule();return r;};
closeModal=function(...args){
 if(saving&&!args[0])return false;
 const wasLoading=!!document.querySelector('#modal.open #officialReportStatus');
 const r=navClose(...args);if(r!==false){
  if(wasLoading&&!report()&&typeof r42PreviewSequence!=='undefined')r42PreviewSequence++;
  schedule();
 }return r;
};
const closeSuggestions=root.hot02CloseSuggestions;
root.hot02CloseSuggestions=function(...args){const r=closeSuggestions(...args);schedule();return r;};
for(const name of ['hot02CustomerFocus','hot02CustomerTyping','hot02ClearCustomer']){
 const fn=root[name];root[name]=function(...args){const r=fn(...args);schedule();return r;};
}
function closeTop(layer){
 if(layer==='report'){root.r42ClosePNG?.();return true;}
 if(layer==='suggestions'){closeSuggestions();return true;}
 if(layer==='modal')return !saving&&closeModal()!==false;
 if(layer==='customerHistory'){root.tgCustomerPanel?.(selectedCustomer,'orders');return true;}
 if(layer==='supplierHistory'){root.supplierProfileTab?.(selectedCustomer,'invoices');return true;}
 if(layer==='quickSelect'){root.uiQPCancel?.();return true;}
 if(layer==='filter'||layer==='sort'){root.uiR4Dropdown?.(layer,false);return true;}
 return true;
}
root.addEventListener('popstate',e=>{
 const target=e.state?.tgNav3; moving=false;
 if(!entry||!target||target.token!==token)return;
 const prior=entry;applying=true;
 try{
  const samePage=key(route())===key(target),requested=samePage?target.stack||[]:[],actual=layers();
  for(let i=actual.length-1;i>=0;i--){
   if(actual[i]===requested[i])break;
   if(!closeTop(actual[i])){moving=true;h.go(prior.step>target.step?1:-1);return;}
  }
  entry=target;
  if(!samePage){
   navTab(target.route);
   if(target.route==='customer-detail'&&target.partner)navCustomer(target.partner);
   if(target.route==='supplier-detail'&&target.partner)navSupplier(target.partner);
  }
  // Forward navigation cannot recreate a dismissed form or a financial action.
  if(!same(layers(),requested)||!samePage&&target.stack.length)write(layers(),true);
 }finally{applying=false;}
});
})(globalThis);
