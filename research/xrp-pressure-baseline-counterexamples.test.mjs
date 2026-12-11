import { test } from 'node:test';
import assert from 'node:assert/strict';
import { venueSnapshot } from './xrp-cross-venue-quality.mjs';

const cutoff=1_800_000_000_000, binMs=15_000, start=cutoff-3*binMs;
const opts={cutoff,binMs,coverageStart:start,coverageThrough:cutoff,minTrades:2};
const fixture=values=>{
  let id=0;
  return values.flatMap((v,i)=>{
    if(v===null)return [];
    const eventAt=start+(i+1)*binMs-1_000;
    return Array.from({length:4},(_,j)=>({
      venue:'kraken',product:'XRP/USD',price:1,size:1,id:String(++id),
      eventAt,eventLatestAt:eventAt,receivedAt:eventAt,side:j<2+v?'buy':'sell'
    }));
  });
};
const snapshot=(rows,options={})=>venueSnapshot('kraken',rows,{...opts,...options});
const sign=x=>Math.abs(x)<1e-14?0:Math.sign(x);

test('last pressure change and acceleration are not interchangeable across a fixed grid',()=>{
  const tallies={sameDirection:0,oppositeDirection:0,bothFlat:0,flatChangeOnly:0,flatAccelerationOnly:0};
  const grid=[-2,-1,0,1,2];
  for(const a of grid)for(const b of grid)for(const c of grid){
    const r=snapshot(fixture([a,b,c]));
    assert.equal(r.status,'OK');
    assert.ok(Math.abs(r.velocityPerSecond-(c-b)/30)<1e-14);
    assert.ok(Math.abs(r.accelerationPerSecond2-(c-2*b+a)/450)<1e-14);
    const change=sign(r.velocityPerSecond),acceleration=sign(r.accelerationPerSecond2);
    if(change*acceleration>0)tallies.sameDirection++;
    else if(change*acceleration<0)tallies.oppositeDirection++;
    else if(!change&&!acceleration)tallies.bothFlat++;
    else if(!change)tallies.flatChangeOnly++;
    else tallies.flatAccelerationOnly++;
  }
  assert.deepEqual(tallies,{sameDirection:86,oppositeDirection:6,bothFlat:5,flatChangeOnly:20,flatAccelerationOnly:8});
});

test('an empty or late first bin cannot be backfilled as neutral acceleration',()=>{
  const late=fixture([-2,0,1]).map(r=>r.eventAt<start+binMs?{...r,receivedAt:cutoff+1}:r);
  assert.equal(snapshot(late).late,4);
  for(const rows of [fixture([null,0,1]),late]){
    const r=snapshot(rows);
    assert.equal(r.reason,'INSUFFICIENT_TRADES');
    assert.equal(r.accelerationPerSecond2,undefined);
    assert.deepEqual(r.bins.map(b=>b.count),[0,4,4]);
  }
  const neutral=snapshot(fixture([0,0,1]));
  assert.equal(neutral.status,'OK');
  assert.equal(neutral.accelerationPerSecond2,0.5/225);
  assert.equal(snapshot(fixture([0,0,1]),{coverageThrough:cutoff-1}).reason,'COVERAGE_UNVERIFIED');
});

test('same last two windows can have opposite acceleration',()=>{
  const falling=snapshot(fixture([-2,0,1]));
  const rising=snapshot(fixture([2,0,1]));
  assert.equal(falling.imbalance,rising.imbalance);
  assert.equal(falling.velocityPerSecond,rising.velocityPerSecond);
  assert.equal(sign(falling.accelerationPerSecond2),-1);
  assert.equal(sign(rising.accelerationPerSecond2),1);
});
