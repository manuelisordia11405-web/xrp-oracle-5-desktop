import {test} from 'node:test';import assert from 'node:assert/strict';
import {normalizeTrade,venueSnapshot,compareSameCutoff} from './xrp-cross-venue-quality.mjs';
const cut=1_800_000_000_000;
const coin=(id,t,side='sell',receipt=t)=>normalizeTrade('coinbase',{trade_id:id,price:'1',size:'2',side,time:new Date(t).toISOString()},receipt);
const kre=(id,t,side='b')=>normalizeTrade('kraken',['1','2',t/1000,side,'l','',id],t);
const raw=fn=>[cut-44000,cut-29000,cut-1000].map((t,i)=>fn(i+1,t));
const opt={cutoff:cut,coverageStart:cut-45000,coverageThrough:cut,minTrades:1};
test('normalize maker/taker and never sign Bitstamp',()=>{
 assert.equal(coin(1,cut).side,'buy');assert.equal(kre(1,cut).side,'buy');
 const b=normalizeTrade('bitstamp',{tid:'1',date:String(cut/1000-1),price:'1',amount:'2',type:'0'},cut);
 assert.equal(b.side,null); assert.equal(venueSnapshot('bitstamp',[b],opt).status,'REFERENCE_ONLY');
});
test('event after receipt rejected; receipt after cutoff excluded',()=>{
 assert.throws(()=>coin(1,cut,'sell',cut-1),/future/);
 const r=venueSnapshot('coinbase',[...raw(coin),coin(9,cut-1,'buy',cut+1)],opt);assert.equal(r.late,1);assert.equal(r.status,'OK');assert.equal(r.imbalance,1);
});
test('stale, unverified coverage, and no signal for duplicates with insufficient counts',()=>{
 assert.equal(venueSnapshot('coinbase',[coin(1,cut-5001)],opt).reason,'STALE_OR_MISSING_TRADE');
 assert.equal(venueSnapshot('coinbase',raw(coin),{cutoff:cut}).reason,'COVERAGE_UNVERIFIED');
 const t=raw(coin); const r=venueSnapshot('coinbase',[...t,...t],{...opt,minTrades:2}); assert.equal(r.reason,'INSUFFICIENT_TRADES');assert.equal(r.duplicates,3);
 assert.equal(venueSnapshot('coinbase',[...t,coin(1,cut-2000)],opt).reason,'CONFLICTING_TRADE_ID');
});
test('pressure acceleration and exact same cutoff',()=>{
 const [a,b,c]=raw(coin);const q=venueSnapshot('coinbase',[a,b,coin(3,c.eventAt,'buy')],opt);
 assert.equal(q.imbalance,-1);assert.equal(q.velocityPerSecond,-2/15);assert.equal(q.accelerationPerSecond2,-2/225);
 const k=venueSnapshot('kraken',raw(kre),opt);
 assert.equal(compareSameCutoff([q,k]).agree,false);
 assert.throws(()=>compareSameCutoff([q,{...k,cutoff:cut-1}]),/one cutoff/);
});
