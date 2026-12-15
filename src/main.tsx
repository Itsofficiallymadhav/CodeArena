import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import '@fontsource-variable/archivo';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './style.css';
import './arena-theme.css';
import {Landing} from './Landing';
import type {LegalKind} from './Landing';
import {Legal} from './Legal';
import {Lobby} from './Lobby';
import {RoomView} from './RoomView';
import {AccountPage,History,Rankings,Training} from './Pages';
import {Icon,Mark} from './icons';
import type {IconName} from './icons';
import type {AccountSession,Page,Room,Session,FocusPreset} from './types';
import {accountKey,api,getStored,readAccount,remember,roomKey} from './client';
import {cleanReferral} from './url';

type Route='home'|LegalKind|Page;
function getRoute(hasSession:boolean):Route{const hash=window.location.hash.slice(1);if(['home','terms','privacy','arena','training','history','rankings','account'].includes(hash))return hash as Route;return hasSession||hash.startsWith('watch=')?'arena':'home';}
const navigation:{page:Page,label:string,icon:IconName}[]=[{page:'arena',label:'Arena',icon:'arena'},{page:'training',label:'Training lab',icon:'training'},{page:'history',label:'Match log',icon:'history'},{page:'rankings',label:'Rankings',icon:'trophy'},{page:'account',label:'Account',icon:'account'}];
function App(){
 const [route,setRoute]=useState<Route>(()=>getRoute(!!getStored<Session|null>(roomKey,null))),[session,setSession]=useState<Session|null>(()=>getStored(roomKey,null)),[room,setRoom]=useState<Room|null>(session?.room||null),[account,setAccount]=useState<AccountSession|null>(readAccount);
 const page:Page=route==='home'||route==='terms'||route==='privacy'?'arena':route;
 function navigate(next:Route){if(window.location.hash!=='#'+next)window.history.pushState(null,'','#'+next);setRoute(next);window.scrollTo({top:0,behavior:'auto'});}
 function setPage(next:Page){navigate(next);}
 const [preset,setPreset]=useState<FocusPreset|null>(null),[initialMode,setInitialMode]=useState<'lockout'|'classic'>('lockout');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[connected,setConnected]=useState(false),[now,setNow]=useState(Date.now()/1000),[globalError,setGlobalError]=useState('');
 const activeSession=useRef(session),offset=useRef(0),latest=useRef<{code:string,revision:number}|null>(null);
 function update(r:Room,s:Session){if(activeSession.current?.token!==s.token||activeSession.current.room.code!==r.code)return;if(latest.current?.code===r.code&&latest.current.revision>(r.revision||0))return;latest.current={code:r.code,revision:r.revision||0};offset.current=r.serverTime-Date.now()/1000;setNow(Date.now()/1000+offset.current);setRoom(r);const next={...s,room:r};sessionStorage.setItem(roomKey,JSON.stringify(next));remember(s,r);}
 function enter(s:Session){setPreset(null);activeSession.current=s;latest.current=null;setSession(s);setPage('arena');setError('');update(s.room,s);}
 function leave(){if(session&&room)remember(session,room);sessionStorage.removeItem(roomKey);activeSession.current=null;setSession(null);setRoom(null);latest.current=null;setError('');}
 function changeAccount(a:AccountSession|null){setAccount(a);if(a)sessionStorage.setItem(accountKey,JSON.stringify(a));else sessionStorage.removeItem(accountKey);}
 useEffect(()=>{if(!window.location.hash&&route==='home')window.history.replaceState(null,'','#home');const read=()=>{setRoute(getRoute(!!activeSession.current));window.scrollTo({top:0,behavior:'auto'});};window.addEventListener('popstate',read);window.addEventListener('hashchange',read);return()=>{window.removeEventListener('popstate',read);window.removeEventListener('hashchange',read);};},[]);
 useEffect(()=>{const id=setInterval(()=>setNow(Date.now()/1000+offset.current),1000);return()=>clearInterval(id)},[]);
 useEffect(()=>{
   const m=window.location.hash.match(/^#watch=([A-F0-9]{6})\.([a-f0-9]{48})$/);
   if(m){window.history.replaceState(null,'',window.location.pathname+window.location.search);api<Room>('/rooms/'+m[1],undefined,m[2]).then(r=>enter({token:m[2],handle:'Spectator',room:r,spectator:true})).catch(e=>setGlobalError(e.message));}
 },[]);
 useEffect(()=>{if(!account)return;let live=true;api<AccountSession['account']>('/account',undefined,account.token).then(a=>{if(live)changeAccount({...account,account:a})}).catch(()=>{if(live)changeAccount(null)});return()=>{live=false}},[account?.token,page,room?.status==='finished']);
 useEffect(()=>{
   if(!session)return;const s=session;let active=true;const socket=io();
   socket.on('connect',()=>{socket.emit('subscribe',{code:s.room.code,token:s.token},(r:{room?:Room,error?:string})=>{if(!active)return;if(r.room){update(r.room,s);setConnected(true)}else{setConnected(false);setError(r.error||'Unable to reconnect')}})});
   socket.on('disconnect',()=>{if(active)setConnected(false)});
   socket.on('access-revoked',()=>{if(active){setConnected(false);setError('This room access was revoked. Rejoin with a new spectator link or resume from your verified match log.')}});
   socket.on('room',(r:Room)=>{if(active&&r.code===s.room.code)update(r,s)});
   api<Room>('/rooms/'+s.room.code,undefined,s.token).then(r=>{if(active)update(r,s)}).catch(e=>{if(active)setError(e.message)});
   return()=>{active=false;socket.disconnect();setConnected(false)};
 },[session?.token,session?.room.code]);
 async function post(path:string,body:object={}){if(!session||!room)return;setBusy(true);setError('');try{update(await api<Room>('/rooms/'+room.code+'/'+path,{token:session.token,...body}),session)}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function openDemo(){const s=await api<Session>('/rooms',{demo:true,min:800,max:1400,count:5,duration:30,mode:'lockout'});enter(s);}
 const current=page==='arena'&&room&&session;
 if(route==='home')return <Landing onArena={mode=>{if(mode){leave();setPreset(null);setInitialMode(mode);}setPage('arena');}} onDemo={openDemo} onTraining={()=>setPage('training')} onRankings={()=>setPage('rankings')} onHistory={()=>setPage('history')} onLegal={navigate}/>;
 if(route==='terms'||route==='privacy')return <Legal kind={route} onHome={()=>navigate('home')} onArena={()=>setPage('arena')} onLegal={navigate}/>;
 return <div className="app-shell"><aside className="nav-rail"><button className="brand" onClick={()=>navigate('home')} title="Return to landing page"><span className="brand-mark"><Mark/></span><span>CodeArena<small>Command center</small></span></button><nav aria-label="Main navigation">{navigation.map(n=><button key={n.page} className={page===n.page?'nav-link selected':'nav-link'} aria-label={n.label} data-short={{arena:"Arena",training:"Train",history:"Matches",rankings:"Ranks",account:"Account"}[n.page]} title={n.label} aria-current={page===n.page?'page':undefined} onClick={()=>setPage(n.page)}><Icon name={n.icon}/><span>{n.label}</span>{n.page==='arena'&&room?.status==='active'&&<i className="nav-active"/>}</button>)}</nav><div className="rail-footer"><div className="rail-profile"><span className="avatar">{account?account.account.handle.slice(0,2).toUpperCase():'CP'}</span><div><b>{account?.account.handle||'Guest player'}</b><small>{account?'Verified handle':'Casual practice'}</small></div></div><a href="https://codeforces.com/problemset" target="_blank" rel="noreferrer">Problemset <Icon name="external" size={14}/></a><button className="rail-home" onClick={()=>navigate('home')}><Icon name="back" size={14}/> Return to story</button><p>Unofficial Codeforces tool</p></div></aside><div className="app-main" data-workspace={page}><header className="topbar"><div><span className="top-word">COMMAND CENTER</span><span className="slash">/</span><b>{navigation.find(n=>n.page===page)?.label}</b></div><div className="top-actions">{room&&page!=='arena'&&<button className="btn tiny secondary" onClick={()=>setPage('arena')}>Return to room <Icon name="arrow" size={14}/></button>}<button className="profile-link" onClick={()=>setPage('account')}><Icon name={account?'shield':'account'}/>{account?<span>{account.account.rating} Elo</span>:<span>Sign in</span>}</button></div></header>
 {globalError&&<p className="notice error global-error" role="alert">{globalError}</p>}{current?<RoomView room={room} session={session} connected={connected} now={now} onPost={post} busy={busy} error={error} leave={leave}/>:page==='arena'?<Lobby initialMode={initialMode} preset={preset} account={account} onEnter={enter} onAccount={()=>setPage('account')} onHistory={()=>setPage('history')}/>:page==='training'?<Training onDemo={openDemo} account={account} onFocus={p=>{leave();setPreset(p);setPage("arena")}}/>:page==='history'?<History account={account} onEnter={enter} onAccount={()=>setPage('account')}/>:page==='rankings'?<Rankings onArena={()=>{leave();setPage('arena')}}/>:<AccountPage account={account} change={changeAccount}/>}
 <footer className="main-footer"><span>CodeArena · Practice together</span><div><button onClick={()=>navigate('home')}>Home</button><button onClick={()=>navigate('terms')}>Terms</button><button onClick={()=>navigate('privacy')}>Privacy</button></div><span>Not affiliated with Codeforces</span></footer></div></div>
}
const cleanUrl=cleanReferral(window.location.href);
if(cleanUrl!==window.location.href)window.history.replaceState(window.history.state,'',cleanUrl);
createRoot(document.getElementById('root')!).render(<App/>);
