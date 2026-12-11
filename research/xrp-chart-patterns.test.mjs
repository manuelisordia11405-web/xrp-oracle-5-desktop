import {test} from 'node:test';import assert from 'node:assert/strict';
import {detectChartPatterns as run} from './xrp-chart-patterns.mjs';
const t0=1800000000000, d=60000;
const cfg={left:1,right:1,minPatternBars:3};
function b(i,p,hi=p+.08,lo=p-.08){return {startMs:t0+i*d,endMs:t0+(i+1)*d,receivedMs:t0+(i+1)*d+30,open:p,close:p,high:hi,low:lo,complete:true}}
const top=[b(0,100),b(1,101),b(2,100.5),b(3,100),b(4,100.4),b(5,101.05),b(6,100.55),b(7,99.5)];
const types=v=>run(v,cfg).map(r=>r.type);
test('double top phases are causal, close-confirmed, and prefix invariant',()=>{
 const all=run(top,cfg);
 const swing=all.find(x=>x.type==='SWING_HIGH');
 assert.equal(swing.originMs,top[1].endMs);assert.equal(swing.availableMs,top[2].receivedMs);
 assert.doesNotMatch(types(top.slice(0,6)).join(),/DEVELOPING/);
 assert.match(types(top.slice(0,7)).join(),/DOUBLE_TOP_DEVELOPING/);
 assert.match(types(top).join(),/DOUBLE_TOP_CONFIRMED/);
 for(let i=1;i<=top.length;i++)assert.deepEqual(run(top.slice(0,i),cfg),all.filter(e=>e.availableMs<=top[i-1].receivedMs));
});
test('double bottom confirms above neckline; wick alone does not confirm top',()=>{
 const inverse=top.map(r=>({...r,open:201-r.open,close:201-r.close,high:201-r.low,low:201-r.high}));
 assert.match(types(inverse).join(),/DOUBLE_BOTTOM_DEVELOPING.*DOUBLE_BOTTOM_CONFIRMED/);
 assert.doesNotMatch(types([...top.slice(0,7),b(7,100.1,100.5,99.2)]).join(),/DOUBLE_TOP_CONFIRMED/);
});
test('breakout above invalidates developing top; already broken neckline cannot trigger retroactive development',()=>{
 const invalid=run([...top.slice(0,7),b(7,101.45)],cfg);
 assert.equal(invalid.find(e=>e.type==='DOUBLE_TOP_INVALIDATED').reason,'OPPOSITE_CLOSE');
 assert.doesNotMatch(types([...top.slice(0,6),b(6,99.5)]).join(),/DEVELOPING|DOUBLE_TOP_CONFIRMED/);
});
test('gaps, late bars and equal/ambiguous swing extrema suppress false triggers',()=>{
 assert.match(types(top.filter((_,i)=>i!==4)).join(),/COVERAGE_RESET/);
 assert.doesNotMatch(types(top.filter((_,i)=>i!==4)).join(),/DOUBLE_TOP_CONFIRMED/);
 const late=top.map((r,i)=>i===4?{...r,receivedMs:r.endMs+11000}:r);
 assert.doesNotMatch(types(late).join(),/DOUBLE_TOP_CONFIRMED/);
 assert.deepEqual(types([b(0,100,101,99),b(1,100,102,98),b(2,100,101,99)]),[]);
 assert.deepEqual(types([b(0,100,101,99),b(1,100,101,99),b(2,100,100.8,99.2)]),[]);
});
test('initial structure break, continuation BOS and opposite CHOCH only via closing price',()=>{
 const p=[100,101,100.3,101.5,101.1,102,101.5,102.5,100.8].map((v,i)=>b(i,v));
 const e=run(p,cfg).filter(e=>['INITIAL_STRUCTURE_BREAK','BOS','CHOCH'].includes(e.type));
 assert.ok(e.some(x=>x.type==='INITIAL_STRUCTURE_BREAK'&&x.direction===1),e);
 assert.ok(e.some(x=>x.type==='BOS'&&x.direction===1),e);
 assert.ok(e.some(x=>x.type==='CHOCH'&&x.direction===-1),e);
});

test('regressed receipt cannot backdate coverage reset or re-activate invalidated structure',()=>{
 const p=[...top.slice(0,7),{...top[4]},top[7]];
 const e=run(p,cfg);const reset=e.find(r=>r.reason==='RECEIPT_REGRESSED');
 assert.equal(reset.availableMs,top[6].receivedMs);
 assert.ok(e.every((r,i)=>i===0||r.availableMs>=e[i-1].availableMs));
 assert.ok(!e.some(r=>r.type==='DOUBLE_TOP_CONFIRMED'));
});
