import React,{useEffect,useRef,useState} from 'react';
import './pixel-loader.css';

/** A small, functional pixel activity indicator; layout and implementation are original. */
export function PixelLoader({label,showTimer=false}:{label:string;showTimer?:boolean}){
 const started=useRef(performance.now()),[elapsed,setElapsed]=useState(0);
 useEffect(()=>{
   if(!showTimer)return;
   const id=window.setInterval(()=>setElapsed(Math.floor((performance.now()-started.current)/100)/10),100);
   return()=>window.clearInterval(id);
 },[showTimer]);
 return <span className="pixel-loader" role="status" aria-label={label}>
   <span className="pixel-loader-cells" aria-hidden="true">
     {[0,1,2,7,3,6,5,4].map((delay,i)=><i key={i} style={{animationDelay:delay*90+'ms'}}/>)}
   </span>
   <span>{label}</span>{showTimer&&<span className="pixel-loader-time" aria-hidden="true">{elapsed.toFixed(1)}s</span>}
 </span>
}

/** Placeholder geometry approximates the future rows instead of showing fictitious data. */
export function LoadingRows({label,rows=3}:{label:string;rows?:number}){
 return <section className="loading-rows" aria-busy="true">
  <PixelLoader label={label} showTimer/>
  <div className="skeleton-list" aria-hidden="true">{Array.from({length:rows},(_,i)=><div key={i} className="skeleton-row"><i/><span/><b/></div>)}</div>
 </section>
}
