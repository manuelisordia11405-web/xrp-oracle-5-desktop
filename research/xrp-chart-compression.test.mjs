import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyCompression as run} from './xrp-chart-compression.mjs';
const t=1800000000000,d=60000,cutoffMs=t+11*d;
const p=(type,i,logBp,scale)=>({type,originMs:t+i*d,availableMs:t+(i+2)*d+100,price:scale*100*Math.exp(logBp/10000),pivotId:type+i});
function pattern(upper,lower,scale=1){
 return [...[0,4,8].map(i=>p('SWING_HIGH',i,85+i*upper,scale)),...[1,5,7].map(i=>p('SWING_LOW',i,0+i*lower,scale))].sort((a,b)=>a.availableMs-b.availableMs);
}
test('fits all five convergence families without asserting a move direction',()=>{
 for(const [u,l,f] of [[0,4,'ASCENDING_TRIANGLE'],[-4,0,'DESCENDING_TRIANGLE'],[-3,3,'SYMMETRICAL_TRIANGLE'],[1,5,'RISING_WEDGE'],[-5,-1,'FALLING_WEDGE']]){
  const r=run(pattern(u,l),{cutoffMs});
  assert.equal(r.family,f,JSON.stringify(r));assert.equal(r.availableMs,cutoffMs);assert.ok(r.latestPivotReceivedMs<=cutoffMs);assert.ok(r.intersectionProjectionMs>cutoffMs);assert.ok(!('direction'in r));
 }
});
test('scale invariance of slope, family and intersection bounds',()=>{
 const a=run(pattern(-3,3),{cutoffMs}),b=run(pattern(-3,3,1e-6),{cutoffMs});
 assert.equal(a.family,b.family);assert.equal(a.intersectionProjectionMs,b.intersectionProjectionMs);
 assert.ok(Math.abs(a.projectedWidthAtCutoffBp-b.projectedWidthAtCutoffBp)<1e-8);
});
test('future confirmation excluded, same prefix result; resets clear older pivots',()=>{
 const a=pattern(-3,3),at=a.at(-1).availableMs-1;
 assert.deepEqual(run(a,{cutoffMs:at}),run(a.slice(0,-1),{cutoffMs:at}));
 assert.equal(run(a,{cutoffMs:at}).reason,'INSUFFICIENT_PIVOTS');
 assert.equal(run([...a,{type:'COVERAGE_RESET',availableMs:cutoffMs-100}],{cutoffMs}).reason,'MISSING_POST_RESET_PIVOTS');
});
test('divergent, distant, stale, crossed and misordered geometry fail closed',()=>{
 assert.equal(run(pattern(3,-3),{cutoffMs}).reason,'PARALLEL_OR_DIVERGING');
 assert.equal(run(pattern(0,1),{cutoffMs}).reason,'INTERSECTION_TOO_DISTANT');
 assert.equal(run(pattern(-5,4),{cutoffMs}).reason,'ALREADY_CROSSED_OR_TOO_NARROW');
 assert.equal(run(pattern(-3,3),{cutoffMs:t+30*d}).reason,'STALE_PIVOTS');
 const a=pattern(-3,3);[a[1],a[2]]=[a[2],a[1]];
 assert.equal(run(a,{cutoffMs}).reason,'RECEIPT_ORDER');
});
