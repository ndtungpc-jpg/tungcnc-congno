// Exact-origin Access wrapper for the isolated synthetic rehearsal DB only.
// No fallback to the production binding, legacy runtime or initial upload.
import {HOST,previewMethod} from './preview-proxy.mjs';
import {verifyAccess} from '../../access-verify.js';
import runtime from './runtime-entry.mjs';
const origin='https://'+HOST;
// The shared rehearsal D1 may contain older fixtures. This adapter never reads
// or writes those fixtures: both sets of logical SQL names are remapped.
export function phonePreviewDB(db){
 return {prepare(query){
  if(!/\b(?:sync_|ex261209_ix2_)/.test(query))throw Error('Missing isolated table prefix');
  return db.prepare(query.replace(/\bex261209_ix2_/g,'ex261211_phone_ix2_').replace(/\bsync_/g,'ex261211_phone_sync_'));
 },batch(statements){return db.batch(statements);}};
}
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin'};
const reply=(msg,status)=>new Response(JSON.stringify(msg),{status,headers});
const ledgerIdentity={environment:'indexed-rehearsal',worker:'tungcnc-sync-ex261209-rehearsal',ledger:'synthetic-isolated'};
export default {async fetch(request,env){
 const path=new URL(request.url).pathname,method=previewMethod(path);
 if(request.headers.get('Origin')!==origin)return reply({error:'Chỉ dành cho địa chỉ bản thử'},403);
 if(!method||method!==request.method)return reply({error:'Thao tác không được hỗ trợ'},404);
 if(env.INDEXED_REHEARSAL_ENABLED!=='true'||!env.INDEXED_REHEARSAL_DB)return reply({error:'Chưa nối sổ thử riêng'},503);
 let identity;
 try{identity=await verifyAccess(request,env);}catch{return reply({error:'Cần phiên xác minh riêng của bản thử'},401);}
 if(path==='/api/access/session')return reply({verified:true,email:identity.email,expiresAt:identity.expiresAt},200);
 const response=await runtime.fetch(request,{DB:phonePreviewDB(env.INDEXED_REHEARSAL_DB),PAIRING_ORIGIN:origin,TG_INDEXED_REHEARSAL:'true',TG_SWITCH_REHEARSAL:'true',ACCESS_AUTH_MODE:'true',ACCESS_IDENTITY:identity,PUBLIC_INITIAL_BOOTSTRAP:'disabled'});
 if(path!=='/api/sync/staged/snapshot-start'||!response.ok)return response;
 const value=await response.json();
 return reply({...value,environment:ledgerIdentity},200);
}};
