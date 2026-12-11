import {test} from 'node:test';
import assert from 'node:assert/strict';
import {benchmark} from './forecast-benchmark.mjs';
const min=60000, step=15*min, start=1700000000000;
const opts={scope:'exchange',horizon:3,calibrationStart:start+40*step,testStart:start+80*step,testEnd:start+120*step};
const mk=(i)=>{const close=start+i*step,cut=close-3*min,label=i%2;return {scope:'exchange',round:String(i),horizon:3,close,published:cut,inputsThrough:cut-2,receivedThrough:cut-1,settled:close+1,label,features:[label?1:-1,1]}};
const rows=Array.from({length:120},(_,i)=>mk(i));
test('chronological paired comparison; deterministic synthetic separability',()=>{
 const r=benchmark(rows,opts);assert.equal(r.status,'paper_research');assert.equal(r.model.accuracy,1);assert.ok(r.model.brier<r.empiricalBaseline.brier);assert.equal(r.model.n,r.empiricalBaseline.n);assert.ok(r.summary.purged>=4);
 assert.equal(r.model.calibration.reduce((a,b)=>a+b.n,0),r.model.n);
});
test('future receipt, delayed publication and unequal scope rejected',()=>{
 const bad=[{...mk(85),round:'future',receivedThrough:mk(85).published+1},{...mk(86),round:'late',published:mk(86).published+1},{...mk(87),round:'backfilled',published:mk(87).published-16000,inputsThrough:mk(87).published-20000,receivedThrough:mk(87).published-19000},{...mk(88),round:'official',scope:'official'}];
 const r=benchmark([...rows,...bad],opts);assert.equal(r.summary.invalid,3);assert.equal(r.model.n,benchmark(rows,opts).model.n);
});
test('duplicate round cannot cross partitions',()=>assert.throws(()=>benchmark([...rows,{...mk(86),round:'9'}],opts),/duplicate/));
test('NO SIGNAL explicit; sparse holdout refuses score',()=>{
 const r=benchmark([...rows.slice(0,90),{...mk(89),round:'no',status:'NO SIGNAL'}],opts); assert.equal(r.status,'insufficient_data');assert.equal(r.summary.notEligible,1);assert.equal(r.model,undefined);
});
test('settlement must already exist before next phase minus purge',()=>{
 const shifted=rows.map((r,i)=>i===10?{...r,settled:opts.calibrationStart}:r); const r=benchmark(shifted,opts);assert.equal(r.counts.train,benchmark(rows,opts).counts.train-1);
});
