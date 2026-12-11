import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detectClosedCandles as run,displayPatternLabel} from './xrp-chart-candles.mjs';
const t=1800000000000,d=60000;
function b(i,o,c,h=Math.max(o,c)+.15,l=Math.min(o,c)-.15){
 const startMs=t+i*d;
 return {startMs,endMs:startMs+d,receivedMs:startMs+d+20,open:o,high:h,low:l,close:c,complete:true};
}
const names=x=>x.filter(e=>e.classification==='SHAPE_ONLY').map(e=>e.name);
const down=[b(0,103,102),b(1,102,101),b(2,101,100)];
const up=[b(0,97,98),b(1,98,99),b(2,99,100)];
const lower=b(3,100,100.2,100.22,99.3),upper=b(3,100,100.2,100.9,99.98);
test('wick morphology adapts to independently known prior context',()=>{
 assert.ok(names(run([...down,lower])).includes('HAMMER'));
 assert.ok(names(run([...up,lower])).includes('HANGING_MAN'));
 assert.ok(names(run([...up,upper])).includes('SHOOTING_STAR'));
 assert.ok(names(run([...down,upper])).includes('INVERTED_HAMMER'));
 assert.deepEqual(names(run([lower])),['LONG_LOWER_WICK']);
});
test('doji separate from wick-body names; engulfing uses strict body not entire range',()=>{
 const doji=b(3,99.999,100.001,101,99);
 assert.deepEqual(names(run([...down,doji])),['DOJI']);
 assert.ok(names(run([b(0,101,100,104,97),b(1,99.8,101.2,101.4,99.7)])).includes('BULLISH_ENGULFING'));
 assert.ok(names(run([b(0,100,101),b(1,101.2,99.8)])).includes('BEARISH_ENGULFING'));
 assert.ok(!names(run([b(0,101,100),b(1,100,101)])).includes('BULLISH_ENGULFING'));
 assert.ok(!names(run([b(0,101,100),b(1,100.4,100.5,110,90)])).includes('BULLISH_ENGULFING'));
});
test('positive scale invariance and every-prefix invariance',()=>{
 const bars=[...down,lower,b(4,100,100,101,99),b(5,99.9,100.5)];
 const events=run(bars);
 for(const scale of [1e-5,1e4])assert.deepEqual(run(bars.map(r=>({...r,open:r.open*scale,high:r.high*scale,low:r.low*scale,close:r.close*scale}))),events);
 for(let i=0;i<bars.length;i++){
  const cutoffMs=bars[i].receivedMs;
  assert.deepEqual(run(bars,{cutoffMs}),run(bars.slice(0,i+1)));
 }
});
test('unfinished, invalid or late bar cannot create a shape or borrow its eventual wick',()=>{
 assert.ok(!names(run([...down,lower],{cutoffMs:lower.endMs-1})).includes('HAMMER'));
 assert.ok(!names(run([...down,{...lower,complete:false}])).includes('HAMMER'));
 assert.ok(!names(run([...down,{...lower,open:-1}])).includes('HAMMER'));
 assert.ok(!names(run([...down,{...lower,receivedMs:lower.endMs+10001}])).includes('HAMMER'));
 assert.ok(run([...down,{...lower,receivedMs:lower.startMs+30000}]).some(r=>r.reason==='INVALID_UNFINISHED_OR_LATE'));
});
test('gap resets trend and cannot produce engulfing; labels expose no probability',()=>{
 const x=b(5,99.8,101.2,101.4,99.7);assert.ok(run([...down,x]).some(r=>r.reason==='NONCONTIGUOUS'));
 assert.ok(!names(run([...down,x])).includes('BULLISH_ENGULFING'));
 assert.equal(displayPatternLabel('BOS'),'Break of structure (continuation)');
 assert.equal(displayPatternLabel('__proto__'),null);
});
