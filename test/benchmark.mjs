import {createArena} from '../server/index.mjs';
import {io} from 'socket.io-client';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'arena-bench-'));
const arena=createArena({file:join(dir,'bench.sqlite'),syncInterval:60000,rateLimit:10000});
const roomCount=10,clientsPerRoom=10,sockets=[],rooms=[],waiters=new Map(),samples=[];
let deliveries=0,unexpected=0,updates=0;
const req=async(path,body)=>{const r=await fetch(url+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error(await r.text());return r.json()};
let url;
try{
 await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));url='http://127.0.0.1:'+arena.server.address().port;
 for(let i=0;i<roomCount;i++){
   const a=await req('/rooms',{demo:true,count:8,mode:'classic'}),r=await req('/rooms/'+a.room.code+'/start',{token:a.token});
   rooms.push({a,r,clients:[],expected:Object.fromEntries(r.players.map(p=>[p.handle,{points:0,solves:0}]))});
 }
 await Promise.all(rooms.flatMap(({a,clients})=>Array.from({length:clientsPerRoom},async()=>{
   const s=io(url,{transports:['websocket']});sockets.push(s);clients.push(s);await once(s,'connect');
   const ack=await new Promise(res=>s.emit('subscribe',{code:a.room.code,token:a.token},res));assert.equal(ack.room.code,a.room.code);
   s.on('room',r=>{
     if(r.code!==a.room.code){unexpected++;return;}
     const waiter=waiters.get(s.id);
     if(!waiter||r.revision!==waiter.revision){unexpected++;return;}
     const actual=Object.fromEntries(r.leaderboard.map(p=>[p.handle,{points:p.points,solves:p.solves}]));
     if(JSON.stringify(Object.entries(actual).sort())!==JSON.stringify(Object.entries(waiter.expected).sort())){unexpected++;return;}
     samples.push(performance.now()-waiter.start);deliveries++;waiters.delete(s.id);waiter.resolve();
   });
 })));
 const wallStart=performance.now();
 // Ten independent room writes launched concurrently per wave; wait for every intended subscriber.
 for(let i=0;i<8;i++)for(let j=0;j<2;j++){
   await Promise.all(rooms.map(async ({a,r,clients,expected})=>{
     const handle=r.players[j].handle;
     expected[handle].points+=r.problems[i].points;expected[handle].solves++;
     const start=performance.now(),revision=r.revision+1;
     const events=clients.map(s=>new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>reject(Error('Missing socket delivery')),5000);
       waiters.set(s.id,{start,revision,expected,resolve:()=>{clearTimeout(timer);resolve();}});
     }));
     const response=await req('/rooms/'+a.room.code+'/simulate',{token:a.token,problem:r.problems[i].id,handle:r.players[j].handle});
     assert.equal(response.revision,revision);
     assert.deepEqual(Object.fromEntries(response.leaderboard.map(p=>[p.handle,{points:p.points,solves:p.solves}])),expected);
     r.revision=response.revision;updates++;
     await Promise.all(events);
   }));
 }
 const wall=performance.now()-wallStart;samples.sort((a,b)=>a-b);
 const percentile=p=>+samples[Math.min(samples.length-1,Math.ceil(samples.length*p)-1)].toFixed(3);
 const expected=roomCount*clientsPerRoom*16;assert.equal(deliveries,expected);assert.equal(unexpected,0);
 const rows=arena.db.prepare('SELECT COUNT(*) AS n FROM submissions').get().n;assert.equal(rows,updates);
 for(const s of sockets)s.disconnect();
 for(const {a,expected} of rooms){
   const finished=await req('/rooms/'+a.room.code+'/finish-demo',{token:a.token});assert.equal(finished.status,'finished');
   const replay=await fetch(url+'/api/rooms/'+a.room.code+'/replay',{headers:{Authorization:'Bearer '+a.token}}).then(r=>{assert.ok(r.ok);return r.json()});
   assert.deepEqual(replay.frames.at(-1).points,Object.fromEntries(Object.entries(expected).map(([h,p])=>[h,p.points])));
   assert.equal(replay.totalClaims,16);assert.equal(replay.totalAttempts,16);
 }
 console.log(JSON.stringify({scoreChecks:deliveries+updates,verifiedReplays:rooms.length,rooms:roomCount,connections:sockets.length,scoreUpdates:updates,expectedDeliveries:expected,deliveries,unexpectedDeliveries:unexpected,persistedSubmissions:rows,p50_ms:percentile(.5),p95_ms:percentile(.95),p99_ms:percentile(.99),max_ms:percentile(1),wall_ms:+wall.toFixed(2),updates_per_second:+(updates/(wall/1000)).toFixed(1),environment:'local loopback; on-disk SQLite WAL; ten simultaneous HTTP score writes per wave; simulated verdicts; no external API in benchmark'},null,2));
}finally{for(const s of sockets)s.disconnect();arena.close();rmSync(dir,{recursive:true,force:true})}
