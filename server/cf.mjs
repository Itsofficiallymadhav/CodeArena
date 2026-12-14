import {setTimeout as delay} from 'node:timers/promises';
export function makeCF(fetcher=fetch) {
  let tail=Promise.resolve(), next=0, catalogCache=null;
  const inflight=new Map();
  function request(method,params={}) {
    const url='https://codeforces.com/api/'+method+'?'+new URLSearchParams(params);
    if(inflight.has(url))return inflight.get(url);
    const job=tail.then(async()=>{
      await delay(Math.max(0,next-Date.now()));next=Date.now()+2100;
      const r=await fetcher(url,{signal:AbortSignal.timeout(15000)});
      if(!r.ok)throw Error('Codeforces HTTP '+r.status);
      const data=await r.json();
      if(data.status!=='OK')throw Error(data.comment||'Codeforces API rejected request');
      return data.result;
    });
    tail=job.catch(()=>{});inflight.set(url,job);
    job.then(()=>inflight.delete(url),()=>inflight.delete(url));return job;
  }
  return {
    async catalog(){if(catalogCache&&Date.now()-catalogCache.at<3600000)return catalogCache.data;
      const data=(await request('problemset.problems')).problems;catalogCache={data,at:Date.now()};return data;},
    async history(handle,since=0){const all=[];for(let from=1;from<=100001;from+=1000){const page=await request('user.status',{handle,from:String(from),count:'1000'});all.push(...page.filter(s=>s.creationTimeSeconds>=since));if(page.length<1000||page.some(s=>s.creationTimeSeconds<since))return all;}throw Error('Submission history exceeds safe limit');}
  };
}
