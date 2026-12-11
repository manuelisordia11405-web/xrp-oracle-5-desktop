import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decodePrivateLedgerImport} from './terminal-ledger.mjs';
const closeMs=1800000000000;
const fixture=(scope="exchange_proxy",id="CB-XRP-USD-1800000000000",extras={})=>{
  const horizon=5,dueMs=closeMs-300000,observedMs=dueMs-1000;
  const row={scope,id,target:.81,closeMs,horizon,dueMs,observedMs,noSignal:true,
    probUp:.99,probDown:.01,warning:"up",reasons:["MODEL_NO_SIGNAL","97% certainty"],...extras};
  row.key=JSON.stringify([scope,id,closeMs,horizon]);
  return {row,receipt:{checkpointKey:row.key,committedMs:dueMs-100,rowJson:JSON.stringify(row)}};
};
const convert=x=>decodePrivateLedgerImport(JSON.stringify(x),{confirmedPrivateLocalFile:true});
test("explicit private file required; imported directional scores never escape",()=>{
  const {row,receipt}=fixture();
  assert.throws(()=>decodePrivateLedgerImport(JSON.stringify({rows:[row],receipts:[receipt]})),/Select a private local export/);
  const r=convert({rows:[row],receipts:[receipt]});
  assert.equal(r.status,"OFFLINE / UNVERIFIED");assert.equal(r.eligibleForScoring,false);
  assert.equal(r.lanes.exchange_proxy[0].state,"NO SIGNAL (IMPORTED, UNVERIFIED)");
  assert.equal(r.lanes.exchange_proxy[0].reportedCommitMs,receipt.committedMs);
  assert.equal(r.lanes.exchange_proxy[0].warning,undefined);
  assert.equal(r.lanes.exchange_proxy[0].probUp,undefined);
  assert.ok(!JSON.stringify(r).includes("97%"));
});
test("missing, late, mismatched and duplicate receipts cannot enter timeline",()=>{
  const {row,receipt}=fixture();
  for(const [receipts,field]of [[[],"missingReceipts"],[[receipt,receipt],"duplicateReceipts"],
   [[{...receipt,rowJson:"{}"}],"mismatchedReceipts"],[[{...receipt,committedMs:row.dueMs+1}],"lateOrInvalidReceipts"]]){
    const r=convert({rows:[row],receipts});
    assert.equal(r.lanes.exchange_proxy.length,0);assert.equal(r.exclusions[field],1);
  }
  assert.equal(convert({rows:[row,row],receipts:[receipt]}).exclusions.duplicateRows,1);
});
test("lane isolation and exact target prevent invented matched labels",()=>{
 const id="KXXRP15M-26DEC111500-00";
 const a=fixture("exchange_proxy",id), b=fixture("kalshi_official",id,{noSignal:false});
 const event={scope:"exchange_proxy",id,closeMs,source:"exchange_observed",publishedMs:closeMs+1,target:.81,y:1};
 const output=convert({rows:[a.row,b.row],receipts:[a.receipt,b.receipt],outcomes:[event,{...event,scope:"kalshi_official"}]});
 assert.equal(output.lanes.exchange_proxy[0].matchingUnverifiedOutcomeMetadata,true);
 assert.equal(output.lanes.kalshi_official[0].matchingUnverifiedOutcomeMetadata,false);
 assert.equal(output.lanes.kalshi_official[0].state,"UNVERIFIED PAPER OBSERVATION");
 assert.equal(output.lanes.exchange_proxy[0].y,undefined);
 assert.equal(convert({rows:[b.row],receipts:[b.receipt],outcomes:[{...event,scope:"kalshi_official",source:"kalshi_finalized",target:.82}]}).lanes.kalshi_official[0].matchingUnverifiedOutcomeMetadata,false);
});
test("attempt reason allowlist, scope and cutoff integrity",()=>{
 const {row,receipt}=fixture(),due=row.dueMs;
 const x=convert({rows:[{...row,dueMs:due+1}],receipts:[receipt],
  attempts:[{lane:"scheduler",market_id:"",horizon:5,due_ms:due,written_ms:due+1,status:"MISSED_CUTOFF"},
    {lane:"scheduler",horizon:5,dueMs:due,writtenMs:due,status:"LIVE BET 99%"}]});
 assert.equal(x.exclusions.invalidRows,1);assert.equal(x.exclusions.invalidAttempts,1);
 assert.equal(x.attempts[0].reportedStatus,"MISSED_CUTOFF");
});
