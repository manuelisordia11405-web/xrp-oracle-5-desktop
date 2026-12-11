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
const counter=()=>({n:0,correct:0,pairedMomentumCorrect:0});
const metrics={developing:counter(),confirmed:counter()};
const blocks={developing:[],confirmed:[]};
const paths=512,h=5;
const lifecycle={developed:0,confirmed:0,oppositeClose:0,expired:0,unresolved:0,coverageLost:0};
const leadMs=[],pivotDelayMs=[],progress=[];
const percentile=(samples,p)=>{
 if(!samples.length)return null;
 const ranked=samples.slice().sort((a,b)=>a-b), index=(ranked.length-1)*p;
 return ranked[Math.floor(index)] + (ranked[Math.ceil(index)]-ranked[Math.floor(index)])*(index-Math.floor(index));
};
for(let p=0;p<paths;p++){
 const b=features(), ix=new Map(b.map((x,i)=>[x.endMs,i])),seen={developing:new Set(),confirmed:new Set()};
 const perPath={developing:0,confirmed:0};
 const active=new Map(),pivot=new Map();
 for(const e of detectChartPatterns(b)){
  if(e.type==='SWING_HIGH'||e.type==='SWING_LOW')pivot.set(e.pivotId,e);
  if(e.type==='DOUBLE_TOP_DEVELOPING'||e.type==='DOUBLE_BOTTOM_DEVELOPING'){
   lifecycle.developed++;active.set(e.candidateId,e.availableMs);
   const second=pivot.get(e.secondPivotId),close=b[ix.get(e.knownBarEndMs)].close;
   if(second&&second.price!==e.neckline){
    pivotDelayMs.push(e.availableMs-second.originMs);
    progress.push((close-second.price)/(e.neckline-second.price));
   }
  }else if(e.type==='COVERAGE_RESET'){
   lifecycle.coverageLost+=active.size;active.clear();pivot.clear();
  }else if(active.has(e.candidateId)){
   if(e.reason==='NECKLINE_CLOSE'){lifecycle.confirmed++;leadMs.push(e.availableMs-active.get(e.candidateId));}
   else if(e.reason==='OPPOSITE_CLOSE')lifecycle.oppositeClose++;
   else if(e.reason==='EXPIRED')lifecycle.expired++;
   active.delete(e.candidateId);
  }
  const m=/^DOUBLE_(TOP|BOTTOM)_(DEVELOPING|CONFIRMED)$/.exec(e.type);
  if(!m)continue;
  const kind=m[2].toLowerCase(),i=ix.get(e.knownBarEndMs);
  if(i<5||i+h>=b.length||seen[kind].has(i))continue;
  seen[kind].add(i);
  const pred=m[1]==='BOTTOM'?1:-1;
  const y=Math.sign(b[i+h].close-b[i].close),mo=Math.sign(b[i].close-b[i-5].close);
  if(y===0||mo===0)continue;
  const k=metrics[kind];
  k.n++;k.correct+=Number(pred===y);k.pairedMomentumCorrect+=Number(mo===y);
  perPath[kind]++;
 }
 lifecycle.unresolved+=active.size;
 for(const k of Object.keys(blocks)) if(perPath[k])blocks[k].push(perPath[k]);
}
console.log(JSON.stringify({scope:'SYNTHETIC_IID_NO_EDGE',paths,minuteBarsPerPath:220,horizonMinutes:h,metrics,
  pathsWithCandidates:Object.fromEntries(Object.entries(blocks).map(([k,v])=>[k,v.length])),
  lifecycle:{...lifecycle,medianLeadToConfirmationMinutes:percentile(leadMs,.5)/60000,
    p10LeadToConfirmationMinutes:percentile(leadMs,.1)/60000,p90LeadToConfirmationMinutes:percentile(leadMs,.9)/60000,
    medianSecondPivotToDetectionSeconds:percentile(pivotDelayMs,.5)/1000,
    medianFractionAlreadyMovedTowardNeckline:percentile(progress,.5)},
  note:'Signals within a path overlap; raw counts are not independent draws. No model weights or real XRP data.'},null,2));
