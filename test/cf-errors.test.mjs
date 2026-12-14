import test from 'node:test';
import assert from 'node:assert/strict';
import {makeCF} from '../server/cf.mjs';
const opts={interval:0,retries:0,wait:async()=>{}};
test('DNS failure is actionable and not misreported as an invalid handle',async()=>{
 const cf=makeCF(async()=>{throw new TypeError('fetch failed',{cause:Object.assign(new Error('lookup failed'),{code:'ENOTFOUND'})})},opts);
 await assert.rejects(cf.profile('ExampleUser'),e=>e.code==='CF_DNS'&&e.status===503&&e.retryable&&/DNS/.test(e.message));
 assert.equal(cf.metrics().lastFailure.code,'CF_DNS');
});
test('invalid handles are distinguishable from rate limits and do not retry',async()=>{
 let calls=0;const cf=makeCF(async()=>{calls++;return {ok:false,status:400,json:async()=>({status:'FAILED',comment:'handles: User with handle ExampleUser not found'})}}, {...opts,retries:2});
 await assert.rejects(cf.profile('ExampleUser'),e=>e.code==='CF_HANDLE'&&e.status===404&&!e.retryable);assert.equal(calls,1);
});
test('rate limit honors retry-after, serialized retry and recovery',async()=>{
 let time=0,calls=0;const callTimes=[];
 const cf=makeCF(async()=>{callTimes.push(time);if(++calls===1)return {ok:false,status:429,headers:{get:()=> '5'},json:async()=>({status:'FAILED',comment:'Call limit exceeded'})};return {ok:true,status:200,json:async()=>({status:'OK',result:[{handle:'ExampleUser',rating:1200}]})}}, {interval:2100,retries:1,now:()=>time,wait:async ms=>{time+=ms}});
 assert.equal((await cf.profile('ExampleUser')).rating,1200);assert.ok(callTimes[1]-callTimes[0]>=5000);assert.equal(cf.metrics().retries,1);
});
test('catalog failure is not substituted with demo problems and can recover',async()=>{
 let fail=true,calls=[];const cf=makeCF(async url=>{const method=new URL(url).pathname.split('/').at(-1);calls.push(method);if(fail)throw new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}});return {ok:true,status:200,json:async()=>({status:'OK',result:method==='problemset.problems'?{problems:[{contestId:10,index:'A',name:'Real example'},{contestId:11,index:'A',name:'Unfinished example'}]}:[{id:10,phase:'FINISHED'},{id:11,phase:'CODING'}]})}},opts);
 await assert.rejects(cf.catalog(),e=>e.code==='CF_DNS');assert.deepEqual(calls,['problemset.problems']);
 fail=false;assert.deepEqual(await cf.catalog(),[{contestId:10,index:'A',name:'Real example'}]);
 assert.deepEqual(calls,['problemset.problems','problemset.problems','contest.list']);
});
test('timeout is identified and does not leak a raw fetch failure',async()=>{
 const cf=makeCF(async()=>{throw Object.assign(new Error('timeout'),{name:'TimeoutError'})},opts);await assert.rejects(cf.history('ExampleUser'),e=>e.code==='CF_TIMEOUT'&&e.status===503);
});
