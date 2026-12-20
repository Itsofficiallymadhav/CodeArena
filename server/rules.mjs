// All ranking and allocation logic is pure and independent of HTTP or persistence.
export const key = p => `${p.contestId}/${p.index}`;
const nameKey = p => (p.name||'').trim().toLowerCase();
export const pendingVerdict = v => !v || ['TESTING','SUBMITTED','RUNNING','QUEUED'].includes(v);
export const validProblemIndex=p=>typeof p?.index==='string'&&/^[A-Za-z][A-Za-z0-9]{0,3}$/.test(p.index);
export const eligibleCatalog=(catalog,submissions,min,max)=>{
  const solved=submissions.flat().filter(s=>s.verdict==='OK').map(s=>s.problem);
  const ids=new Set(solved.map(key)), names=new Set(solved.map(nameKey).filter(Boolean));
  const seen=new Set(), result=[];
  for(const p of catalog){
    if(!Number.isInteger(p.contestId)||!validProblemIndex(p)||p.type!=='PROGRAMMING'||!Number.isInteger(p.rating)||p.rating<min||p.rating>max||ids.has(key(p))||names.has(nameKey(p))||seen.has(key(p)))continue;
    result.push(p);seen.add(key(p));
  }
  return result;
};
export function selectProblems(catalog,submissions,min,max,count,rng=Math.random,focusTags=[]) {
  const pool=eligibleCatalog(catalog,submissions,min,max),selected=[],usedNames=new Set(),usedTags=new Map();
  // Sample a ladder across the requested rating band, encouraging diversity without leaking hints.
  for(let i=0;i<count;i++){
    const target=min+(max-min)*i/Math.max(1,count-1);
    const candidates=pool.filter(p=>!usedNames.has(nameKey(p))&&(!focusTags.length||focusTags.some(t=>p.tags?.includes(t))));
    if(!candidates.length)throw Error('Not enough mutually unsolved problems in this range or topic filter.');
    const value=p=>Math.abs(p.rating-target)/100+((p.tags||[]).reduce((sum,t)=>sum+(usedTags.get(t)||0),0))*.28+rng()*.35;
    // Compute random jitter once, not inside the sorting comparator.
    const best=candidates.map(p=>({p,cost:value(p)})).sort((a,b)=>a.cost-b.cost||key(a.p).localeCompare(key(b.p)))[0].p;
    selected.push(best);usedNames.add(nameKey(best));for(const tag of best.tags||[])usedTags.set(tag,(usedTags.get(tag)||0)+1);
  }
  return selected.sort((a,b)=>a.rating-b.rating).map(p=>({id:key(p),name:p.name,rating:p.rating,points:p.rating-min+100,tags:p.tags||[],url:`https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`}));
}
export function score(room, history) {
  const rows=room.players.map(p=>({handle:p.handle,points:0,solves:0,last:null,attempts:0,accepted:0}));
  const players=new Map(rows.map(r=>[r.handle,r])), byProblem=new Map(room.problems.map(p=>[p.id,[]]));
  const seen=new Set();
  for(const s of history){
    if(!Number.isSafeInteger(s.id)||!Number.isFinite(s.time)||seen.has(s.id)||s.time<room.start||s.time>=room.end||!players.has(s.handle)||!byProblem.has(s.problem))continue;
    seen.add(s.id);byProblem.get(s.problem).push(s);players.get(s.handle).attempts++;
    if(s.verdict==='OK')players.get(s.handle).accepted++;
  }
  const claims=room.problems.map(p=>{
    const valid=byProblem.get(p.id).sort((a,b)=>a.time-b.time||a.id-b.id);
    const pending=valid.some(s=>pendingVerdict(s.verdict));
    const blocked=new Set(),won=new Set(),winners=[];
    let globalBlocked=false;
    for(const s of valid){
      if(pendingVerdict(s.verdict)){blocked.add(s.handle);globalBlocked=true;continue;}
      if(s.verdict!=='OK')continue;
      if(room.mode==='lockout'){
        if(!globalBlocked)winners.push(s);
        break;
      }
      if(!blocked.has(s.handle)&&!won.has(s.handle)){won.add(s.handle);winners.push(s);}
    }
    for(const s of winners){const row=players.get(s.handle);row.points+=p.points;row.solves++;row.last=Math.max(row.last??0,s.time);}
    return {...p,claims:winners.map(s=>({handle:s.handle,time:s.time,id:s.id})),pending,attempts:valid.length};
  });
  const ranking=(a,b)=>b.points-a.points||(a.last??Number.MAX_SAFE_INTEGER)-(b.last??Number.MAX_SAFE_INTEGER);
  rows.sort((a,b)=>ranking(a,b)||a.handle.localeCompare(b.handle));
  rows.forEach((r,i)=>{r.rank=i&&ranking(r,rows[i-1])===0?rows[i-1].rank:i+1;});
  return {claims,rows};
}
// Replay final adjudicated claims ordered by submission time, not poll arrival time.
export function replay(room,history){
  const {claims,rows}=score(room,history),points=Object.fromEntries(room.players.map(p=>[p.handle,0]));
  const events=claims.flatMap(p=>p.claims.map(c=>({...c,problem:p.id,name:p.name,points:p.points}))).sort((a,b)=>a.time-b.time||a.id-b.id);
  const frames=[{at:room.start??0,elapsed:0,points:{...points},event:null}];
  for(const event of events){points[event.handle]+=event.points;frames.push({at:event.time,elapsed:Math.max(0,event.time-room.start),points:{...points},event});}
  const byPlayer=rows.map(r=>({...r,accuracy:r.attempts?Math.round(100*r.accepted/r.attempts):null,firstSolve:events.find(e=>e.handle===r.handle)?.time??null}));
  return {frames,players:byPlayer,totalAttempts:rows.reduce((s,r)=>s+r.attempts,0),totalClaims:events.length};
}
export function elo(a,b,outcome,k=32){
  const expected=1/(1+10**((b-a)/400));
  const delta=Math.round(k*(outcome-expected));return [a+delta,b-delta];
}
