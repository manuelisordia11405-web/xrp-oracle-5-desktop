// Negative control only: invented IID returns do not contain a directional edge.
import {detectChartPatterns} from './xrp-chart-patterns.mjs';
const barMs=60000, origin=Date.parse('2024-01-01T00:00:00Z');
let state=0x98765abc;
const u=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return (state+.5)/2**32;};
const gauss=()=>Math.sqrt(-2*Math.log(u()))*Math.cos(2*Math.PI*u());
const features=()=>{
 const r=[];let value=1;
 for(let j=0;j<220;j++){
  const open=value,close=value*Math.exp(.0025*gauss());value=close;
  const startMs=origin+j*barMs,endMs=startMs+barMs;
  r.push({open,close,high:Math.max(open,close)*Math.exp(.001*u()),low:Math.min(open,close)*Math.exp(-.001*u()),
   startMs,endMs,receivedMs:endMs+500,complete:true});
 }
 return r;
};
// Mean of eligible event-level direction matches. Events within a path can overlap;
// each family/phase is descriptive only, and no thresholds are selected from this run.
const metrics={};
const paths=512,h=5;
const names=['TRIPLE_TOP','TRIPLE_BOTTOM','HEAD_AND_SHOULDERS','INVERSE_HEAD_AND_SHOULDERS'];
for(const name of names)metrics[name]={developing:{n:0,right:0,momentumRight:0},confirmed:{n:0,right:0,momentumRight:0},developed:0,terminalConfirmed:0,invalidated:0,unfinished:0,leadBars:[]};
for(let p=0;p<paths;p++){
 const b=features(), ix=new Map(b.map((x,i)=>[x.endMs,i])),active=new Map();
 for(const e of detectChartPatterns(b,{extendedShapes:true})){
  const name=names.find(n=>e.type.startsWith(n+'_'));
  if(!name)continue;
  const phase=e.type.slice(name.length+1), out=metrics[name];
  if(phase==='DEVELOPING'){out.developed++;active.set(e.candidateId,{name,t:e.availableMs});}
  if(phase==='CONFIRMED'){
   out.terminalConfirmed++;
   const prev=active.get(e.candidateId);
   if(!prev)throw Error('confirmation without earlier candidate');
   out.leadBars.push((e.availableMs-prev.t)/barMs);
  }
  if(phase==='INVALIDATED')out.invalidated++;
  if(phase!=='DEVELOPING')active.delete(e.candidateId);
  if(!['DEVELOPING','CONFIRMED'].includes(phase))continue;
  const i=ix.get(e.knownBarEndMs);
  if(i<5||i+h>=b.length)continue;
  const actual=Math.sign(b[i+h].close-b[i].close), momentum=Math.sign(b[i].close-b[i-5].close);
  if(!actual||!momentum)continue;
  const direction=name==='TRIPLE_BOTTOM'||name==='INVERSE_HEAD_AND_SHOULDERS'?1:-1;
  const row=out[phase.toLowerCase()];
  row.n++;row.right+=Number(direction===actual);row.momentumRight+=Number(momentum===actual);
 }
 for(const a of active.values())metrics[a.name].unfinished++;
}
for(const row of Object.values(metrics)){
 if(row.terminalConfirmed+row.invalidated+row.unfinished!==row.developed)throw Error('incomplete lifecycle accounting');
 row.leadBars.sort((a,b)=>a-b);
 const m=(row.leadBars.length-1)/2;
 row.medianLeadToConfirmationMinutes=m<0?null:(row.leadBars[Math.floor(m)]+row.leadBars[Math.ceil(m)])/2;
 delete row.leadBars;
}
console.log(JSON.stringify({scope:'SYNTHETIC_IID_NO_EDGE',paths,minuteBarsPerPath:220,horizonMinutes:h,metrics,
 note:'Event counts overlap within paths. No tuning, real market data, settlement, or probability claim.'},null,2));
