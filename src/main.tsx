import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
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
import {accountKey,api,getStored,readAccount,remember,roomKey,refreshAccount,watchPattern} from './client';
import type {SearchProblem} from './types';
import {problemLinks,cleanReferral} from './url';

function ProblemSearch(){
 const search=useRef<HTMLDivElement>(null);
 const input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
 const [text,setText]=useState(''),[open,setOpen]=useState(false),[items,setItems]=useState<SearchProblem[]>([]);
 const [index,setIndex]=useState(0),[status,setStatus]=useState('');
 const query=text.trim();
 useEffect(()=>{
   function shortcut(e:KeyboardEvent){
     if(e.key!=='/'||e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||input.current?.closest('[inert]'))return;
     if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('input,textarea,select')))return;
     e.preventDefault();input.current?.focus();setOpen(true);
   }
   window.addEventListener('keydown',shortcut);
   return()=>window.removeEventListener('keydown',shortcut);
 },[]);
 useEffect(()=>{
   if(!open)return;
   function dismiss(e:Event){
     if(e.target instanceof Node&&!search.current?.contains(e.target))setOpen(false);
   }
   document.addEventListener('pointerdown',dismiss,true);
   document.addEventListener('focusin',dismiss,true);
   return()=>{
     document.removeEventListener('pointerdown',dismiss,true);
     document.removeEventListener('focusin',dismiss,true);
   };
 },[open]);
 useEffect(()=>{
   setItems([]);setIndex(0);setStatus('');
   if(!query||!open)return;
   let active=true;
   const timer=setTimeout(()=>{
     setStatus('Searching…');
     api<SearchProblem[]>('/problems/search?q='+encodeURIComponent(query)+'&limit=20').then(rows=>{
       if(active){setItems(rows);setStatus(rows.length?'':'No problems found.')}
     }).catch(e=>{if(active)setStatus(e.message)});
   },250);
   return()=>{active=false;clearTimeout(timer)};
 },[query,open]);
 useEffect(()=>{list.current?.children[index]?.scrollIntoView({block:'nearest'})},[index]);
 return <div className="problem-search" ref={search}>
   <input ref={input} type="search" maxLength={60} aria-label="Search problems" placeholder="Search problems  /" value={text}
     onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onChange={e=>{setText(e.target.value);setOpen(true)}}
     onKeyDown={e=>{
       if(e.key==='Escape'){setOpen(false);input.current?.blur();return}
       if(!items.length)return;
       if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setIndex(i=>(i+items.length+(e.key==='ArrowDown'?1:-1))%items.length)}
       if(e.key==='Enter'){e.preventDefault();(list.current?.children[index] as HTMLAnchorElement)?.click()}
     }}/>
   {open&&query&&(status||items.length>0)&&<div className="search-results" ref={list} aria-live="polite">
     {status&&<p>{status}</p>}
     {items.map((p,i)=><a key={p.id} href={problemLinks(p.id)?.open} target="_blank" rel="noopener noreferrer" aria-current={index===i} onClick={()=>setTimeout(()=>setOpen(false),0)}>
       <span className="mono">{p.id}</span> {p.name} {p.rating??''}
     </a>)}
   </div>}
 </div>
}

