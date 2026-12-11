// A frozen policy experiment, never a live signal or broker action.
export const GATE_V1 = Object.freeze({
  horizon:5, distanceCutsBps:Object.freeze([5,15]), volatilityCutsBps:Object.freeze([6,15]),
  minCalPairs:60,minCalUtcDays:6,minHoldoutPairs:100,minMeanBrierGain:.01,minWinningDayFraction:2/3
});
const SCOPE=["exchange_proxy","kalshi_official"];
const safe=Number.isSafeInteger,finite=Number.isFinite;
const prob=p=>finite(p)&&p>=0&&p<=1;
const key=r=>JSON.stringify([r.scope,r.id,r.closeMs]);
const slot=(x,[a,b])=>x<a?0:x<b?1:2;
const bin=r=>[slot(Math.abs(r.distanceBps),GATE_V1.distanceCutsBps),slot(r.volatilityBps,GATE_V1.volatilityCutsBps)].join(":");
const error=(p,y)=>(p-y)**2;
const mean=x=>x.length?x.reduce((a,b)=>a+b,0)/x.length:null;
const day=ms=>Math.floor(ms/86400000);
function score(rows,fn){
 const sample=rows.map(r=>[fn(r),r.y]);
 return {n:sample.length,brier:mean(sample.map(([p,y])=>error(p,y))),
   accuracy:mean(sample.map(([p,y])=>p===.5?.5:Number(Number(p>.5)===y)))};
}
export function evaluateFiveMinuteGate({rows,outcomes,splitMs,evaluatedAtMs,version}){
 if(!Array.isArray(rows)||!Array.isArray(outcomes)||!safe(splitMs)||!safe(evaluatedAtMs)||
    evaluatedAtMs<=splitMs||typeof version!=="string"||!version.trim())throw new TypeError("invalid paper experiment specification");
 const labels=new Map(),unique=new Map();
 for(const y of outcomes){
   if(!y||!SCOPE.includes(y.scope)||typeof y.id!=="string"||!y.id||!safe(y.closeMs)||
     !safe(y.publishedMs)||y.publishedMs<y.closeMs||y.publishedMs>evaluatedAtMs||![0,1].includes(y.y)||
     !(finite(y.target)&&y.target>0)||y.source!==(y.scope==="kalshi_official"?"kalshi_finalized":"exchange_observed"))continue;
   const k=key(y);labels.set(k,labels.has(k)?null:y);
 }
 for(const r of rows){
   if(!r||r.horizon!==5||!SCOPE.includes(r.scope)||typeof r.id!=="string"||!r.id||!safe(r.closeMs))continue;
   const k=key(r);unique.set(k,unique.has(k)?null:r);
 }
 const scopes={};
 for(const scope of SCOPE){
   const train=[],test=[];let excluded=0;
   for(const r of unique.values()){
     if(!r||r.scope!==scope||r.version!==version)continue;
     const due=r.closeMs-300000,y=labels.get(key(r));
     if(!safe(r.observedMs)||r.observedMs<due-10000||r.observedMs>due||
        !y||r.target!==y.target||![0,1].includes(r.targetSide)||!prob(r.challengerProbability)||
        !finite(r.distanceBps)||!finite(r.volatilityBps)||r.volatilityBps<0){excluded++;continue;}
     const p={...r,y:y.y};
     if(r.closeMs<splitMs&&y.publishedMs<splitMs)train.push(p);
     else if(r.observedMs>=splitMs&&r.closeMs>splitMs)test.push(p);
     else excluded++;
   }
   const policy={};
   for(let dist=0;dist<3;dist++)for(let vol=0;vol<3;vol++){
     const name=dist+":"+vol,on=train.filter(r=>bin(r)===name);
     const daily=new Map();
     const gains=on.map(r=>{
       const gain=error(r.targetSide,r.y)-error(r.challengerProbability,r.y);
       const d=day(r.closeMs);if(!daily.has(d))daily.set(d,[]);daily.get(d).push(gain);return gain;
     });
     const dailyMeans=[...daily.values()].map(mean);
     const fraction=dailyMeans.length?dailyMeans.filter(x=>x>0).length/dailyMeans.length:null;
     const gain=mean(gains);
     policy[name]={paired:on.length,days:dailyMeans.length,meanPairedGain:gain,winningDayFraction:fraction,
       passes:on.length>=GATE_V1.minCalPairs&&dailyMeans.length>=GATE_V1.minCalUtcDays&&
       gain>=GATE_V1.minMeanBrierGain&&fraction>=GATE_V1.minWinningDayFraction};
   }
   const meta={calibrationN:train.length,holdoutN:test.length,excluded,policy};
   if(test.length<GATE_V1.minHoldoutPairs){scopes[scope]={status:"INSUFFICIENT_HOLDOUT",...meta};continue;}
   const allowed=test.filter(r=>policy[bin(r)].passes);
   const heldPair=fn=>score(allowed,fn);
   scopes[scope]={status:"PAPER_HOLDOUT",...meta,
     gateCoverage:allowed.length/test.length,abstentions:test.length-allowed.length,
     accepted:{challenger:heldPair(r=>r.challengerProbability),baseline:heldPair(r=>r.targetSide)},
     allIdenticalRows:{
       challenger:score(test,r=>r.challengerProbability),baseline:score(test,r=>r.targetSide),
       gateWithBaselineFallback:score(test,r=>policy[bin(r)].passes?r.challengerProbability:r.targetSide)
     }};
 }
 return {paperOnly:true,version,splitMs,evaluatedAtMs,config:GATE_V1,
   note:"Gate thresholds are predefined descriptive evidence rules, not a significance test. Baseline fallback is evaluated separately; abstentions are not predictions.",scopes};
}
