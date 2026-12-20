// Run from the normal system terminal to replace only this project's local
// preview. Never terminate an unrelated listener or delete the SQLite data.
import {execFileSync,spawnSync} from 'node:child_process';
import {realpathSync} from 'node:fs';
import {createServer} from 'node:net';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {makeCF} from '../server/cf.mjs';

const root=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const port=31951,url='http://127.0.0.1:'+port;
const handle=process.argv[2],rival=process.argv[3];
const valid=h=>typeof h==='string'&&/^[A-Za-z0-9_.-]{3,24}$/.test(h);
if(!valid(handle)||(rival&&(!valid(rival)||handle.toLowerCase()===rival.toLowerCase()))){
 console.error('Usage: npm run preview:restart -- PUBLIC_CODEFORCES_HANDLE [SECOND_PUBLIC_HANDLE]');
 process.exit(2);
}
const sh=(cmd,args)=>execFileSync(cmd,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
function listener(){
 try{
  const ids=sh('lsof',['-nP','-t','-iTCP:'+port,'-sTCP:LISTEN']).split(/\s+/).filter(Boolean);
  if(ids.length>1)throw Error('Multiple processes are listening on the preview port. No process was stopped.');
  return ids.length?Number(ids[0]):null;
 }catch(e){
  // lsof returns exit code 1 and no output when nothing is listening.
  if(e.status===1&&!String(e.stderr||'').trim())return null;
  throw e;
 }
}
async function health(){
 try{const res=await fetch(url+'/api/health',{signal:AbortSignal.timeout(2000)});return res.ok?await res.json():null;}catch{return null;}
}
const minimalHealth=h=>h?.status==='ok'&&Object.keys(h).length===1;
async function checkBind(){
 const test=createServer();
 await new Promise((resolve,reject)=>{test.once('error',reject);test.listen(0,'127.0.0.1',resolve);});
 await new Promise((resolve,reject)=>test.close(e=>e?reject(e):resolve()));
}
function ownPreview(pid){
 const cmd=sh('ps',['-p',String(pid),'-o','command=']);
 const cwdLine=sh('lsof',['-a','-p',String(pid),'-d','cwd','-Fn']).split('\n').find(line=>line.startsWith('n'));
 const cwd=cwdLine?realpathSync(cwdLine.slice(1)):'';
 return cwd===root&&/(?:^|\s)(?:[^\s]*\/)?node(?:\s|$)/.test(cmd)&&/(?:^|\s)(?:[^\s]*\/)?server\/index\.mjs(?:\s|$)/.test(cmd);
}
try{
 console.log('Checking that this terminal can reach the real Codeforces API and start a local server...');
 // Verify both prerequisites BEFORE stopping the existing process.
 await checkBind();
 const profile=await makeCF(fetch,{retries:0}).profile(handle);
 console.log('Codeforces profile confirmed: '+profile.handle);
 const pid=listener();
 if(pid!==null){
  if(!Number.isSafeInteger(pid)||pid<=1)throw Error('Unexpected listener PID; no process was stopped.');
  const h=await health();
  if(!h||h.status!=='ok'||(!minimalHealth(h)&&h.storage!=='sqlite-wal')||!ownPreview(pid))throw Error('Port '+port+' is held by an unrecognized process; no process was stopped.');
  // Recheck the listener to avoid signaling a different process after inspection.
  if(listener()!==pid||!ownPreview(pid))throw Error('Preview process changed during inspection; retry.');
  console.log('Stopping the previous CodeArena preview. Saved rooms remain in SQLite.');
  process.kill(pid,'SIGTERM');
  for(let i=0;i<50&&listener()===pid;i++)await delay(200);
  if(listener()!==null)throw Error('Preview port is still occupied. No forced termination was attempted.');
 }
 const started=spawnSync(process.execPath,['scripts/local-start.mjs'],{cwd:root,stdio:'inherit'});
 if(started.status!==0)throw Error('New preview did not start. Check data/preview.log.');
 const h=await health();
 if(!h||h.status!=='ok'||!(minimalHealth(h)?ownPreview(listener()):h.api&&Object.hasOwn(h.api,'lastSuccessAt')))throw Error('The new backend version could not be confirmed. Do not claim the restart succeeded.');
 console.log('Testing the real practice endpoint through the restarted backend...');
 const r=await fetch(url+'/api/practice/'+encodeURIComponent(profile.handle),{signal:AbortSignal.timeout(180000)});
 const plan=await r.json();
 if(!r.ok||plan.stale||!Array.isArray(plan.recommendations))throw Error(plan.error||'A fresh live practice plan was not returned.');
 console.log(JSON.stringify({preview:url,livePractice:true,handle:plan.handle,recommendations:plan.recommendations.length,attempted:plan.attempted,source:'Official Codeforces public API'},null,2));
 if(rival){
  console.log('Checking a separate live-room start and submission sync (read-only; no solutions are submitted).');
  const smoke=spawnSync(process.execPath,['test/live-smoke.mjs',profile.handle,rival],{cwd:root,stdio:'inherit'});
  if(smoke.status!==0)throw Error('Practice works, but the live-room smoke test failed. Review the output.');
 }
 console.log('Ready. Refresh '+url+'/#home');
}catch(e){
 console.error('Restart/verification stopped: '+e.message);
 console.error('If the old preview was not stopped, it remains available. No database was deleted.');
 process.exitCode=1;
}