type Route='home'|LegalKind|Page;
function getRoute(hasSession:boolean):Route{const hash=window.location.hash.slice(1);if(['home','terms','privacy','arena','training','history','rankings','account'].includes(hash))return hash as Route;return hasSession||hash.startsWith('watch=')?'arena':'home';}
const navigation:{page:Page,label:string,icon:IconName}[]=[{page:'arena',label:'Arena',icon:'arena'},{page:'training',label:'Training lab',icon:'training'},{page:'history',label:'Match log',icon:'history'},{page:'rankings',label:'Rankings',icon:'trophy'},{page:'account',label:'Account',icon:'account'}];
const mobileMenu=window.matchMedia('(width < 800px)');
const railKey='codearena-rail-collapsed';
function App(){
 const [route,setRoute]=useState<Route>(()=>getRoute(!!getStored<Session|null>(roomKey,null))),[session,setSession]=useState<Session|null>(()=>getStored(roomKey,null)),[room,setRoom]=useState<Room|null>(session?.room||null),[account,setAccount]=useState<AccountSession|null>(readAccount);
 const page:Page=route==='home'||route==='terms'||route==='privacy'?'arena':route;
 const [mobile,setMobile]=useState(mobileMenu.matches),[drawer,setDrawer]=useState(false);
 const [collapsed,setCollapsed]=useState(()=>{
   try{return localStorage.getItem(railKey)==='true'}catch{return false}
 });
 const toggle=useRef<HTMLButtonElement>(null),rail=useRef<HTMLElement>(null),main=useRef<HTMLDivElement>(null);
 function toggleMenu(){
   if(mobile){setDrawer(open=>!open);return}
   setCollapsed(!collapsed);
   try{localStorage.setItem(railKey,String(!collapsed))}catch{}
 }
 useEffect(()=>{
   const resize=()=>{setDrawer(false);setMobile(mobileMenu.matches)};
   mobileMenu.addEventListener('change',resize);
   return()=>mobileMenu.removeEventListener('change',resize);
 },[]);
 useLayoutEffect(()=>{
   const menu=rail.current,content=main.current;
   if(!menu||!content)return;
   menu.inert=mobile&&!drawer;
   if(!drawer){
     if(content.inert){
       content.inert=false;
       toggle.current?.focus({preventScroll:true});
     }
     return;
   }
   content.inert=true;
   menu.querySelector<HTMLButtonElement>('.menu-close')?.focus();
   const keydown=(e:KeyboardEvent)=>{
     if(e.key==='Escape'){e.preventDefault();setDrawer(false);return}
     if(e.key!=='Tab')return;
     const items=menu.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]');
     const first=items[0],last=items[items.length-1];
     if(document.activeElement===(e.shiftKey?first:last)){
       e.preventDefault();(e.shiftKey?last:first).focus();
     }
   }
   document.addEventListener('keydown',keydown);
   return()=>document.removeEventListener('keydown',keydown);
 },[mobile,drawer,route]);
 function navigate(next:Route){setDrawer(false);if(window.location.hash!=='#'+next)window.history.pushState(null,'','#'+next);setRoute(next);window.scrollTo({top:0,behavior:'auto'});}
 function setPage(next:Page){navigate(next);}
 const [preset,setPreset]=useState<FocusPreset|null>(null),[initialMode,setInitialMode]=useState<'lockout'|'classic'>('lockout');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[connected,setConnected]=useState(false),[now,setNow]=useState(Date.now()/1000),[globalError,setGlobalError]=useState('');
 const activeSession=useRef(session),offset=useRef(0),latest=useRef<{code:string,revision:number}|null>(null);
 function update(r:Room,s:Session){if(activeSession.current?.token!==s.token||activeSession.current.room.code!==r.code)return;if(latest.current?.code===r.code&&latest.current.revision>(r.revision||0))return;latest.current={code:r.code,revision:r.revision||0};offset.current=r.serverTime-Date.now()/1000;setNow(Date.now()/1000+offset.current);setRoom(r);const next={...s,room:r};sessionStorage.setItem(roomKey,JSON.stringify(next));remember(s,r);}
 function enter(s:Session){setPreset(null);activeSession.current=s;latest.current=null;setSession(s);setPage('arena');setError('');update(s.room,s);}
 function leave(){if(session&&room)remember(session,room);sessionStorage.removeItem(roomKey);activeSession.current=null;setSession(null);setRoom(null);latest.current=null;setError('');}
 function changeAccount(a:AccountSession|null){setAccount(a);if(a)sessionStorage.setItem(accountKey,JSON.stringify(a));else sessionStorage.removeItem(accountKey);}
 useEffect(()=>{if(!window.location.hash&&route==='home')window.history.replaceState(null,'','#home');const read=()=>{setDrawer(false);setRoute(getRoute(!!activeSession.current));window.scrollTo({top:0,behavior:'auto'});};window.addEventListener('popstate',read);window.addEventListener('hashchange',read);return()=>{window.removeEventListener('popstate',read);window.removeEventListener('hashchange',read);};},[]);
 useEffect(()=>{const id=setInterval(()=>setNow(Date.now()/1000+offset.current),1000);return()=>clearInterval(id)},[]);
 useEffect(()=>{
   const m=window.location.hash.match(watchPattern);
   if(m){window.history.replaceState(null,'',window.location.pathname+window.location.search);api<Room>('/rooms/'+m[1],undefined,m[2]).then(r=>enter({token:m[2],handle:'Spectator',room:r,spectator:true})).catch(e=>setGlobalError(e.message));}
 },[]);
 useEffect(()=>{if(!account)return;let live=true;void refreshAccount(account,a=>{if(live)changeAccount(a)});return()=>{live=false}},[account?.token,page,room?.status==='finished']);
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
 return <div className={'app-shell'+(mobile?(drawer?' drawer-open':''):(collapsed?' rail-collapsed':''))}>
 {drawer&&<div className="menu-overlay" aria-hidden="true" onClick={()=>setDrawer(false)}/>}
 <aside id="main-menu" ref={rail} className="nav-rail" role={drawer?'dialog':undefined} aria-modal={drawer||undefined} aria-label="Menu">
 {mobile&&<button className="menu-close" onClick={()=>setDrawer(false)}>Close menu</button>}
 <button className="brand" onClick={()=>navigate('home')} title="Return to landing page"><span className="brand-mark"><Mark/></span><span>CodeArena<small>Command center</small></span></button><nav aria-label="Main navigation">{navigation.map(n=><button key={n.page} className={page===n.page?'nav-link selected':'nav-link'} aria-label={n.label} data-short={{arena:"Arena",training:"Train",history:"Matches",rankings:"Ranks",account:"Account"}[n.page]} title={n.label} aria-current={page===n.page?'page':undefined} onClick={()=>setPage(n.page)}><Icon name={n.icon}/><span>{n.label}</span>{n.page==='arena'&&room?.status==='active'&&<i className="nav-active"/>}</button>)}</nav><div className="rail-footer"><div className="rail-profile"><span className="avatar">{account?account.account.handle.slice(0,2).toUpperCase():'CP'}</span><div><b>{account?.account.handle||'Guest player'}</b><small>{account?'Verified handle':'Casual practice'}</small></div></div><a onClick={()=>setDrawer(false)} href="https://codeforces.com/problemset" target="_blank" rel="noreferrer">Problemset <Icon name="external" size={14}/></a><button className="rail-home" onClick={()=>navigate('home')}><Icon name="back" size={14}/> Return to story</button><p>Unofficial Codeforces tool</p></div></aside><div ref={main} className="app-main" data-workspace={page}><header className="topbar"><div>
 <button ref={toggle} className="menu-toggle" aria-label="Toggle menu" aria-controls="main-menu" aria-expanded={mobile?drawer:!collapsed} onClick={toggleMenu}><span/><span/><span/></button>
 <span className="top-word">COMMAND CENTER</span><span className="slash">/</span><b>{navigation.find(n=>n.page===page)?.label}</b></div><ProblemSearch/><div className="top-actions">{room&&page!=='arena'&&<button className="btn tiny secondary" onClick={()=>setPage('arena')}>Return to room <Icon name="arrow" size={14}/></button>}<button className="profile-link" onClick={()=>setPage('account')}><Icon name={account?'shield':'account'}/>{account?<span>{account.account.rating} Elo</span>:<span>Sign in</span>}</button></div></header>
 {globalError&&<p className="notice error global-error" role="alert">{globalError}</p>}{current?<RoomView key={room.code} onRoom={r=>update(r,session)} room={room} session={session} connected={connected} now={now} onPost={post} busy={busy} error={error} leave={leave}/>:page==='arena'?<Lobby initialMode={initialMode} preset={preset} account={account} onEnter={enter} onAccount={()=>setPage('account')} onHistory={()=>setPage('history')}/>:page==='training'?<Training onDemo={openDemo} account={account} onFocus={p=>{leave();setPreset(p);setPage("arena")}}/>:page==='history'?<History account={account} onEnter={enter} onAccount={()=>setPage('account')}/>:page==='rankings'?<Rankings onArena={()=>{leave();setPage('arena')}}/>:<AccountPage account={account} change={changeAccount}/>}
 <footer className="main-footer"><span>CodeArena · Practice together</span><div><button onClick={()=>navigate('home')}>Home</button><button onClick={()=>navigate('terms')}>Terms</button><button onClick={()=>navigate('privacy')}>Privacy</button></div><span>Not affiliated with Codeforces</span></footer></div></div>
}
const cleanUrl=cleanReferral(window.location.href);
if(cleanUrl!==window.location.href)window.history.replaceState(window.history.state,'',cleanUrl);
createRoot(document.getElementById('root')!).render(<App/>);
