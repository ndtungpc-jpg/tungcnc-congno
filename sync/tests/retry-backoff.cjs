'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto');
global.TGSafety=require('../safety.js');global.TGReminderHistory=require('../../reminder-history.js');global.TGSyncCore=require('../core.js');global.TGSyncReview=require('../reconcile.js');
const Engine=require('../engine.js'),UI=require('../../dashboard-ui.js');
(async()=>{
 let now=Date.now(),label='',calls=[],down=true,saved=null;
 const keys=await crypto.webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const change={kind:'orders',id:'monthly-mock',baseVersion:0,payload:{id:'monthly-mock',amount:300000}};
 const op={operationId:'monthly-test-op',deviceId:'test-device',changes:[change]};
 let main={...TGSafety.normalize({partners:[],orders:[],payments:[]}),revision:1};
 const original=structuredClone(main);
 let meta={enabled:true,approved:true,registered:true,deviceId:'test-device',privateKey:keys.privateKey,cursor:3,versions:{},outbox:[op],serial:1};
 const store={async read(){return structuredClone({main,meta});},async write(before,serial,next,m){assert.deepEqual(before,main);assert.equal(serial,meta.serial);if(next)main=next;meta=structuredClone(m);}};
 let firstPoweredUp=true;
 const engine=()=>new Engine({api:'https://sync.test',origin:'https://tungcnc-congno.pages.dev',store,retryBackoff:true,now:()=>now,cryptoProvider:crypto.webcrypto,onStatus:l=>{label=l;},fetcher:async(url,opt)=>{
 const p=new URL(url).pathname;calls.push(p);
 if(p==='/api/device')return Response.json({status:'approved'});
 if(p==='/api/sync/push'){assert.deepEqual(JSON.parse(opt.body),op); if(down)return new Response('<h1>Busy</h1>',{status:503,headers:{'Retry-After':'120'}});saved={...op,sequence:4,changes:[{...change,version:1}]};return Response.json({sequence:4,status:'accepted'},{status:201});}
 const after=+new URL(url).searchParams.get('after');if(p==='/api/sync/pull')return Response.json({operations:saved&&after<4&&!firstPoweredUp?[saved]:[],hasMore:false});
 throw Error('unexpected request');
 }});
 const e=engine();await e.tick();assert.equal(label,'Chờ gửi lại');assert.equal(UI.syncView(label,meta).mode,'waiting');assert.equal(meta.retry.at,now+120000);assert.deepEqual(meta.outbox,[op]);assert.deepEqual(main,original);
 const count=calls.length;await e.tick();await engine().tick();assert.equal(calls.length,count,'reopen or repeated clicks must not send again while waiting');
 now+=120000;down=false;firstPoweredUp=false;await engine().tick();assert.equal(label,'Đã đồng bộ');assert.equal(meta.cursor,4);assert.deepEqual(meta.outbox,[]);assert.deepEqual(main,original,'own receipt does not apply the same records again');assert(!meta.retry);
 assert.equal(e.nextRetry(null,{status:413}),null);assert.equal(e.nextRetry(null,{status:409}),null);
 assert.equal(e.nextRetry({attempt:3},{status:503}).at,now+480000);
 assert.equal(e.nextRetry(null,{status:429,data:{retryAfterSeconds:3600}}).at,now+3600000);
 console.log('PASS cooldown survives reopening; exact queue kept; sent once after cooldown; only confirmed receipt clears queue');
})().catch(e=>{console.error(e);process.exitCode=1;});
