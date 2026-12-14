import type {Session,AccountSession,Room} from './types';
export async function api<T>(path:string,body?:object,token?:string):Promise<T>{
 let r:Response;
 try{r=await fetch('/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});}
 catch{throw Error('The CodeArena server is unreachable. Start the local server (npm run preview:local), then try again.');}
 let data;try{data=await r.json()}catch{throw Error('Server returned an unreadable response. Try again.')}
 if(!r.ok)throw Error(data.error||'Request failed');return data as T;
}
export const getStored=<T,>(key:string,fallback:T):T=>{try{return JSON.parse(sessionStorage.getItem(key)||'null')??fallback}catch{return fallback}};
export const roomKey='codearena-session';
export const accountKey='codearena-account';
export const recentKey='codearena-recent-v2';
export function readAccount(){const a=getStored<AccountSession|null>(accountKey,null);return a&&a.expires>Date.now()/1000?a:null}
export function remember(s:Session,r:Room){
 const all=getStored<Session[]>(recentKey,[]).filter(x=>x.room.code!==r.code);
 sessionStorage.setItem(recentKey,JSON.stringify([{...s,room:r},...all].slice(0,30)));
}
export const fmt=(n:number)=>String(n).padStart(2,'0');
export const clock=(n:number)=>fmt(Math.floor(Math.max(0,n)/60))+':'+fmt(Math.floor(Math.max(0,n)%60));
export const date=(n:number|null)=>n?new Date(n*1000).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'—';
export const colors=['#b64f30','#305e81','#376a4b','#87632d'];
export function saveFile(name:string,data:unknown){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
