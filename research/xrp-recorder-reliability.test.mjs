import {test} from 'node:test';
import assert from 'node:assert/strict';
import {evaluateRecorder24h,POLICY} from './xrp-recorder-reliability.mjs';
const minute=60000, startMs=1800000000000,endMs=startMs+1440*minute, asOfMs=endMs+100;
const venues=['A','B'];
const options={startMs,endMs,asOfMs,venues};
const sample=i=>{const slotMs=startMs+i*minute;return {slotMs,digest:i.toString(16).padStart(64,'0'),captureMs:slotMs+100,witnessMs:slotMs+200,objectId:String(i),clock:'UTC_MS',backfill:false,storedBytes:10,venues:venues.map(id=>({id,complete:true,gapDetected:false,lastSourceMs:slotMs,newBytes:5}))};};
const all=()=>Array.from({length:1440},(_,i)=>sample(i));
// Fixtures stand in for a verified public, separately witnessed receipt index.
const run=(records,{budget=14400,badId,mutate=x=>x}={})=>evaluateRecorder24h({...options,records,verifyReceipt:async r=>r.kind==='storage-budget'?{kind:r.kind,startMs,endMs,witnessMs:endMs,periodNewBytes:budget,venues}:r.objectId===badId?null:mutate(r)});
test('24h all independent receipts and storage meets predeclared thresholds',async()=>{
 const result=await run(all());assert.equal(result.status,'PASS');assert.equal(result.verifiedMinutes,1440);
 assert.equal(result.uptime,1);assert.equal(result.perVenue.B.coverage,1);assert.equal(result.periodNewBytes,14400);
});
test('non-vacuous windows, missing slots and clustered outages',async()=>{
 const e=await run([]);assert.equal(e.status,'FAIL');assert.equal(e.missingMinutes,1440);
 const v=await run(all().filter((r,i)=>i<80||i>83)); assert.equal(v.longestGapMinutes,4);assert.ok(v.reasons.includes('RECORDER_GAP'));
 const incomplete=await evaluateRecorder24h({...options,asOfMs:endMs-1,records:all(),verifyReceipt:async x=>x});assert.equal(incomplete.status,'NOT_EVALUATED');
});
test('clock, backfills, duplicate and unauthenticated receipts cannot pass as uptime',async()=>{
 const a=all();a[8].backfill=true;a[9].witnessMs=a[9].slotMs+90000;
 a[10].witnessMs=a[10].captureMs-1;a[11].clock='MILLISECONDS_LOCAL';
 const r=await run([...a,a[5]],{badId:'10'});
 assert.equal(r.duplicateSlots,1);assert.equal(r.backfilled,1);assert.equal(r.late,1);assert.equal(r.verificationFailures,2);assert.equal(r.verifiedMinutes,1435);
});
test('venue coverages stay separate and aggregate storage independently verified',async()=>{
 const a=all();for(let i=60;i<100;i++)a[i].venues[1].gapDetected=true;
 const r=await run(a,{budget:POLICY.maxDailyNewBytes+1});assert.equal(r.uptime,1);assert.equal(r.perVenue.A.coverage,1);assert.equal(r.perVenue.B.usableMinutes,1400);
 assert.deepEqual(r.reasons,['VENUE_COVERAGE_OR_GAP','STORAGE_BUDGET']);
 assert.ok((await run(all(),{budget:1})).reasons.includes('STORAGE_UNVERIFIED'));
});
