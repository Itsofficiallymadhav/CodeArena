import {eligibleCatalog,key,pendingVerdict} from './rules.mjs';
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
export function practicePlan(catalog,history,{rating=1200,count=6,now=Date.now()/1000,days=90}={}){
 const recent=history.filter(s=>s.creationTimeSeconds>=now-days*86400&&!pendingVerdict(s.verdict)&&s.problem?.rating);
 const grouped=new Map();
 for(const s of recent){
   const id=key(s.problem),p=grouped.get(id)||{problem:s.problem,attempts:0,accepted:false,last:0};
   p.attempts++;p.accepted ||= s.verdict==='OK';p.last=Math.max(p.last,s.creationTimeSeconds);grouped.set(id,p);
 }
 const topics=new Map();
 for(const p of grouped.values()){
   for(const tag of p.problem.tags||[]){
     if(tag.startsWith('*'))continue;
     const t=topics.get(tag)||{tag,attempted:0,solved:0,attempts:0,weightedSolved:0,weightedTotal:0};
     const w=Math.pow(.5,Math.max(0,now-p.last)/(30*86400));
     t.attempted++;t.solved+=Number(p.accepted);t.attempts+=p.attempts;t.weightedTotal+=w;t.weightedSolved+=w*Number(p.accepted);topics.set(tag,t);
   }
 }
 // Beta(2,2) smoothing avoids overreacting to a single wrong answer.
 const strengths=[...topics.values()].map(t=>({tag:t.tag,attempted:t.attempted,solved:t.solved,attempts:t.attempts,mastery:Math.round(100*(t.weightedSolved+2)/(t.weightedTotal+4))})).sort((a,b)=>a.mastery-b.mastery||b.attempted-a.attempted||a.tag.localeCompare(b.tag));
 const focus=strengths.filter(t=>t.attempted>=2).slice(0,4);
 const pool=eligibleCatalog(catalog,[history],clamp(rating-200,800,3500),clamp(rating+400,800,3500));
 const recommendations=[],used=new Set(),tagCount=new Map(),prior=new Set(grouped.keys());
 for(let i=0;i<count;i++){
   const target=clamp(rating+(i<2?-100:i<count-2?100:300),800,3500);
   const options=pool.filter(p=>!used.has(p.name.toLowerCase()));
   if(!options.length)break;
   const rank=p=>{
     const matches=focus.filter(t=>p.tags?.includes(t.tag));
     const weakness=matches.reduce((sum,t)=>sum+(100-t.mastery)/100,0);
     const repeat=(p.tags||[]).reduce((sum,t)=>sum+(tagCount.get(t)||0),0);
     return Math.abs(p.rating-target)/100-weakness*1.15+repeat*.35+(prior.has(key(p))?.25:0);
   };
   const p=options.map(p=>({p,value:rank(p)})).sort((a,b)=>a.value-b.value||key(a.p).localeCompare(key(b.p)))[0].p;
   const tags=(p.tags||[]).filter(t=>!t.startsWith('*')),focusTag=focus.find(t=>tags.includes(t.tag))?.tag;
   used.add(p.name.toLowerCase());tags.forEach(t=>tagCount.set(t,(tagCount.get(t)||0)+1));
   recommendations.push({id:key(p),name:p.name,rating:p.rating,tags,url:`https://codeforces.com/problemset/problem/${key(p)}`,level:i<2?'Warm-up':i<count-2?'Focus':'Stretch',reason:focusTag?`Practice ${focusTag}, a lower-confidence topic in your recent history.`:`A varied problem near the ${target} target rating.`});
 }
 const problems=[...grouped.values()],accepted=problems.filter(p=>p.accepted).length;
 return {windowDays:days,profileRating:rating,attempts:recent.length,attempted:problems.length,solved:accepted,topics:strengths.slice(0,16),recommendations,generatedAt:Math.floor(now)};
}
