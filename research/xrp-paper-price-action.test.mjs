import {paperPriceAction} from './xrp-paper-price-action.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const due=1800000;
function fixture(price=.77){
 return {target:.768,registeredMs:due-10000,cutoffMs:due,closeMs:due+600000,receiptMs:due+3,checkpoint:{
  at:due,evaluated:due+1,reason:null,freshTrade:{price,event_ms:due-1000,received_ms:due-500},
  candles:[.766,.768,price].map((close,i)=>({from:due-180000+i*60000,close,count:4})),
  coverage:{knownContinuousSince:due-300000,gaps:[]},executedFlow:{count:13,buy:700,sell:300},
  orderBook:{received_ms:due-400,server_ms:due-600,imbalance:-.5}
 }};
}
test('baseline up, candles and trade flow agree, asks oppose, no probability',()=>{
 const r=paperPriceAction(fixture());assert.equal(r.call,'UP');assert.equal(r.label,'PRICE_AND_FLOW_ALIGNED');
 assert.equal(r.bookSide,'DOWN');assert.equal(r.probability,null);
});
test('mixed flow remains the side of fresh observed price',()=>{
 const x=fixture(.767);assert.equal(paperPriceAction(x).call,'DOWN');assert.equal(paperPriceAction(x).label,'BASELINE_ONLY');
});
test('late price, old price, invalid clock, tie, late target and missing checkpoint abstain',()=>{
 const objects=[fixture(),fixture(),fixture(),fixture(.768),fixture(),fixture()];
 objects[0].checkpoint.freshTrade.received_ms=due;
 objects[1].checkpoint.freshTrade.event_ms=due-16000;
 objects[2].receiptMs=due+251;
 objects[4].registeredMs=due;
 delete objects[5].checkpoint;
 for(const x of objects)assert.equal(paperPriceAction(x).call,'NO_CALL');
});
test('insufficient observations never get an aligned label',()=>{
 const a=fixture(),b=fixture(),c=fixture();
 a.checkpoint.executedFlow.count=9;
 b.checkpoint.coverage.knownContinuousSince=due-179999;
 c.checkpoint.candles[1].from++;
 for(const x of [a,b,c])assert.equal(paperPriceAction(x).label,'BASELINE_ONLY');
});
