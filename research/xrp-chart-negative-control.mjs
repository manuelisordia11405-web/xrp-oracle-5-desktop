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
for(let p=0;p<paths;p++){
 const b=features(), ix=new Map(b.map((x,i)=>[x.endMs,i])),seen={developing:new Set(),confirmed:new Set()};
 const perPath={developing:0,confirmed:0};
 for(const e of detectChartPatterns(b)){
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
 for(const k of Object.keys(blocks)) if(perPath[k])blocks[k].push(perPath[k]);
}
console.log(JSON.stringify({scope:'SYNTHETIC_IID_NO_EDGE',paths,minuteBarsPerPath:220,horizonMinutes:h,metrics,
  pathsWithCandidates:Object.fromEntries(Object.entries(blocks).map(([k,v])=>[k,v.length])),
  note:'Signals within a path overlap; raw counts are not independent draws. No model weights or real XRP data.'},null,2));
