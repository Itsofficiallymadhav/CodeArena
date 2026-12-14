import express from 'express';
import {Server} from 'socket.io';
import {createServer} from 'node:http';
import {randomBytes, timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeCF} from './cf.mjs';
import {selectProblems,score,key} from './rules.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const unix=()=>Math.floor(Date.now()/1000);
const demoCatalog=[['Watermelon',4,'A',800],['Way Too Long Words',71,'A',800],['Team',231,'A',800],['Bit++',282,'A',800],['Next Round',158,'A',800],['Beautiful Matrix',263,'A',800],['Taxi',158,'B',1100],['Football',96,'A',900],['Dubstep',208,'A',900],['Puzzles',337,'A',900]].map(([name,contestId,index,rating])=>({name,contestId,index,rating,type:'PROGRAMMING'}));
const err=(message,status=400)=>Object.assign(Error(message),{status});
const equal=(a,b)=>typeof a==='string'&&typeof b==='string'&&/^[0-9a-f]{48}$/.test(b)&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function createArena({file=resolve(root,'data/arena.sqlite'),cf=makeCF(),syncInterval=20000}={}) {
  if(file!==':memory:')mkdirSync(resolve(file,'..'),{recursive:true});
  const db=new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms(code TEXT PRIMARY KEY, data TEXT NOT NULL)');
  const app=express(), server=createServer(app),io=new Server(server,{maxHttpBufferSize:16384});
  app.disable('x-powered-by');app.use(express.json({limit:'16kb'}));
  const get=code=>{const row=db.prepare('SELECT data FROM rooms WHERE code=?').get(code);if(!row)throw err('Room not found',404);return JSON.parse(row.data);};
  const put=r=>db.prepare('INSERT INTO rooms VALUES (?,?) ON CONFLICT(code) DO UPDATE SET data=excluded.data').run(r.code,JSON.stringify(r));
  const publicRoom=r=>{
    const status=r.status==='active'&&unix()>=r.end?'review':r.status;
    const {claims,rows}=score(r,r.history);
    return {code:r.code,mode:r.mode,demo:r.demo,min:r.min,max:r.max,count:r.count,duration:r.duration,status,start:r.start,end:r.end,players:r.players.map(({handle})=>({handle})),host:r.players[0].handle,problems:claims,leaderboard:rows,lastSync:r.lastSync,error:r.error,serverTime:unix(),syncing:busy.has(r.code)};
  };
  const emit=r=>io.to(r.code).emit('room',publicRoom(r));
  const auth=(r,token,host=false)=>{const p=r.players.find(p=>equal(p.token,token));if(!p||host&&p!==r.players[0])throw err('You do not have permission for this action',403);return p;};
  const token=()=>randomBytes(24).toString('hex');
  const validateHandle=h=>{if(typeof h!=='string'||!/^[A-Za-z0-9_.-]{3,24}$/.test(h))throw err('Enter a valid Codeforces handle (3–24 characters).');return h;};
  const integer=(v,min,max)=>{if(!Number.isInteger(v)||v<min||v>max)throw err('Invalid contest settings');return v;};
  const busy=new Set();
  const route=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
  app.post('/api/rooms',route((req,res)=>{
    const {handle,min=800,max=1400,count=5,duration=30,mode='lockout',demo=false}=req.body;
    if(typeof demo!=='boolean'||!['lockout','classic'].includes(mode))throw err('Invalid mode');
    const h=demo?'PracticeGuest':validateHandle(handle);
    integer(min,800,3500);integer(max,min,3500);if(min%100||max%100)throw err('Use ratings in steps of 100');
    integer(count,3,8);integer(duration,5,90);
    let code;do{code=randomBytes(4).toString('hex').slice(0,6).toUpperCase();}while(db.prepare('SELECT 1 FROM rooms WHERE code=?').get(code));
    const player={handle:h,token:token()};
    const r={code,mode,demo,min,max,count,duration,status:'lobby',players:[player],problems:[],history:[],start:null,end:null,lastSync:null,error:null};
    if(demo)r.players.push({handle:'PracticePartner',token:token()});
    put(r);res.status(201).json({token:player.token,handle:h,room:publicRoom(r)});
  }));
  app.post('/api/rooms/:code/join',route((req,res)=>{
    const r=get(req.params.code);if(r.demo||r.status!=='lobby'||busy.has(r.code))throw err('This room is no longer accepting players',409);
    const h=validateHandle(req.body.handle);if(r.players.some(p=>p.handle.toLowerCase()===h.toLowerCase()))throw err('Handle already joined',409);
    if(r.players.length>=4)throw err('Room is full',409);
    const p={handle:h,token:token()};r.players.push(p);put(r);emit(r);res.json({token:p.token,handle:h,room:publicRoom(r)});
  }));
  app.get('/api/rooms/:code',route((req,res)=>{const r=get(req.params.code);auth(r,req.get('authorization')?.replace(/^Bearer /,''));res.json(publicRoom(r));}));
  app.post('/api/rooms/:code/start',route(async(req,res)=>{
    let r=get(req.params.code);auth(r,req.body.token,true);
    if(r.status!=='lobby'||busy.has(r.code))throw err('Room has already started or is preparing',409);
    if(r.players.length<2)throw err('Invite at least one other player.');
    busy.add(r.code);emit(r);
    try{
      const catalog=r.demo?demoCatalog:await cf.catalog();
      const history=r.demo?[]:await Promise.all(r.players.map(p=>cf.history(p.handle)));
      r.problems=selectProblems(catalog,history,r.min,r.max,r.count);
      r.start=unix()+1;r.end=r.start+r.duration*60;r.status='active';r.error=null;put(r);
    }catch(e){r.error=e.message;put(r);throw e;}finally{busy.delete(r.code);emit(r);}
    res.json(publicRoom(r));
  }));
  async function sync(code,force=false){
    let r=get(code);if(r.demo||r.status!=='active'||busy.has(code)||!force&&r.lastSync&&unix()-r.lastSync<15)return;
    busy.add(code);emit(r);
    try{
      const batches=await Promise.all(r.players.map(async p=>(await cf.history(p.handle,r.start)).map(s=>({handle:p.handle,id:s.id,time:s.creationTimeSeconds,problem:key(s.problem),verdict:s.verdict??null}))));
      r=get(code);r.history=batches.flat();r.lastSync=unix();r.error=null;
      const result=score(r,r.history);
      if(unix()>=r.end+30&&!result.claims.some(p=>p.pending))r.status='finished';
      put(r);
    }catch(e){r=get(code);r.error=e.message;put(r);}finally{busy.delete(code);emit(r);}
  }
  app.post('/api/rooms/:code/sync',route(async(req,res)=>{const r=get(req.params.code);auth(r,req.body.token);await sync(r.code);res.json(publicRoom(get(r.code)));}));
  app.post('/api/rooms/:code/simulate',route((req,res)=>{
    const r=get(req.params.code);auth(r,req.body.token,true);
    if(!r.demo||r.status!=='active'||unix()>=r.end)throw err('Simulation only works in an active demo room',403);
    const p=r.problems.find(p=>p.id===req.body.problem),handle=req.body.handle;
    if(!p||!r.players.some(p=>p.handle===handle))throw err('Invalid practice submission');
    if(r.history.some(s=>s.problem===p.id&&s.handle===handle))throw err('Already submitted',409);
    r.history.push({problem:p.id,handle,verdict:'OK',id:r.history.length+1,time:Math.max(unix(),r.start)});r.lastSync=unix();put(r);emit(r);res.json(publicRoom(r));
  }));
  app.post('/api/rooms/:code/finish-demo',route((req,res)=>{const r=get(req.params.code);auth(r,req.body.token,true);if(!r.demo||r.status!=='active')throw err('Only active practice simulations can be finished',403);r.status='finished';put(r);emit(r);res.json(publicRoom(r));}));
  io.on('connection',socket=>{
    socket.on('subscribe',(data,ack)=>{
      try{const r=get(data?.code);auth(r,data?.token);for(const id of socket.rooms)if(id!==socket.id)socket.leave(id);socket.join(r.code);ack?.({room:publicRoom(r)});}catch(e){ack?.({error:e.message});}
    });
  });
  app.use(express.static(resolve(root,'dist')));
  app.get('/',(req,res)=>existsSync(resolve(root,'dist/index.html'))?res.sendFile(resolve(root,'dist/index.html')):res.status(503).send('Run npm run build or use Vite dev server.'));
  app.use((e,req,res,next)=>res.status(e.status||502).json({error:e.message||'Unexpected error'}));
  const timer=setInterval(()=>{for(const row of db.prepare('SELECT data FROM rooms').iterate()){const r=JSON.parse(row.data);if(r.status==='active'&&r.demo&&unix()>=r.end){r.status='finished';put(r);emit(r);}else if(r.status==='active'&&!r.demo)void sync(r.code);}},syncInterval);timer.unref();
  return {server,io,db,close:()=>{clearInterval(timer);io.close();db.close();}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const arena=createArena();arena.server.listen(Number(process.env.PORT||31951),'127.0.0.1',()=>console.log('CodeArena ready on http://127.0.0.1:'+arena.server.address().port));
}
