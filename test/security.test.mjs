import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {io} from 'socket.io-client';
import {createArena,demoCatalog} from '../server/index.mjs';
import {makeCF,CodeforcesError} from '../server/cf.mjs';
import {eligibleCatalog,selectProblems} from '../server/rules.mjs';
import {practicePlan} from '../server/planner.mjs';
import {fault} from '../server/store.mjs';

const unexpected='Unexpected server error.';
const ip=n=>({'X-Forwarded-For':'192.0.2.'+n});
async function fixture(t,options={},env={}){
 for(const [name,value] of Object.entries({TRUST_PROXY:undefined,NODE_ENV:'test',ADMIN_TOKEN:undefined,...env})){
   const old=process.env[name];
   const set=v=>{if(v===undefined)delete process.env[name];else process.env[name]=v;};
   set(value);t.after(()=>set(old));
 }
 const arena=createArena({file:':memory:',syncInterval:60000,cf:{},...options});
 t.after(()=>arena.close());
 arena.server.listen(0,'127.0.0.1');await once(arena.server,'listening');
 const url='http://127.0.0.1:'+arena.server.address().port;
 async function request(path,body,headers={}){
   const r=await fetch(url+'/api'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)});
   return {status:r.status,data:await r.json(),headers:r.headers};
 }
 return {arena,url,request};
}

for(const hops of [undefined,'true','-1','1.5','1']){
 test('proxy hop setting '+String(hops)+' applies to IP limits',async t=>{
   const {request}=await fixture(t,{rateLimit:1},{TRUST_PROXY:hops});
   const health=n=>request('/health',undefined,ip(n));
   assert.equal((await health(1)).status,200);
   assert.equal((await health(1)).status,429);
   assert.equal((await health(2)).status,hops==='1'?200:429);
 });
}
test('verification retains its separate 12 per minute IP limit',async t=>{
 const {request}=await fixture(t,{},{TRUST_PROXY:'1'});
 const start=n=>request('/auth/codeforces/start',undefined,ip(n));
 for(let i=0;i<12;i++)assert.equal((await start(1)).status,503);
 assert.equal((await start(1)).status,429);
 assert.equal((await start(2)).status,503);
 assert.equal((await request('/health',undefined,ip(1))).status,200);
});

