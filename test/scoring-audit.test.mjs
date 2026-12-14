import {test} from 'node:test';
import assert from 'node:assert/strict';
import {practicePlan} from '../server/planner.mjs';
import {score,replay,elo} from '../server/rules.mjs';
const now=1800000000,day=86400;
const problem=(contestId,tags)=>({contestId,index:'A',name:'Problem '+contestId,rating:1000,type:'PROGRAMMING',tags});
const submission=(id,p,verdict,time=now)=>({id,problem:p,verdict,creationTimeSeconds:time});
test('topic percentages match observed solves, including the reported 0/1 and 1/1 cases',()=>{
 const a=problem(1,['data structures']),b=problem(2,['dfs and similar']),c=problem(3,['dp']),d=problem(4,['dp','strings','strings']),e=problem(5,['strings']);
 const history=[submission(1,a,'WRONG_ANSWER'),submission(2,a,'WRONG_ANSWER'),submission(3,b,'OK'),submission(4,c,'OK'),submission(5,d,'OK'),submission(6,e,'WRONG_ANSWER'),submission(6,e,'WRONG_ANSWER'),submission(7,e,'TESTING'),submission(8,e,'OK',now+1),submission(9,e,'OK',now-91*day)];
 const plan=practicePlan([],history,{now});
 assert.equal(plan.attempts,6);assert.equal(plan.attempted,5);assert.equal(plan.solved,3);
 const actual=Object.fromEntries(plan.topics.map(t=>[t.tag,[t.solved,t.attempted,t.attempts,t.solveRate]]));
 assert.deepEqual(actual,{'data structures':[0,1,2,0],'dfs and similar':[1,1,1,100],dp:[2,2,2,100],strings:[1,2,2,50]});
 assert.equal(plan.topics.find(t=>t.tag==='dfs and similar').mastery,60);
 assert.equal(plan.topics.find(t=>t.tag==='data structures').mastery,40);
});
test('training confidence changes with recency but observed solve rate does not',()=>{
 const p=problem(1,['math']);
 const fresh=practicePlan([],[submission(1,p,'OK')],{now}).topics[0],older=practicePlan([],[submission(1,p,'OK',now-60*day)],{now}).topics[0];
 assert.equal(fresh.solveRate,100);assert.equal(older.solveRate,100);assert.ok(fresh.mastery>older.mastery);
});
test('classic and lockout score, attempts, ties and replay reconcile exactly',()=>{
 const players=[{handle:'Alice'},{handle:'Bob'}],problems=[{id:'1/A',name:'A',points:100},{id:'2/A',name:'B',points:300}],room={players,problems,start:100,end:200};
 const s=(id,handle,problem,time,verdict='OK')=>({id,handle,problem,time,verdict});
 const events=[s(1,'Alice','1/A',101,'WRONG_ANSWER'),s(2,'Bob','1/A',102),s(3,'Alice','1/A',103),s(4,'Alice','2/A',104),s(5,'Bob','2/A',105),s(6,'Alice','2/A',106),s(7,'Bob','2/A',200),s(8,'Bob','2/A',NaN),s(9,'Bob','3/A',106),s(10,'Eve','1/A',101),s(4,'Alice','2/A',104)];
 for(const mode of ['classic','lockout']){
  const r={...room,mode},out=score(r,events),byPlayer=Object.fromEntries(out.rows.map(p=>[p.handle,p]));
  assert.equal(byPlayer.Alice.points,mode==='classic'?400:300);assert.equal(byPlayer.Bob.points,mode==='classic'?400:100);
  assert.equal(byPlayer.Alice.attempts,4);assert.equal(byPlayer.Alice.accepted,3);assert.equal(byPlayer.Bob.attempts,2);
  assert.equal(out.rows[0].handle,'Alice');
  const rep=replay(r,events);assert.equal(rep.totalAttempts,6);assert.equal(rep.totalClaims,mode==='classic'?4:2);assert.equal(rep.players[0].accuracy,75);
  assert.deepEqual(rep.frames.at(-1).points,{Alice:byPlayer.Alice.points,Bob:byPlayer.Bob.points});
  assert.deepEqual(score(r,events.slice().reverse()),out);
 }
});
test('Elo updates are zero-sum, including expected wins, upsets and draws',()=>{
 for(const a of [800,1200,1600,2400])for(const b of [800,1200,1600,2400])for(const outcome of [0,.5,1]){
  const [x,y]=elo(a,b,outcome);assert.equal(x+y,a+b);assert.ok(Math.abs(x-a)<=32);assert.ok(Number.isInteger(x)&&Number.isInteger(y));if(outcome===1)assert.ok(x>=a);if(outcome===0)assert.ok(x<=a);
 }
 assert.deepEqual(elo(1200,1200,1),[1216,1184]);assert.deepEqual(elo(1200,1200,.5),[1200,1200]);assert.deepEqual(elo(1600,1200,.5),[1587,1213]);
});
