// Start the local preview outside the invoking shell's process group.
import {spawn} from 'node:child_process';
import {openSync,closeSync,mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const root=fileURLToPath(new URL('../',import.meta.url));
const url='http://127.0.0.1:31951';
const healthy=async()=>{try{const r=await fetch(url+'/api/health',{signal:AbortSignal.timeout(700)});return r.ok&&(await r.json()).status==='ok'}catch{return false}};
if(await healthy()){console.log('CodeArena already running: '+url);process.exit(0);}
mkdirSync(root+'data',{recursive:true});
const fd=openSync(root+'data/preview.log','a');
const child=spawn(process.execPath,['server/index.mjs'],{cwd:root,detached:true,stdio:['ignore',fd,fd],env:{...process.env,HOST:'127.0.0.1',PORT:'31951'}});
child.unref();closeSync(fd);
for(let i=0;i<30;i++){if(await healthy()){console.log('CodeArena ready: '+url);process.exit(0)}await delay(200)}
console.error('CodeArena could not start. See data/preview.log.');process.exitCode=1;
