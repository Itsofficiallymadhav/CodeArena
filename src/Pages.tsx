import React,{useEffect,useState} from 'react';
import {api,accountKey,date,getStored,recentKey,apiMessage} from './client';
import {problemLinks} from './url';
import type {RangeSet,AccountSession,Match,Plan,Session,FocusPreset} from './types';
import {Icon} from './icons';
import {PixelLoader,LoadingRows} from './PixelLoader';
export function ProblemLinks({id}:{id:string}){
 const links=problemLinks(id);
 return links?<div className="problem-actions"><a target="_blank" rel="noopener noreferrer" href={links.open}>Open problem</a>
   <a target="_blank" rel="noopener noreferrer" href={links.submit}>Submit on Codeforces</a></div>:null;
}
function RangePractice({handle,setHandle}:{handle:string,setHandle:(value:string)=>void}){
 const [tle,setTle]=useState(false),[source,setSource]=useState('all');
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<RangeSet|null>(null);
 const [count,setCount]=useState(10);
 useEffect(()=>{
   let active=true;
   api<{tle:boolean}>('/practice/sources').then(r=>{if(active)setTle(r.tle)}).catch(()=>{});
   return()=>{active=false};
 },[]);
 async function generate(form:HTMLFormElement){
   if(busy)return;
   const fields=new FormData(form),query=new URLSearchParams({mode:'range',unsolved:fields.has('unsolved')?'1':'0'});
   for(const key of ['min','max','count','source','order','tags']){
     const value=fields.get(key);
     if(typeof value==='string'&&value)query.set(key,value);
   }
   setCount(Number(fields.get('count')));setBusy(true);setError('');setResult(null);
   try{setResult(await api<RangeSet>('/practice/'+encodeURIComponent(handle)+'?'+query))}
   catch(e){
     const message=(e as Error).message;
     if(message==='source unavailable'){setSource('all');setTle(false)}
     setError(message);
   }finally{setBusy(false)}
 }
 return <>
   <section className="surface">
     <form onSubmit={e=>{e.preventDefault();void generate(e.currentTarget)}} onChange={()=>{setResult(null);setError('')}}>
       <fieldset className="range-fields" disabled={busy}>
         <label>Codeforces handle<input required pattern="[A-Za-z0-9_.\-]{3,24}" value={handle} onChange={e=>setHandle(e.target.value)}/></label>
         <label>Min rating<input required name="min" type="number" min="800" max="3500" step="100" defaultValue="1200"/></label>
         <label>Max rating<input required name="max" type="number" min="800" max="3500" step="100" defaultValue="1600"/></label>
         <label>Count<input required name="count" type="number" min="1" max="20" defaultValue="10"/></label>
         <label>Source<select name="source" value={source} onChange={e=>setSource(e.target.value)}><option value="all">All Codeforces</option>{tle&&<option value="tle">TLE CP-31 sheet</option>}</select></label>
         <label>Order<select name="order"><option value="random">Random</option><option value="easiest">Easiest first</option></select></label>
         <label>Tags (optional)<input name="tags" maxLength={92} placeholder="math,dp,greedy" title="Up to three comma-separated tags, without spaces after commas"/></label>
         <label className="range-check"><input type="checkbox" name="unsolved" defaultChecked/>Hide problems I have solved</label>
         <button className="btn primary">Find problems</button>
       </fieldset>
     </form>
     {error&&<p role="alert" className="notice error">{error}</p>}
     {tle&&<footer className="method-note"><a href="https://www.tle-eliminators.com/" target="_blank" rel="noopener noreferrer">CP-31 sheet by TLE Eliminators</a>. Problem details and ratings come from Codeforces.</footer>}
   </section>
   {busy?<LoadingRows label="Finding practice problems" rows={4}/>:result&&<section className="surface">
     <h2>Practice problems</h2>
     {result.recommendations.length<count&&<p role="status">Only {result.recommendations.length} available</p>}
     {result.recommendations.map((p,i)=><div className="recommendation" key={p.id}>
       <span className="letter mono">{String.fromCharCode(65+i)}</span>
       <div><strong>{p.name}</strong><ProblemLinks id={p.id}/><small>{p.tags.join(' · ')}</small></div>
       <div className="rec-rating"><b className="mono">{p.rating}</b></div>
     </div>)}
   </section>}
 </>;
}
export function Training({account,onFocus,onDemo}:{account:AccountSession|null,onFocus:(preset:FocusPreset)=>void,onDemo:()=>Promise<void>}){
 const [handle,setHandle]=useState(account?.account.handle||''),[plan,setPlan]=useState<Plan|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [range,setRange]=useState(false);
 const [demoBusy,setDemoBusy]=useState(false);
 async function generate(){if(busy)return;const requested=handle.trim();setBusy(true);setError('');if(plan&&plan.handle.toLowerCase()!==requested.toLowerCase())setPlan(null);try{setPlan(await api<Plan>('/practice/'+encodeURIComponent(requested)))}catch(e){setError(apiMessage((e as Error).message))}finally{setBusy(false)}}
 async function demo(){setDemoBusy(true);try{await onDemo()}catch(e){setError(apiMessage((e as Error).message))}finally{setDemoBusy(false)}}
 return <div className="page"><div className="page-heading"><div><span className="workspace-kicker">02 / Training ground</span><h1>Training lab.</h1><p>{range?'Choose a rating band and filter practice problems.':'A practice plan based on your public submission history and topic-level results.'}</p></div></div>
 <div className="tabbar" role="group" aria-label="Practice mode">
   <button disabled={busy} className={!range?'active':''} aria-pressed={!range} onClick={()=>setRange(false)}>Practice plan</button>
   <button disabled={busy} className={range?'active':''} aria-pressed={range} onClick={()=>setRange(true)}>Pick by rating range</button>
 </div>
 {range?<RangePractice handle={handle} setHandle={value=>{setHandle(value);setPlan(null);setError('')}}/>:<>
 <section className="surface trainer-form"><div><h2>Build your next set</h2><p>Find unsolved problems at three difficulty levels, prioritizing topics where your recent results suggest more practice.</p></div><form onSubmit={e=>{e.preventDefault();void generate()}}><label>Codeforces handle<input required pattern="[A-Za-z0-9_.-]{3,24}" value={handle} disabled={busy} onChange={e=>{setHandle(e.target.value);if(plan&&plan.handle.toLowerCase()!==e.target.value.trim().toLowerCase())setPlan(null);}} placeholder="Your handle"/></label><button className="btn primary" disabled={busy}>{busy?<PixelLoader label="Analyzing submissions" showTimer/>:<>Generate practice plan<Icon name="arrow"/></>}</button></form>{error&&<div className="notice error connection-failure" role="alert"><Icon name="info"/><div><b>Practice plan unavailable</b><p>{error}</p><small>Live practice requires the public Codeforces API. No fake results will be generated.</small></div><button className="btn secondary" disabled={busy||!(/^[A-Za-z0-9_.-]{3,24}$/.test(handle.trim()))} onClick={()=>void generate()}>Retry</button><a className="btn secondary" href="https://codeforces.com/apiHelp" target="_blank" rel="noreferrer">Codeforces API</a><button className="btn secondary" disabled={demoBusy||busy} onClick={()=>void demo()}>{demoBusy?'Opening demo':'Try simulated match'}</button></div>}{busy&&<p className="notice" role="status">Fetching problem catalog and submission history. Codeforces requests are spaced at least two seconds apart.</p>}</section>
 {busy?<LoadingRows label="Preparing your practice recommendations" rows={4}/>:plan?<>{(plan.stale||error)&&<div className="notice demo"><Icon name="info"/><span>Last successful real-data plan from {new Date(plan.generatedAt*1000).toLocaleString()}. Refresh before relying on it for current practice. {plan.cacheWarning||""}</span></div>}<section className="training-stats"><div><span>Player</span><strong>{plan.handle}</strong><small>{plan.rank||'Unrated'} · {plan.actualRating??'-'}</small></div><div><span>Unique problems attempted</span><strong className="mono">{plan.attempted}</strong><small>Rated problems · last {plan.windowDays} days</small></div><div><span>Unique problems solved</span><strong className="mono">{plan.solved}</strong><small>{plan.attempted?Math.round(100*plan.solved/plan.attempted)+'% solved':'No recent attempts'}</small></div><div><span>Submissions</span><strong className="mono">{plan.attempts}</strong><small>Judged recent attempts</small></div></section><div className="training-grid"><section className="surface"><div className="section-head"><div><h2>Recommended problems</h2><p>Warm-up, focus, and stretch · accepted history excluded</p></div><button className="btn tiny secondary" disabled={!plan.recommendations.length||plan.stale||!!error} onClick={()=>{const targets=plan.recommendations.map(p=>p.rating);onFocus({handle:plan.handle,min:Math.min(...targets),max:Math.max(...targets),count:Math.max(3,Math.min(8,targets.length)),tags:plan.topics.filter(t=>t.attempted>=2&&/^[a-z0-9 -]{1,30}$/i.test(t.tag)).slice(0,2).map(t=>t.tag)})}}>Prepare focus room <Icon name="arrow" size={14}/></button></div>{plan.recommendations.length?plan.recommendations.map((p,i)=><div className="recommendation" key={p.id}><span className="letter mono">{String.fromCharCode(65+i)}</span><div><strong>{p.name}</strong><ProblemLinks id={p.id}/><p>{p.reason}</p><small>{p.tags.join(' · ')||'Mixed topics'}</small></div><div className="rec-rating"><b className="mono">{p.rating}</b><span>{p.level}</span></div></div>):<p className="empty">No unsolved problems in the selected rating band.</p>}</section><aside className="surface topic-panel"><div className="section-head"><div><h2>Topic signals</h2><p>Observed solve rates · last {plan.windowDays} days</p></div></div>{plan.topics.length?plan.topics.map(t=>{const rate=t.solveRate??Math.round(100*t.solved/t.attempted);return <div className="topic" key={t.tag}><div><b>{t.tag}</b><strong className="mono" aria-label={rate+' percent solved'}>{rate}%</strong></div><div className="score-bar" role="meter" aria-label={t.tag+' solve rate'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={rate}><span style={{width:rate+'%',background:rate<50?'var(--accent)':'var(--green)'}}/></div><small>{t.solved}/{t.attempted} unique problems solved · {t.attempts} {t.attempts===1?'submission':'submissions'}{t.attempted<3?' · Small sample':''}</small></div>}):<p className="empty">No recent topic evidence. Recommendations use the profile rating and topic diversity.</p>}<p className="method-note">Percentages show unique rated problems solved ÷ attempted in the selected period. One problem can appear in multiple topics. Recommendations separately account for recency and small samples; a 100% solve rate on one problem does not imply mastery.</p></aside></div></>:<section className="empty training-empty"><Icon name="training" size={30}/><h3>Your plan appears here</h3><p>We only read publicly available Codeforces data. No API key or password required.</p></section>}</>}</div>
}
type OAuthStatus={enabled:boolean,startUrl:string|null};
export function AccountPage({account,change}:{account:AccountSession|null,change:(a:AccountSession|null)=>void}){
 const [config,setConfig]=useState<OAuthStatus|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function work(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn()}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 useEffect(()=>{let active=true;api<OAuthStatus>('/auth/codeforces/status').then(c=>{if(active)setConfig(c)}).catch(()=>{if(active)setError('Could not check sign-in availability. Restart the updated CodeArena server and try again.')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[]);
 useEffect(()=>{const url=new URL(window.location.href),result=url.searchParams.get('cf_auth');if(!result)return;url.searchParams.delete('cf_auth');window.history.replaceState(null,'',url.pathname+url.search+url.hash);if(result==='success'){void work(async()=>change(await api<AccountSession>('/auth/codeforces/session',{})))}else setError(result==='cancelled'?'Sign-in was cancelled or expired. Try again.':'Codeforces sign-in could not be completed. Retry or check the OAuth app configuration.');},[]);
 return <div className="page"><div className="page-heading"><div><h1>Your account.</h1><p>Sign in for ranked contests and a persistent match archive.</p></div></div>
 {account?<section className="surface account-panel"><div className="section-head"><div><h2>{account.account.handle}</h2><p><Icon name="shield" size={16}/> Verified Codeforces handle</p></div><button className="btn secondary" onClick={()=>void work(async()=>{await api('/account/logout',{},account.token);change(null)})} disabled={busy}>Sign out</button></div><div className="training-stats profile-stats"><div><span>Arena rating</span><strong className="mono">{account.account.rating}</strong><small>Local Elo, separate from Codeforces</small></div><div><span>Ranked games</span><strong className="mono">{account.account.games}</strong></div><div><span>Wins</span><strong className="mono">{account.account.wins}</strong></div><div><span>Draws</span><strong className="mono">{account.account.draws}</strong></div></div><p className="notice"><Icon name="check"/> Ownership checked on {date(account.account.verifiedAt)}.</p></section>:<div className="account-grid"><section className="surface account-panel"><div className="section-head"><div><h2>Fighter identification</h2><p>Connect your existing Codeforces account.</p></div><Icon name="shield" size={25}/></div><div className="account-body"><p>Continue to Codeforces to authorize your identity. You'll return here automatically with your verified handle.</p><button className="btn primary wide" disabled={loading||busy||!config?.enabled||!config.startUrl} onClick={()=>{if(config?.startUrl)window.location.assign(config.startUrl)}}>{loading||busy?<PixelLoader label={busy?'Completing sign-in':'Checking sign-in'} showTimer/>:<><span className="cf-signin-mark" aria-hidden="true"><i/><i/><i/></span>Sign in with Codeforces <Icon name="arrow"/></>}</button>{!loading&&config&&!config.enabled&&<p className="notice"><Icon name="info"/> Sign-in is not configured yet. The server operator must register the OAuth application and restart CodeArena. Casual rooms and practice remain available.</p>}<p className="muted">No password, personal API key, or changes to your public profile are required by CodeArena.</p>{error&&<p className="notice error" role="alert">{error}</p>}</div></section><section className="surface account-explainer"><h2>Why sign in?</h2><p>Codeforces confirms ownership through its official sign-in service. Your local Arena rating and match archive stay with your verified identity.</p><div><Icon name="arena"/><span>Ranked 1v1 Elo updates</span></div><div><Icon name="history"/><span>Recover previous rooms and results</span></div><div><Icon name="shield"/><span>Prevent someone using your handle in ranked play</span></div><p className="muted">Casual rooms are available without signing in.</p></section></div>}{account&&error&&<p className="notice error" role="alert">{error}</p>}</div>
}

export function History({account,onEnter,onAccount}:{account:AccountSession|null,onEnter:(s:Session)=>void,onAccount:()=>void}){
 const recent=getStored<Session[]>(recentKey,[]),[matches,setMatches]=useState<Match[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{if(!account){setMatches([]);return;}let active=true;setBusy(true);api<{matches:Match[]}>('/account/matches',undefined,account.token).then(d=>{if(active)setMatches(d.matches)}).catch(e=>{if(active)setError(e.message)}).finally(()=>{if(active)setBusy(false)});return()=>{active=false}},[account?.token]);
 async function resume(code:string){if(!account)return;setBusy(true);setError('');try{onEnter(await api<Session>('/rooms/'+code+'/resume',{accountToken:account.token}))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 return <div className="page"><div className="page-heading"><div><h1>Match log.</h1><p>Return to a round, review final scores, or recover a verified match.</p></div></div>{error&&<p className="notice error">{error}</p>}<section className="surface"><div className="section-head"><div><h2>Verified match history</h2><p>Stored on the server and available after signing in again.</p></div>{!account&&<button className="btn secondary" onClick={onAccount}>Sign in <Icon name="arrow"/></button>}</div>{busy?<LoadingRows label="Loading matches"/>:matches.length?<div className="table-wrap"><table><thead><tr><th>Room</th><th>Players</th><th>Format</th><th>Status</th><th>Date</th><th/></tr></thead><tbody>{matches.map(r=><tr key={r.code}><td className="mono">{r.code}</td><td>{r.players.join(' / ')}</td><td>{r.ranked?'Ranked':'Casual'} · {r.mode}</td><td>{r.status}</td><td>{date(r.start||r.updatedAt)}</td><td><button className="btn tiny secondary" disabled={busy} onClick={()=>void resume(r.code)}>Resume</button></td></tr>)}</tbody></table></div>:<p className="empty">{account?'No verified matches yet. Start a room while signed in.':'Verification connects your match history to your handle.'}</p>}</section><section className="surface history-local"><div className="section-head"><div><h2>This browser</h2><p>Recent rooms in the current browser session, including simulations.</p></div></div>{recent.length?<div className="table-wrap"><table><thead><tr><th>Room</th><th>Players</th><th>Mode</th><th>Status</th><th/></tr></thead><tbody>{recent.map(s=><tr key={s.room.code}><td className="mono">{s.room.code}</td><td>{s.room.players.map(p=>p.handle).join(' / ')}</td><td>{s.room.demo?'Simulation':s.room.mode}</td><td>{s.room.status}</td><td><button className="btn tiny secondary" onClick={()=>onEnter(s)}>Open</button></td></tr>)}</tbody></table></div>:<p className="empty">No recent rooms in this browser.</p>}</section></div>
}
type Ranked={handle:string,rating:number,games:number,wins:number,draws:number};
export function Rankings({onArena}:{onArena:()=>void}){
 const [players,setPlayers]=useState<Ranked[]>([]),[busy,setBusy]=useState(true),[error,setError]=useState('');
 const load=async()=>{setBusy(true);try{setPlayers((await api<{players:Ranked[]}>('/leaderboard')).players);setError('')}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
 useEffect(()=>{void load()},[]);
 return <div className="page"><div className="page-heading"><div><h1>Rankings.</h1><p>Local ratings earned in verified head-to-head contests.</p></div><button className="btn secondary" disabled={busy} onClick={()=>void load()}><Icon name="refresh"/> Refresh</button></div><section className="surface"><div className="section-head"><div><h2>Ranked standings</h2><p>Starting Elo 1200 · K factor 32 · verified matches only</p></div><Icon name="trophy" size={26}/></div>{error&&<p className="notice error">{error}</p>}{busy?<LoadingRows label="Loading rankings"/>:players.length?<div className="table-wrap"><table><thead><tr><th>Rank</th><th>Player</th><th>Arena Elo</th><th>Games</th><th>Wins</th><th>Draws</th></tr></thead><tbody>{players.map((p,i)=><tr key={p.handle}><td className="mono">{i+1}</td><td><b>{p.handle}</b></td><td className="mono">{p.rating}</td><td>{p.games}</td><td>{p.wins}</td><td>{p.draws}</td></tr>)}</tbody></table></div>:<div className="empty ranked-empty"><Icon name="trophy" size={36}/><h3>The rankings are yours to start.</h3><p>No verified ranked rounds have finished yet. Demo results are never included.</p><button className="btn primary" onClick={onArena}>Create a round <Icon name="arrow"/></button></div>}</section></div>
}
