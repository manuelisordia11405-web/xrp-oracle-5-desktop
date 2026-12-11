import test from "node:test";
import assert from "node:assert/strict";
import {evaluate} from "./xrp-chart-history-benchmark.mjs";
const MIN=60000,T=Date.UTC(2025,1,1);
function fixture(depends=false){
 const ks=Array.from({length:300},(_,i)=>i);
 const price=(i)=>depends&&i>=160?2-i/800:1+i/800;
 return {bars:ks.map(i=>[String((T+MIN*i)/1000),...Array(4).fill(String(price(i))),"10","2"])};
}
const opts={from:T,split:T+140*MIN,to:T+300*MIN,minPhaseN:5};
function detector(rows){
 return rows.flatMap((r,i)=>i%2===0&&i<rows.length-7&&i>1?[{
  type:'DOUBLE_BOTTOM_DEVELOPING',availableMs:r.receivedMs,knownBarEndMs:r.endMs,candidateId:'A'+i
 }, ...(i>3?[{type:'DOUBLE_BOTTOM_CONFIRMED',availableMs:r.receivedMs,knownBarEndMs:r.endMs,candidateId:'A'+(i-2)}]:[])]:[]);
}
test("reports independent phase holdouts and comparing matched rows",()=>{
 const result=evaluate(fixture(),detector,opts);
 for(const x of Object.values(result.results)){
  assert.ok(x.train>5&&x.holdout>5);
  assert.equal(x.metrics.hardPattern.accuracy,1);
  assert.equal(x.metrics.hardMomentum.accuracy,1);
  assert.equal(x.metrics.trainingRate.accuracy,1);
  assert.equal(x.metrics.coin.brier,.25);
 }
 assert.equal(result.results.confirmed.families.DOUBLE_BOTTOM.medianMinutesToConfirmation,2);
 assert.equal(result.results.developing.families.DOUBLE_BOTTOM.medianMinutesToConfirmation,null);
});
test("changing only September/holdout-shaped outcomes cannot refit the training rate",()=>{
 const old=evaluate(fixture(),detector,opts),now=evaluate(fixture(true),detector,opts);
 assert.equal(now.results.developing.train,old.results.developing.train);
 assert.equal(now.results.developing.metrics.hardPattern.accuracy,0);
 assert.equal(now.results.developing.metrics.trainingRate.accuracy,0);
 assert.equal(now.results.developing.metrics.trainingRate.brier,1);
});
test("reject source duplications, malformed price/volume and event timestamp regressions",()=>{
 let x=fixture();x.bars.splice(5,0,x.bars[4]);assert.throws(()=>evaluate(x,detector,opts),/duplicate/);
 x=fixture();x.bars[4][5]="";assert.throws(()=>evaluate(x,detector,opts),/malformed/);
 assert.throws(()=>evaluate(fixture(),r=>detector(r).map(e=>({...e,availableMs:e.knownBarEndMs-500})),opts),/backdated/);
});
test("holes reduce eligible observations; no fill is synthesized",()=>{
 const x=fixture(), full=evaluate(x,detector,opts);
 x.bars.splice(225,1);const g=evaluate(x,detector,opts);
 assert.equal(g.gaps,1);
 assert.ok(g.results.developing.holdout<full.results.developing.holdout);
 assert.ok(g.elig.holdout<full.elig.holdout);
 assert.equal(g.results.developing.train,full.results.developing.train);
});
