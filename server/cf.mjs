import {setTimeout as delay} from 'node:timers/promises';
export function makeCF(fetcher=fetch,{interval=2100,timeout=15000,queueLimit=64,retries=2,now=Date.now,wait=delay}={}) {
  let tail=Promise.resolve(),next=0,catalogCache=null,catalogFlight=null;const inflight=new Map();
  const stats={requests:0,retries:0,coalesced:0,cacheHits:0,failures:0};
  function request(method,params={}){
    const url='https://codeforces.com/api/'+method+'?'+new URLSearchParams(params);
    if(inflight.has(url)){stats.coalesced++;return inflight.get(url);}
    if(inflight.size>=queueLimit)return Promise.reject(Error('Codeforces queue is busy. Try again shortly.'));
    const job=tail.then(async()=>{
      for(let attempt=0;;attempt++){
        await wait(Math.max(0,next-now()));next=now()+interval;stats.requests++;
        try{
          const r=await fetcher(url,{signal:AbortSignal.timeout(timeout)});
          if(!r.ok)throw Object.assign(Error('Codeforces HTTP '+r.status),{retryable:r.status===429||r.status>=500});
          const data=await r.json();
          if(data.status!=='OK')throw Object.assign(Error(data.comment||'Codeforces API rejected request'),{retryable:/limit|temporar/i.test(data.comment||'')});
          return data.result;
        }catch(e){
          if(attempt>=retries||e.retryable===false){stats.failures++;throw e;}
          stats.retries++;next=Math.max(next,now()+interval*2**(attempt+1));
        }
      }
    });
    tail=job.catch(()=>{});inflight.set(url,job);
    job.then(()=>inflight.delete(url),()=>inflight.delete(url));return job;
  }
  return {
    metrics:()=>({...stats,queued:inflight.size}),
    async catalog(){
      if(catalogCache&&now()-catalogCache.at<3600000){stats.cacheHits++;return catalogCache.data;}
      if(catalogFlight){stats.coalesced++;return catalogFlight;}
      catalogFlight=(async()=>{
        const [{problems},contests]=await Promise.all([request('problemset.problems'),request('contest.list')]);
        const finished=new Set(contests.filter(c=>c.phase==='FINISHED').map(c=>c.id));
        const data=problems.filter(p=>finished.has(p.contestId));catalogCache={data,at:now()};return data;
      })();
      try{return await catalogFlight;}finally{catalogFlight=null;}
    },
    async profile(handle){const [u]=await request('user.info',{handles:handle,checkHistoricHandles:'false'});if(!u)throw Error('Codeforces handle not found');return {handle:u.handle,rating:u.rating??null,rank:u.rank??null,organization:u.organization??''};},
    async history(handle,since=0){
      const all=new Map();
      for(let from=1;from<=100001;from+=1000){
        const page=await request('user.status',{handle,from:String(from),count:'1000'});
        if(!Array.isArray(page))throw Error('Invalid submission history from Codeforces');
        for(const s of page)if(s.creationTimeSeconds>=since)all.set(s.id,s);
        if(page.length<1000||page.some(s=>s.creationTimeSeconds<since))return [...all.values()];
      }
      throw Error('Submission history exceeds safe limit; cannot guarantee a fair result.');
    }
  };
}
