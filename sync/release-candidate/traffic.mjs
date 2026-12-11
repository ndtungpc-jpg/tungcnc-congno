// Candidate routing only, not enabled in the current production deployment.
export const OWNER_ORIGIN='https://tungcnc-congno.pages.dev';
export const STAGED_METHODS=Object.freeze({status:'GET',part:'POST',commit:'POST',pull:'GET','read-part':'GET','snapshot-start':'GET','snapshot-page':'GET'});
export function syncTraffic(path,method,mode){
 const staged=/^\/api\/sync\/staged\/([^/]+)$/.exec(path);
 const legacy=/^\/api\/sync\/(snapshot|status|pull|push)$/.exec(path);
 if(!staged&&!legacy)return 'unknown';
 const match=staged?Object.hasOwn(STAGED_METHODS,staged[1])&&STAGED_METHODS[staged[1]]===method:method===(legacy[1]==='push'?'POST':'GET');
 if(!match)return 'unknown';
 if(mode==='legacy'&&legacy)return 'legacy';
 if(mode==='indexed'&&staged||mode==='recovery'&&staged&&method==='GET')return 'indexed';
 return 'hold';
}
