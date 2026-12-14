import {useEffect,useRef,useState} from 'react';
import type {MutableRefObject} from 'react';
import {clamp,ease,fightAt,slice} from './story';

const asset=(name:string)=>'/art/'+name+'.webp';
export function StoryScene({progress,reduced}:{progress:MutableRefObject<number>;reduced:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null),[ready,setReady]=useState(false),[failed,setFailed]=useState(false);
 useEffect(()=>{
  const el=canvas.current;if(!el)return;const context=el.getContext('2d',{alpha:false});if(!context){setFailed(true);return;}const ctx:CanvasRenderingContext2D=context;
  let disposed=false,frame=0,w=1,h=1,assets:HTMLImageElement[]=[],visible=true,lastP=-1;
  const resize=()=>{const r=el.getBoundingClientRect();const scale=Math.min(1.25,window.devicePixelRatio||1);w=Math.max(1,Math.round(r.width*scale));h=Math.max(1,Math.round(r.height*scale));el.width=w;el.height=h;ctx.imageSmoothingEnabled=false;lastP=-1;};
  const ro=new ResizeObserver(resize);ro.observe(el);resize();const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;if(visible)lastP=-1;});io.observe(el);
  // Source sprite artwork is an eight-frame transparent sheet. Use a separate
  // canvas to remove the near-transparent matte left by the export, then crop
  // each pose from the sheet at render time without touching the original.
  let sprites:HTMLCanvasElement|null=null;
  function cleanSheet(im:HTMLImageElement){
   const sheet=document.createElement('canvas');sheet.width=im.width;sheet.height=im.height;const c=sheet.getContext('2d',{willReadFrequently:true});if(!c)return null;c.drawImage(im,0,0);const d=c.getImageData(0,0,im.width,im.height);
   for(let i=3;i<d.data.length;i+=4){const a=d.data[i];d.data[i]=a<80?0:a<165?Math.round((a-80)*255/85):255;}c.putImageData(d,0,0);return sheet;
  }
  const cover=(im:HTMLImageElement,zoom=1,dy=0)=>{const s=Math.max(w/im.width,h/im.height)*zoom;const dw=im.width*s,dh=im.height*s;ctx.drawImage(im,Math.round((w-dw)/2),Math.round((h-dh)/2+dy),Math.round(dw),Math.round(dh));};
  const ellipse=(x:number,y:number,rx:number,ry:number)=>{ctx.beginPath();ctx.ellipse(x,y,Math.max(1,rx),Math.max(1,ry),0,0,Math.PI*2);};
  function fighter(which:number,pose:number,x:number,feet:number,height:number,alpha:number,breath:number){
   if(!sprites)return;
   const sw=sprites.width/4,sh=sprites.height/2;
   const size=height*sw/sh;
   ctx.save();ctx.globalAlpha=alpha*.32;ctx.fillStyle='#171b21';ellipse(x,feet-2,size*.27,height*.035);ctx.fill();ctx.globalAlpha=alpha;
   // The sheet uses nearly square cells, with the sprite's feet near the bottom edge.
   ctx.drawImage(sprites,Math.round(pose*sw),Math.round(which*sh),Math.floor(sw),Math.floor(sh),Math.round(x-size/2),Math.round(feet-height+breath),Math.round(size),Math.round(height));ctx.restore();
  }
  const load=(n:string)=>new Promise<HTMLImageElement>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=reject;im.src=asset(n);});
  function draw(t:number){
   if(disposed||assets.length!==5)return;
   const p=clamp(progress.current);if(!visible||document.hidden||(reduced&&lastP===p)){frame=requestAnimationFrame(draw);return;}lastP=p;const f=fightAt(p),[arena,control,,portal,effects]=assets;
   const live=reduced?0:t/1000,zoom=1+f.advance*.06+f.clash*.04+f.portal*.035;
   ctx.fillStyle='#191d25';ctx.fillRect(0,0,w,h);
   cover(arena,zoom,Math.round(h*.045*f.advance));
   // The location stays legible while the fighters move toward one another.
   const narrow=w/h<.85,ground=h*(narrow?.80:.84),personH=Math.min(h*.51,w*(narrow?.50:.39)),spread=Math.min(w*.33,Math.max(personH*.34,w*f.spread));
   const recoil=f.clash*Math.sin(p*200)*Math.min(8,w*.008),bob=Math.round(Math.sin(live*3)*1.5);
   const lx=w/2-spread+w*f.firstOffset+recoil,rx=w/2+spread+w*f.secondOffset-recoil;
   const handY=ground-personH*.61;
   // Each effect is a separately illustrated cell in an original pixel-art sheet.
   function effect(cell:number,x:number,y:number,width:number,height:number,alpha:number){
    if(alpha<=.001)return;const sw=effects.width/2,sy=cell<2?0:Math.round(effects.height*.684),sh=cell<2?Math.round(effects.height*.663):effects.height-sy;
    ctx.save();ctx.globalAlpha=clamp(alpha);ctx.drawImage(effects,Math.round((cell%2)*sw),sy,Math.floor(sw),Math.floor(sh),Math.round(x-width/2),Math.round(y-height/2),Math.round(width),Math.round(height));ctx.restore();
   }
   if(f.fightOpacity>.001){
    if(f.charge>.001){
     const pulse=reduced?1:.98+Math.sin(live*4)*.035;
     effect(0,lx,ground-personH*.47,personH*.93*pulse,personH*1.28*pulse,f.charge*.90);
     effect(1,rx,ground-personH*.47,personH*.93*pulse,personH*1.28*pulse,f.charge*.90);
    }
    fighter(0,f.first,lx,ground,personH,f.fightOpacity,bob);
    fighter(1,f.second,rx,ground,personH,f.fightOpacity,-bob);
    if(f.charge>.001){
     ctx.save();ctx.globalAlpha=f.charge*.8;
     for(let i=0;i<20;i++)for(const [side,x,color] of [[0,lx,'#dfaf68'],[1,rx,'#9bc5d8']] as const){
      const u=(i*.173+live*.32+side*.09)%1,dx=Math.sin(i*2.399+live*.6)*(personH*.31)*(1-u*.35),dy=(.96-u*1.03)*personH;
      ctx.fillStyle=color;const size=Math.max(2,Math.round(personH/100));ctx.fillRect(Math.round(x+dx),Math.round(ground-dy),size,size*(i%3===0?3:1));
     }ctx.restore();
    }
    const projectileW=Math.min(personH*.78,w*.23),projectileH=projectileW*.52;
    const warmX=lx+personH*.23+(rx-lx-personH*.43)*f.warmFlight;
    const coolX=rx-personH*.23-(rx-lx-personH*.43)*f.coolFlight;
    effect(2,warmX,handY,projectileW,projectileH,f.warmProjectile);
    effect(3,coolX,handY,projectileW,projectileH,f.coolProjectile);
   }
   // Small pixel sparks illustrate individual blocks; the major final contact
   // is the only event that opens the portal.
   function sparks(cx:number,cy:number,strength:number,blue=false,scale=1){
    if(strength<=.01)return;ctx.save();ctx.globalAlpha=strength;
    const rr=personH*.24*scale;
    for(let i=0;i<18;i++){const a=i*2.399963,dist=rr*(.42+(i%5)*.12),x=Math.cos(a),y=Math.sin(a);
     ctx.fillStyle=i%3===0?'#f4e4b8':blue?'#90c6d9':'#d18a51';
     const unit=Math.max(2,Math.round(w/550));const steps=3+i%3;
     for(let j=0;j<steps;j++){const d=dist*j/steps;ctx.fillRect(Math.round(cx+x*d),Math.round(cy+y*d),unit*(i%4===0?2:1),unit);}
    }ctx.restore();
   }
   sparks(rx-personH*.24,handY,f.warmImpact,false,.80);
   sparks(lx+personH*.24,handY,f.coolImpact,true,.80);
   sparks(p<.61?rx-personH*.23:lx+personH*.23,handY,f.energyImpact,p>.61,1.25);
   sparks(w/2,handY,f.clash,false,2.1);
   sparks(w/2,handY,f.clash*.8,true,1.7);
   if(f.portal>.001&&f.cross<1){
    const cy=h*(narrow?.59:.52),cx=w*.5,baseH=Math.min(h*.76,w*(narrow?1.13:.73)),growth=f.cross;
    // Art remains a textured, rotating dimensional rift; the reveal uses the
    // same center and a growing aperture rather than a separate page fade.
    const ph=baseH*(.14+.86*f.portal)*(1+growth*3.6),pw=ph*portal.width/portal.height;
    ctx.save();ctx.translate(Math.round(cx),Math.round(cy));ctx.rotate(Math.sin(live*.7)*.035+growth*.06);
    ctx.globalAlpha=Math.min(1,f.portal*2.3)*(1-ease(slice(growth,.76,1)));
    ctx.drawImage(portal,-pw/2,-ph/2,pw,ph);ctx.restore();
    // Pixel motes orbit the rim; all positions are deterministic.
    ctx.save();ctx.globalAlpha=f.portal*(1-growth);
    for(let i=0;i<38;i++){const a=i*2.399963+live*.31;const r=(.38+.16*Math.sin(i*3.3+live))*ph;const x=cx+Math.cos(a)*r*.66,y=cy+Math.sin(a)*r;ctx.fillStyle=i%3===0?'#d8f3ea':i%3===1?'#78a8b8':'#437697';const s=Math.max(1,Math.round(w/500))*(i%3===0?2:1);ctx.fillRect(Math.round(x),Math.round(y),s,s);}ctx.restore();
    if(growth>0){
     const max=Math.hypot(w/2,h/2)*1.20,rx=max*growth,ry=rx*(1.22-.22*growth);
     ctx.save();ellipse(cx,cy,rx,ry);ctx.clip();cover(control,1+.11*(1-growth));ctx.restore();
     if(growth<.94){ctx.save();ctx.globalAlpha=.85*(1-ease(slice(growth,.72,.94)));ctx.strokeStyle='#8bc6de';ctx.lineWidth=Math.max(3,w/200);ellipse(cx,cy,rx,ry);ctx.stroke();ctx.restore();}
    }
   }
   if(f.cross>=1)cover(control,1);
   if(p>=.96){cover(control,1+ease(slice(p,.96,1))*.08);}
   // Restrained atmospheric petals before the portal, not a decorative page layer.
   if(p<.86&&!reduced){ctx.save();ctx.globalAlpha=.65*(1-f.cross);for(let i=0;i<19;i++){const x=((i*131.37+live*(12+i%3*7))%w),y=((i*67.13+live*(7+i%5))%h);ctx.fillStyle=i%2?'#d8ab9d':'#9d7471';ctx.fillRect(Math.round(x),Math.round(y),Math.max(2,w/750),Math.max(2,w/900));}ctx.restore();}
   frame=requestAnimationFrame(draw);
  }
  Promise.all(['arena','command','fighters','portal','combat-effects'].map(load)).then(images=>{if(disposed)return;assets=images;sprites=cleanSheet(images[2]);setReady(true);frame=requestAnimationFrame(draw);}).catch(()=>{if(!disposed)setFailed(true);});
  return()=>{disposed=true;cancelAnimationFrame(frame);ro.disconnect();io.disconnect();};
 },[progress,reduced]);
 return <div className="scene-art" aria-hidden="true"><div className="scene-fallback"/><canvas ref={canvas} className={ready?'scene-canvas ready':'scene-canvas'}/>{failed&&<div className="art-error">Scene artwork could not load. Scroll or skip to the Arena.</div>}</div>;
}
