import {test} from 'node:test';
import assert from 'node:assert/strict';
import {strikeAudit,auditStrikeSweep} from './oracle-strike-audit.mjs';
const base={target:.8,price:.8,sigma:.0008,left:180,index:false,fresh:true,m30:0,m120:0,rsi:0,vwap:0,flow:0,book:0,btc:0};
test('both legs share direction from the same price and strike with all auxiliary signals neutral',()=>{
 const xs=auditStrikeSweep(base,{flows:[0]});
 assert.equal(xs.length,33);
 for(const x of xs){
  assert.equal(Math.sign(x.primaryDistanceZ),Math.sign(x.verifierDistanceZ));
  if(x.bps===0){assert.equal(x.primaryDistanceZ,0);assert.equal(x.verifierDistanceZ,0);}
  else {
    assert.ok(Math.abs(x.verifierDistanceZ)<Math.abs(x.primaryDistanceZ));
    assert.equal(Math.sign(x.original.primary-.5),Math.sign(x.original.verify-.5));
  }
  assert.ok(Math.abs(Math.min(.99,Math.max(.01,.65*x.original.primary+.35*x.original.verify))-x.original.p)<1e-12);
 }
});
test('flow adds only to the primary leg; same target, price and time are held fixed',()=>{
 for(const minute of [5,3,1]){
   const [selling,neutral,buying]=auditStrikeSweep(base,{minutes:[minute],priceDistanceBps:[0]});
   assert.ok(selling.original.p<neutral.original.p&&neutral.original.p<buying.original.p);
   assert.equal(selling.original.verify,buying.original.verify);
   assert.equal(selling.verifierFlowEffect,0);
   assert.ok(Math.abs((buying.original.p-selling.original.p)/(buying.original.primary-selling.original.primary)-.65)<1e-10);
   assert.equal(neutral.original.guard,"WAIT");
 }
});
test('same opposing flow cannot prevent a large target-driven flip near close',()=>{
 const [below,above]=auditStrikeSweep(base,{minutes:[55/60],priceDistanceBps:[-20,20],flows:[-1]});
 assert.ok(below.original.p<.05);assert.ok(above.original.p>.95);
 assert.equal(below.original.guard,"WAIT");assert.equal(above.original.guard,"WAIT");
 assert.match(above.original.reason,/Final-minute/);
 assert.equal(strikeAudit({...base,flow:NaN}).flowEffectCombined,null);
 assert.equal(strikeAudit({...base,fresh:false}).comparable,false);
});
