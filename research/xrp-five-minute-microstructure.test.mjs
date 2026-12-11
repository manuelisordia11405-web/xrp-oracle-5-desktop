import test from "node:test";
import assert from "node:assert/strict";
import {microstructureAt} from "./xrp-five-minute-microstructure.mjs";

const t=100000;
const quotes=Array.from({length:31},(_,i)=>{
 const eventMs=t-60_000+i*2_000;
 return {eventMs,receivedMs:eventMs,bids:Array.from({length:5},(_,j)=>[99-j,j===0?10+i:10]),
   asks:Array.from({length:5},(_,j)=>[101+j,10])};
});
const trades=[{tradeId:1,eventMs:t-3000,receivedMs:t-2950,makerSide:"sell",size:7},
 {tradeId:2,eventMs:t-1000,receivedMs:t-950,makerSide:"buy",size:3}];
const x={cutoffMs:t,books:quotes,trades,bookContinuous:true,tradesContinuous:true};
test("synthetic increasing best-bid size and taker-side flow remain separate",()=>{
  const a=microstructureAt(x);assert.equal(a.eligible,true);assert.equal(a.orderFlowImbalance,30);
  assert.equal(a.volumeBuy,7);assert.equal(a.volumeSell,3);assert.equal(a.aggressorImbalance,.4);
  assert.equal(a.bidDepthChange,.6);assert.equal(a.askDepthChange,0);assert.equal(a.changeCandidate,false);
});
test("event time alone cannot leak late-arriving or future data",()=>{
  const b=microstructureAt({...x,trades:[...trades,
    {tradeId:3,eventMs:t-1,receivedMs:t+3,makerSide:"buy",size:100},
    {tradeId:4,eventMs:t+1,receivedMs:t+10,makerSide:"buy",size:100}]});
  assert.deepEqual(b,microstructureAt(x));
});
test("crosses, stale data, sequence outages and duplicate trades abstain",()=>{
  assert.equal(microstructureAt({...x,bookContinuous:false}).eligible,false);
  assert.equal(microstructureAt({...x,books:quotes.slice(0,24)}).eligible,false);
  const bad=quotes.slice();bad[15]={...bad[15],asks:bad[15].bids};
  assert.equal(microstructureAt({...x,books:bad}).eligible,false);
  assert.equal(microstructureAt({...x,trades:[...trades,trades[1]]}).eligible,false);
});
