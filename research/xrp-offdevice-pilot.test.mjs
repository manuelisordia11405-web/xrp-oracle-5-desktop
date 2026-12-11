import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runPilot,parseTape,pressure,boundaryTrade} from './xrp-offdevice-pilot.mjs';
const open=1799999100000;
function trade(trade_id,atMs,price,side="sell",size=1){return {trade_id,time:new Date(atMs).toISOString(),price:String(price),size:String(size),side};}
const fake=delay=>{
 let t=open-60000,n=0;const commits=[];
 return {commits,clock:()=>t,config:{now:()=>t,waitUntil:async at=>{t=at;},requestTape:async()=>{
 const req=t;t+=delay?.[n]??1000;n++;
 const price=n===1?.8:n===2?.801:.799;
 return [trade(10,req-2000,price),trade(9,req-65000,price,"buy",2)];
 },commit:async(row,hash,json)=>{commits.push([n,row,hash,json]);}}};
};
test('locks one prospective target and a real five-minute record before consuming the later outcome',async()=>{
 const p=fake(),r=await runPilot(p.config);
 assert.equal(r.status,'COMPLETED_EXCHANGE_PROXY');
 assert.equal(p.commits.length,1);assert.equal(p.commits[0][0],2);
 const c=r.checkpoint;
 assert.ok(c.targetObservedMs<c.observedMs&&c.observedMs<c.cutoffMs&&c.cutoffMs<r.outcome.publishedMs);
 assert.equal(c.target,.8);assert.equal(c.price,.801);assert.equal(r.outcome.price,.799);
 assert.equal(c.noSignal,true);assert.equal(c.probUp,null);assert.equal(r.targetSideCorrect,false);
 assert.equal(r.sha256,createHash('sha256').update(p.commits[0][3]).digest('hex'));
});
test('late receipt at five-minute cutoff fails with no publication or outcome lookup',async()=>{
 const p=fake([1000,6100]);
 await assert.rejects(runPilot(p.config),/RECEIPT_OUTSIDE_TIMING_WINDOW/);
 assert.equal(p.commits.length,0);
});
test('maker side inverted, incomplete tape and future trades cannot create valid measurements',()=>{
 const t=open;
 const raw=[trade(3,t-100,.8,"sell",3),trade(2,t-1000,.8,"buy",1),trade(1,t-61000,.8)];
 const tape=parseTape(raw,t);
 assert.deepEqual(pressure(tape,t),{buy:.75,sell:.25,trades:2,reason:null});
 assert.equal(pressure(tape.slice(0,2),t).buy,null);
 assert.throws(()=>parseTape([trade(4,t+1,.8)],t),/TAPE_INVALID/);
 assert.throws(()=>parseTape([raw[0],raw[0]],t),/TAPE_INVALID/);
 assert.throws(()=>boundaryTrade(tape,t+7000),/TRADE_STALE_OR_MISSING/);
});
