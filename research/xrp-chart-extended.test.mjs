import test from 'node:test';
import assert from 'node:assert/strict';
import {detectChartPatterns} from './xrp-chart-patterns.mjs';
const T=60000,start=1704067200000;
const opts={extendedShapes:true,left:1,right:1};
const bars=(values)=>values.map((close,i)=>({startMs:start+i*T,endMs:start+(i+1)*T,receivedMs:start+(i+1)*T+500,complete:true,open:close,close,high:close+.01,low:close-.01}));
const head=[99,100,99,98,99,102,99,98.2,99,100.05,99,97.5];
const triple=[99,100,99,98,99,100.08,99,98.2,99,100.05,99,97.5];
const invert=x=>x.map(p=>200-p);
for(const [name,trace] of [['HEAD_AND_SHOULDERS',head],['INVERSE_HEAD_AND_SHOULDERS',invert(head)],['TRIPLE_TOP',triple],['TRIPLE_BOTTOM',invert(triple)]])
test(name+' waits for pivot receipt and a subsequent neckline close',()=>{
 const b=bars(trace);
 const selected=rows=>detectChartPatterns(rows,opts).filter(e=>e.type.startsWith(name+'_'));
 assert.deepEqual(selected(b.slice(0,10)),[]);
 const developing=selected(b.slice(0,11));
 assert.equal(developing.length,1); assert.equal(developing[0].type,name+'_DEVELOPING');
 assert.equal(developing[0].availableMs,b[10].receivedMs);
 assert.equal(new Set(developing[0].pivotIds).size,5);
 const completed=selected(b);
 assert.deepEqual(completed.slice(0,1),developing); assert.equal(completed.length,2);
 assert.equal(completed[1].type,name+'_CONFIRMED'); assert.equal(completed[1].availableMs,b[11].receivedMs);
 assert.equal(completed[1].candidateId,developing[0].candidateId);
 assert.notEqual(completed[1].neckline,developing[0].neckline);
});
test('break before the shoulder is knowable does not get causal credit',()=>{
 const trace=head.slice(); trace[10]=97;
 assert.equal(detectChartPatterns(bars(trace),opts).some(e=>e.type.startsWith('HEAD_AND_SHOULDERS')),false);
});
test('gap, very late and incomplete input cannot resurrect the active shape',()=>{
 const b=bars(head);
 for(const invalid of [{...b[11],complete:false},{...b[11],receivedMs:b[11].endMs+10001},null]){
  const input=b.slice(0,11).concat(invalid,bars([...head,97,96]).slice(12));
  const events=detectChartPatterns(input,opts);
  assert.equal(events.filter(e=>e.type==='HEAD_AND_SHOULDERS_DEVELOPING').length,1);
  assert.equal(events.some(e=>e.type==='HEAD_AND_SHOULDERS_CONFIRMED'),false);
  assert.equal(events.some(e=>e.type==='COVERAGE_RESET'),true);
 }
});
test('expiry and wrong-side close are not confirmations',()=>{
 for(const [series,settings,reason] of [
  [[...head.slice(0,11),99,97.5],{maxCandidateBars:1},'EXPIRED'],
  [[...head.slice(0,11),103],{},'OPPOSITE_CLOSE'],
 ]){
  const seq=detectChartPatterns(bars(series),{...opts,...settings}).filter(e=>e.type.startsWith('HEAD_AND_SHOULDERS'));
  assert.equal(seq[1].reason,reason); assert.equal(seq[1].type,'HEAD_AND_SHOULDERS_INVALIDATED');
 }
});
test('weak head and mismatched shoulders do not qualify; detectors opt in',()=>{
 const uneven=head.slice(); uneven[9]=100.8;
 const weak=head.slice(); weak[5]=100.28;
 for(const xs of [uneven,weak])assert.equal(detectChartPatterns(bars(xs),opts).some(e=>e.type==='HEAD_AND_SHOULDERS_DEVELOPING'),false);
 assert.equal(detectChartPatterns(bars(head),{left:1,right:1}).some(e=>e.type.startsWith('HEAD_AND_SHOULDERS')),false);
});
test('enabling research-only families preserves legacy output exactly',()=>{
 for(const t of [head,invert(head),triple,invert(triple)]){
  const b=bars(t);
  const legacy=detectChartPatterns(b,{left:1,right:1});
  const extended=detectChartPatterns(b,opts).filter(e=>!(/^(TRIPLE_|(?:INVERSE_)?HEAD_AND_SHOULDERS_)/).test(e.type));
  assert.deepEqual(extended,legacy);
 }
});
