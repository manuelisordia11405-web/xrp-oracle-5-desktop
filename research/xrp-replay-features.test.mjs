import test from "node:test";
import assert from "node:assert/strict";
import {packBookTape} from "./xrp-book-tape-archive.mjs";
import {replayResearchFeatures} from "./xrp-replay-features.mjs";
const t=1800000000000;
const snapshot={type:"snapshot",product_id:"XRP-USD",
 bids:Array.from({length:5},(_,i)=>[String(100-i),"2"]),
 asks:Array.from({length:5},(_,i)=>[String(102+i),"1"])};
const frames=[{seq:0,kind:"snapshot",receivedMs:t-60000,raw:JSON.stringify(snapshot)},
 {seq:1,kind:"disconnect",receivedMs:t-55000,raw:"{}"},
 {seq:2,kind:"snapshot",receivedMs:t-50000,raw:JSON.stringify(snapshot)},
 {seq:3,kind:"l2update",receivedMs:t-200,raw:JSON.stringify({type:"l2update",product_id:"XRP-USD",
       time:new Date(t-300).toISOString(),changes:[["buy","100","3"]]})},
 {seq:4,kind:"heartbeat",receivedMs:t,raw:JSON.stringify({type:"heartbeat"})}];
const trades=Array.from({length:9},(_,i)=>({epoch:2,id:i,t:t-44000+i*5000,receivedMs:t-43999+i*5000,
 aggressor:"buy",size:1}));
const old={epoch:1,id:"old",t:t-1000,receivedMs:t-999,aggressor:"sell",size:1e9};
test("reconnect requires full fresh 45 seconds and never leaks old-epoch pressure",async()=>{
 const chunks=[await packBookTape(frames,{venue:"coinbase_exchange",stream:"XRP-USD"})];
 const a={chunks,trades:[...trades,old],cutoffMs:t,epochStartMs:t-50000,epoch:2,coverageEndMs:t,tradeCoverageVerified:true};
 const result=await replayResearchFeatures(a);
 assert.equal(result.status,"PAPER_FEATURES_ONLY");
 assert.equal(result.features.pressure,1);assert.deepEqual(result.features.binCounts,[3,3,3]);
 assert.equal(result.bookUpstreamVerified,false);
 assert.equal((await replayResearchFeatures({...a,epochStartMs:t-9000})).reason,"RECONNECT_WARMUP");
 assert.equal((await replayResearchFeatures({...a,tradeCoverageVerified:false})).reason,"TRADE_EPOCH_UNVERIFIED");
});
