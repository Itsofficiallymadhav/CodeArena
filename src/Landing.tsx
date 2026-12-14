import React,{useEffect,useRef,useState} from 'react';
import {chapters,chapterAt,clamp} from './story';
import {StoryScene} from './StoryScene';
import {Mark} from './icons';
import {PixelLoader} from './PixelLoader';
import './landing.css';

export type LegalKind='terms'|'privacy';
type Props={onArena:(mode?:'lockout'|'classic')=>void;onDemo:()=>Promise<void>;onTraining:()=>void;onRankings:()=>void;onHistory:()=>void;onLegal:(kind:LegalKind)=>void};
function HoldButton({label,onComplete,reduced}:{label:string;onComplete:()=>void;reduced:boolean}){
 const node=useRef<HTMLButtonElement>(null),raf=useRef(0),started=useRef(0),down=useRef(false),finished=useRef(false);
 const [held,setHeld]=useState(false);
 function reset(){down.current=false;cancelAnimationFrame(raf.current);setHeld(false);node.current?.style.setProperty('--hold','0%');}
 function begin(){if(down.current)return;finished.current=false;down.current=true;started.current=performance.now();setHeld(true);
  const tick=(t:number)=>{if(!down.current)return;const p=clamp((t-started.current)/850);node.current?.style.setProperty('--hold',p*100+'%');
   if(p>=1){finished.current=true;reset();onComplete();return;}raf.current=requestAnimationFrame(tick);};raf.current=requestAnimationFrame(tick);
 }
 useEffect(()=>()=>{cancelAnimationFrame(raf.current);down.current=false;},[]);
 return <button ref={node} className={'hold-action '+(held?'holding':'')} aria-label={label+' (hold or press Enter)'} onPointerDown={e=>{if(e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);begin();}} onPointerUp={reset} onPointerCancel={reset} onLostPointerCapture={reset} onBlur={reset} onClick={e=>{if(e.detail===0||reduced){if(!finished.current){reset();onComplete();}}}}><span className="hold-fill"/><span>{held?'Keep holding':label}</span><kbd>ENTER</kbd></button>;
}
export function Landing({onArena,onDemo,onTraining,onRankings,onHistory,onLegal}:Props){
 const story=useRef<HTMLElement>(null),stage=useRef<HTMLDivElement>(null),p=useRef(0),[chapter,setChapter]=useState(0),[percent,setPercent]=useState(0);
 const [reduced,setReduced]=useState(()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const current=chapters[chapter],final=chapter===chapters.length-1;
 useEffect(()=>{const media=window.matchMedia('(prefers-reduced-motion: reduce)'),change=()=>setReduced(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
 useEffect(()=>{
  let req=0;
  const measure=()=>{req=0;const el=story.current,s=stage.current;if(!el||!s)return;const r=el.getBoundingClientRect();
   const inset=parseFloat(getComputedStyle(s).top)||0;const v=clamp((inset-r.top)/Math.max(1,el.offsetHeight-s.offsetHeight));p.current=v;setChapter(chapterAt(v));setPercent(Math.round(v*100));};
  const scroll=()=>{if(!req)req=requestAnimationFrame(measure);};
  measure();window.addEventListener('scroll',scroll,{passive:true});window.addEventListener('resize',scroll);
  return()=>{window.removeEventListener('scroll',scroll);window.removeEventListener('resize',scroll);cancelAnimationFrame(req);};
 },[]);
 function go(index:number){const el=story.current,s=stage.current;if(!el||!s)return;const y=window.scrollY+el.getBoundingClientRect().top-(parseFloat(getComputedStyle(s).top)||0);const q=chapters[Math.min(index,chapters.length-1)].start+.008;window.scrollTo({top:y+(el.offsetHeight-s.offsetHeight)*q,behavior:reduced?'auto':'smooth'});}
 async function demo(){if(busy)return;setBusy(true);setError('');try{await onDemo();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div className="landing">
  <header className="landing-nav"><button className="landing-brand" onClick={()=>window.scrollTo({top:0,behavior:reduced?'auto':'smooth'})}><span className="landing-mark"><Mark/></span>CodeArena<span className="brand-caption">COMPETITIVE PROGRAMMING</span></button><nav aria-label="Landing navigation"><a href="#how-it-works" onClick={e=>{e.preventDefault();document.getElementById('how-it-works')?.scrollIntoView({behavior:reduced?'auto':'smooth'});}}>How to play</a><button onClick={()=>onArena()} className="landing-nav-cta">Enter Arena <span aria-hidden="true">↗</span></button></nav></header>
  <main>
   <section ref={story} className="story-run" aria-label="An interactive story: The next move">
    <div ref={stage} className={'story-stage chapter-'+chapter+(final?' chapter-final':'')}>
     <StoryScene progress={p} reduced={reduced}/>
     <div className="scene-dim" aria-hidden="true"/>
     <div className="story-top"><span className="story-index"><b>0{chapter+1}</b><span>/ 0{chapters.length}<small>{current.name}</small></span></span><div className="story-serial"><span>STORY PROGRESS</span><span className="progress-segments" aria-hidden="true">{Array.from({length:18},(_,i)=><i key={i} className={percent>=Math.round((i+1)*100/18)?'filled':''}/>)}</span><span>{percent.toString().padStart(2,'0')}%</span></div><button className="skip-story" onClick={()=>onArena()}>Skip story <span aria-hidden="true">»</span></button></div>
     <div className="story-copy" key={chapter}>
      <span className="story-kicker">{chapter===0?'CODEARENA / THE NEXT MOVE':current.name}</span>
      {chapter===0?<h1>{current.title}</h1>:<h2>{current.title}</h2>}
      <p>{current.copy}</p>
      {chapter===0&&<span className="product-caption">Race through real Codeforces problems with friends.</span>}
     </div>
     {[2,3,4,5].includes(chapter)&&<div className="duel-labels" aria-hidden="true"><span>01 / COPPER <b>CHALLENGER</b></span><span>02 / SLATE <b>CHALLENGER</b></span></div>}
     {final&&<div className="monitor-message" aria-hidden="true"><span>CODEARENA</span><b>READY</b><span>COMMAND CENTER ONLINE</span></div>}
     <div className="story-bottom">
      <div className="story-direction"><span className="key-square">↓</span><span>{final?'Explore the product below':'Scroll to advance'}<small>{chapter===0?'An original interactive story':current.name}</small></span></div>
      <div className="story-controls">{current.action?<HoldButton key={chapter} label={current.action} onComplete={()=>go(chapter+1)} reduced={reduced}/>:final?<button className="landing-primary" onClick={()=>onArena()}>Enter Arena</button>:<button className="continue-action" onClick={()=>go(chapter+1)}>Continue <span>↓</span></button>}</div>
      <div className="story-mini-nav" aria-label="Story chapters">{chapters.map((c,i)=><button key={c.name} title={c.name} aria-label={'Jump to '+c.name} aria-current={chapter===i?'step':undefined} className={chapter===i?'current':''} onClick={()=>go(i)}>{i+1}</button>)}</div>
     </div>
    </div>
   </section>
   <section className="product-section" id="how-it-works">
    <div className="product-intro"><div><div className="eyebrow"><span/> THE REAL ARENA</div><h2>Your move.<br/>Your match.</h2></div><div><p>CodeArena is a competition workspace for solving archived Codeforces problems together. The match is decided by accepted submissions, not the cutscene.</p><button className="landing-primary" onClick={()=>onArena()}>Open command center <span aria-hidden="true">↗</span></button></div></div>
    <div className="product-content">
     <div className="product-demo"><span className="product-demo-label">LIVE PRODUCT / SIMULATION MODE</span><div className="demo-visual"><img src="/art/command.webp" alt="The illustrated competition command center" loading="lazy"/><div className="demo-screen"><Mark/><b>TRY THE ARENA</b><span>Working demo room</span></div></div><div className="demo-body"><div><h3>Play an actual practice round.</h3><p>Use real room controls, simulated verdicts, standings and the replay. No external account required. Demo results never enter ranked standings.</p></div><button className="landing-primary" disabled={busy} onClick={()=>void demo()}>{busy?<PixelLoader label="Creating demo"/>:'Launch working demo'}</button>{error&&<p className="notice error" role="alert">{error}</p>}</div></div>
     <div className="product-steps"><h3>How a round works</h3>{[{title:'Set the challenge',copy:'Choose Lockout or Classic, a rating range, problem count and time limit.'},{title:'Solve and compete',copy:'Submit on Codeforces. The server checks accepted verdicts and updates the scoreboard.'},{title:'Review and improve',copy:'Inspect the replay, match log and personalized Training Lab. Verified players can enter ranked duels.'}].map((s,i)=><article key={s.title}><span className="step-number">0{i+1}</span><div><h4>{s.title}</h4><p>{s.copy}</p></div></article>)}</div>
    </div>
   </section>
   <section className="format-section" id="formats">
     <div className="format-heading"><div><div className="eyebrow"><span/> CHOOSE YOUR RULES</div><h2>Two ways<br/>to compete.</h2></div><p>Enter the same problem set with your rivals. Choose the rules before the timer starts.</p></div>
     <div className="format-battle">
       <article className="format-side copper-side"><div className="format-fighter copper-fighter" aria-hidden="true"/><div className="format-info"><span className="chapter-label">FORMAT 01</span><h3>Lockout</h3><p>First accepted solve takes the problem. Your rival can still fight for every open problem. Judging times and submission IDs determine the order.</p><button className="landing-primary" onClick={()=>onArena('lockout')}>Set up a Lockout round</button></div></article>
       <div className="format-vs" aria-hidden="true">VS</div>
       <article className="format-side slate-side"><div className="format-fighter slate-fighter" aria-hidden="true"/><div className="format-info"><span className="chapter-label">FORMAT 02</span><h3>Classic</h3><p>Each participant can score once per solved problem. Race the timer and compare your final problem count and points.</p><button className="landing-primary cool-action" onClick={()=>onArena('classic')}>Set up a Classic round</button></div></article>
     </div>
     <p className="format-note">Set the format, difficulty, topic focus, duration and problem count in the Arena.</p>
   </section>
   <section className="dojo-section" id="training">
     <div className="dojo-art"><img src="/art/training-dojo.webp" alt="An original illuminated pixel-art training dojo with arcade consoles" loading="lazy"/><span>TRAINING GROUND / OPEN</span></div>
     <div className="dojo-copy"><div className="eyebrow"><span/> TRAINING LAB</div><h2>Level up<br/>your game.</h2><p>Your next match starts with better practice. The Training Lab examines your public submission history, excludes previous accepted problems, and recommends a new set based on your rating and topic signals.</p><div className="training-levels"><span>01 Warm-up</span><span>02 Focus</span><span>03 Stretch</span></div><button className="landing-primary" onClick={onTraining}>Open Training Lab</button></div>
   </section>
   <section className="review-section" id="review">
     <div className="review-head"><div><div className="eyebrow"><span/> AFTER THE MATCH</div><h2>Every move<br/>tells a story.</h2></div><p>Study the moment a problem changed hands. Learn where you lost time, compare your round, and challenge the rankings when you're ready.</p></div>
     <div className="review-rows">
       <article><span className="step-number">01</span><div><h3>Match history and replays</h3><p>Open recent rooms, inspect adjudicated claims, replay the score progression and see the submission ledger.</p></div><button className="landing-primary" onClick={onHistory}>Open match log</button></article>
       <article><span className="step-number">02</span><div><h3>Verified ranked duels</h3><p>Sign in with Codeforces and compete in head-to-head ranked matches. Only final verified matches count toward CodeArena Elo.</p></div><button className="landing-primary" onClick={onRankings}>View rankings</button></article>
     </div>
   </section>
   <section className="final-section"><div className="final-inner"><span className="chapter-label">YOUR NEXT ROUND</span><h2>The arena<br/>is waiting.</h2><p>Bring a rival, train your weak spots, or try a simulated match right now.</p><div className="final-actions"><button className="landing-primary" onClick={()=>onArena()}>Enter Arena</button><button className="hold-action" disabled={busy} onClick={()=>void demo()}>{busy?<PixelLoader label="Creating demo"/>:'Try the working demo'}</button></div>{error&&<p className="notice error" role="alert">{error}</p>}</div></section>
  </main>
  <footer className="landing-footer"><div className="footer-brand"><Mark/> CodeArena<small>Unofficial Codeforces practice tool.</small></div><div><button onClick={()=>onLegal('terms')}>Terms of Service</button><button onClick={()=>onLegal('privacy')}>Privacy Policy</button><a href="https://codeforces.com/problemset" target="_blank" rel="noreferrer">Codeforces ↗</a></div><button className="landing-nav-cta" onClick={()=>onArena()}>Enter Arena</button></footer>
 </div>;
}
