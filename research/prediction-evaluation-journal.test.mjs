import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendPredictionEvaluation} from './prediction-evaluation-journal.mjs';
const t=1800000000000;
const base={scope:"exchange_proxy",marketId:"XRP-paper",closeMs:t+60000,modelVersion:"fixture-v1",
 eventId:"1",sourceReceivedMs:t-500,evaluatedMs:t,state:{noSignal:true,probUp:null,reason:"MISSING_REFERENCE"}};
function fake(changes=1){
 const writes=[];
 return {writes,db:{prepare(sql){return {bind(...args){return {async run(){writes.push({sql,args});return {meta:{changes}};}};}};}}};
}
test("last valid paper state sourced, evaluated and committed separately",async()=>{
 const {db,writes}=fake(),times=[t,t+100];
 const r=await appendPredictionEvaluation(db,base,{clock:()=>times.shift()});
 assert.equal(r.status,"PAPER_CHANGE_RECORDED");
 assert.equal(writes[0].args[6],t-500);assert.equal(writes[0].args[7],t);
 assert.match(writes[0].sql,/c.state_json<>p.state_json/);
 assert.deepEqual(writes[1].args,[r.eventKey,t+100]);
});
test("duplicate, late and retrospective attempts never receive qualifying receipt",async()=>{
 const dup=fake(0);
 assert.equal((await appendPredictionEvaluation(dup.db,base,{clock:()=>t})).status,"DUPLICATE_UNCHANGED_OR_OUT_OF_ORDER");
 assert.equal(dup.writes.length,1);
 const late=fake(),times=[t,t+2001];
 assert.equal((await appendPredictionEvaluation(late.db,base,{clock:()=>times.shift()})).status,"LATE_DRAFT_UNQUALIFIED");
 assert.equal(late.writes.length,1);
 const old=fake();
 assert.equal((await appendPredictionEvaluation(old.db,base,{clock:()=>t+3000})).status,"INVALID_OR_RETROACTIVE");
 assert.equal(old.writes.length,0);
});
test("invalid future receipt and NO SIGNAL probability fail closed",async()=>{
 const x=fake();
 for(const e of [{...base,sourceReceivedMs:t+1},{...base,state:{...base.state,probUp:.9}},
                 {...base,sourceReceivedMs:null,state:{noSignal:false,probUp:.9}}]){
  assert.equal((await appendPredictionEvaluation(x.db,e,{clock:()=>t})).status,"INVALID_OR_RETROACTIVE");
 }
 assert.equal(x.writes.length,0);
});
