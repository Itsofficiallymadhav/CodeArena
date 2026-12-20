import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createOidcFlow,verifyIdToken,validateOidcConfig,defaultRedirect,issuer,readCookie,oidcCookie,stateCookie,handoffCookie} from '../server/oidc.mjs';
import {openStore} from '../server/store.mjs';
const time=1800000000;
const config=validateOidcConfig({clientId:'test-app',clientSecret:'test-only-secret',redirectUri:defaultRedirect});
const claims={iss:issuer,aud:config.clientId,sub:'cf:123',handle:'Official_Madhav',iat:time,exp:time+300};
function sign(fields={},header={alg:'HS256'},secret=config.clientSecret){
 const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),body=encode(header)+'.'+encode({...claims,...fields});
 return body+'.'+createHmac('sha256',secret).update(body).digest('base64url');
}
test('OIDC identity signature, issuer, audience and token timing must all verify',()=>{
 assert.deepEqual(verifyIdToken(sign(),config,{now:time}),{subject:claims.sub,handle:claims.handle});
 for(const fields of [{iss:'https://example.com'},{aud:'wrong'},{aud:['test-app','other']},{exp:time},{iat:time-61},{iat:time+61},{nbf:time+61},{sub:''},{handle:12345},{handle:'invalid handle'}])assert.throws(()=>verifyIdToken(sign(fields),config,{now:time}));
 assert.throws(()=>verifyIdToken(sign({}, {alg:'none'}),config,{now:time}));
 assert.throws(()=>verifyIdToken(sign({}, {alg:'HS256'},'bad-key'),config,{now:time}));
 assert.throws(()=>verifyIdToken(sign().slice(0,-1),config,{now:time}));
});
test('OIDC one-use browser-bound state and completion ticket, confidential token exchange',async()=>{
 let calls=0;
 const flow=createOidcFlow(config,{now:()=>time,fetcher:async(url,opts)=>{
  calls++;assert.equal(url,issuer+'/oauth/token');assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');
  assert.equal(opts.body.get('grant_type'),'authorization_code');assert.equal(opts.body.get('code'),'test-code');assert.equal(opts.body.get('client_secret'),config.clientSecret);assert.equal(opts.body.get('redirect_uri'),defaultRedirect);
  return {ok:true,json:async()=>({id_token:sign(),access_token:'never-persist-this'})};
 }});
 const {state,url}=flow.begin(),u=new URL(url);
 assert.equal(u.origin+u.pathname,issuer+'/oauth/authorize');assert.equal(u.searchParams.get('scope'),'openid');assert.equal(u.searchParams.get('response_type'),'code');assert.equal(u.searchParams.get('state'),state);assert.ok(!url.includes(config.clientSecret));
 await assert.rejects(flow.finish({state,cookie:'0'.repeat(64),code:'test-code'}),/state/);
 const ticket=await flow.finish({state,cookie:state,code:'test-code'});assert.equal(calls,1);
 await assert.rejects(flow.finish({state,cookie:state,code:'test-code'}),/expired|used/);assert.equal(calls,1);
 assert.deepEqual(flow.redeem(ticket),{subject:claims.sub,handle:claims.handle});assert.throws(()=>flow.redeem(ticket),/expired|used/);
});
test('OIDC expiry, cancellation and provider error are fail-closed',async()=>{
 let now=time,calls=0;const flow=createOidcFlow(config,{now:()=>now,fetcher:async()=>{calls++;return {ok:false}}});
 const expired=flow.begin();now+=601;await assert.rejects(flow.finish({state:expired.state,cookie:expired.state,code:'test-code'}),/expired/);
 const cancelled=flow.begin();await assert.rejects(flow.finish({state:cancelled.state,cookie:cancelled.state,providerError:'access_denied'}),/cancelled/);assert.equal(calls,0);
 const failed=flow.begin();await assert.rejects(flow.finish({state:failed.state,cookie:failed.state,code:'test-code'}),/Could not finish/);
 await assert.rejects(flow.finish({state:failed.state,cookie:failed.state,code:'test-code'}),/expired|used/);assert.equal(calls,1);
 now=time;const good=createOidcFlow(config,{now:()=>now,fetcher:async()=>({ok:true,json:async()=>({id_token:sign()})})});const start=good.begin();const ticket=await good.finish({state:start.state,cookie:start.state,code:'test-code'});now+=121;assert.throws(()=>good.redeem(ticket),/expired/);
});
test('callback configuration and cookies reject unsafe URLs and ambiguous state',()=>{
 for(const redirectUri of ['http://example.com/api/auth/codeforces/callback','https://example.com/wrong','https://example.com/api/auth/codeforces/callback?x=1','https://user@example.com/api/auth/codeforces/callback'])assert.throws(()=>validateOidcConfig({...config,redirectUri}));
 const value='f'.repeat(64);assert.equal(readCookie('other=x; '+stateCookie+'='+value,stateCookie),value);assert.equal(readCookie(stateCookie+'='+value+'; '+stateCookie+'='+value,stateCookie),null);
 const cookie=oidcCookie(handoffCookie,value,120,true);assert.match(cookie,/HttpOnly; SameSite=Lax; Secure/);assert.match(cookie,/Max-Age=120/);
});
test('existing account links to stable OIDC identity without losing Elo or sessions',()=>{
 const store=openStore(':memory:',{now:()=>time});
 try{
  const challenge=store.beginChallenge(claims.handle),old=store.completeChallenge(store.useChallenge(challenge.challenge),{handle:claims.handle,organization:challenge.proof});
  store.db.prepare('UPDATE accounts SET rating=1337,games=5,wins=3 WHERE handle_key=?').run(claims.handle.toLowerCase());
  const identity={subject:claims.sub,handle:claims.handle},next=store.signInOidc(identity);
  assert.equal(next.account.rating,1337);assert.equal(next.account.games,5);assert.equal(next.account.wins,3);assert.equal(store.session(old.token).rating,1337);assert.equal(store.session(next.token).handle,claims.handle);
  assert.notEqual(store.signInOidc(identity).token,next.token);
  assert.throws(()=>store.signInOidc({...identity,subject:'another'}),/conflicts/);
  assert.throws(()=>store.signInOidc({...identity,handle:'Another_Handle'}),/conflicts/);
  const c=store.beginChallenge(claims.handle);assert.throws(()=>store.completeChallenge(store.useChallenge(c.challenge),{handle:claims.handle,organization:c.proof}),/Sign in/);
 }finally{store.close();}
});
test('HTTP OAuth flow sets secure handoff cookies, redeems once and retires profile edits',async()=>{
 const {createArena}=await import('../server/index.mjs');
 const arena=createArena({file:':memory:',now:()=>time,oidcConfig:config,oidcFetcher:async(url,opts)=>({ok:true,json:async()=>({id_token:sign()})})});
 try{
  await new Promise((resolve,reject)=>{arena.server.once('error',reject);arena.server.listen(0,'127.0.0.1',resolve);});
  const base='http://127.0.0.1:'+arena.server.address().port+'/api';
  const status=await fetch(base+'/auth/codeforces/status').then(r=>r.json());
  assert.deepEqual(status,{enabled:true,startUrl:config.origin+'/api/auth/codeforces/start'});
  const old=await fetch(base+'/account/challenge',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"handle":"Official_Madhav"}'});assert.equal(old.status,410);
  const started=await fetch(base+'/auth/codeforces/start',{redirect:'manual'});assert.equal(started.status,303);
  const state=new URL(started.headers.get('location')).searchParams.get('state');
  const startCookie=started.headers.getSetCookie().find(c=>c.startsWith(stateCookie+'='));
  assert.match(startCookie,/HttpOnly; SameSite=Lax/);
  assert.equal(startCookie.split(';')[0],stateCookie+'='+state);
  const callback=await fetch(base+'/auth/codeforces/callback?'+new URLSearchParams({state,code:'test-code'}),{redirect:'manual',headers:{Cookie:startCookie.split(';')[0]}});
  assert.equal(callback.status,303);assert.equal(callback.headers.get('location'),config.origin+'/?cf_auth=success#account');
  const ticketCookie=callback.headers.getSetCookie().find(c=>c.startsWith(handoffCookie+'='));
  assert.match(ticketCookie,/HttpOnly; SameSite=Lax/);
  const redeem=origin=>fetch(base+'/auth/codeforces/session',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,Cookie:ticketCookie.split(';')[0]},body:'{}'});
  assert.equal((await redeem('https://untrusted.example')).status,403);
  const response=await redeem(config.origin);assert.equal(response.status,200);
  const result=await response.json();assert.equal(result.account.handle,claims.handle);assert.ok(result.token);assert.ok(!JSON.stringify(result).includes(config.clientSecret));
  const reused=await redeem(config.origin);assert.equal(reused.status,401);
  assert.deepEqual(await reused.json(),{error:'Sign-in expired or was already used. Start again.'});
  const me=await fetch(base+'/account',{headers:{Authorization:'Bearer '+result.token}}).then(r=>r.json());assert.equal(me.handle,claims.handle);
 }finally{await arena.close();}
});
test('unconfigured deployment disables both OAuth start and old verification',async()=>{
 const {createArena}=await import('../server/index.mjs');
 const arena=createArena({file:':memory:'});
 try{
  await new Promise((resolve,reject)=>{arena.server.once('error',reject);arena.server.listen(0,'127.0.0.1',resolve);});
  const base='http://127.0.0.1:'+arena.server.address().port+'/api';
  assert.deepEqual(await fetch(base+'/auth/codeforces/status').then(r=>r.json()),{enabled:false,startUrl:null});
  assert.equal((await fetch(base+'/auth/codeforces/start')).status,503);
  assert.equal((await fetch(base+'/account/challenge',{method:'POST',headers:{'Content-Type':'application/json'},body:'{"handle":"Official_Madhav"}'})).status,410);
 }finally{await arena.close();}
});
