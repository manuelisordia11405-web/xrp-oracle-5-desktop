import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateFiveMinuteGate} from './xrp-five-minute-reliability-gate.mjs';
const day=86400000,splitMs=1800000000000,evaluatedAtMs=splitMs+40*day,scope="exchange_proxy",version="frozen-fixture";
function make(){
 const rows=[],outcomes=[];
 for(let i=0;i<220;i++){
   const closeMs=i<100?splitMs-(10-Math.floor(i/10))*day+(i%10)*900000:splitMs+day+(i-100)*900000;
   const id="round-"+i,target=1,advantaged=i<60||(i>=100&&i%2===0);
   rows.push({scope,id,closeMs,target,version,horizon:5,observedMs:closeMs-300000,targetSide:0,
     challengerProbability:.9,distanceBps:advantaged?-3:-22,volatilityBps:12});
   outcomes.push({scope,id,closeMs,target,publishedMs:closeMs+1000,source:"exchange_observed",y:advantaged?1:0});
 }
 return {rows,outcomes,version,splitMs,evaluatedAtMs};
}
test("promote only earlier evidenced bin, score identical holdout rows and retain baseline fallback",()=>{
 const d=make(),r=evaluateFiveMinuteGate(d).scopes[scope];
 assert.equal(r.status,"PAPER_HOLDOUT");assert.equal(r.policy["0:1"].passes,true);
 assert.equal(r.policy["2:1"].passes,false);assert.equal(r.gateCoverage,.5);
 assert.equal(r.abstentions,60);assert.equal(r.accepted.challenger.n,r.accepted.baseline.n);
 assert.equal(r.allIdenticalRows.challenger.n,r.allIdenticalRows.baseline.n);
 assert.equal(r.allIdenticalRows.gateWithBaselineFallback.n,120);
 assert.ok(r.allIdenticalRows.gateWithBaselineFallback.brier<r.allIdenticalRows.challenger.brier);
 const other=evaluateFiveMinuteGate({...d,outcomes:d.outcomes.map(y=>y.closeMs>splitMs?{...y,y:1-y.y}:y)}).scopes[scope];
 assert.deepEqual(r.policy,other.policy);assert.equal(r.gateCoverage,other.gateCoverage);
});
test("late outcomes, duplicate records and nonprospective timestamps cannot certify a bin",()=>{
 for(const mutate of [
  d=>{d.outcomes[0].publishedMs=splitMs+1},
  d=>{d.rows[0].observedMs++},
  d=>{d.rows.push({...d.rows[0]})},
  d=>{d.outcomes.push({...d.outcomes[0]})}
 ]){
   const d=make();mutate(d);
   const r=evaluateFiveMinuteGate(d).scopes[scope];
   assert.equal(r.policy["0:1"].paired,59);assert.equal(r.policy["0:1"].passes,false);assert.equal(r.gateCoverage,0);
 }
});
test("independent scope, horizon and minimum holdout remain enforced",()=>{
 const d=make();
 assert.equal(evaluateFiveMinuteGate(d).scopes.kalshi_official.status,"INSUFFICIENT_HOLDOUT");
 const r=evaluateFiveMinuteGate({...d,rows:d.rows.map((x,i)=>i>=119?{...x,horizon:3}:x)}).scopes[scope];
 assert.equal(r.status,"INSUFFICIENT_HOLDOUT");assert.equal(r.holdoutN,19);
});
