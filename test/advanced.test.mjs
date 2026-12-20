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
import {practicePlan,rangePlan} from '../server/planner.mjs';
const catalog=Array.from({length:30},(_,i)=>({contestId:100+i,index:'A',name:'Problem '+i,rating:800+(i%7)*100,type:'PROGRAMMING',tags:[['dp','math','greedy','strings'][i%4]]}));
const fixture=async(opts={})=>{
 const arena=createArena({file:':memory:',syncInterval:60000,legacyVerification:true,...opts});
 await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+arena.server.address().port;
 const req=async(path,body,secret,method=body?'POST':'GET')=>{const r=await fetch(url+'/api'+path,{method,headers:{'Content-Type':'application/json',...(secret?{Authorization:'Bearer '+secret}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()}};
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
  now+=20;fail=true;await f.arena.runDue();const failed=await f.ok('/rooms/'+r.code,undefined,a.token);assert.equal(failed.leaderboard[0].points,p.points);assert.equal(failed.error,'Unexpected server error.');assert.ok(failed.nextSync>now);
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
test('only the host can create and revoke spectator links, with room-scoped socket disconnect',async()=>{
 const f=await fixture(),sockets=[];
 try{
   const host=await f.ok('/rooms',{handle:'Alice'}),code=host.room.code,path='/rooms/'+code;
   const player=await f.ok(path+'/join',{handle:'Bob'});
   assert.equal(host.room.spectatorActive,false);
   const invite=await f.ok(path+'/spectator',{token:host.token});
   const revoke=token=>f.req(path+'/spectator',{token},undefined,'DELETE');
   for(const secret of [invite.token,player.token,token(),null,123,{},'']){
     assert.equal((await f.req(path+'/spectator',{token:secret})).status,403);
     assert.equal((await revoke(secret)).status,403);
   }
   assert.equal((await f.req('/rooms/bad/spectator',{token:host.token},undefined,'DELETE')).status,404);
   const subscribe=(s,token)=>s.timeout(1000).emitWithAck('subscribe',{code,token});
   async function connect(secret){
     const s=io(f.url,{transports:['websocket']});sockets.push(s);await once(s,'connect');
     const {room}=await subscribe(s,secret);
     assert.equal(room.spectatorActive,true);
     assert.equal(room.spectatorHash,undefined);
     assert.ok(!JSON.stringify(room).includes(invite.token));
     return s;
   }
   const watcher=await connect(invite.token),member=await connect(player.token);
   const signal=AbortSignal.timeout(1000);
   const events=Promise.all([once(watcher,'access-revoked',{signal}),once(watcher,'disconnect',{signal}),once(member,'room',{signal})]);
   const result=await revoke(host.token);
   const [,,[room]]=await events;
   assert.equal(result.status,200);
   assert.equal(watcher.connected,false);assert.equal(member.connected,true);
   assert.equal(room.spectatorActive,false);assert.equal(result.data.spectatorActive,false);
   assert.equal(result.data.revision,room.revision);assert.equal(result.data.spectatorHash,undefined);
   assert.equal(room.spectatorHash,undefined);
   assert.equal(f.arena.store.get(code).spectatorHash,null);
   assert.equal(f.arena.store.events(code).at(-1).kind,'spectator-revoked');
   assert.equal(matches(null,invite.token),false);
   for(const suffix of ['','/replay'])assert.equal((await f.req(path+suffix,undefined,invite.token)).status,403);
   assert.ok((await subscribe(member,invite.token)).error);
   assert.equal((await f.ok(path,undefined,player.token)).spectatorActive,false);
   const next=await f.ok(path+'/spectator',{token:host.token});
   assert.equal((await f.ok(path,undefined,next.token)).spectatorActive,true);
   assert.equal((await f.req(path,undefined,invite.token)).status,403);
 }finally{for(const s of sockets)s.disconnect();f.arena.close()}
});
test('spectator revocation survives SQLite recovery without exposing the invitation',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-revoke-')),file=join(dir,'arena.sqlite');
 let f=await fixture({file});
 try{
   const host=await f.ok('/rooms',{demo:true}),path='/rooms/'+host.room.code;
   const invite=await f.ok(path+'/spectator',{token:host.token});
   const active=await f.ok(path,undefined,host.token);
   assert.equal(active.spectatorActive,true);
   for(const secret of [invite.token,digest(invite.token)])assert.ok(!JSON.stringify(active).includes(secret));
   await f.ok(path+'/spectator',{token:host.token},undefined,'DELETE');
   f.arena.close();f=await fixture({file});
   assert.equal((await f.ok(path,undefined,host.token)).spectatorActive,false);
   assert.equal((await f.req(path,undefined,invite.token)).status,403);
 }finally{f.arena.close();rmSync(dir,{recursive:true,force:true})}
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

async function duel(t,{disk=false,ranked=true,start=true}={}){
 let file=':memory:';
 if(disk){
   const dir=mkdtempSync(join(tmpdir(),'arena-resign-'));file=join(dir,'arena.sqlite');
   t.after(()=>rmSync(dir,{recursive:true,force:true}));
 }
 const clock={time:1000},cf={catalog:async()=>catalog,history:async()=>[]};
 const options={file,now:()=>clock.time,cf,legacyVerification:false};
 const f=await fixture(options);
 t.after(()=>{if(f.arena.server.listening)f.arena.close()});
 const signIn=handle=>f.arena.store.signInOidc({subject:handle,handle}).token;
 const a=await f.ok('/rooms',{accountToken:signIn('Alice'),ranked,count:3,duration:5});
 const code=a.room.code,path='/rooms/'+code;
 const b=await f.ok(path+'/join',{accountToken:signIn('Bob')});
 const room=start?await f.ok(path+'/start',{token:a.token}):b.room;
 if(start)clock.time=room.start+10;
 return {...f,clock,cf,options,code,path,a,b,room,resign:player=>f.req(path+'/resign',{token:player.token})};
}
function checkDuel(store,code,winner){
 const r=store.get(code),changes=store.ratingChanges(code);
 assert.equal(r.status,'finished');
 assert.equal(changes.length,2);
 assert.equal(store.events(code).filter(e=>['resigned','finalized'].includes(e.kind)).length,1);
 for(const p of store.leaderboard()){
   const won=p.handle===winner;
   assert.deepEqual([p.games,p.wins,p.draws,p.rating],[1,Number(won),0,won?1216:1184]);
   assert.equal(changes.find(x=>x.handle===p.handle).outcome,Number(won));
 }
 assert.equal(store.leaderboard().length,2);
}
test('leading player resigns, both sockets finish within one second, replay and Elo survive SQLite reopen',async t=>{
 const f=await duel(t,{disk:true}),{room,a,b,path,code,arena}=f;
 f.cf.history=async h=>h==='Alice'?[submission(h,room.problems[0],1,room.start+2)]:[];
 await arena.runDue();
 const stale=arena.store.get(code);
 const sockets=await Promise.all([a,b].map(async player=>{
   const s=io(f.url,{transports:['websocket']});t.after(()=>s.disconnect());await once(s,'connect');
   const ack=await s.timeout(1000).emitWithAck('subscribe',{code,token:player.token});
   assert.equal(ack.room.leaderboard[0].handle,'Alice');return s;
 }));
 const signal=AbortSignal.timeout(1000);
 const [response,...updates]=await Promise.all([f.resign(a),...sockets.map(s=>once(s,'room',{signal}))]);
 assert.equal(response.status,200);
 for(const r of [response.data,...updates.map(([r])=>r)]){
   assert.equal(r.status,'finished');assert.equal(r.resignedBy,'Alice');assert.equal(r.completedAt,f.clock.time);
   assert.deepEqual(r.leaderboard.map(p=>[p.handle,p.rank,p.points]),[['Bob',1,0],['Alice',2,room.problems[0].points]]);
 }
 assert.throws(()=>arena.store.save(stale,'reconciled'),{status:409});
 f.clock.time=room.end+60;
 await arena.runDue();
 const after=await f.ok(path+'/sync',{token:b.token});
 assert.equal(after.revision,response.data.revision);
 assert.equal((await f.resign(b)).status,409);
 checkDuel(arena.store,code,'Bob');
 sockets.forEach(s=>s.disconnect());arena.close();
 const reopened=await fixture(f.options);t.after(()=>reopened.arena.close());
 assert.equal((await reopened.ok(path,undefined,b.token)).resignedBy,'Alice');
 const replay=await reopened.ok(path+'/replay',undefined,b.token);
 assert.equal(replay.events.at(-1).kind,'resigned');assert.equal(replay.events.at(-1).details.handle,'Alice');
 assert.equal(replay.players[0].handle,'Bob');assert.equal(replay.frames.at(-1).event.handle,'Alice');
 checkDuel(reopened.arena.store,code,'Bob');
});
for(const same of [true,false])test(same?'parallel double click resigns once':'parallel opposing resignations produce one loser',async t=>{
 const f=await duel(t),players=[f.b,same?f.b:f.a];
 const results=await Promise.all(players.map(f.resign));
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const loser=players[results.findIndex(r=>r.status===200)].handle;
 assert.equal(f.arena.store.get(f.code).resigned,loser);
 checkDuel(f.arena.store,f.code,loser==='Bob'?'Alice':'Bob');
});
test('resign rejects spectators, nonmembers, malformed tokens, injected outcomes and review',async t=>{
 const f=await duel(t),{path,a,arena,code}=f;
 const spectator=await f.ok(path+'/spectator',{token:a.token});
 for(const secret of [spectator.token,token(),null,42,[a.token],undefined]){
   assert.equal((await f.resign({token:secret})).status,403);
 }
 assert.equal((await f.req(path+'/resign',{token:a.token,winner:'Alice'})).status,400);
 f.clock.time=f.room.end;
 assert.equal((await f.resign(a)).status,409);
 assert.equal(arena.store.get(code).status,'active');assert.equal(arena.store.ratingChanges(code).length,0);
});
test('resign rejects lobby, demo, casual and invalid ranked rosters',async t=>{
 const f=await duel(t,{start:false}),casual=await duel(t,{ranked:false});
 for(const d of [f,casual])assert.equal((await d.resign(d.a)).status,409);
 const demo=await f.ok('/rooms',{demo:true}),path='/rooms/'+demo.room.code;
 await f.ok(path+'/start',{token:demo.token});
 assert.equal((await f.req(path+'/resign',{token:demo.token})).status,409);
 const r=casual.arena.store.get(casual.code);
 r.ranked=true;r.players[1].account=null;casual.arena.store.save(r);
 assert.equal((await casual.resign(casual.a)).status,409);
 r.players.pop();casual.arena.store.save(r);
 assert.equal((await casual.resign(casual.a)).status,409);
});
function blockHistory(f){
 const entered=Promise.withResolvers(),gate=Promise.withResolvers(),history=f.cf.history;
 f.cf.history=async h=>{entered.resolve();await gate.promise;return history(h)};
 return {entered:entered.promise,gate};
}
for(const finalizing of [false,true])test(finalizing?'resign racing final scheduler snapshot leaves one normal result':'parallel manual sync blocks resign until retry',{timeout:5000},async t=>{
 const f=await duel(t),{clock,room,a,arena,code}=f;
 f.cf.history=async h=>h==='Alice'?[submission(h,room.problems[0],1,room.start+1)]:[];
 if(finalizing){clock.time=room.end+30;await arena.runDue();clock.time+=16}
 const {entered,gate}=blockHistory(f);
 const syncing=finalizing?arena.runDue():f.ok(f.path+'/sync',{token:a.token});
 await entered;
 try{assert.deepEqual(await f.resign(a),{status:409,data:{error:'Try again'}})}
 finally{gate.resolve();await syncing}
 if(finalizing){
   assert.equal(arena.store.get(code).resigned,undefined);
   assert.equal((await f.resign(a)).status,409);
 }else assert.equal((await f.resign(f.b)).status,200);
 checkDuel(arena.store,code,'Alice');
});
for(const fail of [false,true])test('second server resigns during delayed sync '+(fail?'failure':'success')+' without a later write',{timeout:5000},async t=>{
 const f=await duel(t,{disk:true}),other=await fixture(f.options);
 t.after(()=>other.arena.close());
 const {entered,gate}=blockHistory(f),syncing=f.arena.runDue();
 await entered;
 let result;
 try{result=await other.ok(f.path+'/resign',{token:f.a.token})}
 finally{if(fail)gate.reject(Error('delayed failure'));else gate.resolve();await syncing}
 assert.equal(f.arena.store.get(f.code).revision,result.revision);
 assert.equal(f.arena.store.events(f.code).at(-1).kind,'resigned');
 checkDuel(f.arena.store,f.code,'Bob');
});

test('range plan uses injectable randomness, unique names and stable rating then id order',()=>{
 const options={min:800,max:1400,count:20,order:'random',source:'all',unsolved:false,tags:[]};
 const problems=[catalog[1],{...catalog[1],contestId:901,name:' PROBLEM 1 '},catalog[7],catalog[0]];
 const pick=()=>rangePlan(problems,[],options,null,()=>.9).recommendations;
 assert.deepEqual(pick(),pick());
 assert.equal(pick()[0].id,'100/A');
 assert.equal(pick().length,3);
 const sorted=rangePlan(problems,[],{...options,order:'easiest'},null).recommendations;
 assert.deepEqual(sorted.map(p=>p.id),['100/A','107/A','101/A']);
 assert.equal(problems[0],catalog[1]);
});
