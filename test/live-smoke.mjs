// Optional, read-only smoke test against public Codeforces data; never submits code.
import {createArena} from '../server/index.mjs';
import {makeCF} from '../server/cf.mjs';
import assert from 'node:assert/strict';
const [first,second]=process.argv.slice(2);
if(!first||!second||first.toLowerCase()===second.toLowerCase())throw Error('Supply two distinct public Codeforces handles.');
const cf=makeCF(),arena=createArena({file:':memory:',cf,syncInterval:60000});
try{
 await new Promise(r=>arena.server.listen(0,'127.0.0.1',r));
 const url='http://127.0.0.1:'+arena.server.address().port;
 const post=async(path,body)=>{const r=await fetch(url+'/api'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Error(data.error);return data;};
 const a=await post('/rooms',{handle:first,min:800,max:1600,count:3,duration:5}),b=await post('/rooms/'+a.room.code+'/join',{handle:second});
 const room=await post('/rooms/'+a.room.code+'/start',{token:a.token});
 assert.equal(room.status,'active');assert.equal(room.players.length,2);assert.equal(room.problems.length,3);assert.equal(room.demo,false);
 await new Promise(r=>setTimeout(r,1100));const sync=await post('/rooms/'+room.code+'/sync',{token:b.token});
 assert.ok(sync.lastSync);assert.equal(sync.error,null);
 console.log(JSON.stringify({liveRoom:true,participants:2,problems:room.problems.length,realSubmissionSync:!!sync.lastSync,api:cf.metrics(),note:'Public read-only API smoke check. No authentic participant submissions were made.'},null,2));
}finally{arena.close()}
