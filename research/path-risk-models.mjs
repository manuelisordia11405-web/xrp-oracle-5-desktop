// Synthetic/paper-only path research. Inputs must be sourced, witnessed and frozen before cutoff.
const EVENTS=Object.freeze(['settleUp','touch','sustainedCrossing','reversal']);
export {EVENTS};
const pos=x=>Number.isFinite(x)&&x>0;
const clamp=x=>Math.min(1-1e-8,Math.max(1e-8,x));
function settings(x){
 if(!x||!pos(x.spot)||!pos(x.strike)||![60,180,300].includes(x.horizonSec)||
    ![undefined,null,-1,0,1].includes(x.priorDirection)||(Math.abs(x.priorDirection)===1&&!pos(x.reversalBps))||
    !Number.isSafeInteger(x.confirmSec)||x.confirmSec<1||x.confirmSec>x.horizonSec||x.spot===x.strike)
   throw Error('invalid checkpoint or at-strike tie');
 const rev=Math.abs(x.priorDirection)===1?-x.priorDirection:null;
 return {h:x.horizonSec,cross:x.spot<x.strike?1:-1,rev,barrier:rev===null?null:x.spot*Math.exp(rev*x.reversalBps/10000)};
}
export function labelPath(x,prices){
 const {h,cross,rev,barrier}=settings(x);
 // Exactly one observation per second after cutoff, no interpolation or invented path.
 if(!Array.isArray(prices)||prices.length!==h||!prices.every(pos))return {status:'UNSCORED',reason:'INCOMPLETE_PATH'};
 let touch=null,sustain=null,reversal=null,c=0,r=0,crossStart=null,revStart=null;let closeSum=0;
 for(let i=0;i<h;i++){
  const p=prices[i],t=i+1;
  if(cross*(p-x.strike)>=0){if(touch===null)touch=t;} // equality counts as touch only
  if(cross*(p-x.strike)>0){if(!c)crossStart=t;if(++c>=x.confirmSec&&sustain===null)sustain={crossSec:crossStart,confirmedSec:t};}else c=0;
  if(rev!==null&&rev*(p-barrier)>=0){if(!r)revStart=t;if(++r>=x.confirmSec&&reversal===null)reversal={crossSec:revStart,confirmedSec:t};}else r=0;
  if(i>=h-60)closeSum+=p;
 }
 const average=closeSum/60;
 return {status:'SCORED',scope:'EXCHANGE_60_SECOND_MEAN_PROXY',settlementAverage:average,
   events:{settleUp:average===x.strike?null:Number(average>x.strike),touch:Number(touch!==null),sustainedCrossing:Number(sustain!==null),reversal:rev===null?null:Number(reversal!==null)},
   timing:{touchSec:touch,sustainedCrossing:sustain,reversal}};
}
// Witnessed exchange labels must account for every second; timestamps cannot be fabricated
// from array indices. eventMs is the witnessed bucket timestamp, not the last trade's timestamp.
export function labelWitnessedPath(x,rows,{cutoffMs,maxReceiveDelayMs=2000}={}){
 if(!Number.isSafeInteger(cutoffMs)||cutoffMs<=0||!Number.isSafeInteger(maxReceiveDelayMs)||maxReceiveDelayMs<0)throw Error('invalid witnessed path parameters');
 if(!Array.isArray(rows)||rows.length!==x.horizonSec||rows.some((r,i)=>!r||r.complete!==true||r.eventMs!==cutoffMs+1000*(i+1)||
  !Number.isSafeInteger(r.receivedMs)||r.receivedMs<r.eventMs||r.receivedMs-r.eventMs>maxReceiveDelayMs||!pos(r.price)))
    return {status:'UNSCORED',reason:'UNWITNESSED_OR_GAPPED_PATH'};
 return labelPath(x,rows.map(r=>r.price));
}
export function warningLead({warningIssuedMs,crossOccurredMs,confirmedMs}){
 if(![warningIssuedMs,crossOccurredMs,confirmedMs].every(x=>Number.isSafeInteger(x)&&x>0)||confirmedMs<crossOccurredMs)return null;
 const leadMs=crossOccurredMs-warningIssuedMs;
 return {leadMs,confirmationLeadMs:confirmedMs-warningIssuedMs,classification:leadMs>0?'EARLY':leadMs<0?'LATE':'COINCIDENT'};
}
// One shared path generator with four separately defined outputs, not four trained models.
function rng(seed){
 let n=seed>>>0;
 const u=()=>{n=(n+0x6D2B79F5)>>>0;let v=Math.imul(n^(n>>>15),n|1);v^=v+Math.imul(v^(v>>>7),v|61);return ((v^(v>>>14))>>>0)+.5;};
 return ()=>Math.sqrt(-2*Math.log(u()/2**32))*Math.cos(2*Math.PI*u()/2**32);
}
const quantile=(a,p)=>a[Math.floor((a.length-1)*p)];
export function simulatePathRisk(x,{sigmaBpsPerSqrtSec,driftBpsPerSec=0,paths=4096,seed=42}={}){
 const {h}=settings(x);
 if(!pos(sigmaBpsPerSqrtSec)||!Number.isFinite(driftBpsPerSec)||!Number.isSafeInteger(paths)||paths<100||paths>25000||!Number.isSafeInteger(seed))throw Error('invalid simulation settings');
 const normal=rng(seed), hits=Object.fromEntries(EVENTS.map(e=>[e,0])),counts={...hits};
 const hs=[...new Set([Math.min(h,30),Math.min(h,60),h])],saved=Object.fromEntries(hs.map(s=>[s,[]])),settle=[];
 for(let n=0;n<paths;n++){
  let log=Math.log(x.spot);const p=[];
  for(let sec=1;sec<=h;sec++){
   log+=(driftBpsPerSec+sigmaBpsPerSqrtSec*normal())/10000;
   const level=Math.exp(log);p.push(level);if(saved[sec])saved[sec].push(level);
  }
  const y=labelPath(x,p);if(y.status!=='SCORED')throw Error('nonfinite simulated path');
  settle.push(y.settlementAverage);
  for(const k of EVENTS)if(y.events[k]!==null){counts[k]++;hits[k]+=y.events[k];}
 }
 settle.sort((a,b)=>a-b);
 return {scope:'SYNTHETIC_OR_EXCHANGE_PROXY',paths,
  probabilities:Object.fromEntries(EVENTS.map(k=>[k,counts[k]?(hits[k]+.5)/(counts[k]+1):null])),
  settlementPriceIntervals:[.5,.8,.9,.95].map(nominalCoverage=>({
    kind:'SETTLEMENT_AVERAGE',statistic:'FINAL_60_SECOND_ARITHMETIC_MEAN_PROXY',nominalCoverage,
    lower:quantile(settle,(1-nominalCoverage)/2),median:quantile(settle,.5),upper:quantile(settle,(1+nominalCoverage)/2)})),
  cone:hs.map(sec=>{const a=saved[sec].sort((a,b)=>a-b);return {sec,lower:quantile(a,.05),median:quantile(a,.5),upper:quantile(a,.95),nominalCoverage:.9,kind:'POINTWISE_ONLY'};})};
}
// Independent analytic synthetic references under arithmetic (not log) price diffusion.
// They assume constant sigma and independent normal increments, no transaction data.
// Reflected continuous touch is a ceiling for the matching 1-second sampled event.
function normalCdf(z){
 if(z===0)return .5;
 const x=Math.abs(z),t=1/(1+.2316419*x);
 const tail=Math.exp(-x*x/2)/Math.sqrt(2*Math.PI)*t*(.319381530+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));
 return z<0?tail:1-tail;
}
export function analyticSyntheticBaselines(x,{scope,sigmaPricePerSqrtSec,trainEmpiricalSustained,trainEmpiricalReversal}={}){
 if(scope!=='SYNTHETIC')throw Error('analytic assumptions have not been validated on market data');
 const {h,rev}=settings(x);
 const p=v=>Number.isFinite(v)&&v>=0&&v<=1;
 if(!pos(sigmaPricePerSqrtSec)||!p(trainEmpiricalSustained)||(rev!==null&&!p(trainEmpiricalReversal)))throw Error('require volatility assumption and earlier empirical event rates');
 const M=60, first=h-M+1;
 // Cov(S_i,S_j)=sigma² min(i,j). The final M equal-weight sample mean has
 // variance sigma²[first + sum_(k=1)^(M-1)(k/M)²].
 const avgVar=sigmaPricePerSqrtSec**2*(first+(M-1)*M*(2*M-1)/(6*M*M));
 const settle=normalCdf((x.spot-x.strike)/Math.sqrt(avgVar));
 const touch=Math.min(1,2*normalCdf(-Math.abs(x.strike-x.spot)/(sigmaPricePerSqrtSec*Math.sqrt(h))));
 return {scope,assumption:'ZERO_DRIFT_CONSTANT_SIGMA_ARITHMETIC_BROWNIAN',
  settlementAverageVariance:avgVar,
  probabilities:{settleUp:settle,sustainedCrossing:trainEmpiricalSustained,reversal:rev===null?null:trainEmpiricalReversal},
  touchContinuousCeiling:touch,
  cautions:['Continuous first passage is not calibrated discrete touch.','Settlement is a discrete final-60-second exchange mean, not an official contract.','Sustained and reversal rates belong to earlier synthetic samples only.']};
}
// Simple event-specific comparison arms. No hindsight probabilities or reuse of calibration rows.
export function baselineProbabilities(x,{settleUp,touch,sustainedCrossing,reversal}={}){
 const {h}=settings(x);const p={settleUp,touch,sustainedCrossing,reversal};
 for(const k of EVENTS)if(!Number.isFinite(p[k])||p[k]<0||p[k]>1)throw Error('baseline must be fit on earlier rows for each event');
 const hardSide=Number(x.spot>x.strike);
 return {empirical:p,settlementHardSide:hardSide,sustainedAndReversalNoEvent:0,horizonSec:h};
}
function sigmoid(x){return 1/(1+Math.exp(-Math.max(-35,Math.min(35,x))));}
function logit(p){p=clamp(p);return Math.log(p/(1-p));}
function fit(rows){
 let a=0,b=1;
 for(let i=0;i<500;i++){
  let ga=0,gb=.02*(b-1);
  for(const r of rows){const t=logit(r.p),d=(sigmoid(a+b*t)-r.y)/rows.length;ga+=d;gb+=d*t;}
  a-=.06*ga;b=Math.max(0,b-.06*gb);
 }
 return p=>sigmoid(a+b*logit(p));
}
function metrics(pairs){
 if(!pairs.length)return null;
 const bins=Array.from({length:10},(_,i)=>({bin:i,n:0,p:0,y:0}));
 let brier=0,loss=0,hits=0;
 for(const {p,y} of pairs){brier+=(p-y)**2;loss-=Math.log(y?clamp(p):1-clamp(p));hits+=Number((p>=.5)===Boolean(y));
  const b=bins[Math.min(9,Math.floor(p*10))];b.n++;b.p+=p;b.y+=y;}
 const n=pairs.length;
 return {n,brier:brier/n,logLoss:loss/n,accuracy:hits/n,calibration:bins.filter(b=>b.n).map(({bin,n,p,y})=>({bin,n,meanP:p/n,eventRate:y/n}))};
}
export function evaluatePathChronological(rows,{scope,horizonSec,calStartMs,testStartMs,testEndMs,purgeMs=900000,minRows=20}={}){
 // Never accept a caller-supplied exchange scope as proof of prospective publication.
 if(scope==='EXCHANGE_PROXY')return {scope,status:'NOT_EVALUATED',reason:'DURABLE_LEDGER_VALIDATION_NOT_CONNECTED'};
 if(scope!=='SYNTHETIC'||![60,180,300].includes(horizonSec)||![calStartMs,testStartMs,testEndMs,purgeMs,minRows].every(Number.isSafeInteger)||
    !(calStartMs<testStartMs&&testStartMs<testEndMs)||purgeMs<0||minRows<2)throw Error('invalid split');
 const ids=new Set(),groups=[[],[],[]];let excluded=0;
 const validP=p=>Number.isFinite(p)&&p>=0&&p<=1;
 for(const r of rows){
  if(r.scope!==scope||r.horizonSec!==horizonSec)continue;
  if(typeof r.round!=='string'||!r.round||![r.cutoffMs,r.inputReceiptMs,r.publishedMs,r.closeMs,r.labelReceiptMs].every(Number.isSafeInteger)||
     r.inputReceiptMs>r.publishedMs||r.publishedMs>r.cutoffMs||r.closeMs-r.cutoffMs!==r.horizonSec*1000||r.labelReceiptMs<r.closeMs){excluded++;continue;}
  if(ids.has(r.round))throw Error('duplicate round');ids.add(r.round);
  const i=r.cutoffMs<calStartMs?0:r.cutoffMs<testStartMs?1:2;
  const start=[-Infinity,calStartMs,testStartMs][i],end=[calStartMs,testStartMs,testEndMs][i];
  if(r.cutoffMs<start+purgeMs||r.closeMs>=end-purgeMs||r.labelReceiptMs>=end-purgeMs){excluded++;continue;}
  groups[i].push(r);
 }
 const events={};
 for(const k of EVENTS){
  const eligible=(r)=>[0,1].includes(r.events?.[k])&&validP(r.probabilities?.[k]);
  const p=(g)=>g.filter(eligible).map(r=>({p:r.probabilities[k],y:r.events[k]}));
  const train=p(groups[0]),cal=p(groups[1]),test=p(groups[2]);
  const counts=[train.length,cal.length,test.length];
  const coverage=groups[2].length?test.length/groups[2].length:0;
  if(counts.some(n=>n<minRows)||new Set(cal.map(r=>r.y)).size<2){events[k]={status:'INSUFFICIENT',counts,coverage};continue;}
  const model=fit(cal),base=(train.reduce((a,r)=>a+r.y,0)+1)/(train.length+2);
  const pairedBaseline=pName=>{const matched=groups[2].filter(r=>eligible(r)&&validP(r.baselines?.[pName]?.[k]));return matched.length?{
     coverage:matched.length/test.length,baseline:metrics(matched.map(r=>({p:r.baselines[pName][k],y:r.events[k]}))),model:metrics(matched.map(r=>({p:model(r.probabilities[k]),y:r.events[k]})))}:null;};
  events[k]={status:'SCORED',counts,coverage,raw:metrics(test),calibrated:metrics(test.map(r=>({...r,p:model(r.p)}))),empirical:metrics(test.map(r=>({...r,p:base}))),
   pairedSpecificBaselines:Object.fromEntries(['hardTargetSide','zeroDriftPath','noEvent'].map(n=>[n,pairedBaseline(n)]))};
 }
 const buckets=group=>{
   const out={};
   for(const row of group){
    const seen=new Set();
    for(const i of row.intervals??[]){
     const settle=i.kind==='SETTLEMENT_AVERAGE';
     if((!settle&&(![undefined,'POINTWISE_ONLY'].includes(i.kind)||!Number.isSafeInteger(i.sec)||i.sec<1||i.sec>row.horizonSec))||
        ![i.lower,i.upper,i.realized].every(pos)||i.upper<=i.lower||!(i.nominalCoverage>0&&i.nominalCoverage<1))continue;
     const id=(settle?'settlementAverage':i.sec)+':'+i.nominalCoverage;
     if(seen.has(id))throw Error('duplicate interval within a round');
     seen.add(id);(out[id]??=[]).push(i);
    }
   }
   return out;
 };
 const intervalCal=buckets(groups[1]),intervalTest=buckets(groups[2]),cone={};
 for(const [id,arr] of Object.entries(intervalTest)){
  const local=intervalCal[id]??[];
  const alpha=arr[0].nominalCoverage;
  const scores=local.map(i=>Math.abs(2*i.realized-i.upper-i.lower)/(i.upper-i.lower)).sort((a,b)=>a-b);
  const k=Math.ceil((scores.length+1)*alpha)-1;
  const factor=scores.length>=minRows&&k<scores.length?Math.max(0,scores[k]):null;
  const summary=f=>{
    let inside=0,width=0;
    for(const i of arr){
     const center=(i.lower+i.upper)/2, radius=f*(i.upper-i.lower)/2;
     const low=Math.max(0,center-radius),high=center+radius;
     inside+=Number(i.realized>=low&&i.realized<=high);width+=high-low;
    }
    return {coverage:inside/arr.length,meanWidth:width/arr.length};
  };
  cone[id]={n:arr.length,calibrationN:local.length,forecastCoverage:arr.length/groups[2].length,raw:summary(1),
    calibrationFactor:factor,calibrated:factor===null?null:summary(factor),note:'Chronological descriptive coverage; no exchangeability/time-series guarantee.'};
 }
 return {scope,horizonSec,excluded,partitionCounts:groups.map(g=>g.length),events,
  pointwiseIntervals:Object.fromEntries(Object.entries(cone).filter(([k])=>!k.startsWith('settlementAverage:'))),
  settlementPriceIntervals:Object.fromEntries(Object.entries(cone).filter(([k])=>k.startsWith('settlementAverage:')))};
}
