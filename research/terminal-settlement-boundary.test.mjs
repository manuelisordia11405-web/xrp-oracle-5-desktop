import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comparePublishedSettlement,auditCfbMinute,assessTargetProximity,proximityText} from './terminal-settlement-boundary.mjs';

test('official equality resolves UP; a single tick below resolves DOWN',()=>{
 assert.equal(comparePublishedSettlement('0.7855','0.7855'),'UP');
 assert.equal(comparePublishedSettlement('0.7855','0.7856'),'UP');
 assert.equal(comparePublishedSettlement('0.78550','0.7854'),'DOWN');
 assert.equal(comparePublishedSettlement('0.7855','0.78549'),null);
 assert.equal(comparePublishedSettlement('0.7855',.7855),null);
});

const boundaryMs=Date.parse('2026-12-14T01:45:00Z');
const audit=(value)=>({boundaryMs,source:'CF_XRPUSDRTI_1HZ',
 observations:Array.from({length:60},(_,i)=>({value,atMs:boundaryMs-60000+i*1000}))});
test('mean uses all 60 index observations and rounds once',()=>{
 assert.deepEqual(auditCfbMinute(audit('0.78546')),{status:'AUDIT_ONLY',value:'0.7855'});
 assert.equal(auditCfbMinute(audit('0.78544999')).value,'0.7854');
 const x=audit('0.78549'); x.observations.at(-1).value='0.78531';
 assert.equal(auditCfbMinute(x).value,'0.7855');
 assert.equal(auditCfbMinute(audit('0.78545')).status,'ROUNDING_MIDPOINT_UNVERIFIED');
});
test('no proxy, missing/duplicate/misaligned second, or close-time tick can substitute',()=>{
 for(const modify of [x=>{x.source='Kraken';},x=>x.observations.pop(),x=>{x.observations[5].atMs=x.observations[4].atMs;},
  x=>{x.observations.at(-1).atMs=boundaryMs;},x=>{x.observations[0].value=null;}]){
  const x=audit('0.7855'); modify(x); assert.equal(auditCfbMinute(x).status,'INCOMPLETE');
 }
});
const sample={now:21000,spotMs:20000,target:.7855,spot:.7856};
test('one tick inclusive both ways; stale and future prices fail closed',()=>{
 for(const spot of [.7854,.7855,.7856])assert.match(proximityText(assessTargetProximity({...sample,spot})),/TOO CLOSE TO CALL/);
 assert.equal(assessTargetProximity({...sample,spot:.78561}).status,'LIMITED_CONTEXT');
 assert.equal(assessTargetProximity({...sample,spotMs:5999}).status,'UNAVAILABLE');
 assert.equal(assessTargetProximity({...sample,spotMs:21001}).status,'UNAVAILABLE');
 assert.equal(assessTargetProximity({...sample,target:NaN}).status,'UNAVAILABLE');
});
test('verified local coverage can widen, never shrink, the research warning band',()=>{
 const minute={covered:true,count:10,low:.78518,high:.78555};
 const x={...sample,spot:.78523,minute};
 assert.equal(assessTargetProximity(x).status,'TOO_CLOSE');
 assert.equal(assessTargetProximity({...x,target:.786}).status,'OUTSIDE_WARNING_BAND');
 assert.equal(assessTargetProximity({...x,minute:{...minute,count:9}}).status,'LIMITED_CONTEXT');
 assert.equal(assessTargetProximity({...x,minute:{...minute,covered:false}}).status,'LIMITED_CONTEXT');
});
