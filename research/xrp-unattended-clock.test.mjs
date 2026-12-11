import test from "node:test";
import assert from "node:assert/strict";
import worker, {plan} from "./forecast-worker.mjs";

const MIN=60000, START=Date.UTC(2026,11,11), HORIZONS=new Set([5,3,1]);

test("exact scheduled Worker entrypoint: 24 h, duplicates, late and missing invocations",async()=>{
  const rows=new Map(), evidence=new Map(), oldNow=Date.now; let now=START, callbacks=0, remoteCalls=0;
  const oldFetch=globalThis.fetch;
  globalThis.fetch=async()=>{remoteCalls++;throw new Error("No network in the schedule experiment")};
  Date.now=()=>now;
  const db={prepare(sql){
    assert.match(sql,/^INSERT INTO (attempts|attempt_acknowledgments) VALUES/);
    const table=sql.startsWith("INSERT INTO attempts ")?rows:evidence;
    return {bind(...values){return {async run(){
      const [due,lane,id]=values,k=JSON.stringify([due,lane,id]);
      if(table.has(k))return {success:true,meta:{changes:0}};
      table.set(k,values);return {success:true,meta:{changes:1}};
    }}}};
  }};
  const run=async(scheduledTime,actualTime)=>{
    now=actualTime;let pending;
    worker.scheduled({scheduledTime},{LEDGER:db},{waitUntil(p){assert(!pending);pending=p}});
    assert(pending);callbacks++;await pending;
  };
  try{
    const schedule=Array.from({length:1440},(_,i)=>START+i*MIN);
    const checkpoints=schedule.filter(t=>HORIZONS.has(plan(t).horizon));
    const [missed,late]=checkpoints;
    assert.equal(checkpoints.length,288);
    for(const t of schedule){
      if(t===missed)continue;
      await run(t,t===late?plan(t).dueMs+1:t+500);
    }
    assert.equal(callbacks,1439);
    assert.equal(rows.size,287);
    assert.equal(evidence.size,287);
    assert.equal([...evidence.values()].filter(([due,,,startAt,ackAt,status])=>startAt<=ackAt&&ackAt<=due&&status!=="MISSED_CUTOFF").length,286);
    const states=[...rows.values()].reduce((m,r)=>(m[r[5]]=(m[r[5]]??0)+1,m),{});
    assert.deepEqual(states,{MISSED_CUTOFF:1,NO_SIGNAL_APPROVED_ADAPTER_REQUIRED:286});
    assert.equal([...rows.values()].some(r=>r[0]===plan(missed).dueMs),false);
    const oldEvidence=[...evidence.values()].map(row=>[...row]);
    const oldRows=[...rows.values()].map(row=>[...row]);const duplicate=checkpoints[2];
    await run(duplicate,duplicate+900);
    assert.deepEqual([...rows.values()],oldRows);
    assert.deepEqual([...evidence.values()],oldEvidence);
    assert.equal(remoteCalls,0);
    console.log("Synthetic day: 288 expected; 286 mock-acknowledged on-time attempt rows, 1 late, 1 missing; replay duplicate unchanged; 0 remote calls, forecasts or scored rounds.");
  }finally{Date.now=oldNow;globalThis.fetch=oldFetch}
});
