import {createInterface} from 'node:readline/promises';
import {mkdirSync,existsSync,writeFileSync,renameSync,chmodSync,unlinkSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {defaultRedirect,validateOidcConfig} from '../server/oidc.mjs';
const root=fileURLToPath(new URL('../',import.meta.url)),file=resolve(root,'data/codeforces-oidc.json');
function hiddenPrompt(label){
 return new Promise((resolve,reject)=>{
  const input=process.stdin;let value='';process.stdout.write(label);input.setRawMode(true);input.resume();input.setEncoding('utf8');
  function finish(error){input.removeListener('data',read);input.setRawMode(false);input.pause();process.stdout.write('\n');if(error)reject(error);else resolve(value);}
  function read(chunk){for(const c of chunk){if(c==='\u0003'||c==='\u0004'){finish(new Error('Setup cancelled.'));return;}if(c==='\r'||c==='\n'){finish();return;}if(c==='\u007f'||c==='\b'){if(value)value=value.slice(0,-1);}else if(c>=' '&&c!=='\u007f'&&value.length<4096)value+=c;}}
  input.on('data',read);
 });
}
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('Run this command in your normal interactive Terminal.');
 if(existsSync(file)&&!process.argv.includes('--replace'))throw new Error('OAuth is already configured. Use npm run oauth:setup -- --replace only if you need to replace credentials.');
 console.log('Register an OAuth app (not an API key) at https://codeforces.com/settings/api\nName: CodeArena\nRedirect URI: '+defaultRedirect+'\nThese are app credentials, not your Codeforces password. Nothing is sent to chat.');
 const rl=createInterface({input:process.stdin,output:process.stdout});let clientId;
 try{clientId=(await rl.question('OAuth client ID: ')).trim();}finally{rl.close();}
 const clientSecret=(await hiddenPrompt('OAuth client secret (hidden): ')).trim();
 const {redirectUri}=validateOidcConfig({clientId,clientSecret,redirectUri:defaultRedirect});
 mkdirSync(resolve(root,'data'),{recursive:true});const temp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
 try{writeFileSync(temp,JSON.stringify({clientId,clientSecret,redirectUri})+'\n',{mode:0o600,flag:'wx'});chmodSync(temp,0o600);renameSync(temp,file);}finally{if(existsSync(temp))unlinkSync(temp);}
 console.log('OAuth credentials saved locally in the ignored data directory (owner-only permissions).\nRestart CodeArena from this Terminal: npm run preview:restart -- Official_Madhav');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
