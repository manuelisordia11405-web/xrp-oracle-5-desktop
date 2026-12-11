import {v15Engine} from './oracle-v15-engine.mjs';

// Diagnostic only. Primary-only is a comparator, not a replacement or fitted probability.
export function strikeAudit(input){
  const original=v15Engine(input);
  if(!Number.isFinite(original.p))return {original,comparable:false};
  const {price,target,sigma,left}=input;
  const floor=price*(input.index?.00008:.00030);
  const d=Math.hypot(price*sigma*Math.sqrt(Math.max(1,left-40)/60),floor);
  const delta=price-target;
  const neutralFlow=Number.isFinite(input.flow)?v15Engine({...input,flow:0}):null;
  const noDistance=v15Engine({...input,target:price});
  const combined=original.p,primaryOnly=Math.min(.99,Math.max(.01,original.primary));
  return {comparable:true,original,rawDistance:delta,
    primaryDistanceZ:delta/d,verifierDistanceZ:delta/Math.hypot(d*1.35,floor),
    primaryOnly,noDistanceScore:noDistance.p,combinedMinusPrimaryOnly:combined-primaryOnly,
    flowEffectCombined:neutralFlow?combined-neutralFlow.p:null,
    flowEffectPrimaryOnly:neutralFlow?primaryOnly-Math.min(.99,Math.max(.01,neutralFlow.primary)):null,
    verifierFlowEffect:neutralFlow?original.verify-neutralFlow.verify:null,
    flowIsMissing:neutralFlow===null};
}
const grid=Object.freeze([-50,-20,-10,-5,-2,0,2,5,10,20,50]);
const flowGrid=Object.freeze([-1,0,1]);
export function auditStrikeSweep(base,{minutes=[5,3,1],priceDistanceBps=grid,flows=flowGrid}={}){
 if(!base?.target||!Array.isArray(minutes)||!Array.isArray(priceDistanceBps)||!Array.isArray(flows))throw new TypeError("valid sweep definition required");
 return minutes.flatMap(minute=>priceDistanceBps.flatMap(bps=>flows.map(flow=>{
  const row=strikeAudit({...base,price:base.target*(1+bps/10000),left:minute*60,flow});
  return {minute,bps,flow,...row};
 })));
}
