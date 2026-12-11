import test from "node:test";
import assert from "node:assert/strict";
import {replayDiagnostic} from "./oracle-v15-diagnostic-replay.mjs";

const row={schema:1,version:"15.3",data_fresh:true,index_configured:false,
  model_input_price:.7806,target:.78,seconds_left:55,
  features:{sigma:.0001,momentum_30s:0,momentum_120s:0,rsi_scaled:0,vwap_scaled:0,executed_flow:0,book_imbalance:0,btc_scaled:0},
  research:{model_score:.9734008077066487,primary:.9942523439676175,verifier:.9346765260791354,guard:"WAIT",reason:"Final-minute settlement samples not integrated"}};
test("replays browser-shaped interaction with exact guard and scores",()=>{
  const x=replayDiagnostic(row);
  assert.equal(x.status,"numeric_match");assert.equal(x.scope,"coinbase_proxy");assert.equal(x.guard,"WAIT");
  const broken=replayDiagnostic({...row,research:{...row.research,model_score:.90}});
  assert.deepEqual(broken.mismatches,["p"]);
});
test("an offline diagnostic without scores does not count as numeric parity",()=>{
  const x=replayDiagnostic({...row,data_fresh:false,research:{model_score:null,primary:null,verifier:null,guard:"WAIT",reason:"Stale or incomplete inputs"}});
  assert.equal(x.status,"guard_only_match");assert.equal(x.rawScore,null);
  assert.equal(replayDiagnostic({...row,version:"unknown"}).status,"unsupported");
});
