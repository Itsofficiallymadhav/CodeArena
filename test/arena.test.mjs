import {test} from 'node:test';
import assert from 'node:assert/strict';
import {selectProblems,score} from '../server/rules.mjs';
import {createArena} from '../server/index.mjs';
import {io} from 'socket.io-client';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const catalog=Array.from({length:8},(_,i)=>({contestId:1,index:String(i),type:'PROGRAMMING',rating:800+i*100,name:'Problem '+i}));
test('selection excludes prior accepted solves across all players and duplicates',()=>{
 const picks=selectProblems([...catalog,catalog[1]],[[{problem:catalog[0],verdict:'OK'}],[{problem:catalog[2],verdict:'OK'}]],800,1500,6,()=>.2);
 assert.equal(new Set(picks.map(p=>p.id)).size,6);assert.ok(!picks.some(p=>['1/0','1/2'].includes(p.id)));
});
const room={mode:'lockout',start:100,end:200,players:[{handle:'a'},{handle:'b'}],problems:[{id:'1/A',points:100}]};
const sub=(handle,time,id,verdict='OK')=>({handle,time,id,verdict,problem:'1/A'});
test('lockout is deterministic and excludes submissions outside contest window',()=>{
 const r=score(room,[sub('a',99,1),sub('a',200,2),sub('a',140,4),sub('b',130,3)]);
 assert.equal(r.rows[0].handle,'b');assert.equal(r.rows[0].points,100);
});
test('pending earlier submissions prevent premature lockout claims',()=>{
 assert.equal(score(room,[sub('a',120,1,'TESTING'),sub('b',125,2)]).claims[0].claims.length,0);
 assert.equal(score(room,[sub('a',120,1,'WRONG_ANSWER'),sub('b',125,2)]).rows[0].handle,'b');
});
test('classic counts each participant once and resolves same-second ordering',()=>{
 const history=[sub('b',110,4),sub('a',110,3),sub('a',111,5)];
 assert.equal(score(room,history).claims[0].claims[0].handle,'a');
 assert.deepEqual(score({...room,mode:'classic'},history).rows.map(r=>r.points),[100,100]);
});
test('room isolation, host permissions, demo scoring and persistence',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-'));let arena=createArena({file:join(dir,'db.sqlite')});let socket;
 try{
  await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+arena.server.address().port;
  const req=async(path,body,token)=>{const r=await fetch(url+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});return {status:r.status,data:await r.json()}};
  const a=(await req('/rooms',{demo:true})).data,b=(await req('/rooms',{demo:true})).data;
  assert.equal((await req('/rooms/'+a.room.code,undefined,b.token)).status,403);
  assert.equal((await req('/rooms/'+a.room.code+'/start',{token:b.token})).status,403);
  socket=io(url);await once(socket,'connect');
  const subAck=await new Promise(r=>socket.emit('subscribe',{code:a.room.code,token:a.token},r));assert.equal(subAck.room.code,a.room.code);
  const start=await req('/rooms/'+a.room.code+'/start',{token:a.token});assert.equal(start.status,200);
  const event=once(socket,'room');
  const result=await req('/rooms/'+a.room.code+'/simulate',{token:a.token,problem:start.data.problems[0].id,handle:a.handle});assert.equal(result.data.leaderboard[0].solves,1);
  assert.equal((await event)[0].code,a.room.code);
  const finished=await req('/rooms/'+a.room.code+'/finish-demo',{token:a.token});assert.equal(finished.data.status,'finished');
  socket.disconnect();arena.close();arena=createArena({file:join(dir,'db.sqlite')});await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));
  const saved=await fetch('http://127.0.0.1:'+arena.server.address().port+'/api/rooms/'+a.room.code,{headers:{Authorization:'Bearer '+a.token}}).then(r=>r.json());
  assert.equal(saved.status,'finished');assert.equal(saved.leaderboard[0].solves,1);
 }finally{socket?.disconnect();arena.close();rmSync(dir,{recursive:true,force:true})}
});
test('live mode uses external submission history and does not accept simulated solves',async()=>{
 const fake={catalog:async()=>catalog,history:async()=>[]};
 const arena=createArena({file:':memory:',cf:fake});
 try{await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+arena.server.address().port;
 const req=async(path,body)=>{const r=await fetch(url+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()}};
 const a=(await req('/rooms',{handle:'alice'})).data;
 const b=(await req('/rooms/'+a.room.code+'/join',{handle:'bob'})).data;assert.equal(b.room.players.length,2);
 assert.equal((await req('/rooms/'+a.room.code+'/start',{token:b.token})).status,403);
 const started=await req('/rooms/'+a.room.code+'/start',{token:a.token});assert.equal(started.status,200);
 assert.equal((await req('/rooms/'+a.room.code+'/simulate',{token:a.token,problem:started.data.problems[0].id,handle:'alice'})).status,403);
 }finally{arena.close()}
});