test('production health requires X-Admin-Token for diagnostics and sets security headers',async t=>{
 const secret=randomBytes(32).toString('hex'),metrics={lastSuccessAt:null};
 const {request}=await fixture(t,{cf:{metrics:()=>metrics}},{NODE_ENV:'production',ADMIN_TOKEN:secret});
 const health=headers=>request('/health',undefined,headers);
 const {headers,data}=await health();
 assert.deepEqual(data,{status:'ok'});
 for(const h of [{'X-Admin-Token':'wrong'},{ADMIN_TOKEN:secret},{'X-Admin-Token':''}])assert.deepEqual((await health(h)).data,data);
 assert.deepEqual((await health({'X-Admin-Token':secret})).data,{status:'ok',storage:'sqlite-wal',api:metrics});
 delete process.env.ADMIN_TOKEN;
 assert.deepEqual((await health({'X-Admin-Token':secret})).data,data);
 assert.equal(headers.get('strict-transport-security'),'max-age=31536000');
 assert.equal(headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=(), payment=()');
 assert.equal(headers.get('cross-origin-opener-policy'),'same-origin');
 assert.match(headers.get('content-security-policy'),/connect-src 'self' wss:;/);
 assert.equal(headers.get('cache-control'),'no-store');
});
test('local health retains metrics and development WebSockets without HSTS',async t=>{
 const {request}=await fixture(t,{cf:{metrics:()=>({lastSuccessAt:123})}});
 const {data,headers}=await request('/health');
 assert.deepEqual(data,{status:'ok',storage:'sqlite-wal',api:{lastSuccessAt:123}});
 assert.equal(headers.has('strict-transport-security'),false);
 assert.match(headers.get('content-security-policy'),/connect-src 'self' ws: wss:;/);
});

test('unexpected exceptions and malformed JSON are private, faults and CF metadata survive',async t=>{
 const log=t.mock.method(console,'error',()=>{});
 let failure;
 const {request}=await fixture(t,{cf:{profile:async()=>{throw failure;}}});
 const plan=()=>request('/practice/alice');
 for(failure of [Error('SQLITE_PRIVATE'),fault('SQLITE_PRIVATE',399),fault('SQLITE_PRIVATE',600),fault('SQLITE_PRIVATE','400'),fault('SQLITE_PRIVATE',400.5)]){
   const r=await plan();assert.equal(r.status,500);assert.deepEqual(r.data,{error:unexpected});
 }
 const malformed=await request('/rooms','{"SQLITE_PRIVATE":bad}');
 assert.equal(malformed.status,400);assert.deepEqual(malformed.data,{error:unexpected});
 assert.ok(log.mock.callCount()>=5);
 assert.doesNotMatch(JSON.stringify(log.mock.calls.map(c=>c.arguments)),/SQLITE_PRIVATE/);
 failure=fault('Try later',409);
 const r=await plan();assert.equal(r.status,409);assert.deepEqual(r.data,{error:'Try later'});
 failure=new CodeforcesError('Retry shortly.',{code:'CF_TIMEOUT'});
 const cf=await plan();assert.equal(cf.status,503);assert.deepEqual(cf.data,{error:'Retry shortly.',code:'CF_TIMEOUT',retryable:true});
 failure=new CodeforcesError('SQLITE_PRIVATE',{code:'CF_REJECTED',retryable:false});
 assert.doesNotMatch(JSON.stringify((await plan()).data),/SQLITE_PRIVATE/);
});
test('stale practice warnings hide unexpected failures',async t=>{
 let now=1000;
 const cf={profile:async()=>{if(now>1000)throw Object.assign(Error('SQLITE_PRIVATE'),{retryable:true});return {handle:'Alice'};},catalog:async()=>demoCatalog,history:async()=>[]};
 const {request}=await fixture(t,{cf,now:()=>now});
 assert.equal((await request('/practice/Alice')).status,200);
 now+=601;
 const {data}=await request('/practice/Alice');
 assert.equal(data.stale,true);assert.equal(data.cacheWarning,unexpected);
});
test('start failures, room state, legacy replay events and socket errors are sanitized',async t=>{
 const {request,arena,url}=await fixture(t,{cf:{catalog:async()=>{throw Error('SQLITE_PRIVATE');}}});
 const {data:a}=await request('/rooms',{handle:'Alice'});
 const path='/rooms/'+a.room.code,auth={Authorization:'Bearer '+a.token};
 await request(path+'/join',{handle:'Bob'});
 const start=await request(path+'/start',{token:a.token});
 assert.equal(start.status,500);assert.deepEqual(start.data,{error:unexpected});
 assert.equal((await request(path,undefined,auth)).data.error,unexpected);
 const r=arena.store.get(a.room.code);
 assert.equal(arena.store.events(r.code).at(-1).details.message,unexpected);
 delete r.safeError;r.error='SQLITE_PRIVATE';r.status='finished';
 arena.store.save(r,'sync-failed',{message:r.error});
 assert.equal((await request(path,undefined,auth)).data.error,unexpected);
 const replay=await request(path+'/replay',undefined,auth);
 assert.equal(replay.status,200);assert.equal(replay.data.events.at(-1).details.message,unexpected);
 assert.equal(arena.store.events(r.code).at(-1).details.message,'SQLITE_PRIVATE');
 const socket=io(url,{reconnection:false});t.after(()=>socket.disconnect());await once(socket,'connect');
 arena.db.prepare('UPDATE rooms SET data=? WHERE code=?').run('SQLITE_PRIVATE',r.code);
 assert.deepEqual(await socket.timeout(3000).emitWithAck('subscribe',{code:r.code,token:a.token}),{error:unexpected});
});

test('selection and practice reject malformed catalog and history indexes before URL creation',()=>{
 const valid=['A','b2','C7z9'],invalid=['','1','A1234','A/B','B?x','A#','..',' A',1,null,['A']];
 const catalog=[...valid,...invalid].map((index,i)=>({...demoCatalog[0],name:'Problem '+i,index,contestId:i+1}));
 const history=catalog.map((problem,id)=>({id,problem,creationTimeSeconds:900,verdict:'WRONG_ANSWER'}));
 assert.deepEqual(eligibleCatalog(catalog,[],800,1200).map(p=>p.index),valid);
 const plan=practicePlan(catalog,history,{rating:900,now:1000});
 assert.equal(plan.attempted,valid.length);
 for(const picks of [selectProblems(catalog,[],800,1200,3),plan.recommendations]){
   assert.deepEqual(picks.map(p=>p.url).sort(),valid.map((index,i)=>'https://codeforces.com/problemset/problem/'+(i+1)+'/'+index));
 }
});

test('eight-character room codes retry collisions and legacy rooms still accept joins and authorized reads',async t=>{
 const {arena,request}=await fixture(t);
 const exists=arena.store.exists,attempts=[];
 arena.store.exists=code=>{attempts.push(code);return attempts.length===1||exists(code);};
 const {data:a}=await request('/rooms',{handle:'Alice'});
 assert.equal(attempts.length,2);
 for(const code of attempts)assert.match(code,/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
 assert.equal(a.room.code,attempts[1]);
 const legacy={...arena.store.get(a.room.code),revision:0,code:'A01B2C'};
 arena.store.save(legacy,'created');
 for(const code of [legacy.code,a.room.code]){
   const path='/rooms/'+code;
   assert.equal((await request(path+'/join',{handle:'Bob'})).status,200);
   assert.equal((await request(path)).status,403);
   const invite=await request(path+'/spectator',{token:a.token});
   assert.equal((await request(path,undefined,{Authorization:'Bearer '+invite.data.token})).data.spectator,true);
 }
});
test('unavailable joins have identical status and body for missing, invalid, demo, full and started rooms',async t=>{
 const {request}=await fixture(t,{cf:{catalog:async()=>demoCatalog,history:async()=>[]}});
 const create=async body=> (await request('/rooms',body)).data;
 const full=await create({handle:'Alice'}),active=await create({handle:'Alice'}),demo=await create({demo:true});
 const join=(code,handle)=>request('/rooms/'+code+'/join',{handle});
 for(const name of ['Bob','Carl','Dave'])assert.equal((await join(full.room.code,name)).status,200);
 await join(active.room.code,'Bob');
 assert.equal((await request('/rooms/'+active.room.code+'/start',{token:active.token})).status,200);
 for(const code of ['ABC123','INVALID0',demo.room.code,full.room.code,active.room.code]){
   const r=await join(code,'Emily');assert.equal(r.status,404);assert.deepEqual(r.data,{error:'Room unavailable.'});
 }
});
test('21st join per IP is limited across codes, resets after 60 seconds',async t=>{
 let now=1000;
 const {request}=await fixture(t,{now:()=>now},{TRUST_PROXY:'1'});
 const join=(n,i)=>request('/rooms/'+String(i).padStart(6,'0')+'/join',{handle:'Alice'},ip(n));
 for(let i=0;i<20;i++)assert.equal((await join(1,i)).status,404);
 assert.equal((await join(1,20)).status,429);
 assert.equal((await join(2,20)).status,404);
 assert.equal((await request('/health',undefined,ip(1))).status,200);
 now+=60;assert.equal((await join(1,21)).status,404);
});

const range='/practice/Alice?mode=range&min=1200&max=1600&count=10&source=all&unsolved=1&order=random';
const pool=Array.from({length:18},(_,i)=>({contestId:900000+i,index:'A',name:'Fixture '+i,type:'PROGRAMMING',tags:[i%2?'math':'dp'],rating:1100+100*(i%7)}));
const row=({contestId,index,rating})=>({contestId,index,rating});

test('search reads fresh cache only, ranks exact IDs first and exposes public fields',async t=>{
 let time=0,calls=0;
 const problems=[{...pool[1],name:'4A title'}, {...pool[2],contestId:4}, {...pool[3],index:'A/'}, {...pool[4],contestId:50}];
 const cf=makeCF(async url=>{
   calls++;
   return {ok:true,json:async()=>({status:'OK',result:url.includes('contest.list')?problems.slice(0,3).map(p=>({id:p.contestId,phase:'FINISHED'})):{problems}})};
 },{now:()=>time,interval:0});
 const {request}=await fixture(t,{cf});
 const search=q=>request('/problems/search?q='+q);
 assert.deepEqual((await search('')).data,[]);
 assert.equal((await search('4A')).status,503);
 assert.equal(calls,0);
 await cf.catalog();
 for(const q of ['4A','4/a','4a&limit=1']){
   const {data}=await search(q);
   assert.deepEqual(data[0],{id:'4/A',name:'Fixture 2',rating:1300,tags:['dp'],url:'https://codeforces.com/problemset/problem/4/A'});
   if(q.includes('limit'))assert.equal(data.length,1);
 }
 assert.deepEqual((await search('tiTLe')).data.map(p=>p.name),['4A title']);
 assert.deepEqual((await search('fixture')).data.map(p=>p.id),['4/A']);
 for(const q of ['x'.repeat(61),'a&q=b','a&limit=21','a&limit=0','a&limit=1e1','a&limit=1&limit=2'])assert.equal((await search(q)).status,400);
 time=3600000;
 assert.equal((await search('4A')).status,503);
 assert.equal(calls,2);
});
test('partial search orders exact IDs, contest indices, longer IDs and name matches without fetching',async t=>{
 const problems=[
   {...pool[0],name:'1850A title'},
   {...pool[1],contestId:18501},
   ...['B','A2','A1','A'].map(index=>({...pool[2],contestId:1850,index}))
 ];
 const {request}=await fixture(t,{cf:{cachedCatalog:()=>problems}});
 async function ids(query){
   const r=await request('/problems/search?q='+query);
   assert.equal(r.status,200);
   return r.data.map(p=>p.id);
 }
 const indices=['1850/A','1850/A1','1850/A2','1850/B'];
 assert.deepEqual(await ids('1850'),[...indices,'18501/A','900000/A']);
 assert.deepEqual(await ids('1850/'),indices);
 assert.deepEqual(await ids('1850a'),[...indices.slice(0,3),'900000/A']);
 assert.deepEqual(await ids('1850/A&limit=2'),indices.slice(0,2));
 assert.deepEqual(await ids('1850&limit=1'),['1850/A']);
});
test('range shares ten-minute history with plans, excludes accepted aliases and bypasses user.status when unchecked',async t=>{
 const calls=[];
 const cf=makeCF(async url=>{
   const method=new URL(url).pathname.split('/').pop();
   calls.push(method);
   const result={'problemset.problems':{problems:pool},'contest.list':pool.map(p=>({id:p.contestId,phase:'FINISHED'})),
     'user.info':[{handle:'Alice',rating:1400}],'user.status':[{id:1,creationTimeSeconds:500,verdict:'OK',problem:{...pool[1],contestId:999999}}]}[method];
   return {ok:true,json:async()=>({status:'OK',result})};
 },{interval:0});
 let time=1000;
 const {request}=await fixture(t,{cf,now:()=>time});
 const off=range.replace('unsolved=1','unsolved=0').replace('random','easiest');
 assert.equal((await request(off)).data.recommendations[0].name,pool[1].name);
 assert.deepEqual(calls,['problemset.problems','contest.list']);
 assert.equal((await request('/practice/Alice')).status,200);
 const {recommendations:r}= (await request(range)).data;
 assert.equal(new Set(r.map(p=>p.name)).size,10);
 assert.ok(r.every(p=>p.rating>=1200&&p.rating<=1600&&p.source==='all'&&p.name!==pool[1].name));
 assert.equal(calls.filter(m=>m==='user.status').length,1);
 time+=600;
 assert.equal((await request(range)).status,200);
 assert.equal(calls.filter(m=>m==='user.status').length,2);
 assert.equal((await request(range+'&tags=dp')).data.recommendations.every(p=>p.tags.includes('dp')),true);
});
test('range rejects malformed inputs, repeated keys and unlisted tags before history',async t=>{
 const {request}=await fixture(t,{cf:{catalog:async()=>pool}},{TRUST_PROXY:'1'});
 let n=0;
 for(const [key,values] of Object.entries({min:['1700','1199','700','+800','1e3','01200'],max:['3600','1500.0'],count:['0','500','2x'],source:['x'],order:['other'],unsolved:['true','2'],mode:['other']})){
   for(const value of values)assert.equal((await request(range.replace(new RegExp(key+'=[^&]+'),key+'='+value),undefined,ip(++n))).status,400);
 }
 for(const suffix of ['count=1','tags=unknown','tags=dp,dp','tags=dp,math,graphs,strings','tags='+ 'a'.repeat(31),'tags=dp&tags=math','extra=x'])assert.equal((await request(range+'&'+suffix,undefined,ip(++n))).status,400);
});
test('range uses practice bucket and busy guard, releases after failed history',async t=>{
 let reject,start;
 const started=new Promise(r=>start=r);
 const {request}=await fixture(t,{cf:{catalog:async()=>pool,history:()=>new Promise((_,r)=>{reject=r;start()})}});
 const first=request(range);await started;
 assert.equal((await request(range)).status,409);
 reject(new CodeforcesError('Try later'));
 assert.equal((await first).status,503);
 const off=range.replace('unsolved=1','unsolved=0');
 for(let i=0;i<10;i++)assert.equal((await request(off)).status,200);
 assert.equal((await request(off)).status,429);
});
test('sheet read once at startup, skips unknown IDs and uses catalog metadata',async t=>{
 const warn=t.mock.method(console,'warn',()=>{});
 let reads=0;
 const readSheet=path=>{
   reads++;assert.match(path,/data\/tle_cp31\.json$/);
   return JSON.stringify([{...row(pool[1]),rating:800},row(pool[6]),{...row(pool[2]),contestId:999999}]);
 };
 const {request}=await fixture(t,{readSheet,cf:{catalog:async()=>pool,history:async()=>[]}},{ENABLE_TLE_SHEET:undefined});
 assert.equal(reads,1);
 assert.deepEqual((await request('/practice/sources')).data,{tle:true});
 for(let i=0;i<2;i++){
   const {recommendations}= (await request(range.replace('source=all','source=tle'))).data;
   assert.deepEqual(recommendations,[{id:'900001/A',name:'Fixture 1',rating:1200,tags:['math'],url:'https://codeforces.com/problemset/problem/900001/A',source:'tle'}]);
 }
 assert.equal(warn.mock.callCount(),1);assert.equal(reads,1);
});
for(const reason of ['missing','disabled','catalog export','bad index','bad rating','duplicate','extra field','invalid JSON']){
 test('sheet unavailable when '+reason,async t=>{
   t.mock.method(console,'warn',()=>{});
   let reads=0;
   const readSheet=()=>{
     reads++;
     if(reason==='missing')throw Object.assign(Error(),{code:'ENOENT'});
     const good=row(pool[1]);
     if(reason==='invalid JSON')return '{';
     return JSON.stringify({'catalog export':{status:'OK',result:{problems:pool}},'bad index':[{...good,index:'A/'}],'bad rating':[{...good,rating:'800'}],duplicate:[good,good],'extra field':[pool[1]]}[reason]||[good]);
   };
   const {request}=await fixture(t,{readSheet},{ENABLE_TLE_SHEET:reason==='disabled'?'false':undefined});
   assert.deepEqual((await request('/practice/sources')).data,{tle:false});
   const r=await request(range.replace('source=all','source=tle'));
   assert.equal(r.status,404);assert.equal(r.data.error,'source unavailable');
   assert.equal(reads,reason==='disabled'?0:1);
 });
}
