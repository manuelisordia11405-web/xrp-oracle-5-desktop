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
