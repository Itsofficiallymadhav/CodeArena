// Codeforces OpenID Connect: https://codeforces.com/.well-known/openid-configuration
// Confidential authorization-code client; provider currently advertises HS256
// and client_secret_post. All token exchange happens on the server.
import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
export const issuer='https://codeforces.com';
export const authorizationEndpoint=issuer+'/oauth/authorize';
export const tokenEndpoint=issuer+'/oauth/token';
export const callbackPath='/api/auth/codeforces/callback';
export const defaultRedirect='http://127.0.0.1:31951'+callbackPath;
export const stateCookie='arena_cf_state',handoffCookie='arena_cf_handoff';
const validHex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const random=()=>randomBytes(32).toString('hex');
export class OidcFault extends Error {}
const fail=(message,status=400)=>Object.assign(new OidcFault(message),{status});
const handlePattern=/^[A-Za-z0-9_.-]{3,24}$/;
const equal=(a,b)=>validHex(a)&&validHex(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));

export function validateOidcConfig(raw){
 if(!raw||typeof raw.clientId!=='string'||typeof raw.clientSecret!=='string'||!raw.clientId.trim()||!raw.clientSecret.trim()||raw.clientId.length>512||raw.clientSecret.length>4096)throw fail('Codeforces OAuth application credentials are missing or invalid.');
 let url;
 try{url=new URL(raw.redirectUri||defaultRedirect);}catch{throw fail('Invalid Codeforces OAuth callback URL.');}
 const loopback=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
 if(!(url.protocol==='https:'||url.protocol==='http:'&&loopback)||url.pathname!==callbackPath||url.search||url.hash||url.username||url.password)throw fail('OAuth callback must use HTTPS (or HTTP on loopback) and the exact CodeArena callback path.');
 return Object.freeze({clientId:raw.clientId.trim(),clientSecret:raw.clientSecret.trim(),redirectUri:url.href,origin:url.origin,secure:url.protocol==='https:'});
}
export function readOidcConfig(root,env=process.env){
 const supplied=env.CF_OIDC_CLIENT_ID||env.CF_OIDC_CLIENT_SECRET||env.CF_OIDC_REDIRECT_URI;
 if(supplied)return validateOidcConfig({clientId:env.CF_OIDC_CLIENT_ID,clientSecret:env.CF_OIDC_CLIENT_SECRET,redirectUri:env.CF_OIDC_REDIRECT_URI});
 const file=resolve(root,'data/codeforces-oidc.json');
 if(!existsSync(file))return null;
 // Deliberately never print the secret or config contents to logs.
 try{return validateOidcConfig(JSON.parse(readFileSync(file,'utf8')));}catch{throw fail('Invalid local OAuth configuration. Run npm run oauth:setup -- --replace.');}
}
function part(s){
 if(typeof s!=='string'||!s||!/^[A-Za-z0-9_-]+$/.test(s))throw fail('Invalid Codeforces identity token.',401);
 let value;
 try{const b=Buffer.from(s,'base64url');if(b.toString('base64url')!==s)throw Error();value=JSON.parse(b.toString('utf8'));}catch{throw fail('Invalid Codeforces identity token.',401);}
 if(!value||typeof value!=='object'||Array.isArray(value))throw fail('Invalid Codeforces identity token.',401);
 return value;
}
export function verifyIdToken(jwt,config,{now=Math.floor(Date.now()/1000),startedAt=now}={}){
 if(typeof jwt!=='string'||jwt.length>16384)throw fail('Missing or malformed Codeforces identity token.',401);
 const segments=jwt.split('.');
 if(segments.length!==3)throw fail('Malformed Codeforces identity token.',401);
 const [h,p,s]=segments,header=part(h);
 if(header.alg!=='HS256'||header.crit!==undefined||header.b64===false)throw fail('Unsupported Codeforces identity token algorithm.',401);
 if(!/^[A-Za-z0-9_-]+$/.test(s))throw fail('Invalid Codeforces identity token signature.',401);
 const expected=createHmac('sha256',config.clientSecret).update(h+'.'+p).digest(),received=Buffer.from(s,'base64url');
 if(received.length!==expected.length||received.toString('base64url')!==s||!timingSafeEqual(received,expected))throw fail('Codeforces identity signature did not verify.',401);
 const claims=part(p);
 // Only this configured app and the official issuer may establish an account.
 const audience=typeof claims.aud==='string'?[claims.aud]:claims.aud;
 if(claims.iss!==issuer||!Array.isArray(audience)||audience.length!==1||audience[0]!==config.clientId||(claims.azp!==undefined&&claims.azp!==config.clientId))throw fail('Codeforces identity issuer or audience did not match.',401);
 if(!Number.isSafeInteger(claims.exp)||claims.exp<=now||!Number.isSafeInteger(claims.iat)||claims.iat>now+60||claims.iat<startedAt-60||claims.exp<=claims.iat||(claims.nbf!==undefined&&(!Number.isSafeInteger(claims.nbf)||claims.nbf>now+60)))throw fail('Codeforces identity token expired or had invalid timing.',401);
 if(typeof claims.sub!=='string'||!claims.sub||claims.sub.length>255||/[\x00-\x1f\x7f]/.test(claims.sub)||typeof claims.handle!=='string'||!handlePattern.test(claims.handle))throw fail('Codeforces identity was missing a valid subject or handle.',401);
 return {subject:claims.sub,handle:claims.handle};
}
export function createOidcFlow(config,{fetcher=fetch,now=()=>Math.floor(Date.now()/1000),limit=512}={}){
 if(!config)return null;
 config=validateOidcConfig(config);
 const attempts=new Map(),handoffs=new Map();
 const prune=map=>{for(const [key,item] of map)if(item.expires<=now())map.delete(key);};
 function begin(){
  prune(attempts);if(attempts.size>=limit)throw fail('Too many pending sign-ins. Retry shortly.',429);
  const state=random(),startedAt=now();
  attempts.set(hash(state),{startedAt,expires:startedAt+600});
  const url=new URL(authorizationEndpoint);
  // Nonce is optional in OIDC code flow; Codeforces does not advertise nonce
  // or PKCE support. Bind a one-use state to an HttpOnly browser cookie and
  // authenticate the confidential client on its HTTPS backchannel.
  url.search=new URLSearchParams({client_id:config.clientId,redirect_uri:config.redirectUri,response_type:'code',scope:'openid',state}).toString();
  return {state,url:url.href};
 }
 function consumeState(state,cookie){
  prune(attempts);
  if(!equal(state,cookie))throw fail('Sign-in state did not match this browser. Start again.',401);
  const key=hash(state),item=attempts.get(key);
  if(!item)throw fail('Sign-in expired or was already used. Start again.',410);
  attempts.delete(key);
  return item;
 }
 async function finish({state,cookie,code,providerError}){
  const attempt=consumeState(state,cookie);
  if(providerError)throw fail('Codeforces sign-in was cancelled or denied.',401);
  if(typeof code!=='string'||!code||code.length>4096)throw fail('Codeforces did not return an authorization code.',401);
  let data;
  try{
   const response=await fetcher(tokenEndpoint,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code,client_id:config.clientId,client_secret:config.clientSecret,redirect_uri:config.redirectUri}),signal:AbortSignal.timeout(15000),redirect:'error'});
   if(!response.ok)throw Error('Token exchange failed');
   data=await response.json();
  }catch{throw fail('Could not finish sign-in with Codeforces. Check the OAuth configuration or retry.',502);}
  const identity=verifyIdToken(data?.id_token,config,{now:now(),startedAt:attempt.startedAt});
  prune(handoffs);if(handoffs.size>=limit)throw fail('Too many pending sign-ins. Retry shortly.',429);
  const ticket=random();handoffs.set(hash(ticket),{identity,expires:now()+120});
  return ticket;
 }
 function redeem(ticket){
  prune(handoffs);if(!validHex(ticket))throw fail('Sign-in expired or was already used. Start again.',401);
  const key=hash(ticket),item=handoffs.get(key);
  if(!item)throw fail('Sign-in expired or was already used. Start again.',401);
  handoffs.delete(key);return item.identity;
 }
 return {begin,finish,redeem,config};
}
export function readCookie(headers,name){
 const items=(typeof headers==='string'?headers:'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
 if(items.length!==1)return null;
 const value=items[0].slice(name.length+1);
 return validHex(value)?value:null;
}
export function oidcCookie(name,value,maxAge,secure){
 return name+'='+value+'; Path=/api/auth/codeforces; Max-Age='+maxAge+'; HttpOnly; SameSite=Lax'+(secure?'; Secure':'');
}
