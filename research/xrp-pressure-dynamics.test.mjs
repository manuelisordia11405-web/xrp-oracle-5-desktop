import test from 'node:test';
import assert from 'node:assert/strict';
import {pressureDynamics,normalizeAggressor} from './xrp-pressure-dynamics.mjs';
const t=100000;
const x={cutoffMs:t,coverageStartMs:55000,coverageEndMs:t,continuous:true,minTrades:2,
 events:[60000,75000,90000].flatMap((ts,i)=>[{id:i*2,t:ts,receivedMs:ts+10,aggressor:"buy",size:[1,2,4][i]},
 {id:i*2+1,t:ts+1,receivedMs:ts+11,aggressor:"sell",size:[3,2,1][i]}])};
test("separates pressure, first difference and second difference",()=>{
 const r=pressureDynamics(x); assert.equal(r.pressure,.6);
 assert.ok(Math.abs(r.velocityPerSec-.04)<1e-12);
 assert.ok(Math.abs(r.accelerationPerSecSquared-.1/225)<1e-12);
});
test("rejects sparse bins, gaps, duplicates and excludes late receipts",()=>{
 assert.equal(pressureDynamics({...x,continuous:false}).eligible,false);
 assert.equal(pressureDynamics({...x,events:x.events.slice(1)}).reason,"SPARSE_WINDOW");
 assert.equal(pressureDynamics({...x,events:[...x.events,x.events[0]]}).eligible,false);
 assert.deepEqual(pressureDynamics({...x,events:[...x.events,{...x.events.at(-1),id:12,receivedMs:t+1}]}),pressureDynamics(x));
});
test("inverts Coinbase maker side but not Kraken taker side",()=>{
 assert.equal(normalizeAggressor("coinbase_exchange","buy"),"sell");
 assert.equal(normalizeAggressor("kraken_ws_v2","buy"),"buy");
 assert.equal(normalizeAggressor("bitstamp","buy"),null);
});
