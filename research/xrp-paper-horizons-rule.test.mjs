import {paperPriceAction} from './xrp-paper-horizons-rule.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
test('only the four declared horizons; future price and late registry reject',()=>{
 const ms=1800000;
 const base={target:.768,registeredMs:ms-30000,cutoffMs:ms,receiptMs:ms+10,checkpoint:{
  at:ms,evaluated:ms+3,reason:null,freshTrade:{price:.767,event_ms:ms-1500,received_ms:ms-1000},
  coverage:{knownContinuousSince:ms-120000,gaps:[]}}};
 for(const h of [10,5,3,1])assert.equal(paperPriceAction({...base,closeMs:ms+h*60000}).call,'DOWN');
 for(const h of [0,15,2])assert.equal(paperPriceAction({...base,closeMs:ms+h*60000}).call,'NO_CALL');
 assert.equal(paperPriceAction({...base,registeredMs:ms,closeMs:ms+60000}).call,'NO_CALL');
});
