import {createArena} from '../server/index.mjs';
import {io} from 'socket.io-client';
import {once} from 'node:events';
import {performance} from 'node:perf_hooks';
const arena=createArena({file:':memory:'});const sockets=[];
try{
 await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+arena.server.address().port;
 const req=async(path,body)=>{const r=await fetch(url+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});if(!r.ok)throw Error(await r.text());return r.json()};
 const a=await req('/rooms',{demo:true,count:8,mode:'classic'});
 const r=await req('/rooms/'+a.room.code+'/start',{token:a.token});
 for(let i=0;i<20;i++){const s=io(url);sockets.push(s);await once(s,'connect');await new Promise(res=>s.emit('subscribe',{code:a.room.code,token:a.token},res))}
 const samples=[];let deliveries=0;
 for(const p of r.problems){for(const handle of r.players.map(p=>p.handle)){const start=performance.now();const events=sockets.map(s=>once(s,'room').then(()=>{samples.push(performance.now()-start);deliveries++}));await req('/rooms/'+a.room.code+'/simulate',{token:a.token,problem:p.id,handle});await Promise.all(events)}}
 samples.sort((a,b)=>a-b);console.log(JSON.stringify({connections:sockets.length,scoreUpdates:16,deliveries,p50_ms:+samples[Math.floor(samples.length*.5)].toFixed(3),p95_ms:+samples[Math.floor(samples.length*.95)].toFixed(3),environment:'local loopback, in-memory SQLite, 20 subscribed browser-equivalent socket clients'},null,2))
}finally{for(const s of sockets)s.disconnect();arena.close()}
