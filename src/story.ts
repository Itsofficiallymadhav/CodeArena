/** Scene timing is a normalized scroll timeline, independent of rendering. */
export const chapters=[
 {name:'The challenge',title:'One arena.\nTwo contenders.',copy:'Every solve is a move. Every accepted answer changes the match.',start:0,end:.10,action:'Hold to begin'},
 {name:'The face-off',title:'Find your rival.',copy:'Choose a format, set your difficulty, and enter the same problem set.',start:.10,end:.20,action:'Hold to fight'},
 {name:'First exchange',title:'Think fast. Strike first.',copy:'Copper strikes. Slate counters. Neither contender has the advantage yet.',start:.20,end:.37,action:''},
 {name:'Power rising',title:'Break your limits.',copy:'The two contenders gather their energy. Every move matters now.',start:.37,end:.52,action:'Hold to unleash'},
 {name:'Energy exchange',title:'Release your power.',copy:'Copper sends a flame burst. Slate answers with a surge of blue energy.',start:.52,end:.67,action:''},
 {name:'Final clash',title:'One last strike.',copy:'Both rush forward. Their final fists meet, and the arena begins to fracture.',start:.67,end:.77,action:''},
 {name:'The anomaly',title:'A rift opens.',copy:'The final impact tears open a passage to a world beyond the fight.',start:.77,end:.86,action:'Hold to enter the rift'},
 {name:'Beyond the arena',title:'The next move is yours.',copy:'The arena opens into your competition command center.',start:.86,end:.96,action:''},
 {name:'Command center',title:'Ready to compete?',copy:'Create a round, join a friend, or open a working simulation of the Arena.',start:.96,end:1,action:''},
] as const;
export const clamp=(v:number,min=0,max=1)=>Math.min(max,Math.max(min,v));
export const ease=(v:number)=>{v=clamp(v);return v*v*(3-2*v)};
export const slice=(p:number,a:number,b:number)=>clamp((p-a)/(b-a));
export const chapterAt=(p:number)=>chapters.findIndex((c,i)=>p<c.end||i===chapters.length-1);
const pulse=(p:number,a:number,b:number,c:number,d:number)=>ease(slice(p,a,b))*(1-ease(slice(p,c,d)));
/** Linear time through a deterministic set of choreographed key poses. */
function pose(p:number,keys:readonly (readonly [number,number])[]){let f=0;for(const [at,n] of keys){if(p<at)break;f=n;}return f;}
export function fightAt(p:number){
 const advance=ease(slice(p,.10,.22)),ex1=pulse(p,.20,.25,.26,.29),ex2=pulse(p,.28,.32,.33,.37);
 const close=ease(slice(p,.67,.735)),recoil=ease(slice(p,.754,.80));
 const charge=pulse(p,.37,.475,.745,.79);
 const warmFlight=slice(p,.535,.595),coolFlight=slice(p,.608,.666);
 const warmProjectile=pulse(p,.526,.54,.586,.60),coolProjectile=pulse(p,.601,.615,.657,.672);
 const first=pose(p,[[.12,1],[.20,0],[.225,1],[.246,2],[.27,0],[.298,3],[.345,0],[.377,3],[.46,0],[.52,1],[.536,2],[.575,0],[.62,3],[.67,1],[.72,2],[.755,3],[.80,0]]);
 const second=pose(p,[[.12,1],[.20,0],[.244,3],[.27,0],[.292,1],[.315,2],[.344,0],[.377,3],[.46,0],[.55,3],[.60,1],[.611,2],[.65,0],[.67,1],[.72,2],[.755,3],[.80,0]]);
 const warmImpact=pulse(p,.25,.254,.262,.274),coolImpact=pulse(p,.318,.322,.33,.343);
 const energyImpact=pulse(p,.578,.587,.591,.607)+pulse(p,.649,.657,.663,.677);
 const clash=pulse(p,.735,.747,.757,.773);
 return {
  first,second,spread:.30-.085*advance+.07*ease(slice(p,.345,.40))-.185*close+.19*recoil,
  firstOffset:.049*ex1-.035*ex2,secondOffset:.039*ex1-.049*ex2,
  warmImpact,coolImpact,energyImpact:clamp(energyImpact),clash,advance,charge,warmFlight,coolFlight,warmProjectile,coolProjectile,
  portal:ease(slice(p,.77,.84)),cross:ease(slice(p,.86,.95)),fightOpacity:1-ease(slice(p,.86,.93)),
 };
}
