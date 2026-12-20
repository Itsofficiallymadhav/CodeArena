import type {Session,AccountSession,Room} from './types';
export function apiMessage(message:string){
 return /^(fetch failed|ENOTFOUND|getaddrinfo ENOTFOUND|network error)$/i.test(message.trim())?'The Arena server could not reach Codeforces. Your handle and problem settings are not the cause of this connection error. Check the server internet/DNS connection and retry.':message;
}
export class ApiError extends Error{
 constructor(message:string,public status:number,public code?:string,public retryable?:boolean){super(apiMessage(message));this.name='ApiError';}
}
export const roomCodePattern='[A-F0-9]{6}|[A-HJ-NP-Z2-9]{8}';
export const watchPattern=new RegExp('^#watch=('+roomCodePattern+')[.]([a-f0-9]{48})$');
export async function refreshAccount(account:AccountSession,change:(value:AccountSession|null)=>void){
 try{
   const updated=await api<AccountSession['account']>('/account',undefined,account.token);
   change({...account,account:updated});
 }catch(e){if(e instanceof ApiError&&e.status===401)change(null);}
}
export async function api<T>(path:string,body?:object,token?:string,method:'GET'|'POST'|'DELETE'=body?'POST':'GET'):Promise<T>{
 let r:Response;
 try{r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});}
 catch{throw Error('The CodeArena server is unreachable. Start the local server (npm run preview:local), then try again.');}
 let data;try{data=await r.json()}catch{throw Error('Server returned an unreadable response. Try again.')}
 if(!r.ok)throw new ApiError(data.error||'Request failed',r.status,data.code,data.retryable);return data as T;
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
export const date=(n:number|null)=>n?new Date(n*1000).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'-';
export const colors=['#e29a76','#9ac6d2','#a0bc91','#e2ba75'];
export function saveFile(name:string,data:unknown){const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();URL.revokeObjectURL(url)}
