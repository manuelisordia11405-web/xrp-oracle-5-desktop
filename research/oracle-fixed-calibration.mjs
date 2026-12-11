// Paper candidate only; no runtime use. Fixed 10-bin beta-smoothed recalibration,
// fit once on earlier folds and compared on subsequent held-out reference rounds.
export const CALIBRATION_VERSION="fixed-bins-beta-v1";
const H=[5,3,1], SCOPES=["exchange_proxy","kalshi_official"];
const integer=Number.isSafeInteger;
const probability=p=>Number.isFinite(p)&&p>=0&&p<=1;
const market=x=>JSON.stringify([x.scope,x.id,x.closeMs]);
const checkpoint=x=>JSON.stringify([x.scope,x.id,x.closeMs,x.horizon]);
const bin=p=>Math.min(9,Math.floor(p*10));
const minTrain=200,minTest=100;
function metrics(pairs, selector){
 let hit=0,brier=0;const bins=Array.from({length:10},()=>({n:0,sum:0,positives:0}));
 for(const {record,y} of pairs){
   const p=selector(record);
   const b=bins[bin(p)];
   b.n++;b.sum+=p;b.positives+=y;
   hit+=p===.5?.5:Number(Number(p>.5)===y);
   brier+=(p-y)**2;
 }
 const n=pairs.length;
 return {n,accuracy:n?hit/n:null,brier:n?brier/n:null,reliability:bins.map((b,i)=>({
   bin:i,n:b.n,meanForecast:b.n?b.sum/b.n:null,actualRate:b.n?b.positives/b.n:null
 }))};
}
function versionMatches(r, version){return (r.scoreVersion??r.modelVersion)===version;}
function readRaw(r){return r.rawProbability??r.rawProbUp;}
export function evaluateCalibration({rows,outcomes,splitMs,evaluatedAtMs,version}){
 if(!Array.isArray(rows)||!Array.isArray(outcomes)||!integer(splitMs)||
    !integer(evaluatedAtMs)||evaluatedAtMs<=splitMs||typeof version!=="string"||!version.trim())
   throw new TypeError("chronological cutoff, evaluation time, model version and rows are required");
 const labels=new Map();
 for(const y of outcomes){
   if(!y||!SCOPES.includes(y.scope)||typeof y.id!=="string"||!y.id||!integer(y.closeMs)||
      !integer(y.publishedMs)||y.publishedMs<y.closeMs||y.publishedMs>evaluatedAtMs||
      ![0,1].includes(y.y)||!(y.target>0&&Number.isFinite(y.target))||y.source!==
      (y.scope==="kalshi_official"?"kalshi_finalized":"exchange_observed"))continue;
   const k=market(y);
   labels.set(k,labels.has(k)?null:y);
 }
 const unique=new Map();
 for(const r of rows){
   if(!r||!SCOPES.includes(r.scope)||!H.includes(r.horizon)||!integer(r.closeMs)||typeof r.id!=="string"||!r.id)continue;
   const k=checkpoint(r);
   unique.set(k,unique.has(k)?null:r);
 }
 const groups={};
 for(const scope of SCOPES){
   groups[scope]={};
   for(const horizon of H){
     let excluded=0;
     const train=[],holdout=[];
     for(const r of unique.values()){
       if(!r||r.scope!==scope||r.horizon!==horizon||!versionMatches(r,version))continue;
       const cutoff=r.closeMs-horizon*60_000;
       const y=labels.get(market(r)),p=readRaw(r);
       if(!integer(r.observedMs)||r.observedMs<cutoff-10_000||r.observedMs>cutoff||
          !y||r.target!==y.target||!probability(p)||![0,1].includes(r.targetSide)){
         excluded++;continue;
       }
       const pair={record:{p,base:r.targetSide},y:y.y};
       if(r.closeMs<splitMs&&y.publishedMs<splitMs)train.push(pair);
       else if(r.observedMs>=splitMs&&r.closeMs>splitMs)holdout.push(pair);
       else excluded++;
     }
     const meta={trainN:train.length,holdoutN:holdout.length,excluded,
       minimumTrain:minTrain,minimumHoldout:minTest};
     if(train.length<minTrain||holdout.length<minTest){
       groups[scope][horizon]={status:"INSUFFICIENT_SAMPLE",...meta};continue;
     }
     // Weight each original bin midpoint as a fixed 20-observation prior; sparse bins
     // stay close to that prior. Raw scores/guard remain immutable.
     const model=Array.from({length:10},(_,i)=>({n:20,positives:20*(i+.5)/10,observations:0}));
     for(const {record,y} of train){const b=model[bin(record.p)];b.n++;b.positives+=y;b.observations++;}
     const lookup=model.map(b=>b.positives/b.n);
     const raw=metrics(holdout,r=>r.p),calibrated=metrics(holdout,r=>lookup[bin(r.p)]),
       targetSide=metrics(holdout,r=>r.base);
     groups[scope][horizon]={status:"PAPER_HOLDOUT",...meta,calibrationBins:lookup.map((p,i)=>({n:model[i].observations,p})),
       raw,calibrated,targetSide,brierDeltaVsRaw:calibrated.brier-raw.brier,brierDeltaVsTargetSide:calibrated.brier-targetSide.brier};
   }
 }
 return {paperOnly:true,version,calibrationVersion:CALIBRATION_VERSION,splitMs,evaluatedAtMs,
    researchPopulation:"Paired raw research scores with exact outcomes and target-side values; NO SIGNAL raw scores are not eligible calls.",groups};
}
