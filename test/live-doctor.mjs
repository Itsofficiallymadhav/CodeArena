// Read-only diagnostic uses the exact production client and no local listener.
import {makeCF} from '../server/cf.mjs';
import {practicePlan} from '../server/planner.mjs';
const handle=process.argv[2];
if(!handle||! /^[A-Za-z0-9_.-]{3,24}$/.test(handle)){console.error('Usage: npm run doctor:live -- PUBLIC_CODEFORCES_HANDLE');process.exit(2);}
const cf=makeCF(fetch,{retries:1});let stage='profile';
try{
 const profile=await cf.profile(handle);
 stage='catalog';const catalog=await cf.catalog();
 stage='history';const history=await cf.history(profile.handle);
 const plan=practicePlan(catalog,history,{rating:profile.rating??1200});
 console.log(JSON.stringify({ok:true,handle:profile.handle,finishedContestProblems:catalog.length,publicSubmissions:history.length,recommendations:plan.recommendations.length,source:'Official Codeforces public API',metrics:cf.metrics()},null,2));
}catch(e){console.error(JSON.stringify({ok:false,stage,code:e.code||'UNKNOWN',message:e.message,metrics:cf.metrics()},null,2));process.exitCode=1;}
