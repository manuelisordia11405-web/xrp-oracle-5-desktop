import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detectRangeBreakouts as run} from './xrp-chart-breakouts.mjs';
const t=1800000000000,d=60000;
const b=(i,close,low,high)=>({startMs:t+i*d,endMs:t+(i+1)*d,receivedMs:t+(i+1)*d+20,open:close,close,low,high,complete:true});
const base=Array.from({length:12},(_,i)=>i%3===0?b(i,99.85,99.5,100.05):i%3===1?b(i,100.1,99.75,100.5):b(i,100,99.75,100.2));
const pending=b(12,100.65,100.4,100.75);
const names=x=>x.map(e=>e.type);
test('upward break freezes pre-break support/resistance; wick alone never opens watch',()=>{
 const e=run([...base,pending]);
 assert.deepEqual(names(e),['RANGE_BREAK_PENDING']);
 assert.deepEqual([e[0].support,e[0].resistance,e[0].rangeEndMs,e[0].availableMs],[99.5,100.5,base.at(-1).endMs,pending.receivedMs]);
 assert.deepEqual(run([...base,b(12,100.4,100.2,102)]),[]);
});
test('retest and follow-through require separate witnessed closes; prefix invariant',()=>{
 const a=[...base,pending,b(13,100.64,100.45,101),b(14,100.91,100.68,100.98)];
 const events=run(a);
 assert.deepEqual(names(events),['RANGE_BREAK_PENDING','RETEST_HELD_ON_CLOSE','RETEST_FOLLOW_THROUGH_OBSERVED']);
 assert.equal(new Set(events.map(e=>e.candidateId)).size,1);
 for(let i=0;i<a.length;i++)assert.deepEqual(run(a,{cutoffMs:a[i].receivedMs}),run(a.slice(0,i+1)));
});
test('only later re-entry confirms false breakout, including mirrored downside and a failed held retest',()=>{
 const a=[...base,pending,b(13,100.64,100.45,100.8),b(14,100.25,100.2,100.6)];
 assert.deepEqual(names(run(a)),['RANGE_BREAK_PENDING','RETEST_HELD_ON_CLOSE','FALSE_BREAKOUT_CONFIRMED']);
 const f=r=>({...r,low:200-r.high,high:200-r.low,open:200-r.open,close:200-r.close});
 const down=run(a.map(f));
 assert.deepEqual(names(down),names(run(a)));assert.equal(down[0].direction,-1);
});
test('expires without silently calling a late trap; gaps and late bars invalidate pending context',()=>{
 const a=[...base,pending,b(13,100.65,100.55,100.75),b(14,100.65,100.55,100.75),b(15,100.1,100,100.65)];
 assert.deepEqual(names(run(a,{maxWatchBars:2,retestToleranceBp:2})).slice(0,2),['RANGE_BREAK_PENDING','WATCH_EXPIRED_UNRESOLVED']);
 assert.ok(!names(run(a,{maxWatchBars:2,retestToleranceBp:2})).includes('FALSE_BREAKOUT_CONFIRMED'));
 const gap=run([...base,pending,b(14,100.1,100,100.65)]);
 assert.deepEqual(names(gap),['RANGE_BREAK_PENDING','COVERAGE_RESET']);assert.equal(gap[1].pendingId,gap[0].candidateId);
 const late=b(13,100.1,100,100.65);late.receivedMs=late.endMs+11000;
 assert.deepEqual(names(run([...base,pending,late])),['RANGE_BREAK_PENDING','COVERAGE_RESET']);
});
test('excludes single extreme and tightly adjacent apparent boundary tests',()=>{
 const thin=base.map((r,i)=>i===1?r:{...r,high:Math.max(r.close,100.19)});
 assert.deepEqual(run([...thin,pending]),[]);
 const adjacent=base.map((r,i)=>i<2?{...r,high:100.5}:{...r,high:Math.max(r.close,100.19)});
 assert.deepEqual(run([...adjacent,pending]),[]);
});
