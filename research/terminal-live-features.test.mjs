import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTape} from './terminal-live-features.mjs';
const n=1797032400000;
function ingest(t,id,event,price,side,qty=100){
 return t.ingest(JSON.stringify({channel:'trade',type:'update',data:[{symbol:'XRP/USD',timestamp:new Date(event).toISOString(),trade_id:id,price,side,qty}]}),event+2);
}
const ack=JSON.stringify({method:'subscribe',success:true,result:{symbol:'XRP/USD',channel:'trade'}});
test('shows a fresh side, independently gates the two pressure windows, never invents forecast confidence',()=>{
 let t=createTape();
 assert.equal(t.ingest(ack,n-130000),true);
 for(let i=0;i<10;i++){ingest(t,i+1,n-110000+i*4000,.773,'sell');ingest(t,i+31,n-49000+i*5000,.7731,'buy');}
 const x=t.snapshot(n,.7733);
 assert.equal(x.bias,'DOWN');assert.equal(x.flip,'UP');assert.equal(x.pressure.buyPct,100);
 assert.equal(t.snapshot(n+20000,.7733).spot,null);
 t.reset(); assert.equal(t.snapshot(n,.7733).spot,null);
});
test('incomplete or thin windows cannot produce a reversal flag',()=>{
 let t=createTape();t.ingest(ack,n-50000);
 for(let i=0;i<8;i++)ingest(t,i+1,n-49000+i*6000,.7731,'buy');
 const x=t.snapshot(n,.7733);
 assert.equal(x.bias,'DOWN');assert.equal(x.pressure,null);assert.equal(x.flip,null);
});
