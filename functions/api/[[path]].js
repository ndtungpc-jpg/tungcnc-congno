import {HOST as REHEARSAL,route as rehearsedSync} from '../../sync/experiments/indexed-staged/preview-proxy.mjs';
// Same-origin API forwarding preserves the Preview's existing IndexedDB origin.
const TARGETS={'feature-v2-4-device-pairing.tungcnc-congno.pages.dev':'https://tungcnc-sync-v24-preview.ndtung-pc.workers.dev','tungcnc-congno.pages.dev':'https://tungcnc-sync-v23-prod.ndtung-pc.workers.dev'};
export async function onRequest({request,env},rehearsalFetcher=undefined){
 const u=new URL(request.url),headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Cookie'};
 if(u.hostname===REHEARSAL)return rehearsedSync({request,env:{...env,INDEXED_PREVIEW_ENABLED:'true',INDEXED_PREVIEW_ORIGIN:typeof rehearsalFetcher==='function'?env.INDEXED_PREVIEW_ORIGIN:'https://tungcnc-sync-ex261209-rehearsal.ndtung-pc.workers.dev'},fetcher:typeof rehearsalFetcher==='function'?rehearsalFetcher:undefined});
 const HOST=u.hostname,API=TARGETS[HOST];if(!API)return new Response('Not found',{status:404});
 if(!/^\/api\/(devices\/register|device(?:\/revoke)?|access\/(session|authorize|devices|rename|revoke|presence)|sync\/(snapshot|status|pull|push|initial\/(?:status|begin|part|finish)))$/.test(u.pathname))return new Response(JSON.stringify({error:'Thao tác không được hỗ trợ.'}),{status:404,headers});
 if(HOST==='tungcnc-congno.pages.dev'&&u.pathname.startsWith('/api/sync/initial/'))return new Response(JSON.stringify({error:'Không khởi tạo lại sổ Production.'}),{status:404,headers});
 const assertion=request.headers.get('Cf-Access-Jwt-Assertion');if(!assertion)return new Response(JSON.stringify({error:'Cần xác minh Gmail trước khi đồng bộ.'}),{status:401,headers});
 const h=new Headers({'Origin':'https://'+HOST,'Cf-Access-Jwt-Assertion':assertion,'Cookie':'CF_Authorization='+assertion});
 for(const name of ['Content-Type','X-Device-Id','X-Time','X-Nonce','X-Signature'])if(request.headers.has(name))h.set(name,request.headers.get(name));
 const result=await fetch(API+u.pathname+u.search,{method:request.method,headers:h,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'});
 const forwarded={...headers,'Content-Type':result.headers.get('Content-Type')||'application/json'};
 const retryAfter=result.headers.get('Retry-After');
 if(retryAfter&&[429,503].includes(result.status)&&(/^\d{1,6}$/.test(retryAfter)||retryAfter.length<=40&&Number.isFinite(Date.parse(retryAfter))))forwarded['Retry-After']=retryAfter;
 return new Response(result.body,{status:result.status,headers:forwarded});
}
