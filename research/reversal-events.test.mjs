import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deriveReversalEvent} from './reversal-events.mjs';
const open=1800000000000,contract={id:'x',scope:'exchange_proxy',target:1,closeMs:open+900000};
const samples=Array.from({length:97},(_,i)=>({tMs:open-60000+i*10000,price:i<6?1:i<23?1.001:1}));
test('first adverse threshold crossing, not later confirmation or settlement',()=>{
 const event=deriveReversalEvent(contract,samples);
 assert.equal(event.moveMs,samples[23].tMs);
 assert.equal(event.direction,'down');
 assert.equal(event.priceSource,'exchange_observed');
});
test('reject insufficient or unordered prices, and distinguish no crossing',()=>{
 assert.equal(deriveReversalEvent(contract,samples.toSpliced(11,1)),null);
 assert.equal(deriveReversalEvent(contract,[...samples].reverse()),null);
 assert.equal(deriveReversalEvent(contract,samples.map(x=>({...x,price:1}))),null);
 assert.equal(deriveReversalEvent(contract,samples.map((x,i)=>({...x,price:i<6?1:1.001}))).moveMs,null);
});
