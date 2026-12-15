'use strict';
const reminderAttachmentState=()=>canonicalRecord({partners:state.partners,orders:state.orders,payments:state.payments});
let reminderAttachment={kind:'none',blob:null,url:null,snapshot:null,sequence:0};
const attachmentOpenReminder=sendDebtReminder;
sendDebtReminder=async function(pid){
 await attachmentOpenReminder(pid);const slot=document.getElementById('tgReminderAttachmentSlot');
 if(!slot||!reminderDraftContext||reminderDraftContext.pid!==pid)return;
 reminderAttachment.sequence++;if(reminderAttachment.url)URL.revokeObjectURL(reminderAttachment.url);
 reminderAttachment={kind:'none',blob:null,url:null,snapshot:null,sequence:reminderAttachment.sequence};
 slot.innerHTML=`<div class="tg-reminder-attach">
 <div class="tg-reminder-attach-row"><label class="field">Ảnh kèm<select id="reminderAttachmentKind" onchange="prepareReminderAttachment()"><option value="none">Không đính kèm</option><option value="scroll">Bảng cuộn</option><option value="orders">Bảng thống kê (mẫu hiện tại)</option></select></label>
 <button type="button" class="btn" id="tgReminderPreviewButton" hidden onclick="previewReminderAttachment()">Xem trước ảnh</button></div>
 <div id="reminderAttachmentPreview" class="tg-reminder-attach-status" role="status"></div>
 <details class="tg-reminder-detail" id="tgReminderImageOptions" hidden><summary>Tùy chọn ảnh</summary>
 <div id="reminderCutoffRow" class="tg-reminder-date" hidden style="display:none"><label class="field">Gộp nợ đến<input id="reminderCutoff" type="date" max="${today()}" onchange="prepareReminderAttachment()"></label><button class="btn" type="button" onclick="document.getElementById('reminderCutoff').value='';prepareReminderAttachment()">Bỏ mốc gộp</button></div>
 <label class="field">Tên file ảnh<input id="reminderAttachmentName" value="NhacNo_${esc(partner(pid)?.name||'KhachHang')}_${today()}.png"></label>
 <button type="button" class="btn" onclick="downloadReminderAttachment()">Tải ảnh đính kèm</button></details></div>`;
};
function showReminderAttachmentControls(kind=document.getElementById('reminderAttachmentKind')?.value||'none'){
 for(const id of ['tgReminderPreviewButton','tgReminderImageOptions']){const el=document.getElementById(id);if(el)el.hidden=kind==='none';}
 const cutoff=document.getElementById('reminderCutoffRow');if(cutoff){cutoff.hidden=kind!=='scroll';cutoff.style.display=kind==='scroll'?'':'none';}
}

