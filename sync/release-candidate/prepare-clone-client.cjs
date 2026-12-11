'use strict';
// Only generate diffs inside a disposable clone of the current main checkout.
function edit(text,from,to){if(!text.includes(from)||text.indexOf(from)!==text.lastIndexOf(from))throw Error('Unexpected client baseline');return text.replace(from,to);}
function prepare(read,stagedEngine){
 if(typeof stagedEngine!=='string'||!stagedEngine.includes('stagedPush('))throw Error('Missing reviewed staged engine');
 let api=read('functions/api/[[path]].js');
 api=edit(api," if(!/^\\/api\\/", " const candidate=HOST==='tungcnc-congno.pages.dev' && /^\\/api\\/sync\\/staged\\/(status|part|commit|pull|read-part|snapshot-start|snapshot-page)$/.test(u.pathname);\n if(!candidate&&!/^\\/api\\/");
 let config=edit(read('sync/device-preview-config.js'),"worker:'tungcnc-sync-v23-prod',ledger:'production-existing'","worker:'tungcnc-sync-v23-prod',ledger:'production-existing',indexed:true");
 if(!config.includes('TG_INDEXED_REHEARSAL_CLIENT'))
  config=edit(edit(config,'const {api,...identity}','const {api,indexed,...identity}'),'window.TG_DEVICE_PAIRING_API=api;','window.TG_DEVICE_PAIRING_API=api;window.TG_INDEXED_REHEARSAL_CLIENT=indexed===true;');
 let client=read('sync/client.js');
 if(!client.includes('indexedRehearsal:window.TG_INDEXED_REHEARSAL_CLIENT'))
  client=edit(client,'origin:location.origin,','origin:location.origin,'+(client.includes('retryBackoff:true')?'':'retryBackoff:true,')+'indexedRehearsal:window.TG_INDEXED_REHEARSAL_CLIENT===true,');
 if(client.includes("engine.call(r.meta,'/api/sync/snapshot')"))
  client=edit(client,"engine.call(r.meta,'/api/sync/snapshot')","engine.snapshot(r.meta)");
 let access=read('sync/access-ui.js');
 if(access.includes("engine.call(r.meta,'/api/sync/snapshot')"))
  access=edit(access,"engine.call(r.meta,'/api/sync/snapshot')","engine.snapshot(r.meta)");
 const sw=edit(read('sw.js'),"const CACHE='tunggiang-congno-","const CACHE='tunggiang-congno-monthly-candidate-1-");
 return {['functions/api/[[path]].js']:api,['sync/engine.js']:stagedEngine,['sync/client.js']:client,['sync/access-ui.js']:access,['sync/device-preview-config.js']:config,['sw.js']:sw};
}
module.exports={prepare};
