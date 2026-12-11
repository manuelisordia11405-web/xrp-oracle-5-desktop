import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateCalibration} from './oracle-fixed-calibration.mjs';
const splitMs=1800000000000,scope='exchange_proxy',version='reference-fixture', evaluatedAtMs=splitMs+500*900000;
const mk=(train=200,hold=100,horizon=5,s=scope)=>{
 const rows=[],outcomes=[];
 for(let i=-train;i<=hold;i++){
   if(!i)continue;
   const closeMs=splitMs+i*900000,id=s+i,target=1,
     observedMs=closeMs-horizon*60000;
   rows.push({scope:s,id,closeMs,observedMs,horizon,target,scoreVersion:version,rawProbability:.85,targetSide:i%2===0?1:0,noSignal:true});
   outcomes.push({scope:s,id,closeMs,target,publishedMs:closeMs+1000,y:i%10===0?1:0,
     source:s===scope?'exchange_observed':'kalshi_finalized'});
 }
 return {rows,outcomes,splitMs,evaluatedAtMs,version};
};
test('paired raw, calibrated and target-side metrics are fixed out-of-sample',()=>{
 const data=mk(),r=evaluateCalibration(data).groups[scope][5];
 assert.equal(r.status,'PAPER_HOLDOUT');
 assert.equal(r.raw.n,100);
 assert.equal(r.calibrated.n,100);
 assert.equal(r.targetSide.n,100);
 assert.ok(r.calibrated.brier<r.raw.brier);
 assert.ok(Math.abs(r.calibrated.reliability[1].actualRate-.1)<1e-10);
 const altered={...data,outcomes:data.outcomes.map(y=>y.closeMs>splitMs?{...y,y:1-y.y}:y)};
 const other=evaluateCalibration(altered).groups[scope][5];
 assert.deepEqual(r.calibrationBins,other.calibrationBins);
 assert.notEqual(r.calibrated.brier,other.calibrated.brier);
});
test('late training labels, after-checkpoint records, duplicates, wrong source and version fail closed',()=>{
 for(const mutate of [
  d=>{d.outcomes[0].publishedMs=splitMs+1},
  d=>{d.rows[0].observedMs++},
  d=>{d.rows.push({...d.rows[0]})},
  d=>{d.outcomes.push({...d.outcomes[0]})},
  d=>{d.outcomes[0].source='kalshi_finalized'},
  d=>{d.rows[0].scoreVersion='different'}
 ]){
   const d=mk();mutate(d);
   const r=evaluateCalibration(d).groups[scope][5];
   assert.equal(r.status,'INSUFFICIENT_SAMPLE');assert.equal(r.trainN,199);
 }
});
test('do not pool horizons or exchange versus official labels',()=>{
 const a=mk(199,100,5), b=mk(200,100,3),c=mk(200,99,5,'kalshi_official');
 const r=evaluateCalibration({...a,rows:[...a.rows,...b.rows,...c.rows],outcomes:[...a.outcomes,...c.outcomes]});
 assert.equal(r.groups[scope][5].status,'INSUFFICIENT_SAMPLE');
 assert.equal(r.groups[scope][3].status,'PAPER_HOLDOUT');
 assert.equal(r.groups[scope][1].status,'INSUFFICIENT_SAMPLE');
 assert.equal(r.groups.kalshi_official[5].status,'INSUFFICIENT_SAMPLE');
});