function openPreparedReminderAttachment(attachment=reminderAttachment){
 const pid=reminderDraftContext?.pid,kind=document.getElementById('reminderAttachmentKind')?.value;
 if(!pid||!attachment.blob||kind!==attachment.kind)return;
 if(attachment.snapshot!==reminderAttachmentState())return alert('Dữ liệu đã thay đổi. Bấm Xem trước ảnh để tạo lại.');
 r42OpenPNG({...attachment,kind:'orders',attachmentKind:kind,source:'reminder',pid,mode:kind==='scroll'?'scroll':'classic',fileName:document.getElementById('reminderAttachmentName')?.value});
}
async function previewReminderAttachment(){
 const choice=document.getElementById('reminderAttachmentKind');if(!choice)return;
 if(choice.value==='none')choice.value='scroll';
 const cutoff=choice.value==='scroll'?(document.getElementById('reminderCutoff')?.value||''):'';
 const cached=reminderAttachment.blob&&reminderAttachment.kind===choice.value&&reminderAttachment.cutoff===cutoff&&reminderAttachment.snapshot===reminderAttachmentState();
 const attachment=cached?reminderAttachment:await prepareReminderAttachment();if(attachment)openPreparedReminderAttachment(attachment);
}
async function prepareReminderAttachment(){if(!reminderDraftContext)return;const kind=document.getElementById('reminderAttachmentKind')?.value||'none',seq=++reminderAttachment.sequence,context=reminderDraftContext,el=document.getElementById('reminderAttachmentPreview'),cutoff=kind==='scroll'?(document.getElementById('reminderCutoff')?.value||''):'';if(!el)return;showReminderAttachmentControls(kind);if(reminderAttachment.url)URL.revokeObjectURL(reminderAttachment.url);reminderAttachment={kind,sequence:seq,blob:null,url:null,snapshot:null};if(kind==='none'){el.textContent='';return}el.textContent='Đang tạo báo cáo…';try{const snapshot=reminderAttachmentState(),d=kind==='scroll'?customerStatementData(context.pid):reportData(context.pid,'orders');if(!d)throw Error('Không tìm thấy bảng công nợ');const blobs=kind==='scroll'?(await scrollStatementPNGs(d,state,cutoff)).files:await reportPNGs(d),blob=blobs[0];if(seq!==reminderAttachment.sequence||context!==reminderDraftContext||!el.isConnected||!document.querySelector('#modal.open'))return;if(snapshot!==reminderAttachmentState())throw Error('Dữ liệu đã thay đổi. Tạo lại ảnh trước khi xem');if(!(blob instanceof Blob)||blob.size===0)throw Error('Không tạo được ảnh báo cáo');reminderAttachment={kind,cutoff,blob,blobs,url:null,snapshot,sequence:seq};el.textContent='Đã chuẩn bị '+blobs.length+' ảnh';document.getElementById('reminderAttachmentName').value=kind==='scroll'?reportName(d,'png').replace(/\.png$/i,'_BangCuon.png'):reportName(d,'png');return reminderAttachment}catch(e){if(seq!==reminderAttachment.sequence||!el.isConnected)return;el.textContent='Chưa tạo được ảnh: '+e.message}}
function currentReminderAttachment(){const kind=document.getElementById('reminderAttachmentKind')?.value||'none';if(kind==='none')return null;if(!reminderAttachment.blob||kind!==reminderAttachment.kind||(kind==='scroll'&&reminderAttachment.cutoff!==(document.getElementById('reminderCutoff')?.value||'')))throw Error('Hãy bấm Xem trước ảnh trước khi chia sẻ');if(reminderAttachment.snapshot!==reminderAttachmentState())throw Error('Dữ liệu đã thay đổi. Tạo lại ảnh trước khi chia sẻ');const name=cleanExportName(document.getElementById('reminderAttachmentName')?.value,'png');return new File([reminderAttachment.blob],name,{type:'image/png'})}
shareDebtReminder=async function(){try{const text=await currentReminderText();if(!text)return;const file=currentReminderAttachment();if(!navigator.share){alert('Trình duyệt không có bảng chia sẻ. Hãy sao chép tin và tải ảnh bằng các nút riêng.');return}const payload={text,...(file?{files:[file]}:{})};if(file&&navigator.canShare&&!navigator.canShare(payload)){alert('Trình duyệt không hỗ trợ chia sẻ ảnh. Dùng Tải ảnh đính kèm rồi chọn ảnh trong Zalo/SMS.');return}await navigator.share(payload)}catch(e){if(e.name!=='AbortError')alert('Chưa chia sẻ: '+e.message)}};
function downloadReminderAttachment(){try{const f=currentReminderAttachment();if(!f)return toast('Đang chọn không đính kèm ảnh');return download(f.name,f,'image/png')}catch(e){alert(e.message)}}

function currentReminderAttachments(){const first=currentReminderAttachment();if(!first)return [];const blobs=reminderAttachment.blobs||[reminderAttachment.blob],base=cleanExportName(document.getElementById('reminderAttachmentName')?.value,'png');return blobs.map((blob,i)=>new File([blob],blobs.length>1?base.replace(/\.png$/i,'_Trang'+(i+1)+'.png'):base,{type:'image/png'}));}
