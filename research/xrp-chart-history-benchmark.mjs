import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {detectChartPatterns} from "./xrp-chart-patterns.mjs";
const MIN=60000,DAY=86400000;
const JUL=Date.UTC(2026,6,1),SEP=Date.UTC(2026,8,1),OCT=Date.UTC(2026,9,1),H=5,W=20;
const clip=(x,a,b)=>Math.max(a,Math.min(b,x)),mean=x=>x.reduce((s,v)=>s+v,0)/x.length;
const clipP=x=>clip(x,1e-7,1-1e-7);
const logistic=x=>1/(1+Math.exp(-x));
const features=(bars,i)=>{
 const r=k=>Math.log(bars[i].close/bars[i-k].close);
 const trailing=bars.slice(i-W+1,i+1);
 const vol=Math.sqrt(mean(trailing.map((b,j)=>Math.log(b.close/bars[i-W+j].close)**2)));
 const v=mean(trailing.slice(0,-5).map(b=>b.volume));
 return [clip(r(5)*100,-3,3),clip(r(1)*100,-3,3),clip(vol*100,0,3),v>0?clip(Math.log1p(mean(trailing.slice(-5).map(b=>b.volume))/v)-Math.log(2),-1,3):0];
};
function fit(rows,select){
 const width=select(rows[0]).length;
 const w=Array(width+1).fill(0), dot=x=>x.reduce((s,v,i)=>s+v*w[i+1],w[0]);
 const X=rows.map(r=>[1,...select(r)]);
 for(let t=0;t<350;t++){
   const g=w.map((v,i)=>i?.02*v:0);
   for(let i=0;i<rows.length;i++){
    const x=X[i], e=(logistic(dot(x.slice(1)))-rows[i].y)/rows.length;
    for(let j=0;j<w.length;j++)g[j]+=e*x[j];
   }
   for(let j=0;j<w.length;j++)w[j]-=.4*g[j];
 }
 return r=>logistic(dot(select(r)));
}
const pat=x=>[x.dir,+x.family.startsWith("DOUBLE"),+x.family.startsWith("TRIPLE"),x.dir*+x.family.startsWith("DOUBLE"),x.dir*+x.family.startsWith("TRIPLE")];
const loss=(p,y)=>(p-y)**2;
function summary(rows,sets){
 return Object.fromEntries(Object.entries(sets).map(([k,f])=>[k,{
  accuracy:mean(rows.map(r=>{const p=f(r);return p===.5?.5:Number(Number(p>.5)===r.y)})),
  brier:mean(rows.map(r=>loss(f(r),r.y))),
  logLoss:mean(rows.map(r=>{const p=clipP(f(r));return -(r.y*Math.log(p)+(1-r.y)*Math.log(1-p))}))
 }]));
}
function blockCI(rows,a,b){
 let seed=0x61c88647;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/2**32;
 const byDay=new Map();
 for(const r of rows){
  const d=Math.floor(r.end/DAY), x=byDay.get(d)??[0,0];x[0]+=loss(a(r),r.y)-loss(b(r),r.y);x[1]++;byDay.set(d,x);
 }
 const d=[...byDay.values()], draws=[];
 for(let i=0;i<2000;i++){
  let s=0,n=0;
  for(let j=0;j<d.length;j++){const [ds,dn]=d[Math.floor(rand()*d.length)];s+=ds;n+=dn}
  draws.push(s/n);
 }
 draws.sort((a,b)=>a-b);return {days:d.length,delta:mean(rows.map(r=>loss(a(r),r.y)-loss(b(r),r.y))),lo:draws[50],hi:draws[1949]};
}
export function evaluate(input,detect,run={from:JUL,split:SEP,to:OCT,minPhaseN:100}){
 const {from,split,to,minPhaseN}=run;
 let prev=null,dupes=0,gaps=0;
 const bars=[];
 for(const row of input.bars){
  if(row.length!==7||row.some(v=>typeof v!=="string"||v.trim()===""||!Number.isFinite(Number(v))))throw Error("malformed source row");
  const [epoch,open,high,low,close,volume,trades]=row.map(Number),startMs=epoch*1000;
  if(!Number.isSafeInteger(startMs)||startMs%MIN!==0||open<=0||close<=0||low<=0||low>Math.min(open,close)||high<Math.max(open,close)||volume<=0||!Number.isSafeInteger(trades)||trades<=0)throw Error("invalid OHLCVT");
  if(startMs===prev)dupes++;
  if(prev!==null&&startMs<=prev)throw Error("duplicate or nonchronological source");
  if(prev!==null&&startMs-prev>MIN)gaps+=(startMs-prev)/MIN-1;
  prev=startMs;
  if(startMs<from||startMs>=to) continue;
  const endMs=startMs+MIN;
  bars.push({open,high,low,close,volume,startMs,endMs,receivedMs:endMs+500,complete:true});
 }
 const ix=new Map(bars.map((b,i)=>[b.endMs,i])), samples={developing:[],confirmed:[]}, live=new Map();
 const elig={train:0,holdout:0};
 function eligible(i) {
  if(i<W||i+H>=bars.length)return null;
  const b=bars[i],e=bars[i+H];
  if(e.endMs-bars[i-W].endMs!==(H+W)*MIN||b.close===e.close)return null;
  if(bars[i-W].startMs>=from&&e.endMs<split) return "train";
  if(bars[i-W].startMs>=split&&e.endMs<=to) return "holdout";
  return null;
 }
 for(let i=W;i<bars.length-H;i++){const z=eligible(i);if(z)elig[z]++;}
 for(const e of detect(bars,{extendedShapes:true})){
  if(e.type==="COVERAGE_RESET"){live.clear();continue;}
  const m=/^(DOUBLE_(TOP|BOTTOM)|TRIPLE_(TOP|BOTTOM)|(?:INVERSE_)?HEAD_AND_SHOULDERS)_(DEVELOPING|CONFIRMED|INVALIDATED)$/.exec(e.type);
  if(!m)continue;
  const family=m[1],phase=m[4].toLowerCase(),i=ix.get(e.knownBarEndMs),part=eligible(i), b=bars[i];
  if(phase==="developing")live.set(e.candidateId,{seen:e.availableMs,part});
  const pair=live.get(e.candidateId);
  if(phase!=="developing") live.delete(e.candidateId);
  if(!part||phase==="invalidated")continue;
  if(e.availableMs!==b.receivedMs||e.availableMs<b.endMs)throw Error("backdated event");
  const dir=(family.endsWith("BOTTOM")||family.startsWith("INVERSE"))?1:-1;
  const data=features(bars,i), y=Number(bars[i+H].close>b.close);
  samples[phase].push({family,dir,end:b.endMs,y,part,data,lead:phase==="confirmed"&&pair?.part===part?(e.availableMs-pair.seen)/MIN:null});
 }
 const results={};
 for(const [phase,records] of Object.entries(samples)){
  const train=records.filter(x=>x.part==="train"),test=records.filter(x=>x.part==="holdout");
  if(train.length<minPhaseN||test.length<minPhaseN){results[phase]={status:"INSUFFICIENT_SAMPLE",train:train.length,holdout:test.length};continue;}
  const base=mean(train.map(r=>r.y));
  const onlyPrice=r=>r.data.slice(0,2);
  const onlyCandle=r=>r.data;
  const models={
   coin:()=>.5, trainingRate:()=>base,
   hardMomentum:r=>r.data[0]===0?.5:Number(r.data[0]>0),
   hardPattern:r=>Number(r.dir===1),
   fittedMomentum:fit(train,onlyPrice),
   candleFeatures:fit(train,onlyCandle),
   fittedPattern:fit(train,pat),
   combined:fit(train,r=>[...onlyCandle(r),...pat(r)]),
  };
  const families={};
  for(const fam of [...new Set(test.map(x=>x.family))].sort()){
   const rs=test.filter(x=>x.family===fam);
   const lead=rs.map(x=>x.lead).filter(x=>x!==null).sort((a,b)=>a-b);
   families[fam]={n:rs.length,leadPairs:lead.length,medianMinutesToConfirmation:lead.length?(lead[Math.floor((lead.length-1)/2)]+lead[Math.ceil((lead.length-1)/2)])/2:null,
     rawPattern:summary(rs,{hardPattern:models.hardPattern,hardMomentum:models.hardMomentum,trainingRate:models.trainingRate})};
  }
  results[phase]={train:train.length,holdout:test.length,holdoutCoverage:test.length/elig.holdout,holdoutUniqueCoverage:new Set(test.map(x=>x.end)).size/elig.holdout,
   metrics:summary(test,models),combinedVsCandles:blockCI(test,models.combined,models.candleFeatures),families};
 }
 return {method:"frozen-historical-5m-xrp-v1",barAvailability:"assumed candle end +500ms, not witnessed receipt",volume:"unsigned traded volume only; no executed side, spread, depth or liquidity evidence",
   scope:"5-minute spot close-direction proxy, not settlement or live evaluation",from,split,to,minuteBars:bars.length,first:bars[0]?.startMs??null,last:bars.at(-1)?.endMs??null,dupes,gaps,elig,results};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
 if (!["--stdin"].includes(process.argv[2])||process.argv.length!==3) throw Error("Expected --stdin with the frozen historical input JSON");
 const input=JSON.parse(readFileSync(0,"utf8")), {bars,...provenance}=input;
 if (provenance.member!=="XRPUSD_1.csv"||provenance.memberSHA256!=="c68c49abbc565b6f6a1619913508f4194f329b4267b2af4e50d0d4b4475bc45c"||!Array.isArray(bars)) throw Error("Input does not match the frozen official archive member");
 console.log(JSON.stringify({provenance,report:evaluate(input,detectChartPatterns)},null,2));
}
