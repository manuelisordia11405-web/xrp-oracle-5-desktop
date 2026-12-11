import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readdirSync,readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import worker,{plan} from "./forecast-worker.mjs";
const scheduledTime=Date.UTC(2026,11,11,5,9),{dueMs}=plan(scheduledTime);
const defaultStatus="NO_SIGNAL_APPROVED_ADAPTER_REQUIRED";
const migrations=new URL("./forecast-ledger-migrations/",import.meta.url);
function setup(file=":memory:"){
 const sql=new DatabaseSync(file);
 for(const filename of readdirSync(migrations).filter(x=>x.endsWith(".sql")).sort())sql.exec(readFileSync(new URL(filename,migrations),"utf8"));
 return sql;
}
async function tick(db,{time=scheduledTime,start=-100,delay=20,evidence="ok",insert="ok"}={}){
 let ms=plan(time).dueMs+start,pending;
 const oldNow=Date.now;Date.now=()=>ms;
 const wrapped={prepare(query){return {bind(...args){return {async run(){
   if(query.startsWith("INSERT INTO attempts ")){ms+=delay;if(insert==="fail")throw Error("attempt insert failed");}
   if(query.startsWith("INSERT INTO attempt_acknowledgments")){
     if(evidence==="fail")throw Error("receipt insert failed");
     if(evidence==="empty")return {success:true,meta:{changes:0}};
   }
   return {success:true,meta:{changes:Number(db.prepare(query).run(...args).changes)}};
 }}}}}};
 try{
  worker.scheduled({scheduledTime:time},{LEDGER:wrapped},{waitUntil(p){pending=p;}});
  await pending;
 }finally{Date.now=oldNow;}
}
const audit=db=>db.prepare("SELECT * FROM attempt_timing_audit ORDER BY due_ms").all().map(r=>({...r}));
for(const [name,opts,category,ack] of [
 ["ordinary write acknowledged before cutoff",{},"ACK_ON_TIME",-80],
 ["write begins before cutoff but is not acknowledged until after",{start:-1,delay:50},"ACK_AFTER_CUTOFF",49],
 ["write starts at cutoff, acknowledgment later",{start:0,delay:1},"ACK_AFTER_CUTOFF",1],
 ["first callback is late",{start:1},"MISSED_CUTOFF",21],
 ["exact cutoff acknowledgment is accepted",{start:-1,delay:1},"ACK_ON_TIME",0],
]){
 test(name+"; duplicate is immutable",async()=>{
  const db=setup();try{
   await tick(db,opts);
   const [row]=audit(db);
   assert.equal(row.horizon,5); assert.equal(row.db_acknowledged_ms,dueMs+ack);
   assert.equal(row.timing_evidence,category); assert.equal(row.status,category==="MISSED_CUTOFF"?"MISSED_CUTOFF":defaultStatus);
   await tick(db,{start:500});
   assert.deepEqual(audit(db),[row]);
  }finally{db.close();}
 });
}
test("failed or unconfirmed receipt stays missing and retry cannot manufacture evidence",async()=>{
 for(const evidence of ["fail","empty"]){
  const db=setup();try{
   await assert.rejects(tick(db,{evidence}),/receipt insert failed|acknowledgment was not saved/);
   await tick(db,{start:-1,delay:0});
   const [row]=audit(db);assert.equal(row.timing_evidence,"ACK_MISSING");assert.equal(row.db_acknowledged_ms,null);
  }finally{db.close();}
 }
});
test("failed attempt creates no receipt; first successful retry has its actual late time",async()=>{
 const db=setup();try{
  await assert.rejects(tick(db,{insert:"fail"}),/attempt insert failed/);
  assert.deepEqual(audit(db),[]);
  await tick(db,{start:1});
  assert.equal(audit(db)[0].timing_evidence,"MISSED_CUTOFF");
 }finally{db.close();}
});
test("schema rejects mismatched, orphaned, reversed, and altered acknowledgment evidence",async()=>{
 const db=setup();try{
  const p=db.prepare("INSERT INTO attempt_acknowledgments VALUES (?,?,?,?,?,?)");
  db.prepare("INSERT INTO attempts VALUES (?,?,?,?,?,?)").run(dueMs,"scheduler","",5,dueMs-100,defaultStatus);
  assert.throws(()=>p.run(dueMs,"scheduler","",dueMs-101,dueMs-80,defaultStatus),/does not match/);
  assert.throws(()=>p.run(dueMs,"scheduler","",dueMs-100,dueMs-80,"OTHER"),/does not match/);
  assert.throws(()=>p.run(dueMs,"scheduler","",dueMs-100,dueMs-101,defaultStatus),/CHECK/);
  assert.throws(()=>p.run(dueMs,"scheduler","other",dueMs-100,dueMs-80,defaultStatus),/does not match/);
  await tick(db,{start:-1,delay:0});
  assert.equal(audit(db)[0].timing_evidence,"ACK_MISSING");
  p.run(dueMs,"scheduler","",dueMs-100,dueMs-80,defaultStatus);
  assert.throws(()=>db.exec("UPDATE attempt_acknowledgments SET db_acknowledged_ms=0"),/append-only/);
  assert.throws(()=>db.exec("DELETE FROM attempt_acknowledgments"),/append-only/);
 }finally{db.close();}
});
test("one isolated quarter hour retains all three 5/3/1 acknowledgment proofs across database reopens",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"xrp-ack-round-")), file=join(dir,"private-paper.sqlite");
 const starts=[scheduledTime,scheduledTime+120000,scheduledTime+240000];
 let db;
 try{
  db=setup(file);db.close();db=null;
  for (const time of starts){
   db=new DatabaseSync(file);
   await tick(db,{time,start:-150,delay:25});
   db.close();db=null;
  }
  db=new DatabaseSync(file,{readOnly:true});
  const rows=audit(db);
  assert.deepEqual(rows.map(r=>r.horizon),[5,3,1]);
  assert.deepEqual(rows.map(r=>r.due_ms),starts.map(time=>plan(time).dueMs));
  assert.deepEqual(rows.map(r=>r.due_ms+r.horizon*60000),starts.map(()=>plan(starts[0]).closeMs));
  assert.equal(rows.every(r=>r.lane==="scheduler"&&r.market_id===""&&r.status===defaultStatus&&
    r.timing_evidence==="ACK_ON_TIME"&&r.due_ms-r.db_acknowledged_ms===125),true);
  for(const table of ["forecasts","forecast_receipts","tape_batches","proxy_outcomes","official_inputs"])
   assert.equal(db.prepare("SELECT COUNT(*) AS n FROM "+table).get().n,0);
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
 }finally{db?.close();rmSync(dir,{recursive:true,force:true});}
});
test("two saved abstentions and a skipped invocation do not pass the three-slot gate",async()=>{
 const db=setup();try{
  const starts=[scheduledTime,scheduledTime+120000,scheduledTime+240000];
  await tick(db,{time:starts[0]});
  await tick(db,{time:starts[2],start:-1,delay:50});
  const expected=starts.map(time=>plan(time).dueMs);
  const rows=audit(db);
  assert.deepEqual(expected.map(due=>rows.find(r=>r.due_ms===due)?.timing_evidence??"NO_ATTEMPT"),
    ["ACK_ON_TIME","NO_ATTEMPT","ACK_AFTER_CUTOFF"]);
 }finally{db.close();}
});
