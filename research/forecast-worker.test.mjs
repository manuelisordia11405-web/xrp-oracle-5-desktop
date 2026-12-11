import test from "node:test";
import assert from "node:assert/strict";
import {collect,parseTape,plan} from "./forecast-worker.mjs";

const MIN=60_000, ROUND=15*MIN, open=1_800_000_000_000;
const trade=(trade_id,t,price,size=1,side="sell")=>({trade_id,time:new Date(t).toISOString(),price:String(price),size:String(size),side});
function fakeDb({target=null,official=[],onWrite=()=>1}={}){
  const writes=[];
  const db={prepare(sql){return {bind(...args){return {
    async first(){return target===null?null:{target}},
    async all(){return {results:official}},
    async run(){writes.push({sql,args});return {success:true,meta:{changes:onWrite(sql,args)}}}
  }}}}};
  return {LEDGER:db,writes};
}
const poll=(env,scheduled,now,raw)=>collect(scheduled,env,{clock:()=>now,
  wait:()=>{throw Error("unexpected timer")},fetcher:async()=>({ok:true,json:async()=>raw})});
test("bucket plan finds 5, 3 and 1 minute UTC checkpoints",()=>{
  assert.deepEqual([9,11,13].map(m=>plan(open+m*MIN).horizon),[5,3,1]);
  assert.equal(plan(open+14*MIN).closeMs,open+2*ROUND);
});
test("Coinbase maker side is inverted and a tape gap invalidates pressure",()=>{
  const t=open; const tape=[trade(1,t-61_000,1),trade(2,t-10_000,1,7,"sell"),trade(3,t-1000,1,3,"buy")];
  assert.equal(parseTape(tape,t).quote.buy,.7);
  assert.equal(parseTape(tape,t).quote.sell,1-.7);
  assert.equal(parseTape([tape[0],tape[2]],t).quote.buy,null);
  assert.equal(parseTape(tape.slice(1),t).quote.buy,null);
});
test("late worker records a missed checkpoint without fetching or backdating",async()=>{
  const env=fakeDb();
  const t=open+10*MIN;
  await collect(t-MIN,env,{clock:()=>t+1,fetcher:()=>{throw Error("unexpected fetch")}});
  assert.equal(env.writes.length,2);
  assert.equal(env.writes[0].args.at(-1),"MISSED_CUTOFF");
});
test("on-time worker journals NO SIGNAL rather than inventing model probabilities",async()=>{
  const env=fakeDb({target:1});
  const due=open+10*MIN,t=due-8_000;
  await poll(env,due-MIN,t,[trade(1,t-61_000,1),trade(2,t-10_000,1,7),trade(3,t-1000,1.01,3,"buy")]);
  const row=JSON.parse(env.writes.find(r=>r.sql.includes("INSERT INTO forecasts")).args.at(-1));
  assert.equal(row.probUp,null);
  assert.equal(row.noSignal,true);
  assert.equal(row.buy,.7);
  assert.ok(row.observedMs<=row.dueMs);
  assert.ok(env.writes.some(r=>r.args.at(-1)==="NO_SIGNAL_MISSING_PRE_CLOSE_CONTRACT"));
});
test("only gap-free Coinbase boundary trades create a separately stored spot result",async()=>{
  const due=open+MIN,t=due-8_000, env=fakeDb({target:1});
  const tape=[trade(10,open-3_000,1.1),trade(11,open+1_000,1.11),trade(12,t-500,1.14)];
  await poll(env,open,t,tape);
  const result=env.writes.find(r=>r.sql.includes("INSERT INTO proxy_outcomes"));
  assert.deepEqual(result.args,[open,1,1.1,open-3_000,t,1]);
  const gap=fakeDb({target:1});
  await poll(gap,open,t,[tape[0],tape[2]]);
  assert.ok(!gap.writes.some(r=>r.sql.includes("INSERT INTO proxy_outcomes")));
});
test("actual worker binds immutable receipt and transition to successful persistence only",async()=>{
 const due=open+10*MIN,t=due-8_000,data=[trade(1,t-61_000,1),trade(2,t-1000,1.02)];
 const ok=fakeDb({target:1});await poll(ok,due-MIN,t,data);
 const snapshot=ok.writes.find(w=>w.sql.includes("INSERT INTO forecasts"));
 const receipt=ok.writes.find(w=>w.sql.includes("INSERT INTO forecast_receipts"));
 const transition=ok.writes.find(w=>w.sql.includes("INSERT INTO forecast_transitions"));
 assert.deepEqual(receipt.args,[snapshot.args[0],t,snapshot.args.at(-1)]);
 assert.equal(JSON.parse(transition.args[5]).noSignal,true);
 const duplicate=fakeDb({target:1,onWrite:sql=>sql.includes("INSERT INTO forecasts")?0:1});
 await poll(duplicate,due-MIN,t,data);
 assert.ok(!duplicate.writes.some(w=>w.sql.includes("INSERT INTO forecast_receipts")));
 assert.ok(duplicate.writes.some(w=>w.args.at(-1)==="DUPLICATE_OR_UNCONFIRMED_WRITE"));
});
test("actual worker never backdates acknowledgement for a write that completes late",async()=>{
 const due=open+10*MIN,t=due-8_000;let clock=t;
 const env=fakeDb({target:1,onWrite:sql=>{if(sql.includes("INSERT INTO forecasts"))clock=due+1;return 1;}});
 await collect(due-MIN,env,{clock:()=>clock,wait:()=>{throw Error("unexpected timer")},
  fetcher:async()=>({ok:true,json:async()=>[trade(1,t-61_000,1),trade(2,t-1000,1.02)]})});
 assert.ok(env.writes.some(w=>w.sql.includes("INSERT INTO forecasts")));
 assert.ok(!env.writes.some(w=>w.sql.includes("INSERT INTO forecast_receipts")));
 assert.ok(!env.writes.some(w=>w.sql.includes("INSERT INTO forecast_transitions")));
 assert.ok(env.writes.some(w=>w.args.at(-1)==="WRITE_FINISHED_AFTER_CUTOFF"));
});

test("default scheduled research worker refuses to open an unapproved venue feed",async()=>{
 const due=open+10*MIN,t=due-8000,env=fakeDb({target:1});
 await collect(due-MIN,env,{clock:()=>t,wait:()=>{throw Error("unexpected timer")}});
 assert.equal(env.writes.length,2);
 assert.equal(env.writes[0].args.at(-1),"NO_SIGNAL_APPROVED_ADAPTER_REQUIRED");
});
