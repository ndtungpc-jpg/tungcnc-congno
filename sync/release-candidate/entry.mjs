import {verifyAccess} from '../access-verify.js';
import indexedRuntime from '../experiments/indexed-staged/runtime-entry.mjs';
import legacy from '../../deploy/v2.4/production-entry.js';
import {OWNER_ORIGIN,syncTraffic} from './traffic.mjs';
const hdr={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'};
const out=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...hdr,...extra}});
const held=()=>out({error:'Đồng bộ đang tạm dừng để bảo toàn dữ liệu. Các mục đã lưu trên thiết bị vẫn giữ nguyên.'},503,{'Retry-After':'60'});
const deviceMethod=new Map([['/api/device','GET'],['/api/device/revoke','POST'],['/api/devices/register','POST'],['/api/access/authorize','POST'],['/api/access/devices','GET'],['/api/access/rename','POST'],['/api/access/revoke','POST'],['/api/access/presence','POST']]);
const attestation={environment:'v24-production',worker:'tungcnc-sync-v23-prod',ledger:'production-existing'};
export const candidateDB=db=>({prepare(query){return db.prepare(query.replace(/\bex261209_ix2_/g,'tg_monthly_idx_'));},batch(statements){return db.batch(statements);}});
export default {async fetch(request,env){
 if(request.headers.get('Origin')!==OWNER_ORIGIN||env.PAIRING_ORIGIN!==OWNER_ORIGIN)return out({error:'Chỉ nhận từ ứng dụng Công Nợ chính thức'},403);
 let identity;
 try{identity=await verifyAccess(request,env);}catch{return out({error:'Cần xác minh Gmail trước khi đồng bộ.'},401);}
 const path=new URL(request.url).pathname,method=request.method;
 if(path==='/api/access/session'&&method==='GET')return out({verified:true,email:identity.email,expiresAt:identity.expiresAt});
 // Device key/revocation checks remain on the existing namespace; no device reset or re-enrollment.
 const base={DB:env.DB,PAIRING_ORIGIN:OWNER_ORIGIN,ACCESS_AUTH_MODE:'true',ACCESS_IDENTITY:identity,PUBLIC_INITIAL_BOOTSTRAP:'disabled',INITIAL_CHUNKS_ENABLED:'false'};
 if(deviceMethod.has(path)&&deviceMethod.get(path)===method)return indexedRuntime.fetch(request,base);
 if(syncTraffic(path,method,null)==='unknown')return out({error:'Thao tác không được hỗ trợ.'},404);
 let gate;
 try{gate=await env.DB.prepare('SELECT mode,cursor,archive_hash FROM tg_monthly_idx_switch_gate WHERE id=1').first();}catch{return held();}
 const traffic=syncTraffic(path,method,gate?.mode);
 if(traffic==='unknown')return out({error:'Thao tác không được hỗ trợ.'},404);
 if(traffic==='hold')return held();
 if(traffic==='legacy')return legacy.fetch(request,env);
 if(!Number.isSafeInteger(gate.cursor)||gate.cursor<0||!/^[0-9a-f]{64}$/.test(gate.archive_hash||''))return held();
 const response=await indexedRuntime.fetch(request,{...base,DB:candidateDB(env.DB),TG_INDEXED_REHEARSAL:'true',TG_SWITCH_REHEARSAL:'true',TG_STAGED_ANCHOR:gate.cursor});
 if(path!=='/api/sync/staged/snapshot-start'||!response.ok)return response;
 return out({...await response.json(),environment:attestation});
}};
