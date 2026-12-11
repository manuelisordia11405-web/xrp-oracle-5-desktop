import {test} from 'node:test';
import assert from 'node:assert/strict';
import {verifiedPressureVenues} from './xrp-verified-pressure.mjs';
const cutoff=1800000000000,end=cutoff-1000,pair="XRP/USD";
function fixture(venue,pattern=[1,1,3]){
 const trades=pattern.flatMap((buys,i)=>Array.from({length:3},(_,j)=>{
   const takerSide=j<buys?"buy":"sell";
   const eventMs=end-44500+15000*i+500*j;
   const side=venue==="coinbase_exchange"?(takerSide==="buy"?"sell":"buy"):takerSide;
   return {venue,pair,id:i+"-"+j,eventMs,receivedMs:eventMs+10,side,size:100,price:.81};
 }));
 // Included even with receipt after window end, provided it arrived before the shared proof/cutoff.
 trades.at(-1).receivedMs=cutoff-100;
 return {venue,pair,cutoffMs:cutoff,trades,coverage:{venue,pair,cutoffMs:cutoff,
   complete:true,integrity:true,fromMs:end-45000,toMs:end,receivedMs:cutoff}};
}
test("equal full windows use correct aggressor normalization and second difference",()=>{
 const a=fixture("coinbase_exchange"),b=fixture("kraken_ws_v2");
 const r=verifiedPressureVenues([a,b],cutoff);
 assert.equal(r.status,"NO_OPPOSING_SIGNS");
 assert.equal(r.positive,2);
 for(const x of r.perVenue){
   assert.deepEqual(x.countByWindow,[3,3,3]);
   assert.equal(x.pressure,1);
   assert.ok(Math.abs(x.velocityPerSec-4/45)<1e-9);
   assert.ok(Math.abs(x.accelerationPerSecSquared-4/675)<1e-9);
 }
});
test("opposing venues stay explicit, never silently averaged",()=>{
 const r=verifiedPressureVenues([fixture("coinbase_exchange"),fixture("kraken_ws_v2",[2,2,0])],cutoff);
 assert.equal(r.status,"VENUE_DISAGREEMENT");
 assert.equal(r.compositeAcceleration,null);
 assert.equal(r.positive,1);assert.equal(r.negative,1);
});
test("late proof, missing window, duplicate ID or one late event excludes the venue",()=>{
 for(const change of [x=>x.coverage.receivedMs=cutoff+1,x=>x.coverage.fromMs=end-44999,
     x=>x.trades.splice(1,1),x=>x.trades[1].id=x.trades[0].id,x=>x.trades[0].receivedMs=cutoff+1,
     x=>x.pair="XRP/USDT",x=>x.cutoffMs++,x=>x.trades[0].venue="coinbase_exchange"]){
  const x=fixture("kraken_ws_v2");change(x);
  const r=verifiedPressureVenues([fixture("coinbase_exchange"),x],cutoff);
  assert.equal(r.status,"INSUFFICIENT_VENUES");assert.equal(r.perVenue[1].eligible,false);
 }
 assert.throws(()=>verifiedPressureVenues([fixture("kraken_ws_v2"),fixture("kraken_ws_v2")],cutoff),/duplicate venue batch/);
});
