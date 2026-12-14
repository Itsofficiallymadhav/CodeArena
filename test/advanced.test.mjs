import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {io} from 'socket.io-client';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createArena,demoCatalog} from '../server/index.mjs';
import {openStore,digest,token,matches} from '../server/store.mjs';
import {score,selectProblems,replay,elo,key} from '../server/rules.mjs';
import {makeCF} from '../server/cf.mjs';
import {practicePlan} from '../server/planner.mjs';
const catalog=Array.from({length:30},(_,i)=>({contestId:100+i,index:'A',name:'Problem '+i,rating:800+(i%7)*100,type:'PROGRAMMING',tags:[['dp','math','greedy','strings'][i%4]]}));
const fixture=async(opts={})=>{
 const arena=createArena({file:':memory:',syncInterval:60000,legacyVerification:true,...opts});
 await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+arena.server.address().port;
 const req=async(path,body,secret)=>{const r=await fetch(url+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(secret?{Authorization:'Bearer '+secret}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()}};
 const ok=async(...args)=>{const result=await req(...args);assert.ok(result.status<300,JSON.stringify(result));return result.data;};
 return {arena,url,req,ok};
};
function submission(handle,p,id,time,verdict='OK',members=[handle]){
 const [contestId,index]=p.id.split('/');
 return {id,creationTimeSeconds:time,verdict,problem:{contestId:+contestId,index,name:p.name,rating:p.rating},author:{members:members.map(handle=>({handle}))}};
}
test('rating ladder excludes duplicate names, prior solved aliases and out-of-range topics',()=>{
 const duplicate={...catalog[1],contestId:800};
 const prior={...catalog[0],contestId:900};
 const picks=selectProblems([...catalog,duplicate,prior],[[{problem:catalog[0],verdict:'OK'}]],800,1400,5,()=>.1,['math']);
 assert.equal(new Set(picks.map(p=>p.name)).size,5);assert.ok(picks.every(p=>p.tags.includes('math')&&p.name!==prior.name));
 assert.ok(picks[0].rating<=1000);assert.ok(picks.at(-1).rating>=1200);
});
test('score allocations use distinct IDs, valid window, exact ties and first accepted ordering',()=>{
 const r={players:[{handle:'A'},{handle:'B'}],problems:[{id:'1/A',points:100}],start:100,end:200,mode:'classic'};
 const history=[{id:1,handle:'A',problem:'1/A',time:110,verdict:'OK'},{id:1,handle:'A',problem:'1/A',time:110,verdict:'OK'},{id:2,handle:'B',problem:'1/A',time:110,verdict:'OK'}];
 assert.deepEqual(score(r,[]).rows.map(p=>p.rank),[1,1]);
 assert.deepEqual(score(r,history).rows.map(p=>[p.rank,p.attempts,p.points]),[[1,1,100],[1,1,100]]);
 const frames=replay(r,history).frames;assert.deepEqual(frames.at(-1).points,{A:100,B:100});assert.equal(frames[1].event.handle,'A');
 assert.deepEqual(elo(1200,1200,1),[1216,1184]);
});
test('practice plan uses full solved history, recent topic signals and nonduplicate problems',()=>{
 const now=10000000;const history=[
 {id:1,creationTimeSeconds:now-100,verdict:'WRONG_ANSWER',problem:catalog[0]},
 {id:2,creationTimeSeconds:now-80,verdict:'WRONG_ANSWER',problem:catalog[4]},
 {id:3,creationTimeSeconds:now-70,verdict:'OK',problem:catalog[1]},
 {id:4,creationTimeSeconds:now-100*86400,verdict:'OK',problem:catalog[2]}];
 const plan=practicePlan(catalog,history,{rating:1100,now});
 assert.equal(plan.attempted,3);assert.equal(plan.solved,1);assert.equal(plan.topics[0].tag,'dp');
 assert.equal(plan.recommendations.length,6);assert.equal(new Set(plan.recommendations.map(p=>p.id)).size,6);
 assert.ok(plan.recommendations.every(p=>![key(catalog[1]),key(catalog[2])].includes(p.id)));
 assert.deepEqual(plan,practicePlan(catalog,history,{rating:1100,now}));
});
test('Codeforces client coalesces duplicate calls, globally spaces retries, and filters unfinished contests',async()=>{
 let time=0;const calls=[];
 const fetcher=async url=>{calls.push({at:time,url});const method=new URL(url).pathname.split('/').at(-1);
   if(calls.length===1)return {ok:false,status:503};
   const result=method==='user.info'?[{handle:'alice',rating:1200}]:method==='problemset.problems'?{problems:[{contestId:1},{contestId:2}]}:[{id:1,phase:'FINISHED'},{id:2,phase:'CODING'}];
   return {ok:true,json:async()=>({status:'OK',result})};
 };
 const client=makeCF(fetcher,{interval:2100,now:()=>time,wait:async ms=>{time+=ms}});
 const [a,b]=await Promise.all([client.profile('alice'),client.profile('alice')]);assert.equal(a.handle,b.handle);
 assert.equal(calls.length,2);assert.ok(calls[1].at-calls[0].at>=2100);
 assert.deepEqual(await client.catalog(),[{contestId:1}]);assert.deepEqual(await client.catalog(),[{contestId:1}]);
 assert.equal(client.metrics().coalesced,1);assert.equal(client.metrics().cacheHits,1);assert.equal(client.metrics().retries,1);
 assert.ok(calls.slice(1).every((c,i)=>c.at-calls[i].at>=2100));
});
test('legacy rooms migrate tokens and ledger, revision prevents lost updates, restart retains verdict',()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-migrate-')),file=join(dir,'arena.sqlite'),raw=token();
 const legacy=new DatabaseSync(file);legacy.exec('CREATE TABLE rooms(code TEXT PRIMARY KEY,data TEXT NOT NULL)');
 legacy.prepare('INSERT INTO rooms VALUES(?,?)').run('AAAAAA',JSON.stringify({code:'AAAAAA',status:'active',players:[{handle:'A',token:raw}],history:[{id:1,handle:'A',problem:'1/A',time:10,verdict:'TESTING'}]}));legacy.close();
 let store=openStore(file);try{
 const r=store.get('AAAAAA'),stale=store.get('AAAAAA');
 assert.equal(r.players[0].token,undefined);assert.equal(r.players[0].tokenHash,digest(raw));assert.ok(matches(r.players[0].tokenHash,raw));
 store.save(r,'tested',{},[{...r.history[0],verdict:'OK'}]);assert.throws(()=>store.save(stale),/Room changed/);
 assert.equal(store.get(r.code).history.length,1);store.close();store=openStore(file);
 assert.equal(store.get(r.code).history[0].verdict,'OK');assert.deepEqual(store.events(r.code).map(x=>x.kind),['migrated','tested']);
 }finally{store.close();rmSync(dir,{recursive:true,force:true})}
});
test('profile verification is challenge-bound, one-use, expiring and does not store raw bearer tokens',async()=>{
 let now=1000;const org=new Map();
 const f=await fixture({now:()=>now,cf:{profile:async handle=>({handle,organization:org.get(handle)||''})}});
 try{
 const c=await f.ok('/account/challenge',{handle:'Alice'});assert.equal((await f.req('/account/verify',{challenge:c.challenge})).status,409);
 org.set('Alice',c.proof);const a=await f.ok('/account/verify',{challenge:c.challenge});
 assert.equal((await f.req('/account/verify',{challenge:c.challenge})).status,410);
 assert.equal((await f.ok('/account',undefined,a.token)).handle,'Alice');
 assert.equal(f.arena.db.prepare('SELECT token_hash FROM sessions').get().token_hash,digest(a.token));
 const c2=await f.ok('/account/challenge',{handle:'Alice'});org.set('Alice',c2.proof);now=c2.expires+1;
 assert.equal((await f.req('/account/verify',{challenge:c2.challenge})).status,410);
 assert.equal((await f.req('/account/logout',{},a.token)).status,200);
 assert.equal((await f.req('/account',undefined,a.token)).status,401);
 }finally{f.arena.close()}
});
test('verified ranked round reconciles late verdicts and applies Elo exactly once, with replay and archive',async()=>{
 let now=1000;const org=new Map(),hist=new Map();const cf={profile:async handle=>({handle,organization:org.get(handle)||''}),catalog:async()=>catalog,history:async handle=>hist.get(handle)||[]};
 const f=await fixture({now:()=>now,cf});
 try{
  const verify=async handle=>{const c=await f.ok('/account/challenge',{handle});org.set(handle,c.proof);return f.ok('/account/verify',{challenge:c.challenge})};
  const alice=await verify('Alice'),bob=await verify('Bob');
  assert.equal((await f.req('/rooms',{handle:'Alice',ranked:true})).status,401);
  const a=await f.ok('/rooms',{accountToken:alice.token,ranked:true,mode:'lockout',min:800,max:1400,count:3,duration:5});
  assert.equal((await f.req('/rooms/'+a.room.code+'/join',{handle:'Bob'})).status,401);
  const b=await f.ok('/rooms/'+a.room.code+'/join',{accountToken:bob.token});
  assert.equal((await f.req('/rooms/'+a.room.code+'/start',{token:b.token})).status,403);
  const r=await f.ok('/rooms/'+a.room.code+'/start',{token:a.token}),p=r.problems[0];
  assert.equal(p.tags,undefined);
  now=r.start+20;
  hist.set('Alice',[submission('Alice',p,1,r.start+5,'TESTING')]);
  hist.set('Bob',[submission('Bob',p,2,r.start+6),submission('Bob',r.problems[1],3,r.start+7,'OK',['Bob','Someone'])]);
  const partial=await f.ok('/rooms/'+r.code+'/sync',{token:a.token});
  assert.equal(partial.problems[0].claims.length,0);assert.equal(partial.problems[0].pending,true);
  assert.equal(partial.problems[1].claims.length,0);
  now=r.end+31;hist.set('Alice',[submission('Alice',p,1,r.start+5,'OK')]);
  const review=await f.ok('/rooms/'+r.code+'/sync',{token:a.token});assert.equal(review.status,'review');assert.equal(review.problems[0].claims[0].handle,'Alice');
  assert.equal((await f.req('/rooms/'+r.code+'/replay',undefined,a.token)).status,409);
  now+=16;
  const finished=await f.ok('/rooms/'+r.code+'/sync',{token:b.token});assert.equal(finished.status,'finished');
  assert.equal(finished.ratings.length,2);assert.equal((await f.ok('/account',undefined,alice.token)).rating,1216);
  await f.ok('/rooms/'+r.code+'/sync',{token:a.token});assert.equal((await f.ok('/account',undefined,alice.token)).games,1);
  const result=await f.ok('/rooms/'+r.code+'/replay',undefined,a.token);assert.equal(result.totalClaims,1);assert.equal(result.submissions.length,2);assert.equal(result.frames.at(-1).event.handle,'Alice');
  assert.equal((await f.ok('/account/matches',undefined,alice.token)).matches[0].code,r.code);
  const resumed=await f.ok('/rooms/'+r.code+'/resume',{accountToken:alice.token});assert.equal((await f.req('/rooms/'+r.code,undefined,a.token)).status,403);
  assert.equal((await f.ok('/rooms/'+r.code,undefined,resumed.token)).status,'finished');
  assert.equal((await f.ok('/leaderboard')).players[0].handle,'Alice');
 }finally{f.arena.close()}
});
test('scheduler backoff preserves old ledger and completes with a clean second snapshot',async()=>{
 let now=1000,fail=false;const hist=new Map(),f=await fixture({now:()=>now,cf:{catalog:async()=>catalog,history:async h=>{if(fail)throw Error('Temporary API error');return hist.get(h)||[];}}});
 try{
  const a=await f.ok('/rooms',{handle:'alice',count:3,duration:5});await f.ok('/rooms/'+a.room.code+'/join',{handle:'bob'});const r=await f.ok('/rooms/'+a.room.code+'/start',{token:a.token});
  const p=r.problems[0];now=r.start+20;hist.set('alice',[submission('alice',p,1,r.start+4)]);
  await f.arena.runDue();const before=await f.ok('/rooms/'+r.code,undefined,a.token);assert.equal(before.leaderboard[0].points,p.points);
  now+=20;fail=true;await f.arena.runDue();const failed=await f.ok('/rooms/'+r.code,undefined,a.token);assert.equal(failed.leaderboard[0].points,p.points);assert.equal(failed.error,'Temporary API error');assert.ok(failed.nextSync>now);
  now=failed.nextSync;fail=false;await f.arena.runDue();assert.equal((await f.ok('/rooms/'+r.code,undefined,a.token)).error,null);
 }finally{f.arena.close()}
});
test('spectator is read-only, rotated links cannot read or subscribe, no raw tokens in room',async()=>{
 const f=await fixture();let s;
 try{
 const a=await f.ok('/rooms',{demo:true}),r=await f.ok('/rooms/'+a.room.code+'/start',{token:a.token});
 const invite=await f.ok('/rooms/'+r.code+'/spectator',{token:a.token});
 assert.equal((await f.ok('/rooms/'+r.code,undefined,invite.token)).spectator,true);
 assert.equal((await f.req('/rooms/'+r.code+'/simulate',{token:invite.token,problem:r.problems[0].id,handle:a.handle})).status,403);
 s=io(f.url);await once(s,'connect');const ack=await new Promise(res=>s.emit('subscribe',{code:r.code,token:invite.token},res));assert.equal(ack.room.spectator,true);
 const revoked=once(s,'access-revoked');await f.ok('/rooms/'+r.code+'/spectator',{token:a.token});await revoked;
 assert.equal((await f.req('/rooms/'+r.code,undefined,invite.token)).status,403);
 const meta=f.arena.db.prepare('SELECT data FROM rooms WHERE code=?').get(r.code).data;
 assert.ok(!meta.includes(a.token)&&!meta.includes(invite.token));
 }finally{s?.disconnect();f.arena.close()}
});
test('pending simulated verdict resolves against the same immutable submission ID',async()=>{
 const f=await fixture();
 try{
 const a=await f.ok('/rooms',{demo:true}),r=await f.ok('/rooms/'+a.room.code+'/start',{token:a.token}),p=r.problems[0];
 await f.ok('/rooms/'+r.code+'/simulate',{token:a.token,problem:p.id,handle:a.handle,verdict:'TESTING'});
 const pending=await f.ok('/rooms/'+r.code+'/pending',undefined,a.token);assert.equal(pending.pending.length,1);
 await f.ok('/rooms/'+r.code+'/simulate',{token:a.token,problem:p.id,handle:'PracticePartner'});
 assert.equal((await f.req('/rooms/'+r.code+'/finish-demo',{token:a.token})).status,409);
 const resolved=await f.ok('/rooms/'+r.code+'/demo-resolve',{token:a.token,id:pending.pending[0].id,verdict:'OK'});assert.equal(resolved.problems[0].claims[0].handle,a.handle);
 await f.ok('/rooms/'+r.code+'/finish-demo',{token:a.token});const replay=await f.ok('/rooms/'+r.code+'/replay',undefined,a.token);assert.equal(replay.submissions.length,2);
 }finally{f.arena.close()}
});
test('history pagination deduplicates overlapping API entries and stops at the requested cutoff',async()=>{
 const calls=[];
 const fetcher=async url=>{
   const params=new URL(url).searchParams,from=Number(params.get('from'));calls.push(from);
   const page=from===1?Array.from({length:1000},(_,i)=>({id:2000-i,creationTimeSeconds:2000-i})): [{id:1001,creationTimeSeconds:1001},{id:1000,creationTimeSeconds:1000},{id:999,creationTimeSeconds:999}];
   return {ok:true,json:async()=>({status:'OK',result:page})};
 };
 const client=makeCF(fetcher,{interval:0,now:()=>0,wait:async()=>{}});
 const rows=await client.history('alice',1000);assert.equal(rows.length,1001);assert.deepEqual(calls,[1,1001]);assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
});
test('finished simulation records actual completion time and retains early replay',async()=>{
 let now=1000;const f=await fixture({now:()=>now});
 try{
 const a=await f.ok('/rooms',{demo:true}),r=await f.ok('/rooms/'+a.room.code+'/start',{token:a.token});
 now=r.start+12;await f.ok('/rooms/'+r.code+'/simulate',{token:a.token,handle:a.handle,problem:r.problems[0].id});
 now+=3;const end=await f.ok('/rooms/'+r.code+'/finish-demo',{token:a.token});
 assert.equal(end.completedAt-r.start,15);
 const result=await f.ok('/rooms/'+r.code+'/replay',undefined,a.token);assert.equal(result.frames.at(-1).elapsed,12);
 }finally{f.arena.close()}
});
test('profile verification claims cannot consume another pending challenge',async()=>{
 const f=await fixture({cf:{profile:async handle=>({handle,organization:'wrong'})}});
 try{
 const c=await f.ok('/account/challenge',{handle:'alice'});const wrong=await f.req('/account/verify',{challenge:token()});assert.equal(wrong.status,410);
 for(let i=0;i<5;i++)assert.equal((await f.req('/account/verify',{challenge:c.challenge})).status,409);
 assert.equal((await f.req('/account/verify',{challenge:c.challenge})).status,410);
 }finally{f.arena.close()}
});
test('public ranked leaderboard excludes simulated results',async()=>{
 const f=await fixture();
 try{const a=await f.ok('/rooms',{demo:true});await f.ok('/rooms/'+a.room.code+'/start',{token:a.token});await f.ok('/rooms/'+a.room.code+'/finish-demo',{token:a.token});assert.deepEqual((await f.ok('/leaderboard')).players,[]);}finally{f.arena.close()}
});
