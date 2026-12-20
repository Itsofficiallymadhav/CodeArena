import {eligibleCatalog,key,pendingVerdict,validProblemIndex} from './rules.mjs';
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
export function practicePlan(catalog,history,{rating=1200,count=6,now=Date.now()/1000,days=90}={}){
 // Count each judged submission once. The displayed solve rate is observed
 // evidence, separate from the confidence-adjusted recommendation signal.
 const seen=new Set();
 const recent=history.filter(s=>{
   if(!Number.isFinite(s.creationTimeSeconds)||s.creationTimeSeconds<now-days*86400||s.creationTimeSeconds>now||pendingVerdict(s.verdict)||!Number.isInteger(s.problem?.rating)||!Number.isInteger(s.problem?.contestId)||!validProblemIndex(s.problem)||seen.has(s.id))return false;
   if(s.id!=null)seen.add(s.id);
   return true;
 });
 const grouped=new Map();
 for(const s of recent){
   const id=key(s.problem),p=grouped.get(id)||{problem:s.problem,attempts:0,accepted:false,last:0};
   p.attempts++;p.accepted ||= s.verdict==='OK';p.last=Math.max(p.last,s.creationTimeSeconds);grouped.set(id,p);
 }
 const topics=new Map();
 for(const p of grouped.values()){
   for(const tag of new Set(p.problem.tags||[])){
     if(tag.startsWith('*'))continue;
     const t=topics.get(tag)||{tag,attempted:0,solved:0,attempts:0,weightedSolved:0,weightedTotal:0};
     const w=Math.pow(.5,Math.max(0,now-p.last)/(30*86400));
     t.attempted++;t.solved+=Number(p.accepted);t.attempts+=p.attempts;t.weightedTotal+=w;t.weightedSolved+=w*Number(p.accepted);topics.set(tag,t);
   }
 }
 // Beta(2,2) smoothing avoids overreacting to a single wrong answer.
 const strengths=[...topics.values()].map(t=>({tag:t.tag,attempted:t.attempted,solved:t.solved,attempts:t.attempts,solveRate:Math.round(100*t.solved/t.attempted),mastery:Math.round(100*(t.weightedSolved+2)/(t.weightedTotal+4))})).sort((a,b)=>a.mastery-b.mastery||b.attempted-a.attempted||a.tag.localeCompare(b.tag));
 const focus=strengths.filter(t=>t.attempted>=2).slice(0,4);
 const pool=eligibleCatalog(catalog,[history],clamp(rating-200,800,3500),clamp(rating+400,800,3500));
 const recommendations=[],used=new Set(),tagCount=new Map(),prior=new Set(grouped.keys());
 for(let i=0;i<count;i++){
   const target=clamp(rating+(i<2?-100:i<count-2?100:300),800,3500);
   const options=pool.filter(p=>!used.has(p.name.trim().toLowerCase()));
   if(!options.length)break;
   const rank=p=>{
     const matches=focus.filter(t=>p.tags?.includes(t.tag));
     const weakness=matches.reduce((sum,t)=>sum+(100-t.mastery)/100,0);
     const repeat=(p.tags||[]).reduce((sum,t)=>sum+(tagCount.get(t)||0),0);
     return Math.abs(p.rating-target)/100-weakness*1.15+repeat*.35+(prior.has(key(p))?.25:0);
   };
   const p=options.map(p=>({p,value:rank(p)})).sort((a,b)=>a.value-b.value||key(a.p).localeCompare(key(b.p)))[0].p;
   const tags=(p.tags||[]).filter(t=>!t.startsWith('*')),focusTag=focus.find(t=>tags.includes(t.tag))?.tag;
   used.add(p.name.trim().toLowerCase());tags.forEach(t=>tagCount.set(t,(tagCount.get(t)||0)+1));
   recommendations.push({id:key(p),name:p.name,rating:p.rating,tags,url:`https://codeforces.com/problemset/problem/${key(p)}`,level:i<2?'Warm-up':i<count-2?'Focus':'Stretch',reason:focusTag?`Practice ${focusTag}, a lower-confidence topic in your recent history.`:`A varied problem near the ${target} target rating.`});
 }
 const problems=[...grouped.values()],accepted=problems.filter(p=>p.accepted).length;
 return {windowDays:days,profileRating:rating,attempts:recent.length,attempted:problems.length,solved:accepted,topics:strengths.slice(0,16),recommendations,generatedAt:Math.floor(now)};
}

export function problemSummary(p){
 const id=key(p);
 return {id,name:p.name,rating:Number.isInteger(p.rating)?p.rating:null,tags:(p.tags||[]).filter(t=>!t.startsWith('*')),url:'https://codeforces.com/problemset/problem/'+id};
}

export function rangePlan(catalog,history,{min,max,count,source,order,unsolved,tags},sheet,rng=Math.random){
 const pool=eligibleCatalog(catalog,unsolved?[history]:[],min,max).filter(p=>
   Number.isSafeInteger(p.contestId)&&p.contestId>0&&(source==='all'||sheet.has(key(p)))&&
   (!tags.length||tags.some(tag=>p.tags?.includes(tag))));
 if(order==='easiest')pool.sort((a,b)=>a.rating-b.rating||key(a).localeCompare(key(b)));
 const names=new Set(),recommendations=[];
 for(let i=0;i<pool.length&&recommendations.length<count;i++){
   if(order==='random'){
     const j=i+Math.floor(rng()*(pool.length-i));
     [pool[i],pool[j]]=[pool[j],pool[i]];
   }
   const p=pool[i],name=p.name.trim().toLowerCase();
   if(names.has(name))continue;
   names.add(name);
   recommendations.push({...problemSummary(p),source});
 }
 return {recommendations};
}
