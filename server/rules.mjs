export const key = p => `${p.contestId}/${p.index}`;
export function selectProblems(catalog, submissions, min, max, count, rng=Math.random) {
  const solved = new Set(submissions.flat().filter(s=>s.verdict==='OK').map(s=>key(s.problem)));
  const pool = [...new Map(catalog.filter(p=>p.contestId && p.index && p.type==='PROGRAMMING' && p.rating>=min && p.rating<=max && !solved.has(key(p))).map(p=>[key(p),p])).values()];
  if(pool.length<count) throw Error('Not enough mutually unsolved problems in this range.');
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(rng()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]];}
  return pool.slice(0,count).sort((a,b)=>a.rating-b.rating).map(p=>({id:key(p),name:p.name,rating:p.rating,points:p.rating-min+100,url:`https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`}));
}
export function score(room, history) {
  const rows=room.players.map(p=>({handle:p.handle,points:0,solves:0,last:null}));
  const claims=room.problems.map(p=>{
    const valid=history.filter(s=>s.problem===p.id && s.time>=room.start && s.time<room.end && rows.some(r=>r.handle===s.handle));
    const accepted=valid.filter(s=>s.verdict==='OK').sort((a,b)=>a.time-b.time||a.id-b.id);
    const candidates=room.mode==='lockout'?accepted.slice(0,1):accepted.filter((s,i,a)=>a.findIndex(x=>x.handle===s.handle)===i);
    const pending=valid.some(s=>!s.verdict||s.verdict==='TESTING');
    // Hold a result if an earlier submission is still being judged; scores are recomputed on every sync.
    const winners=candidates.filter(s=>!valid.some(t=>(!t.verdict||t.verdict==='TESTING')&&(room.mode==='lockout'||t.handle===s.handle)&&(t.time<s.time||t.time===s.time&&t.id<s.id)));
    for(const s of winners){const row=rows.find(r=>r.handle===s.handle);row.points+=p.points;row.solves++;row.last=Math.max(row.last??0,s.time);}
    return {...p,claims:winners.map(s=>({handle:s.handle,time:s.time})),pending};
  });
  rows.sort((a,b)=>b.points-a.points||(a.last??Infinity)-(b.last??Infinity)||a.handle.localeCompare(b.handle));
  return {claims,rows};
}
