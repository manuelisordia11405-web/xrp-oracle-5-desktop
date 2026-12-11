import {test} from 'node:test';import assert from 'node:assert/strict';import {warnings} from './terminal-live-warnings.mjs';
const n=1797032611182,t=.7733;
const book={event:n-690,bid:.77332,ask:.77335};
test('fresh ask and bid above a stale below-target print identifies an unconfirmed UP',()=>{
 const x=warnings({now:n,target:t,lastTrade:{event:n-20145,price:.77329},book});
 assert.deepEqual(x.map(y=>[y.code,y.side]),[['QUOTE_TRADE_DIVERGENCE','UP']]);
});
test('stale and unusually wide books cannot become a quote warning',()=>{
 for(const b of [{...book,event:n-3001},{...book,ask:.774}])
  assert.deepEqual(warnings({now:n,target:t,lastTrade:{event:n-20145,price:.77329},book:b}),[]);
});
test('straddled quote and opposing trade pressure are distinct from a confirmed flip',()=>{
 const x=warnings({now:n,target:t,lastTrade:{event:n-1000,price:.77329},book:{...book,bid:.77329},pressure:{n:12,side:'UP'}});
 assert.deepEqual(x.map(y=>y.code),['TARGET_INSIDE_SPREAD','NEAR_TARGET','PRESSURE_AGAINST_PRICE']);
});

test('requires separate exchange updates and invalidates a re-cross or gap',async()=>{
 const {createCrossTracker}=await import('./terminal-live-warnings.mjs');
 const t0=createCrossTracker(), w=(t,event=t,bid=.77332,ask=.77335)=>({now:t,target:.7733,lastTrade:{price:.77329,event:n-20000},book:{event,bid,ask}});
 assert.equal(t0.observe(w(n)).stage,'QUOTE_CROSS');
 assert.equal(t0.observe(w(n+1200,n)).stage,'QUOTE_CROSS');
 assert.equal(t0.observe(w(n+1200)).stage,'QUOTES_HELD');
 assert.equal(t0.observe(w(n+1300,n+1300,.77329,.77335)),null);
 assert.equal(t0.observe(w(n+1500)).stage,'QUOTE_CROSS');
 assert.equal(t0.observe(w(n+4800)).stage,'QUOTE_CROSS');
});
test('later trade confirms but never changes the earlier call',async()=>{
 const {createCrossTracker}=await import('./terminal-live-warnings.mjs');
 const t0=createCrossTracker(), base={now:n,target:t,lastTrade:{event:n-15000,price:.77329},book:{event:n,bid:.77332,ask:.77335}};
 assert.equal(t0.observe(base).stage,'QUOTE_CROSS');
 const confirmed=t0.observe({...base,now:n+1200,lastTrade:{event:n+1100,price:.77336},book:{...base.book,event:n+1150}});
 assert.equal(confirmed.stage,'TRADE_CONFIRMED');assert.equal(confirmed.side,'UP');
});
