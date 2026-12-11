import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import entry from './authenticated-preview.mjs';
import {HOST,route} from './preview-proxy.mjs';
const preview='https://'+HOST,production='https://tungcnc-congno.pages.dev',target='https://tungcnc-sync-ex261209-rehearsal.fixture.workers.dev';
const source=fs.readFileSync(new URL('../../device-preview-config.js',import.meta.url),'utf8');
for(const [url,expected] of [[preview,true],[production,false],[preview+'.invalid',undefined]]){
 const window={},location=new URL(url);vm.runInNewContext(source,{window,location});
 assert.equal(window.TG_INDEXED_REHEARSAL_CLIENT,expected);
 if(expected)assert.equal(window.TG_CLOUD_IDENTITY.ledger,'synthetic-isolated');
}
const env={INDEXED_REHEARSAL_ENABLED:'true',INDEXED_REHEARSAL_DB:{prepare(){throw Error('Session verification unexpectedly touched D1');}},ACCESS_ISSUER:'https://fixture.cloudflareaccess.com',ACCESS_AUD:'test-preview-only',ACCESS_OWNER_EMAIL:'owner@example.test'};
const kp=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},false,['sign','verify']);
const jwk={...(await crypto.subtle.exportKey('jwk',kp.publicKey)),kid:'synthetic',alg:'RS256'};
let calls=0;
globalThis.fetch=async(u,o)=>{calls++;assert.equal(u,env.ACCESS_ISSUER+'/cdn-cgi/access/certs');assert.equal(o.redirect,'manual');return Response.json({keys:[jwk]});};
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const make=async claims=>{
 const now=Math.floor(Date.now()/1000);
 const value=encode({alg:'RS256',kid:jwk.kid})+'.'+encode({iss:env.ACCESS_ISSUER,aud:[env.ACCESS_AUD],email:env.ACCESS_OWNER_EMAIL,sub:'fixture',type:'app',iat:now,exp:now+120,...claims});
 return value+'.'+Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',kp.privateKey,new TextEncoder().encode(value))).toString('base64url');
};
const proxyEnv={INDEXED_PREVIEW_ENABLED:'true',INDEXED_PREVIEW_ORIGIN:target};
const token=await make({});
const test=async(url=preview,token,opts=env,path='/api/access/session')=>route({
 request:new Request(url+path,{headers:token?{'Cf-Access-Jwt-Assertion':token}:{}}),env:proxyEnv,
 fetcher:(u,o)=>entry.fetch(new Request(u,{...o,duplex:'half'}),opts)
});
assert.equal((await test(production,token)).status,404);
assert.equal((await test(preview)).status,401);
assert.equal((await test(preview,token,{...env,INDEXED_REHEARSAL_DB:null,DB:env.INDEXED_REHEARSAL_DB})).status,503);
assert.equal((await test(preview,await make({aud:['wrong']}))).status,401);
assert.equal((await test(preview,await make({email:'other@example.test'}))).status,401);
const good=await test(preview,token);assert.equal(good.status,200);assert.equal((await good.json()).verified,true);
const altered=token.slice(0,-6)+(token.endsWith('aaaaaa')?'bbbbbb':'aaaaaa');
assert.equal((await test(preview,altered)).status,401);
assert.equal((await test(preview,token,env,'/api/sync/initial/status')).status,404);
assert.equal(calls,1);
console.log('PASS preview-only activation, no production D1 fallback, exact signed Access session (fixture), unsigned/other audience denied');
