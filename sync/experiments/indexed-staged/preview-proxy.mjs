// Candidate preview-only proxy. No production routing and no implicit activation.
export const HOST='test-monthly-excel-sync-rehe.tungcnc-congno.pages.dev';
const PATH=/^\/api\/sync\/staged\/(status|part|commit|pull|read-part|snapshot-start|snapshot-page)$/;
export const COMPAT=new Map([['/api/access/session','GET'],['/api/devices/register','POST'],['/api/access/authorize','POST'],['/api/access/presence','POST'],['/api/access/devices','GET'],['/api/access/rename','POST'],['/api/access/revoke','POST'],['/api/device','GET'],['/api/sync/pull','GET'],['/api/sync/snapshot','GET'],['/api/sync/status','GET'],['/api/sync/push','POST']]);
export const METHODS={status:'GET',part:'POST',commit:'POST',pull:'GET','read-part':'GET','snapshot-start':'GET','snapshot-page':'GET'};
export function previewMethod(path){const match=PATH.exec(path);return match?METHODS[match[1]]:COMPAT.get(path);}
export async function route({request,env,fetcher=fetch}){
 const u=new URL(request.url),match=PATH.exec(u.pathname),base={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Cookie'};
 const fail=(error,status)=>new Response(JSON.stringify({error}),{status,headers:base});
 if(u.protocol!=='https:'||u.hostname!==HOST||!(match||COMPAT.has(u.pathname))||env.INDEXED_PREVIEW_ENABLED!=='true')return fail('Không hỗ trợ trên địa chỉ này',404);
 if(request.method!==(match?METHODS[match[1]]:COMPAT.get(u.pathname)))return fail('Phương thức không được hỗ trợ',405);
 const epoch=env.INDEXED_PREVIEW_ORIGIN;
 if(typeof epoch!=='string'||!/^https:\/\/tungcnc-sync-ex261209-rehearsal\.[a-z0-9-]+\.workers\.dev$/.test(epoch))return fail('Đích bản thử chưa được cấu hình',503);
 const token=request.headers.get('Cf-Access-Jwt-Assertion');
 if(!token)return fail('Cần xác minh phiên bản thử trước',401);
 const headers=new Headers({Origin:u.origin,'Cf-Access-Jwt-Assertion':token,Cookie:'CF_Authorization='+token});
 for(const name of ['Content-Type','X-Device-Id','X-Time','X-Nonce','X-Signature'])if(request.headers.has(name))headers.set(name,request.headers.get(name));
 const response=await fetcher(epoch+u.pathname+u.search,{method:request.method,headers,body:request.method==='POST'?request.body:undefined,redirect:'manual'});
 const retry=response.headers.get('Retry-After');
 if([429,503].includes(response.status)&&retry&&(/^\d{1,6}$/.test(retry)||retry.length<=40&&Number.isFinite(Date.parse(retry))))base['Retry-After']=retry;
 return new Response(response.body,{status:response.status,headers:base});
}
