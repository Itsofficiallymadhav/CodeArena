import {setTimeout as delay} from 'node:timers/promises';

// The only source of live problems and verdicts is the official public API.
// Preserve a machine-readable cause without returning raw stack traces.
export class CodeforcesError extends Error{
  constructor(message,{code='CF_UPSTREAM',status=503,retryable=true,retryAfter=0,cause}={}){
    super(message,{cause});this.name='CodeforcesError';this.code=code;this.status=status;this.retryable=retryable;this.retryAfter=retryAfter;
  }
}
function upstreamError(error){
  if(error instanceof CodeforcesError)return error;
  const codes=[error?.code,error?.cause?.code,...(error?.cause?.errors||[]).map(e=>e?.code)];
  if(codes.some(c=>['ENOTFOUND','EAI_AGAIN','EAI_FAIL'].includes(c)))return new CodeforcesError('Codeforces DNS lookup failed on the Arena server. Check the server internet/DNS connection, then retry.',{code:'CF_DNS',cause:error});
  if(error?.name==='TimeoutError'||error?.name==='AbortError'||codes.some(c=>['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(c)))return new CodeforcesError('Codeforces took too long to respond. Retry after a moment.',{code:'CF_TIMEOUT',cause:error});
  if(codes.some(c=>['EPERM','EACCES','ENETUNREACH','EHOSTUNREACH'].includes(c)))return new CodeforcesError('The Arena server cannot make an outbound connection to Codeforces. Check its network permissions and internet connection.',{code:'CF_NETWORK',cause:error});
  if(codes.some(c=>['CERT_HAS_EXPIRED','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','ERR_TLS_CERT_ALTNAME_INVALID'].includes(c)))return new CodeforcesError('The Arena server could not verify the Codeforces HTTPS certificate. Check its network and CA configuration.',{code:'CF_TLS',retryable:false,cause:error});
  if(error instanceof SyntaxError)return new CodeforcesError('Codeforces returned an unexpected response rather than API data. Try again later.',{code:'CF_BAD_RESPONSE',cause:error});
  return new CodeforcesError('The Arena server could not reach Codeforces. Check its internet connection and retry.',{code:'CF_NETWORK',cause:error});
}
function retryDelay(headers,now){
  const value=headers?.get?.('retry-after');if(!value)return 0;
  const seconds=Number(value),ms=Number.isFinite(seconds)?seconds*1000:Date.parse(value)-now();
  return Number.isFinite(ms)?Math.max(0,Math.min(60000,ms)):0;
}
function responseError(method,status,comment='',after=0){
  if(status===429||/rate limit|call limit|too many requests/i.test(comment))return new CodeforcesError('Codeforces is rate limiting requests. Wait briefly, then retry.',{code:'CF_RATE_LIMIT',retryAfter:after});
  if(method==='user.info'&&/not found|does not exist|unknown handle|invalid handle/i.test(comment))return new CodeforcesError('Codeforces could not find that handle. Check its spelling and try again.',{code:'CF_HANDLE',status:404,retryable:false});
  if(status===403||status===401)return new CodeforcesError('Codeforces rejected the Arena server request. Check upstream availability and server access.',{code:'CF_ACCESS',status:503,retryable:false});
  if(status>=500||/temporar|unavailable|try again/i.test(comment))return new CodeforcesError('Codeforces is temporarily unavailable. Retry after a moment.',{code:'CF_UPSTREAM',retryAfter:after});
  return new CodeforcesError(comment||('Codeforces HTTP '+status),{code:'CF_REJECTED',status:status>=400&&status<500?400:502,retryable:false});
}
export function makeCF(fetcher=fetch,{interval=2100,timeout=15000,queueLimit=64,retries=2,now=Date.now,wait=delay}={}) {
  let tail=Promise.resolve(),next=0,catalogCache=null,catalogFlight=null;const inflight=new Map();
  const stats={requests:0,retries:0,coalesced:0,cacheHits:0,failures:0,lastSuccessAt:null,lastFailure:null};
  function request(method,params={}){
    const url='https://codeforces.com/api/'+method+'?'+new URLSearchParams(params);
    if(inflight.has(url)){stats.coalesced++;return inflight.get(url);}
    if(inflight.size>=queueLimit)return Promise.reject(new CodeforcesError('Codeforces queue is busy. Try again shortly.',{code:'CF_QUEUE'}));
    const job=tail.then(async()=>{
      for(let attempt=0;;attempt++){
        await wait(Math.max(0,next-now()));next=now()+interval;stats.requests++;
        try{
          const r=await fetcher(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(timeout)});
          let data;
          try{data=await r.json();}catch(e){if(!r.ok)throw responseError(method,r.status,'',retryDelay(r.headers,now));throw e;}
          if(!r.ok||data?.status!=='OK')throw responseError(method,r.status||200,String(data?.comment||''),retryDelay(r.headers,now));
          if(data.result===undefined)throw new CodeforcesError('Codeforces returned no result. Try again later.',{code:'CF_BAD_RESPONSE'});
          stats.lastSuccessAt=now();return data.result;
        }catch(cause){
          const e=upstreamError(cause);
          if(attempt>=retries||!e.retryable){stats.failures++;stats.lastFailure={code:e.code,method,at:now()};throw e;}
          stats.retries++;next=Math.max(next,now()+interval*2**(attempt+1),now()+e.retryAfter);
        }
      }
    });
    tail=job.catch(()=>{});inflight.set(url,job);
    job.then(()=>inflight.delete(url),()=>inflight.delete(url));return job;
  }
  return {
    metrics:()=>({...stats,lastFailure:stats.lastFailure&&{...stats.lastFailure},queued:inflight.size}),
    cachedCatalog:()=>catalogCache&&now()-catalogCache.at<3600000?catalogCache.data:null,
    async catalog(){
      if(catalogCache&&now()-catalogCache.at<3600000){stats.cacheHits++;return catalogCache.data;}
      if(catalogFlight){stats.coalesced++;return catalogFlight;}
      catalogFlight=(async()=>{
        // Fail fast if the catalog endpoint fails; do not queue redundant traffic.
        const result=await request('problemset.problems');
        const contests=await request('contest.list',{gym:'false'});
        if(!Array.isArray(result?.problems)||!Array.isArray(contests))throw new CodeforcesError('Codeforces returned an invalid problem catalog.',{code:'CF_BAD_RESPONSE'});
        const finished=new Set(contests.filter(c=>c.phase==='FINISHED').map(c=>c.id));
        const data=result.problems.filter(p=>finished.has(p.contestId));catalogCache={data,at:now()};return data;
      })();
      try{return await catalogFlight;}finally{catalogFlight=null;}
    },
    async profile(handle){const users=await request('user.info',{handles:handle,checkHistoricHandles:'false'});const u=Array.isArray(users)?users[0]:null;if(!u)throw new CodeforcesError('Codeforces handle not found.',{code:'CF_HANDLE',status:404,retryable:false});return {handle:u.handle,rating:u.rating??null,rank:u.rank??null,organization:u.organization??''};},
    async history(handle,since=0){
      const all=new Map();
      for(let from=1;from<=100001;from+=1000){
        const page=await request('user.status',{handle,from:String(from),count:'1000'});
        if(!Array.isArray(page))throw new CodeforcesError('Invalid submission history from Codeforces.',{code:'CF_BAD_RESPONSE'});
        for(const s of page)if(s.creationTimeSeconds>=since)all.set(s.id,s);
        if(page.length<1000||page.some(s=>s.creationTimeSeconds<since))return [...all.values()];
      }
      throw new CodeforcesError('Submission history exceeds the safe limit; cannot guarantee a fair result.',{code:'CF_HISTORY_LIMIT',status:422,retryable:false});
    }
  };
}
