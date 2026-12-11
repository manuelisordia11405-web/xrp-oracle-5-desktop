import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EVENTS,baselineProbabilities,evaluatePathChronological,labelPath,labelWitnessedPath,simulatePathRisk,warningLead} from './path-risk-models.mjs';
const cfg={spot:100,strike:101,priorDirection:1,reversalBps:30,horizonSec:60,confirmSec:3};
const base=()=>Array(60).fill(100.2);
test('transient touch, sustained cross, average settlement and adverse reversal are distinct',()=>{
 const p=base();p[0]=101;p[8]=p[9]=p[10]=99.5;
 let v=labelPath(cfg,p);assert.deepEqual(v.events,{settleUp:0,touch:1,sustainedCrossing:0,reversal:1});
 assert.deepEqual(v.timing.reversal,{crossSec:9,confirmedSec:11});
 p[1]=p[2]=p[3]=101.2;v=labelPath(cfg,p);assert.deepEqual(v.timing.sustainedCrossing,{crossSec:2,confirmedSec:4});assert.equal(v.events.settleUp,0);
 assert.equal(labelPath(cfg,p.slice(0,59)).status,'UNSCORED');
 assert.equal(labelPath(cfg,Array(60).fill(101)).events.settleUp,null);
});
test('warning after crossing is late even before confirmation',()=>{
 assert.deepEqual(warningLead({warningIssuedMs:102,crossOccurredMs:100,confirmedMs:104}),{leadMs:-2,confirmationLeadMs:2,classification:'LATE'});
 assert.equal(warningLead({warningIssuedMs:98,crossOccurredMs:100,confirmedMs:104}).classification,'EARLY');
});
test('deterministic path Monte Carlo produces distinct probabilities and pointwise bands',()=>{
 const opt={sigmaBpsPerSqrtSec:12,paths:3500,seed:15};
 const a=simulatePathRisk(cfg,opt);assert.deepEqual(a,simulatePathRisk(cfg,opt));
 assert.ok(a.probabilities.touch>a.probabilities.settleUp&&a.probabilities.touch>=a.probabilities.sustainedCrossing);
 assert.ok(a.cone.every(i=>i.lower<i.median&&i.median<i.upper&&i.kind==='POINTWISE_ONLY'));
 assert.equal(baselineProbabilities(cfg,Object.fromEntries(EVENTS.map(k=>[k,.3]))).settlementHardSide,0);
});
test('chronological matched scoring, leaky rows rejected, excluded events count against coverage',()=>{
 const s=1800000000000,dt=900000;
 const rows=Array.from({length:90},(_,i)=>{
  const cutoffMs=s+i*dt;
  const probs=Object.fromEntries(EVENTS.map((k,j)=>[k,(i+j)%3?0.98:.02]));
  const events=Object.fromEntries(EVENTS.map((k,j)=>[k,((i+j)%3===0)===(i%11===0)?1:0]));
  if(i===62)events.reversal=null;
  return {round:''+i,scope:'SYNTHETIC',horizonSec:60,cutoffMs,publishedMs:cutoffMs,inputReceiptMs:cutoffMs-200,closeMs:cutoffMs+60000,labelReceiptMs:cutoffMs+60010,
   intervals:[{sec:60,nominalCoverage:.9,lower:99.8,upper:100.2,realized:100+((i%10)-4.5)/10}],probabilities:probs,events};
 });
 rows[58].labelReceiptMs=s+61*dt;rows[65].inputReceiptMs=rows[65].cutoffMs+1;
 const r=evaluatePathChronological(rows,{scope:'SYNTHETIC',horizonSec:60,calStartMs:s+30*dt,testStartMs:s+60*dt,testEndMs:s+90*dt});
 assert.equal(r.excluded,7);assert.equal(r.events.settleUp.status,'SCORED');assert.ok(r.events.reversal.coverage<1);
 const c=r.pointwiseIntervals['60:0.9'];assert.ok(c.calibrated.coverage>c.raw.coverage);assert.ok(c.calibrationFactor>1);
 console.log('Synthetic fixture: raw/calibrated cone coverage',c.raw.coverage,c.calibrated.coverage,'; raw/calibrated event Brier',r.events.settleUp.raw.brier,r.events.settleUp.calibrated.brier);
});

test('witnessed label rejects missing or delayed second even if array count is right',()=>{
 const cutoffMs=1800000000000;
 const rows=base().map((price,i)=>({price,eventMs:cutoffMs+1000*(i+1),receivedMs:cutoffMs+1000*(i+1)+20,complete:true}));
 assert.equal(labelWitnessedPath(cfg,rows,{cutoffMs}).status,'SCORED');
 rows[5].receivedMs+=5000;
 assert.equal(labelWitnessedPath(cfg,rows,{cutoffMs}).status,'UNSCORED');
});
