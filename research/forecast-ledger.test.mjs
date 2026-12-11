import {test} from 'node:test';
import assert from 'node:assert/strict';
import { buildSnapshot, appendSnapshot, scoreLedger as scoreWithReceipts, checkpointReceipt, ledgerSchema } from './forecast-ledger.mjs';
const closeMs=1800000000000, target=.6, horizon=3, nowMs=closeMs-180000;
const contract={id:'EXAMPLE-1',scope:'exchange_proxy',closeMs,target};
const quote={price:.58,atMs:nowMs-1000,flowAtMs:nowMs-1000,connected:true,buy:.25,sell:.75};
const forecast={atMs:nowMs,probUp:.7,version:'fixture',warning:'up'};
const make=(o={})=>buildSnapshot({contract,quote,forecast,horizon,nowMs,...o});
const result={...contract,publishedMs:closeMs+1,y:1,source:'exchange_observed'};
const event={...contract,openMs:closeMs-900000,complete:true,moveMs:nowMs+45000,direction:'up',priceSource:'exchange_observed'};
test('five, three and one-minute slots use distinct immutable identity',()=>{
 const rows=[5,3,1].map(h=>make({horizon:h,nowMs:closeMs-h*60000,quote:{},forecast:{}}));
 assert.equal(new Set(rows.map(r=>r.key)).size,3);
 assert.deepEqual(rows.map(r=>r.observedMs),rows.map(r=>r.dueMs));
 assert.equal(make({nowMs:nowMs+1}),null);
 assert.equal(make({nowMs:nowMs-10001}),null);
 assert.notEqual(make({nowMs:nowMs-10000}),null);
});
test('fresh inputs serialize, stale and future inputs fail closed',()=>{
 const r=make();
 assert.equal(r.probUp,.7);assert.ok(Math.abs(r.probDown-.3)<1e-12);
 assert.equal(r.buy,.25);assert.equal(r.sell,.75);assert.equal(r.targetSide,0);
 assert.ok(r.distanceBps<0);
 for(const q of [{atMs:nowMs+1},{atMs:nowMs-6001},{connected:false},{flowAtMs:nowMs+1},{sell:.2}]){
  const s=make({quote:{...quote,...q}});assert.equal(s.noSignal,true);
  assert.equal(s.probUp,null);assert.equal(s.warning,null);
 }
 assert.equal(make({forecast:{...forecast,atMs:nowMs+1}}).probUp,null);
 assert.equal(make({forecast:{...forecast,probUp:null}}).warning,null);
 assert.equal(make({forecast:{...forecast,version:null}}).warning,null);
 const held=make({forecast:{...forecast,noSignal:true,reason:'guarded'}});
 assert.equal(held.warning,null);assert.ok(held.reasons.includes('guarded'));
});
test('D1 insert is idempotent and does not overwrite the first snapshot',async()=>{
 const data=new Map();
 const db={prepare(sql){assert.match(sql,/ON CONFLICT\(checkpoint_key\) DO NOTHING/);
  return {bind(key,...args){return {async run(){
   if(data.has(key))return {meta:{changes:0}};
   data.set(key,JSON.parse(args.at(-1)));return {meta:{changes:1}};
  }}}};
 }};
 assert.equal(await appendSnapshot(db,make()),true);
 assert.equal(await appendSnapshot(db,make({forecast:{...forecast,probUp:.3}})),false);
 assert.equal(data.get(make().key).probUp,.7);
 assert.match(ledgerSchema,/BEFORE UPDATE/);assert.match(ledgerSchema,/BEFORE DELETE/);
 await assert.rejects(appendSnapshot(db,{...make(),observedMs:nowMs+1}));
});
test('settlement scope, unique outcome, publication and exact strike enforced',()=>{
 const row=make(), official=make({contract:{...contract,scope:'kalshi_official'}});
 const f=xs=>scoreLedger([row,official],xs).groups;
 const report=f([result]);
 assert.equal(report.exchange_proxy[3].paired.n,1);
 assert.equal(report.exchange_proxy[3].accuracy,1);
 assert.equal(report.exchange_proxy[3].paired.targetSideAccuracy,0);
 assert.ok(Math.abs(report.exchange_proxy[3].brier-.09)<1e-12);
 assert.equal(report.exchange_proxy[3].calibration[7].observedRate,1);
 assert.equal(report.kalshi_official[3].scored,0);
 for(const xs of [[result,result],[{...result,target:.61}],[{...result,publishedMs:closeMs-1}],[{...result,source:'kalshi_finalized'}]]) assert.equal(f(xs).exchange_proxy[3].scored,0);
 const held=scoreLedger([make({forecast:{...forecast,noSignal:true}})],[result]).groups.exchange_proxy[3];
 assert.equal(held.noSignal,1);assert.equal(held.coverage,0);
});
test('signed lead distinguishes early, late, simultaneous, false alarms and misses',()=>{
 const f=(r,e)=>scoreLedger([r],[],[e]).exchangePriceReversals.exchange_proxy[3];
 assert.equal(f(make(),event).early,1);
 assert.equal(f(make(),event).meanSignedLeadSeconds,45);
 assert.equal(f(make(),{...event,moveMs:nowMs-30000}).after,1);
 assert.equal(f(make(),{...event,moveMs:nowMs-30000}).meanSignedLeadSeconds,-30);
 assert.equal(f(make(),{...event,moveMs:nowMs}).simultaneous,1);
 assert.equal(f(make(),{...event,moveMs:null}).falseAlarms,1);
 assert.equal(f(make({forecast:{...forecast,warning:null}}),event).missed,1);
 assert.equal(f(make(),{...event,complete:false}).n,0);
});

const scoreLedger=(rows,outcomes,events)=>scoreWithReceipts(rows,outcomes,events,rows.map(r=>checkpointReceipt(r,r.observedMs)));
test("missing, duplicate, mismatched, late and malformed receipts are unscored",()=>{
 const row=make(),valid=checkpointReceipt(row,row.observedMs);
 assert.equal(scoreWithReceipts([row],[result],[],[valid]).groups.exchange_proxy[3].scored,1);
 for(const evidence of [[],[valid,valid],[{...valid,rowJson:JSON.stringify({...row,target:1})}],
   [{...valid,committedMs:row.dueMs+1}],[{checkpointKey:row.key}]]){
   const report=scoreWithReceipts([row],[result],[],evidence);
   assert.equal(report.groups.exchange_proxy[3].scored,0);
   assert.equal(report.excluded.missingOrMismatchedOrLateReceipt,1);
 }
});
test("a warning observed before movement but durably written after is late",()=>{
 const row=make({nowMs:nowMs-5000,quote:{...quote,atMs:nowMs-5500,flowAtMs:nowMs-5500},forecast:{...forecast,atMs:nowMs-5500}});
 const r=scoreWithReceipts([row],[],[{...event,moveMs:nowMs-3000}],[checkpointReceipt(row,nowMs-1000)]).exchangePriceReversals.exchange_proxy[3];
 assert.equal(r.early,0);assert.equal(r.after,1);assert.equal(r.meanSignedLeadSeconds,-2);
});
