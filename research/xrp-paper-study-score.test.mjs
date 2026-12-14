import test from 'node:test';
import assert from 'node:assert/strict';
import {scorePaper,paperDiagnostics} from './xrp-paper-study-score.mjs';
const closeMs=3600000,marketId='KXXRP15M-TEST';
function row(h,opts={}){
 const cutoffMs=closeMs-60000*h;
 return {marketId,closeMs,cutoffMs,ackMs:cutoffMs+7,lane:'LIVE_PAPER',target:'0.7683',
  targetRegistrationMs:closeMs-900000,info:{call:'UP',label:'PRICE_AND_FLOW_ALIGNED',spot:.769,target:.7683,candleSide:'UP',bookSide:'DOWN'},
  input:{at:cutoffMs,committed:cutoffMs+5,coverage:{knownContinuousSince:cutoffMs-300000,gaps:[]},
    freshTrade:{event_ms:cutoffMs-600,received_ms:cutoffMs-500,price:.769},momentum:.003,
    priorFlow:{count:15,buy:90,sell:10},executedFlow:{count:12,buy:20,sell:80}},
  ...opts};
}
const official={marketId,closeMs,target:'0.76830',sourceKind:'OFFICIAL_VERIFIED',sourceRef:'official-fixture',verifiedMs:closeMs+10000,outcome:'UP'};
test('one market not four, distinct denominators and correctness per horizon',()=>{
 const s=scorePaper({calls:[10,5,3,1].map(h=>row(h)),verifiedOutcomes:[official]});
 assert.equal(s.independentlyVerifiedUniqueRounds,1);assert.equal(s.verifiedAllFourRounds,1);
 assert.equal(s.horizons[5].metrics.paper.correct,1);
 assert.equal(s.horizons[5].metrics.pressure.correct,0);
 assert.equal(s.horizons[5].metrics.pressure.pairedBaselineCorrect,1);
 assert.equal(s.horizons[5].metrics.reversal,undefined);
});
test('replay, user-only outcome, wrong target, duplicates and late receipt never score',()=>{
 for(const [calls,verifiedOutcomes] of [
   [[row(1,{lane:'REPLAY'})],[official]],[[row(1)],[{...official,sourceKind:'USER_REPORTED'}]],
   [[row(1)],[{...official,target:'0.7682'}]],[[row(1),row(1)],[official]],
   [[row(1,{ackMs:closeMs-59000})],[official]]])
  assert.equal(scorePaper({calls,verifiedOutcomes}).independentlyVerifiedUniqueRounds,0);
});
test('strong pressure flip maps to the opposite target side; freeze required to score',()=>{
 let x=row(3,{challengerVersion:'pressure-flip-v1',frozenReversalCall:'DOWN'});
 assert.equal(paperDiagnostics(x).reversalChallenge,'DOWN');
 assert.equal(scorePaper({calls:[x],verifiedOutcomes:[official]}).horizons[3].metrics.reversal.correct,0);
});
test('optional published official value verifies a tie but never relabels a conflicting record',()=>{
 for (const [value,outcome,expected] of [['0.7683','UP',1],['0.7683','DOWN',0],['0.7684','DOWN',0],['0.7682','DOWN',1],['0.76829','DOWN',0]]) {
  const record={...official,officialSettlementValue:value,outcome};
  assert.equal(scorePaper({calls:[row(1)],verifiedOutcomes:[record]}).independentlyVerifiedUniqueRounds,expected);
 }
 const contradiction={...official,officialSettlementValue:'0.7683',outcome:'DOWN'};
 assert.equal(scorePaper({calls:[row(1)],verifiedOutcomes:[official,contradiction]}).independentlyVerifiedUniqueRounds,0);
});
