import React,{useEffect,useRef,useState} from 'react';
import type {Room,Session,Replay,Frame} from './types';
import {api,clock,colors,fmt,saveFile,apiMessage} from './client';
import {ProblemLinks} from './Pages';
import {Icon} from './icons';
import {PixelLoader,LoadingRows} from './PixelLoader';
type Pending={id:number,handle:string,problem:string};
type Props={room:Room,onRoom:(r:Room)=>void,session:Session,connected:boolean,now:number,onPost:(path:string,body?:object)=>Promise<void>,busy:boolean,error:string,leave:()=>void};
const totalPoints=(r:Room)=>r.problems.reduce((n,p)=>n+p.points,0);
function ScoreChart({frames,players,end,step}:{frames:Frame[],players:string[],end:number,step:number}){
 const width=560,height=190,left=48,right=16,top=18,bottom=30;
 const peak=Math.max(100,...frames.flatMap(f=>Object.values(f.points))), tick=peak<=150?50:Math.ceil(peak/300)*100,max=tick*3;
 const duration=Math.max(1,end,frames.at(-1)?.elapsed||0),x=(t:number)=>left+(width-left-right)*t/duration,y=(s:number)=>top+(height-top-bottom)*(1-s/max);
 return <svg className="score-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Running contest scores by submission time">
 {Array.from({length:4},(_,i)=>{const n=Math.round(max*i/3);return <g key={i}><line x1={left} x2={width-right} y1={y(n)} y2={y(n)} stroke="var(--line)"/><text x={left-8} y={y(n)+4} textAnchor="end">{n}</text></g>})}
 {[0,.25,.5,.75,1].map((f,i)=><text key={i} x={x(duration*f)} y={height-7} textAnchor={i===0?'start':i===4?'end':'middle'}>{clock(duration*f)}</text>)}
 {players.map((p,i)=>{let prev=0,d=`M ${x(0)} ${y(0)}`;for(const f of frames.slice(1)){d+=` H ${x(f.elapsed)} V ${y(f.points[p]||0)}`;prev=f.points[p]||0;}d+=` H ${x(duration)}`;let active=`M ${x(0)} ${y(0)}`;for(const f of frames.slice(1,step+1))active+=` H ${x(f.elapsed)} V ${y(f.points[p]||0)}`;if(step===frames.length-1)active+=` H ${x(duration)}`;return <g key={p}><path d={d} fill="none" stroke={colors[i%colors.length]} strokeOpacity=".24" strokeWidth="2.8" strokeLinejoin="round"/><path d={active} fill="none" stroke={colors[i%colors.length]} strokeWidth="2.8" strokeLinejoin="round"/><circle cx={x(frames[step]?.elapsed||0)} cy={y(frames[step]?.points[p]||0)} r="4" fill={colors[i%colors.length]}/><title>{p}: {prev} final points</title></g>})}
 <line x1={x(frames[step]?.elapsed||0)} x2={x(frames[step]?.elapsed||0)} y1={top} y2={height-bottom} stroke="var(--muted)" strokeDasharray="4 4"/>
 </svg>
}
function resignationResult(room:Room){
 return room.resignedBy?room.resignedBy+' resigned. '+room.leaderboard[0].handle+' wins.':null;
}
function Results({room,session}:{room:Room,session:Session}){
 const [data,setData]=useState<Replay|null>(null),[step,setStep]=useState(0),[error,setError]=useState(''),[view,setView]=useState<'replay'|'submissions'|'audit'>('replay');
 useEffect(()=>{let active=true;api<Replay>('/rooms/'+room.code+'/replay',undefined,session.token).then(r=>{if(active){setData(r);setStep(Math.max(0,r.frames.length-1));}}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[room.code,session.token,room.status]);
 if(error)return <p className="notice error">{error}</p>;
 if(!data)return <LoadingRows label="Preparing final replay" rows={4}/>;
 const frame=data.frames[step]||data.frames[0],leader=room.leaderboard[0],tied=room.leaderboard.filter(r=>r.rank===1).length>1;
 return <section className="results surface"><div className="section-head"><div><h2>Round review</h2><p>{resignationResult(room)??(tied?'Shared first place':leader?.handle+' wins')} · {data.totalClaims} recorded solves · {data.totalAttempts} submissions</p></div><button className="btn secondary" onClick={()=>saveFile('codearena-'+room.code+'.json',{room,replay:data})}><Icon name="download"/> Export results</button></div>
 {data.ratings.length>0&&<div className="rating-strip">{data.ratings.map(r=><div key={r.handle}><b>{r.handle}</b><span className="mono">{r.before} → {r.after}</span><strong className={r.after>=r.before?'positive':'negative'}>{r.after>=r.before?'+':''}{r.after-r.before}</strong></div>)}</div>}
 <div className="tabbar result-tabs" role="group" aria-label="Results view">{(['replay','submissions','audit'] as const).map(v=><button key={v} className={view===v?'active':''} onClick={()=>setView(v)} aria-pressed={view===v}>{v==='replay'?'Score replay':v==='submissions'?'Submission ledger':'Audit log'}</button>)}</div>
 {view==='replay'?<><div className="replay-layout"><div className="chart-area"><div className="chart-title"><h3>Score progression</h3><span className="muted">Final adjudicated claims</span></div><ScoreChart frames={data.frames} players={room.players.map(p=>p.handle)} end={room.demo||room.resignedBy?Math.max(1,(room.completedAt??data.frames.at(-1)?.at??room.start??0)-(room.start??0)):room.duration*60} step={step}/><div className="chart-legend">{room.players.map((p,i)=><span key={p.handle}><i style={{background:colors[i]}}/>{p.handle}</span>)}</div><div className="replay-control"><button className="btn icon-btn secondary" aria-label="Previous solve" disabled={step===0} onClick={()=>setStep(s=>s-1)}><Icon name="back"/></button><label className="range-wrap"><span>{clock(frame.elapsed)} <b>{step}/{data.frames.length-1} solves</b></span><input aria-label="Replay position" type="range" min={0} max={Math.max(1,data.frames.length-1)} value={step} disabled={data.frames.length<=1} onChange={e=>setStep(+e.target.value)}/></label><button className="btn icon-btn secondary" aria-label="Next solve" disabled={step===data.frames.length-1} onClick={()=>setStep(s=>s+1)}><Icon name="chevron"/></button></div><p className="frame-caption">{frame.event?`${frame.event.handle} claimed ${frame.event.name} for ${frame.event.points} points.`:'Start of the round.'}</p></div><div className="replay-scores"><h3>At {clock(frame.elapsed)}</h3>{room.players.map((p,i)=><div key={p.handle}><span><i style={{background:colors[i]}}/>{p.handle}</span><strong className="mono">{frame.points[p.handle]||0}</strong></div>)}<h3 className="spaced">Final accuracy</h3>{data.players.map(p=><div key={p.handle}><span>{p.handle}<small>{p.accepted} accepted / {p.attempts} attempts</small></span><strong className="mono">{p.accuracy===null?'-':p.accuracy+'%'}</strong></div>)}</div></div>
 <div className="table-wrap result-table"><table><thead><tr><th>Problem</th><th>Rating</th><th>Topics</th><th>Attempts</th><th>Claimed by</th></tr></thead><tbody>{room.problems.map(p=><tr key={p.id}><td><strong>{p.name}</strong><ProblemLinks id={p.id}/></td><td className="mono">{p.rating}</td><td>{p.tags?.join(', ')||'-'}</td><td className="mono">{p.attempts}</td><td>{p.claims.map(c=>c.handle).join(', ')||'-'}</td></tr>)}</tbody></table></div></>:view==='submissions'?<div className="table-wrap result-table">{data.submissions.length?<table><thead><tr><th>Elapsed</th><th>Player</th><th>Problem</th><th>Verdict</th><th>Submission ID</th></tr></thead><tbody>{data.submissions.map(s=><tr key={s.id}><td className="mono">{clock(s.time-(room.start||0))}</td><td>{s.handle}</td><td>{room.problems.find(p=>p.id===s.problem)?.name||s.problem}</td><td className={s.verdict==='OK'?'positive':'muted'}>{s.verdict||'Pending'}</td><td className="mono">{s.id}</td></tr>)}</tbody></table>:<p className="empty">No submissions recorded.</p>}</div>:<div className="audit-list">{data.events.map(e=><div key={e.revision}><span className="mono">r{e.revision}</span><span>{e.kind.replaceAll('-',' ')}<small>{new Date(e.at*1000).toLocaleTimeString()}</small></span><span className="muted">{Object.entries(e.details).map(([k,v])=>k+': '+String(v)).join(' · ')||'-'}</span></div>)}</div>}
 </section>
}
function SpectatorLink({room,session,onRoom}:Pick<Props,'room'|'session'|'onRoom'>){
 const [shareLink,setShareLink]=useState(''),[shown,setShown]=useState(false),[copied,setCopied]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[createdAt,setCreatedAt]=useState<number|null>(null);
 const generation=useRef(0),path='/rooms/'+room.code+'/spectator';
 // The create response can arrive before the room update over Socket.IO.
 const active=room.spectatorActive||createdAt===room.revision;
 function hide(){
   generation.current++;setShareLink('');setShown(false);setError('');
 }
 useEffect(()=>()=>{generation.current++},[]);
 useEffect(()=>{
   if(!shareLink)return;
   const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')hide()};
   const timer=setTimeout(hide,60000);
   window.addEventListener('keydown',escape);
   return()=>{clearTimeout(timer);window.removeEventListener('keydown',escape)};
 },[shareLink]);
 useEffect(()=>{
   if(!copied)return;
   const timer=setTimeout(()=>setCopied(false),3000);
   return()=>clearTimeout(timer);
 },[copied]);
 useEffect(()=>{if(!active){hide();setCopied(false)}},[active]);
 async function copyLink(url:string){
   const id=generation.current;
   try{
     await navigator.clipboard.writeText(url);
     if(id===generation.current){hide();setCopied(true)}
   }catch{if(id===generation.current)setError('Copy unavailable. Show and select the link manually.')}
 }
 async function invite(){
   const id=++generation.current;
   setBusy(true);setError('');setCopied(false);
   try{
     const data=await api<{code:string,token:string}>(path,{token:session.token});
     if(id!==generation.current)return;
     const url=window.location.origin+'/#watch='+data.code+'.'+data.token;
     setCreatedAt(room.revision);setShareLink(url);setShown(false);
     void copyLink(url);
   }catch(e){if(id===generation.current)setError((e as Error).message)}
   finally{setBusy(false)}
 }
 async function revoke(){
   setBusy(true);setError('');
   try{
     const result=await api<Room>(path,{token:session.token},undefined,'DELETE');
     hide();setCreatedAt(null);setCopied(false);onRoom(result);
   }catch(e){setError((e as Error).message)}
   finally{setBusy(false)}
 }
 return <>
   {shareLink?<div className="share-label">
     <label>Read-only spectator invitation
       <input type={shown?'text':'password'} autoComplete="off" readOnly value={shareLink} onFocus={e=>e.target.select()} onCopy={e=>{if(shown){e.preventDefault();e.clipboardData.setData('text/plain',shareLink);hide();setCopied(true)}}}/>
     </label>
     <div className="room-actions">
       <button className="btn tiny secondary" aria-pressed={shown} onClick={()=>setShown(!shown)}>{shown?'Mask':'Show'}</button>
       <button className="btn tiny secondary" onClick={()=>void copyLink(shareLink)}>Copy link</button>
       <button className="btn tiny secondary" onClick={hide}>Hide</button>
     </div>
     <small>Creating another link revokes the previous one.</small>
   </div>:<>
     {copied&&<small role="status">Link copied</small>}
     {active&&<small>Spectator link active -</small>}
     <button className="btn tiny secondary" disabled={busy} onClick={()=>void invite()}><Icon name="eye" size={15}/>{active?'Create new link':'Spectator link'}</button>
     {active&&<button className="btn tiny secondary" disabled={busy} onClick={()=>void revoke()}>Revoke</button>}
   </>}
   {error&&<small role="alert">{error}</small>}
 </>;
}
export function RoomView({room,onRoom,session,connected,now,onPost,busy,error,leave}:Props){
 const host=!session.spectator&&session.handle===room.host,remaining=room.end?Math.min(room.duration*60,Math.max(0,Math.ceil(room.end-now))):room.duration*60;
 const [copied,setCopied]=useState(''),[copyError,setCopyError]=useState(''),[pending,setPending]=useState<Pending[]>([]),[verdict,setVerdict]=useState('OK');
 const total=totalPoints(room),claims=room.problems.flatMap(p=>p.claims.map(c=>({...c,problem:p.name,points:p.points}))).sort((a,b)=>b.time-a.time||b.id-a.id);
 useEffect(()=>{if(room.demo&&host&&room.status==='active'){let active=true;api<{pending:Pending[]}>('/rooms/'+room.code+'/pending',undefined,session.token).then(r=>{if(active)setPending(r.pending)}).catch(()=>{});return()=>{active=false}}},[room.revision,room.status,session.token]);
 const copy=async(value:string,label:string)=>{try{await navigator.clipboard.writeText(value);setCopied(label);setTimeout(()=>setCopied(''),1800)}catch{setCopyError('Copy is unavailable. Select the code or link manually.')}};
 return <div className="page room-page"><div className="room-breadcrumb"><button className="btn text-btn" onClick={leave}><Icon name="back"/> Arena</button><span>/</span><span className="mono">{room.code}</span><span className="spacer"/><span className={'connection '+(connected?'online':'')}><i/>{connected?'Arena connected':'Arena reconnecting'}</span>{!room.demo&&<span className={'upstream-state '+(room.error?'offline':'')}>{room.error?'Codeforces unavailable':room.lastSync?'Codeforces synced':room.syncing?'Codeforces fetching':'Codeforces pending'}</span>}</div>
 <div className="room-hero"><div><div className="room-status"><span className={'status-dot '+(room.status==='active'?'live':'')}/>{room.status==='lobby'?'Lobby':room.status==='active'?'In progress':room.status==='review'?'Final judging':'Finished'}<span>·</span>{room.demo?'Demo':room.ranked?'Ranked duel':'Casual room'}{session.spectator&&<span>· Watching</span>}</div><h1>{room.status==='lobby'?'Ready to compete.':room.status==='finished'?'Round complete.':room.status==='review'?'Checking final verdicts.':'The round is live.'}</h1><div className="room-actions"><span className="room-code mono">{room.code}</span>{!session.spectator&&<button className="btn tiny secondary" onClick={()=>void copy(room.code,'room')}><Icon name={copied==='room'?'check':'copy'} size={15}/>{copied==='room'?'Copied':'Copy code'}</button>}{host&&<SpectatorLink room={room} session={session} onRoom={onRoom}/>}</div></div><div className="timer-box"><span><Icon name="clock"/> {room.status==='lobby'?'Round duration':room.status==='finished'?'Final time':'Time remaining'}</span><strong className="mono">{room.status==='finished'?'00:00':clock(remaining)}</strong><div><span>{room.count} problems</span><span>{room.min}–{room.max}</span></div></div></div>
 <div className="match-hud" aria-label="Player roster">{room.players.map((player,i)=>{const r=room.leaderboard.find(x=>x.handle===player.handle);return <div className="match-player" key={player.handle}><span className={'match-portrait '+(i%2?'slate-fighter':'copper-fighter')} aria-hidden="true"/><div><span className="hud-label">PLAYER {fmt(i+1)}{player.handle===session.handle?' / YOU':''}</span><b>{player.handle}</b><div className="hud-meter" aria-hidden="true">{Array.from({length:10},(_,n)=><i key={n} className={total&&r&&n<Math.round(r.points/total*10)?'filled':''}/>)}</div><small>{r?.solves??0} solves · {r?.attempts??0} attempts</small></div><strong className="mono">{r?.points??0}<small>pts</small></strong></div>})}</div>
 {(error||room.error||copyError)&&<div className="notice error connection-failure" role="alert"><Icon name="info"/><div><b>{copyError&&!error&&!room.error?'Copy unavailable':room.status==='lobby'?'Round could not start':'Connection or request failed'}</b><p>{apiMessage(error||room.error||copyError)}</p>{room.status==='lobby'&&(error||room.error)&&<small>The room is preserved. Retry Start contest after Codeforces is reachable.</small>}</div>{room.status==='lobby'&&host&&(error||room.error)&&<button className="btn secondary" disabled={busy||room.syncing||room.players.length<2} onClick={()=>void onPost('start')}>Retry start</button>}</div>}
 {room.demo&&<p className="notice demo"><Icon name="info"/> Simulation · actions generate sample verdicts locally, never Codeforces submissions.</p>}
 {!room.demo&&(room.status==='active'||room.status==='review')&&(room.syncing||room.problems.some(p=>p.pending))&&<p role="status" className="notice">Waiting for Codeforces verdict...</p>}
 {room.resignedBy&&<p className="notice" role="status">{resignationResult(room)}</p>}
 {room.status==='review'&&<p className="notice"><Icon name="info"/> Time is up. The server waits for two matching complete snapshots and all pending verdicts before finalizing.</p>}
 <div className="room-grid"><section className="surface problem-panel"><div className="section-head"><div><h2>{room.status==='lobby'?'Room setup':'Problem set'}</h2><p>{room.status==='lobby'?'Invite players and wait for the host.':`${room.problems.filter(p=>p.claims.length).length} of ${room.problems.length} problems claimed · ${room.mode==='lockout'?'First accepted solve wins':'Everyone can score'}`}</p></div>{room.status!=='lobby'&&<span className="mono total-points">{total} pts</span>}</div>
 {room.status==='lobby'?<div className="lobby-body"><div className="invite-card"><Icon name="link" size={25}/><div><h3>Invite a friend</h3><p>Share the code and have them join with their handle.</p></div><button className="btn secondary" onClick={()=>void copy(room.code,'room')}>Copy code <Icon name="copy"/></button></div><div className="room-rules"><div><span>Format</span><b>{room.mode==='lockout'?'Lockout':'Classic'}</b></div><div><span>Difficulty</span><b className="mono">{room.min}–{room.max}</b></div><div><span>Topics</span><b>{room.focusTags.length?room.focusTags.join(', '):'Mixed'}</b></div><div><span>Players</span><b>{room.players.length}/{room.ranked?2:4}</b></div></div>{room.syncing&&<LoadingRows label="Fetching Codeforces catalog and accepted history" rows={3}/>} {host?<button className="btn primary wide" disabled={busy||room.syncing||room.players.length<2} onClick={()=>void onPost('start')}>{room.syncing||busy?<PixelLoader label="Selecting fair problems" showTimer/>:<>Start contest<Icon name="flag"/></>}</button>:<p className="notice">Waiting for the room host to start.</p>}</div>:
 <>{room.demo&&host&&room.status==='active'&&<div className="demo-controls"><label>Simulated verdict<select value={verdict} onChange={e=>setVerdict(e.target.value)}><option value="OK">Accepted</option><option value="WRONG_ANSWER">Wrong answer</option><option value="TIME_LIMIT_EXCEEDED">Time limit</option><option value="TESTING">Pending judging</option></select></label><small>Choose a verdict, then select a player on any open problem.</small></div>}
 <div className="problem-list">{room.problems.map((p,i)=><article key={p.id} className="problem-row"><span className={'letter '+(p.claims.length?'claimed-letter':'')}>{String.fromCharCode(65+i)}</span><div className="problem-main"><strong>{p.name}</strong><ProblemLinks id={p.id}/><div className="problem-meta"><span className="mono">{p.rating}</span><span>·</span>{p.attempts} {p.attempts===1?'attempt':'attempts'}</div>{p.claims.length>0&&<div className="claim"><Icon name="check" size={14}/>{p.claims.map(c=>c.handle+' · '+clock(c.time-(room.start||0))).join(' / ')}</div>}{room.demo&&host&&room.status==='active'&&remaining>0&&<div className="sim-actions">{room.players.filter(x=>!p.claims.some(c=>c.handle===x.handle)&&(room.mode==='classic'||!p.claims.length)).map(x=><button className="btn tiny secondary" key={x.handle} disabled={busy} onClick={()=>void onPost('simulate',{problem:p.id,handle:x.handle,verdict})}>{x.handle===session.handle?'My submission':'Rival submission'}</button>)}</div>}</div><div className="problem-points"><b className="mono">{p.points}</b><span className={p.claims.length?'positive':p.pending?'waiting':'muted'}>{p.pending?'Judging':p.claims.length?room.mode==='lockout'?'Claimed':'Solved':'Open'}</span></div></article>)}</div></>}
 {pending.length>0&&host&&room.status==='active'&&<div className="pending"><h3>Pending verdicts</h3>{pending.map(p=><div key={p.id}><span>{p.handle} · {room.problems.find(x=>x.id===p.problem)?.name}</span><button className="btn tiny secondary" onClick={()=>void onPost('demo-resolve',{id:p.id,verdict:'OK'})}>Accept</button><button className="btn tiny secondary" onClick={()=>void onPost('demo-resolve',{id:p.id,verdict:'WRONG_ANSWER'})}>Reject</button></div>)}</div>}
 </section><aside className="room-aside"><section className="surface scoreboard"><div className="section-head"><div><h2>Standings</h2><p>{room.players.length} players · {room.mode}</p></div><Icon name="trophy" size={22}/></div>{room.leaderboard.map((r,i)=><div className="score-row" key={r.handle}><span className="rank mono">{fmt(r.rank||i+1)}</span><div className="score-person"><div><b>{r.handle}</b>{room.players.find(p=>p.handle===r.handle)?.verified&&<Icon name="shield" size={14}/>}</div><span>{r.solves} {r.solves===1?'solve':'solves'} · {r.attempts} attempts</span><div className="score-bar"><span style={{width:(total?Math.min(100,r.points/total*100):0)+'%',background:colors[room.players.findIndex(p=>p.handle===r.handle)%colors.length]}}/></div></div><strong className="mono">{r.points}</strong></div>)}<div className="sync-info"><span>{room.demo?'Local simulated verdicts':room.lastSync?'Checked '+new Date(room.lastSync*1000).toLocaleTimeString():'Waiting for first sync'}</span>{!room.demo&&!session.spectator&&room.status!=='lobby'&&room.status!=='finished'&&<button className="btn tiny secondary" disabled={busy||room.syncing||now<room.nextSync} onClick={()=>void onPost('sync')}>{room.syncing?<PixelLoader label="Checking"/>:<><Icon name="refresh" size={14}/>{now<room.nextSync?'Next '+Math.max(0,Math.ceil(room.nextSync-now))+'s':'Refresh'}</>}</button>}</div></section>
 {room.status!=='lobby'&&<section className="activity surface"><div className="section-head"><h2>Recent claims</h2><span className="muted">{claims.length}</span></div>{claims.length?claims.slice(0,5).map(c=><div className="activity-row" key={c.id}><span className="mono">{clock(c.time-(room.start||0))}</span><div><b>{c.handle}</b><small>{c.problem}</small></div><strong className="positive mono">+{c.points}</strong></div>):<p className="empty compact">First accepted solve will appear here.</p>}</section>}
 {room.ranked&&!room.demo&&!session.spectator&&room.status==='active'&&remaining>0&&<button className="btn secondary wide" disabled={busy||room.syncing} onClick={()=>{if(window.confirm('Resign and lose this match? Your Elo will drop.'))void onPost('resign')}}>Resign</button>}
 {room.demo&&host&&room.status==='active'&&<button className="btn secondary wide" disabled={busy||pending.length>0} onClick={()=>void onPost('finish-demo')}>Finish simulation <Icon name="flag"/></button>}
 </aside></div>{room.status==='finished'&&<Results room={room} session={session}/>}</div>
}
