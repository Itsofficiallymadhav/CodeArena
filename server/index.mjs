import express from 'express';
import {Server} from 'socket.io';
import {createServer} from 'node:http';
import {randomInt,createHash,timingSafeEqual} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeCF,CodeforcesError} from './cf.mjs';
import {validProblemIndex,selectProblems,score,key,pendingVerdict,replay} from './rules.mjs';
import {openStore,token,digest,matches,unix,fault,PublicFault} from './store.mjs';
import {practicePlan,rangePlan,problemSummary} from './planner.mjs';
import {OidcFault,readOidcConfig,createOidcFlow,readCookie,oidcCookie,stateCookie,handoffCookie} from './oidc.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
export const demoCatalog=[
 ['Watermelon',4,'A',800,['math','brute force']],['Way Too Long Words',71,'A',800,['strings']],['Team',231,'A',800,['implementation']],['Bit++',282,'A',800,['implementation']],['Next Round',158,'A',800,['implementation']],['Beautiful Matrix',263,'A',800,['implementation','math']],['Taxi',158,'B',1100,['greedy']],['Football',96,'A',900,['strings']],['Dubstep',208,'A',900,['strings']],['Puzzles',337,'A',900,['greedy','sorting']],['Two Buttons',520,'B',1400,['graphs','greedy']],['Books',279,'B',1400,['binary search','two pointers']],['Boredom',455,'A',1500,['dp']],['Ilya and Queries',313,'B',1100,['dp','implementation']]
].map(([name,contestId,index,rating,tags])=>({name,contestId,index,rating,tags,type:'PROGRAMMING'}));
const validHandle=h=>{if(typeof h!=='string'||!/^[A-Za-z0-9_.-]{3,24}$/.test(h))throw fault('Enter a valid Codeforces handle (3–24 characters).');return h;};
const integer=(v,min,max)=>{if(!Number.isInteger(v)||v<min||v>max)throw fault('Invalid contest settings');return v;};
const bearer=req=>req.get('authorization')?.replace(/^Bearer /,'');
const digestHistory=rows=>createHash('sha256').update(JSON.stringify(rows.map(s=>[s.id,s.verdict]).sort((a,b)=>a[0]-b[0]))).digest('hex');
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomCode=/^(?:[A-F0-9]{6}|[A-HJ-NP-Z2-9]{8})$/;
const unexpected='Unexpected server error.';
const validStatus=e=>Number.isInteger(e?.status)&&e.status>=400&&e.status<=599;
function logFailure(context,e){
 // Never log exception text, request data or credentials.
 const kind=e instanceof TypeError?'TypeError':e instanceof SyntaxError?'SyntaxError':e?.code==='ERR_SQLITE_ERROR'?'SQLite':'Error';
 console.error(context,kind);
}
function publicError(e){
 if(validStatus(e)){
   if(e instanceof PublicFault||e instanceof OidcFault)return e.message;
   if(e instanceof CodeforcesError)return e.code==='CF_REJECTED'?'Codeforces rejected the request.':e.message;
 }
 return unexpected;
}
function adminRequest(req){
 const expected=process.env.ADMIN_TOKEN,provided=req.get('X-Admin-Token');
 return !!expected&&!!provided&&timingSafeEqual(Buffer.from(digest(expected),'hex'),Buffer.from(digest(provided),'hex'));
}
function queryInteger(value,min,max){
 if(typeof value!=='string'||!/^\d{1,4}$/.test(value)||value.startsWith('0'))throw fault('Invalid number');
 return integer(Number(value),min,max);
}
function checkQuery(query,allowed){
 if(Object.entries(query).some(([k,v])=>!allowed.includes(k)||typeof v!=='string'))throw fault('Invalid query');
}
function rangeOptions(query){
 checkQuery(query,['mode','min','max','count','source','order','unsolved','tags']);
 const {mode,source,order,unsolved}=query;
 const min=queryInteger(query.min,800,3500),max=queryInteger(query.max,min,3500),count=queryInteger(query.count,1,20);
 if(mode!=='range'||min%100||max%100||!['all','tle'].includes(source)||!['random','easiest'].includes(order)||!['0','1'].includes(unsolved))throw fault('Invalid practice settings');
 const tags=query.tags===undefined?[]:query.tags.split(',');
 if(tags.length>3||new Set(tags).size!==tags.length||tags.some(t=>!/^[a-z0-9 -]{1,30}$/.test(t)))throw fault('Invalid topic selection');
 return {min,max,count,source,order,unsolved:unsolved==='1',tags};
}
function loadSheet(read){
 if(process.env.ENABLE_TLE_SHEET==='false')return null;
 try{
   const rows=JSON.parse(read(resolve(root,'data/tle_cp31.json'),'utf8'));
   if(!Array.isArray(rows)||!rows.length||rows.length>372)throw Error();
   const ids=new Set(),counts=new Map();
   for(const row of rows){
     if(!row||Object.keys(row).length!==3||!Number.isSafeInteger(row.contestId)||row.contestId<1||!validProblemIndex(row)||
       !Number.isInteger(row.rating)||row.rating<800||row.rating>1900||row.rating%100||ids.has(key(row)))throw Error();
     counts.set(row.rating,(counts.get(row.rating)||0)+1);
     if(counts.get(row.rating)>31)throw Error();
     ids.add(key(row));
   }
   return ids;
 }catch(e){
   if(e?.code!=='ENOENT')console.warn('CP-31 sheet unavailable. Check file format and permissions.');
   return null;
 }
}
export function createArena({readSheet=readFileSync,file=resolve(root,'data/arena.sqlite'),cf=makeCF(),syncInterval=3000,now=unix,rateLimit=220,oidcConfig=null,oidcFetcher=fetch,legacyVerification=false}={}) {
 const store=openStore(file,{now}),app=express(),server=createServer(app),io=new Server(server,{maxHttpBufferSize:16384});
 const oidc=createOidcFlow(oidcConfig,{fetcher:oidcFetcher,now});
 const busy=new Set(),planBusy=new Set(),plans=new Map();let closing=false,scheduling=false;
 const sheet=loadSheet(readSheet);
 let checkedSheet=false;
 async function liveCatalog(){
   const catalog=await cf.catalog();
   if(sheet&&!checkedSheet){
     const known=new Set(catalog.map(key));
     for(const id of sheet)if(!known.has(id)){sheet.delete(id);console.warn('Unknown CP-31 problem skipped',id);}
     checkedSheet=true;
   }
   return catalog;
 }
 const hops=Number(process.env.TRUST_PROXY||0);
 if(Number.isInteger(hops)&&hops>0)app.set('trust proxy',hops);
 const production=process.env.NODE_ENV==='production';
 app.disable('x-powered-by');
 app.use((req,res,next)=>{
   if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
   res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
   res.setHeader('Cross-Origin-Opener-Policy','same-origin');
   res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' "+(production?'wss:':'ws: wss:')+"; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");if(req.path.startsWith('/api'))res.setHeader('Cache-Control','no-store');next();});
 app.use(express.json({limit:'16kb'}));
 const limits=new Map(),expensiveLimits=new Map(),joinLimits=new Map();
 app.use('/api',(req,res,next)=>{
   const time=now(),id=req.ip,prev=limits.get(id);
   if(req.path.startsWith('/account/challenge')||req.path.startsWith('/account/verify')||req.path.startsWith('/auth/codeforces/start')||req.path.startsWith('/auth/codeforces/callback')||req.path.startsWith('/auth/codeforces/session')||req.path.startsWith('/practice/')){
     const k=id+':'+(req.path.startsWith('/practice/')?'practice':'verification'),old=expensiveLimits.get(k);const e=!old||old.until<=time?{until:time+60,count:0}:old;
     if(++e.count>12)return res.status(429).json({error:'Too many verification or planning requests. Retry in a minute.'});expensiveLimits.set(k,e);if(expensiveLimits.size>512)for(const [key,value] of expensiveLimits)if(value.until<=time)expensiveLimits.delete(key);
   }
   const entry=!prev||prev.until<=time?{until:time+60,count:0}:prev;
   if(++entry.count>rateLimit)return res.status(429).json({error:'Too many requests. Retry in a minute.'});
   limits.set(id,entry);if(limits.size>512)for(const [k,v] of limits)if(v.until<=time)limits.delete(k);
   next();
 });
 const get=store.get, save=store.save;
 function standings(r,rows,ratings){
   if(!r.resigned)return rows;
   const winner=ratings.find(p=>p.outcome===1);
   return rows.map(p=>({...p,rank:p.handle===winner.handle?1:2})).sort((a,b)=>a.rank-b.rank);
 }
 const publicRoom=r=>{
   const status=r.status==='active'&&now()>=r.end?(r.demo?'active':'review'):r.status;
   const {claims,rows}=score(r,r.history);
   const finished=status==='finished',ratings=finished?store.ratingChanges(r.code):[];
   return {code:r.code,revision:r.revision,spectatorActive:!!r.spectatorHash,mode:r.mode,ranked:r.ranked,demo:r.demo,min:r.min,max:r.max,count:r.count,duration:r.duration,status,start:r.start,end:r.end,completedAt:r.completedAt??null,resignedBy:r.resigned??null,players:r.players.map(({handle,account})=>({handle,verified:!!account})),host:r.players[0].handle,problems:claims.map(({tags,...p})=>finished?{...p,tags}:p),leaderboard:standings(r,rows,ratings),lastSync:r.lastSync,nextSync:r.nextSync,error:r.error&&!r.safeError?unexpected:r.error,serverTime:now(),syncing:busy.has(r.code),focusTags:r.focusTags,ratings};
 };
 const emit=r=>{if(!closing)io.to(r.code).emit('room',publicRoom(r));};
 const auth=(r,secret,host=false)=>{const p=r.players.find(p=>matches(p.tokenHash,secret));if(!p||host&&p!==r.players[0])throw fault('You do not have permission for this action',403);return p;};
 const readAuth=(r,secret)=>{if(matches(r.spectatorHash,secret))return {spectator:true};const p=auth(r,secret);return {spectator:false,handle:p.handle};};
 const account=(secret,required=true)=>{const a=store.session(secret);if((required||secret)&&!a)throw fault('Sign in with Codeforces first.',401);return a;};
 const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
 const saveEmit=(r,kind,details,submissions)=>{save(r,kind,details,submissions);emit(r);return r;};
 function joinResponse(r,p,secret){return {token:secret,handle:p.handle,room:publicRoom(r)}}
 // Identity proof is bound to a random, expiring challenge, not simply a declared handle.
 app.post('/api/account/challenge',route((req,res)=>{if(!legacyVerification||oidc)throw fault('Profile-edit verification has been retired. Sign in with Codeforces instead.',410);res.status(201).json(store.beginChallenge(validHandle(req.body.handle)));}));
 app.post('/api/account/verify',route(async(req,res)=>{if(!legacyVerification||oidc)throw fault('Profile-edit verification has been retired. Sign in with Codeforces instead.',410);const c=store.useChallenge(req.body.challenge),p=await cf.profile(c.handle);res.json(store.completeChallenge(c,p));}));
 app.get('/api/auth/codeforces/status',route((req,res)=>res.json({enabled:!!oidc,startUrl:oidc?oidc.config.origin+'/api/auth/codeforces/start':null})));
 app.get('/api/auth/codeforces/start',route((req,res)=>{
   if(!oidc)throw fault('Codeforces sign-in is not configured on this server yet.',503);
   const {state,url}=oidc.begin();
   res.setHeader('Set-Cookie',[oidcCookie(stateCookie,state,600,oidc.config.secure),oidcCookie(handoffCookie,'',0,oidc.config.secure)]);
   res.redirect(303,url);
 }));
 app.get('/api/auth/codeforces/callback',route(async(req,res)=>{
   if(!oidc)throw fault('Codeforces sign-in is not configured on this server yet.',503);
   const clear=oidcCookie(stateCookie,'',0,oidc.config.secure);
   try{
     const ticket=await oidc.finish({state:req.query.state,cookie:readCookie(req.headers.cookie,stateCookie),code:req.query.code,providerError:req.query.error});
     res.setHeader('Set-Cookie',[clear,oidcCookie(handoffCookie,ticket,120,oidc.config.secure)]);
     res.redirect(303,oidc.config.origin+'/?cf_auth=success#account');
   }catch(e){
     res.setHeader('Set-Cookie',[clear,oidcCookie(handoffCookie,'',0,oidc.config.secure)]);
     // No provider details, codes, secrets or tokens in the browser URL.
     const authError=e.status===401||e.status===410?'cancelled':'failed';
     console.warn('Codeforces sign-in callback failed: '+(validStatus(e)?e.status:500));
     res.redirect(303,oidc.config.origin+'/?cf_auth='+authError+'#account');
   }
 }));
 app.post('/api/auth/codeforces/session',route((req,res)=>{
   if(!oidc)throw fault('Codeforces sign-in is not configured on this server yet.',503);
   if(req.get('origin')!==oidc.config.origin||req.get('sec-fetch-site')&&req.get('sec-fetch-site')!=='same-origin')throw fault('Sign-in must be completed from CodeArena.',403);
   const ticket=readCookie(req.headers.cookie,handoffCookie);
   res.setHeader('Set-Cookie',oidcCookie(handoffCookie,'',0,oidc.config.secure));
   const identity=oidc.redeem(ticket);
   res.json(store.signInOidc(identity));
 }));
 app.get('/api/account',route((req,res)=>res.json(account(bearer(req)))));
 app.post('/api/account/logout',route((req,res)=>{store.signOut(bearer(req));res.json({ok:true});}));
 app.get('/api/account/matches',route((req,res)=>res.json({matches:store.matches(account(bearer(req)).key)})));
 app.get('/api/leaderboard',route((req,res)=>res.json({players:store.leaderboard()})));
 app.get('/api/problems/search',route((req,res)=>{
   const query=req.query;
   checkQuery(query,['q','limit']);
   const limit=query.limit===undefined?20:queryInteger(query.limit,1,20);
   if(typeof query.q!=='string'||query.q.length>60)throw fault('Invalid search query');
   const q=query.q.trim().toLowerCase();
   if(!q)return res.json([]);
   const catalog=cf.cachedCatalog();
   if(!catalog)throw fault('Catalog unavailable. Generate a practice set or start a live round first.',503);
   const contestId=q.match(/^\d+/)?.[0];
   const exact=[],contest=[],prefix=[],matches=[];
   for(const p of catalog){
     if(!Number.isSafeInteger(p.contestId)||p.contestId<1||!validProblemIndex(p)||typeof p.name!=='string')continue;
     const id=key(p).toLowerCase(),compact=id.replace('/','');
     if(id===q||compact===q)exact.push(p);
     else if(id.startsWith(q)||compact.startsWith(q)){
       if(String(p.contestId)===contestId)contest.push(p);
       else if(prefix.length<limit)prefix.push(p);
     }
     else if(matches.length<limit&&p.name.toLowerCase().includes(q))matches.push(p);
   }
   contest.sort((a,b)=>a.index.localeCompare(b.index,'en',{numeric:true}));
   res.json([...exact,...contest,...prefix,...matches].slice(0,limit).map(problemSummary));
 }));
 app.get('/api/practice/sources',route((req,res)=>{
   checkQuery(req.query,[]);
   res.json({tle:!!sheet?.size});
 }));
 const histories=new Map();
 async function practiceHistory(handle){
   const id=handle.toLowerCase(),cached=histories.get(id);
   if(cached&&cached.until>now())return cached.history;
   // Retain only planner inputs. Bound both the number of handles and total submissions.
   const history=(await cf.history(handle)).map(({id,creationTimeSeconds,verdict,problem})=>({
     id,creationTimeSeconds,verdict,problem:{contestId:problem?.contestId,index:problem?.index,name:problem?.name,rating:problem?.rating,tags:problem?.tags}
   }));
   let rows=history.length;
   for(const [k,v] of histories){
     if(v.until<=now())histories.delete(k);
     else rows+=v.history.length;
   }
   for(const [k,v] of histories){
     if(histories.size<100&&rows<=101000)break;
     rows-=v.history.length;histories.delete(k);
   }
   histories.set(id,{history,until:now()+600});
   return history;
 }
 // Planner: cache computed recommendations for ten minutes and avoid concurrent duplicate heavy jobs.
 app.get('/api/practice/:handle',route(async(req,res)=>{
   const handle=validHandle(req.params.handle),id=handle.toLowerCase(),cached=plans.get(id);
   const options=Object.keys(req.query).length?rangeOptions(req.query):null;
   if(options?.source==='tle'&&!sheet?.size)throw fault('source unavailable',404);
   if(!options&&cached&&cached.until>now())return res.json(cached.data);
   if(planBusy.has(id))throw fault('A practice plan is already being prepared. Retry shortly.',409);
   if(planBusy.size>=4)throw fault('Practice planner is busy. Retry shortly.',429);
   planBusy.add(id);
   try{
     if(options){
       const catalog=await liveCatalog();
       if(options.source==='tle'&&!sheet?.size)throw fault('source unavailable',404);
       if(options.tags.some(tag=>!catalog.some(p=>p.tags?.includes(tag))))throw fault('Unknown topic');
       const history=options.unsolved?await practiceHistory(handle):[];
       return res.json(rangePlan(catalog,history,options,sheet));
     }
     const profile=await cf.profile(handle);
     const catalog=await liveCatalog();
     const history=await practiceHistory(profile.handle);
     const data={handle:profile.handle,rank:profile.rank,actualRating:profile.rating,...practicePlan(catalog,history,{rating:profile.rating??1200,now:now()})};
     if(plans.size>=100)plans.delete(plans.keys().next().value);
     plans.set(id,{data,until:now()+600});res.json(data);
   }catch(e){
     // A previous successful, real-data plan can still be reviewed. It is
     // explicitly stale, never a substitute for live scoring or room setup.
     if(!options&&e?.retryable===true&&cached&&now()-cached.data.generatedAt<=86400){
       const cacheWarning=publicError(e);
       if(cacheWarning===unexpected)logFailure('Practice refresh failed',e);
       res.json({...cached.data,stale:true,cacheWarning});
     }else throw e;
   }finally{planBusy.delete(id);}
 }));
 app.post('/api/rooms',route((req,res)=>{
   const {handle,min=800,max=1400,count=5,duration=30,mode='lockout',demo=false,ranked=false,focusTags=[]}=req.body;
   if(typeof demo!=='boolean'||typeof ranked!=='boolean'||!['lockout','classic'].includes(mode)||demo&&ranked)throw fault('Invalid mode');
   if(!Array.isArray(focusTags)||focusTags.length>3||focusTags.some(t=>typeof t!=='string'||!/^[a-z0-9 -]{1,30}$/i.test(t)))throw fault('Invalid topic selection');
   const a=demo?null:account(req.body.accountToken,ranked);
   const h=demo?'PracticeGuest':a?.handle||validHandle(handle);
   integer(min,800,3500);integer(max,min,3500);if(min%100||max%100)throw fault('Use ratings in steps of 100');
   integer(count,3,8);integer(duration,5,90);
   let code;do{code=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join('');}while(store.exists(code));
   const secret=token(),player={handle:h,tokenHash:digest(secret),account:a?.key||null};
   const r={code,revision:0,mode,demo,ranked,min,max,count,duration,focusTags,status:'lobby',players:[player],problems:[],history:[],start:null,end:null,lastSync:null,nextSync:0,error:null,failures:0,stable:0};
   if(demo)r.players.push({handle:'PracticePartner',tokenHash:digest(token()),account:null});
   save(r,'created',{mode,ranked,demo});res.status(201).json(joinResponse(r,player,secret));
 }));
 app.post('/api/rooms/:code/join',route((req,res)=>{
   const time=now(),id=req.ip,old=joinLimits.get(id);
   const entry=!old||old.until<=time?{until:time+60,count:0}:old;
   if(++entry.count>20)throw fault('Too many join attempts. Retry in a minute.',429);
   joinLimits.set(id,entry);
   if(joinLimits.size>512)for(const [k,v] of joinLimits)if(v.until<=time)joinLimits.delete(k);
   const code=req.params.code;
   if(!roomCode.test(code)||!store.exists(code))throw fault('Room unavailable.',404);
   const r=get(code);
   if(r.demo||r.status!=='lobby'||busy.has(r.code)||r.players.length>=(r.ranked?2:4))throw fault('Room unavailable.',404);
   const a=account(req.body.accountToken,r.ranked),h=a?.handle||validHandle(req.body.handle);
   if(r.players.some(p=>p.handle.toLowerCase()===h.toLowerCase()))throw fault('Handle already joined. Verified players can use Resume.',409);
   const secret=token(),p={handle:h,tokenHash:digest(secret),account:a?.key||null};r.players.push(p);saveEmit(r,'joined',{handle:h});res.json(joinResponse(r,p,secret));
 }));
 app.post('/api/rooms/:code/resume',route((req,res)=>{
   const r=get(req.params.code),a=account(req.body.accountToken);
   const p=r.players.find(p=>p.account===a.key);if(!p)throw fault('You are not a member of this room',403);
   const secret=token();p.tokenHash=digest(secret);
   // Existing sockets that used the previous participant token lose their subscription.
   for(const s of io.sockets.sockets.values())if(s.data.room===r.code&&s.data.handle===p.handle){s.leave(r.code);s.data.room=null;s.emit('access-revoked');}
   saveEmit(r,'resumed',{handle:p.handle});res.json(joinResponse(r,p,secret));
 }));
 app.get('/api/rooms/:code',route((req,res)=>{const r=get(req.params.code);const access=readAuth(r,bearer(req));res.json({...publicRoom(r),spectator:access.spectator});}));
 function spectatorHost(req){
   if(!roomCode.test(req.params.code))throw fault('Room not found',404);
   const r=get(req.params.code);auth(r,req.body?.token,true);return r;
 }
 function disconnectSpectators(r){
   for(const s of io.sockets.sockets.values())if(s.data.room===r.code&&s.data.spectator){
     s.leave(r.code);s.data.room=null;s.emit('access-revoked');s.disconnect(true);
   }
 }
 app.post('/api/rooms/:code/spectator',route((req,res)=>{
   const r=spectatorHost(req),secret=token();r.spectatorHash=digest(secret);
   disconnectSpectators(r);
   saveEmit(r,'spectator-invite-rotated',{});res.json({code:r.code,token:secret});
 }));
 app.delete('/api/rooms/:code/spectator',route((req,res)=>{
   const r=spectatorHost(req);r.spectatorHash=null;
   disconnectSpectators(r);
   saveEmit(r,'spectator-revoked',{});res.json(publicRoom(r));
 }));
 app.get('/api/rooms/:code/replay',route((req,res)=>{
   const r=get(req.params.code);readAuth(r,bearer(req));if(r.status!=='finished')throw fault('Replay is available after final adjudication.',409);
   const result=replay(r,r.history),ratings=store.ratingChanges(r.code);
   res.json({...result,players:standings(r,result.players,ratings),events:store.events(r.code).map(event=>{
     // Historical failure events can contain unsanitized messages.
     if(event.kind==='start-failed'||event.kind==='sync-failed')event.details.message=unexpected;
     return event;
   }),ratings,submissions:r.history.filter(s=>s.time>=r.start&&s.time<r.end).map(({id,handle,problem,time,verdict})=>({id,handle,problem,time,verdict}))});
 }));
 app.post('/api/rooms/:code/start',route(async(req,res)=>{
   let r=get(req.params.code);auth(r,req.body.token,true);
   if(r.status!=='lobby'||busy.has(r.code))throw fault('Room has already started or is preparing',409);
   if(r.players.length<2)throw fault('Invite at least one other player.');
   if(r.ranked&&(r.players.length!==2||r.players.some(p=>!p.account)))throw fault('Ranked rooms require two verified players.');
   busy.add(r.code);emit(r);
   try{
     const catalog=r.demo?demoCatalog:await liveCatalog();
     const history=r.demo?[]:await Promise.all(r.players.map(p=>cf.history(p.handle)));
     const picks=selectProblems(catalog,history,r.min,r.max,r.count,Math.random,r.focusTags);
     r=get(r.code);r.problems=picks;r.start=now()+1;r.end=r.start+r.duration*60;r.status='active';r.nextSync=r.start;r.error=null;
     save(r,'started',{problemCount:picks.length,startsAt:r.start});
   }catch(e){r=get(r.code);r.error=publicError(e);r.safeError=true;save(r,'start-failed',{message:r.error});throw e;}
   finally{busy.delete(r.code);emit(r);}
   res.json(publicRoom(r));
 }));
 function relevantSubmissions(batches,r){
   const problemIds=new Set(r.problems.map(p=>p.id));
   return batches.flat().filter(s=>Number.isSafeInteger(s.id)&&Number.isFinite(s.time)&&s.time>=r.start&&s.time<r.end&&problemIds.has(s.problem));
 }
 async function sync(code){
   let r=get(code);if(r.demo||r.status!=='active'||busy.has(code)||r.nextSync>now()||closing)return;
   busy.add(code);emit(r);
   try{
     // Periodically and during final review, scan the entire contest window; otherwise
     // use a two-minute overlap plus any older unresolved submission's timestamp.
     const full=!r.lastFullSync||now()-r.lastFullSync>=300||now()>=r.end;
     const earliestPending=Math.min(Infinity,...r.history.filter(s=>pendingVerdict(s.verdict)).map(s=>s.time));
     const since=full?r.start:Math.max(r.start,Math.min((r.lastSync||r.start)-120,earliestPending));
     const batches=await Promise.all(r.players.map(async p=>(await cf.history(p.handle,since)).filter(s=>{
       // A Codeforces team submission cannot stand in for an individual's solve.
       const members=s.author?.members;
       return Array.isArray(members)&&members.length===1&&members[0].handle.toLowerCase()===p.handle.toLowerCase();
     }).map(s=>({handle:p.handle,id:s.id,time:s.creationTimeSeconds,problem:key(s.problem),verdict:s.verdict??null}))));
     if(closing)return;
     r=get(code);if(r.status!=='active')return;
     const incoming=relevantSubmissions(batches,r);
     const byId=new Map(r.history.map(s=>[s.id,s]));let changes=0;
     for(const s of incoming){const old=byId.get(s.id);if(!old||old.verdict!==s.verdict)changes++;byId.set(s.id,s);}
     r.history=[...byId.values()];r.lastSync=now();if(full)r.lastFullSync=now();r.error=null;r.failures=0;r.nextSync=now()+15;
     const result=score(r,r.history),checksum=digestHistory(r.history);
     // Finalize only after two consecutive complete, identical snapshots and no unresolved verdicts.
     if(full&&now()>=r.end+30&&!result.claims.some(p=>p.pending)){
       r.stable=r.finalChecksum===checksum?(r.stable||0)+1:1;r.finalChecksum=checksum;
       if(r.stable>=2){r.status='finished';r.completedAt=now();}
     }else{r.stable=0;r.finalChecksum=null;}
     save(r,r.status==='finished'?'finalized':'reconciled',{newOrChanged:changes,full,stable:r.stable},incoming);
   }catch(e){
     if(closing)return;
     r=get(code);if(r.status!=='active')return;
     r.error=publicError(e);r.safeError=true;
     if(r.error===unexpected)logFailure('Room sync failed',e);
     r.failures=(r.failures||0)+1;r.nextSync=now()+Math.min(120,15*2**Math.min(r.failures,3));
     save(r,'sync-failed',{retryAt:r.nextSync,message:r.error});
   }finally{busy.delete(code);if(!closing)emit(r);}
 }
 app.post('/api/rooms/:code/resign',route((req,res)=>{
   if(!roomCode.test(req.params.code))throw fault('Room not found',404);
   const r=get(req.params.code),p=auth(r,req.body?.token);
   if(Object.keys(req.body).length!==1)throw fault('Only the room token is allowed.');
   if(busy.has(r.code))throw fault('Try again',409);
   if(!r.ranked||r.demo||r.players.length!==2||r.players.some(player=>!player.account))throw fault('Resignation requires a ranked duel.',409);
   // Review is derived from the deadline while the stored status remains active.
   const current=get(r.code),at=now();
   if(current.revision!==r.revision||current.status!=='active'||at>=current.end)throw fault('Match is no longer active or has changed.',409);
   r.resigned=p.handle;r.status='finished';r.completedAt=at;
   saveEmit(r,'resigned',{handle:p.handle});res.json(publicRoom(r));
 }));
 app.post('/api/rooms/:code/sync',route(async(req,res)=>{const r=get(req.params.code);auth(r,req.body.token);await sync(r.code);res.json(publicRoom(get(r.code)));}));
 app.post('/api/rooms/:code/simulate',route((req,res)=>{
   const r=get(req.params.code);auth(r,req.body.token,true);
   if(!r.demo||r.status!=='active'||now()>=r.end)throw fault('Simulation only works in an active demo room',403);
   const p=r.problems.find(p=>p.id===req.body.problem),handle=req.body.handle,verdict=req.body.verdict||'OK';
   if(!p||!r.players.some(p=>p.handle===handle)||!['OK','WRONG_ANSWER','TIME_LIMIT_EXCEEDED','TESTING'].includes(verdict))throw fault('Invalid practice submission');
   if(verdict==='OK'&&r.history.some(s=>s.problem===p.id&&s.handle===handle&&s.verdict==='OK'))throw fault('Already accepted',409);
   const s={problem:p.id,handle,verdict,id:Math.max(0,...r.history.map(s=>s.id))+1,time:Math.max(now(),r.start)};
   r.lastSync=now();saveEmit(r,'demo-submission',{handle,problem:p.id,verdict},[s]);res.json(publicRoom(r));
 }));
 app.post('/api/rooms/:code/finish-demo',route((req,res)=>{
   const r=get(req.params.code);auth(r,req.body.token,true);
   if(!r.demo||r.status!=='active')throw fault('Only active practice simulations can be finished',403);
   if(r.history.some(s=>pendingVerdict(s.verdict)))throw fault('Resolve pending submissions first',409);
   r.status='finished';r.completedAt=now();saveEmit(r,'finalized',{simulation:true});res.json(publicRoom(r));
 }));
 app.post('/api/rooms/:code/demo-resolve',route((req,res)=>{
   const r=get(req.params.code);auth(r,req.body.token,true);
   if(!r.demo||r.status!=='active'||!['OK','WRONG_ANSWER'].includes(req.body.verdict))throw fault('Invalid simulation');
   const s=r.history.find(s=>s.id===req.body.id&&pendingVerdict(s.verdict));if(!s)throw fault('Pending submission not found',404);
   saveEmit(r,'demo-verdict',{id:s.id,verdict:req.body.verdict},[{...s,verdict:req.body.verdict}]);res.json(publicRoom(r));
 }));
 app.get('/api/rooms/:code/pending',route((req,res)=>{const r=get(req.params.code);auth(r,bearer(req),true);if(!r.demo)throw fault('Only for demo rooms',403);res.json({pending:r.history.filter(s=>pendingVerdict(s.verdict))});}));
 app.get('/api/health',route((req,res)=>res.json(production&&!adminRequest(req)?{status:'ok'}:{status:'ok',storage:'sqlite-wal',api:cf.metrics?.()||null})));
 io.on('connection',socket=>{
   let attempts=0;
   socket.on('subscribe',(data,ack)=>{
     if(typeof ack!=='function')return;
     if(++attempts>12){ack({error:'Subscription limit reached'});socket.disconnect();return;}
     try{
       const r=get(data?.code),access=readAuth(r,data?.token);
       for(const id of socket.rooms)if(id!==socket.id)socket.leave(id);
       socket.join(r.code);socket.data={room:r.code,...access};
       ack({room:{...publicRoom(r),spectator:access.spectator}});
     }catch(e){
       const error=publicError(e);
       if(error===unexpected)logFailure('Subscription failed',e);
       ack({error});
     }
   });
 });
 app.use(express.static(resolve(root,'dist')));
 app.get('/',(req,res)=>existsSync(resolve(root,'dist/index.html'))?res.sendFile(resolve(root,'dist/index.html')):res.status(503).send('Run npm run build or use Vite dev server.'));
 app.use((e,req,res,next)=>{
   const error=publicError(e);
   if(error===unexpected)logFailure('API request failed',e);
   const cf=typeof e?.code==='string'&&/^CF_[A-Z0-9_]{1,64}$/.test(e.code);
   res.status(validStatus(e)?e.status:500).json({error,...(cf?{code:e.code,retryable:e.retryable===true}:{})});
 });
 const runDue=async()=>{
   if(scheduling||closing)return;scheduling=true;
   try{
     for(const code of store.due()){
       if(closing)break;
       const r=get(code);
       if(r.demo){if(now()>=r.end){r.status='finished';r.completedAt=now();const expired=r.history.filter(s=>pendingVerdict(s.verdict)).map(s=>({...s,verdict:'SKIPPED'}));saveEmit(r,'finalized',{simulation:true,timeout:true,expiredPending:expired.length},expired);}else{r.nextSync=r.end;save(r,'timer-scheduled');}}else await sync(code);
     }
   }finally{scheduling=false;}
 };
 const timer=setInterval(()=>{void runDue().catch(e=>logFailure('Scheduler failed',e));},syncInterval);timer.unref();
 return {server,io,db:store.db,store,runDue,close:()=>{closing=true;clearInterval(timer);io.close();store.close();}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const arena=createArena({file:process.env.ARENA_DB||resolve(root,'data/arena.sqlite'),oidcConfig:readOidcConfig(root)});
 arena.server.listen(Number(process.env.PORT||31951),process.env.HOST||'127.0.0.1',()=>console.log('CodeArena listening on port '+arena.server.address().port));
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{arena.close();process.exit(0);});
}
