// Offline paper-only gate. Coverage claims are supplied by a future approved recorder.
import {pressureDynamics,normalizeAggressor} from './xrp-pressure-dynamics.mjs';
const WINDOW=15000,PAIR="XRP/USD";
const int=Number.isSafeInteger;
const knownVenue=new Set(["coinbase_exchange","kraken_ws_v2"]);
const invalid=(venue,reason)=>({venue,eligible:false,reason});

export function verifiedPressureVenues(batches,cutoffMs,{coverageLagMs=1000,minTrades=3,minUsdNotional=0,accelerationDeadband=.0001}={}){
 if(!Array.isArray(batches)||!int(cutoffMs)||!int(coverageLagMs)||coverageLagMs<0||coverageLagMs>15000||
    !int(minTrades)||minTrades<1||!Number.isFinite(minUsdNotional)||minUsdNotional<0||
    !Number.isFinite(accelerationDeadband)||accelerationDeadband<0)
   throw TypeError("invalid pressure settings");
 const endMs=cutoffMs-coverageLagMs,startMs=endMs-3*WINDOW;
 const names=new Set(),rows=[];
 for(const v of batches){
   if(!v||!knownVenue.has(v.venue)) {rows.push(invalid(null,"UNKNOWN_SIDE_SEMANTICS"));continue;}
   if(names.has(v.venue))throw TypeError("duplicate venue batch");
   names.add(v.venue);
   if(v.pair!==PAIR||v.cutoffMs!==cutoffMs||!Array.isArray(v.trades)){
     rows.push(invalid(v.venue,"PAIR_OR_CUTOFF_MISMATCH"));continue;
   }
   const p=v.coverage;
   if(!p||p.venue!==v.venue||p.pair!==PAIR||p.cutoffMs!==cutoffMs||p.complete!==true||
      p.integrity!==true||!int(p.fromMs)||!int(p.toMs)||p.fromMs>startMs||p.toMs<endMs||
      !int(p.receivedMs)||p.receivedMs<p.toMs||p.receivedMs>cutoffMs){
     rows.push(invalid(v.venue,"INCOMPLETE_OR_LATE_COVERAGE_PROOF"));continue;
   }
   const notionals=[0,0,0],events=[],ids=new Set();let reason=null;
   for(const t of v.trades){
     if(!t||!int(t.eventMs)){reason="INVALID_TRADE_TIMESTAMP";break;}
     // Existing pressure Dynamics convention is left-open, right-closed.
     if(t.eventMs<=startMs||t.eventMs>endMs)continue;
     const side=normalizeAggressor(v.venue,t.side);
     if(t.venue!==v.venue||t.pair!==PAIR||!int(t.receivedMs)||t.eventMs>t.receivedMs||
        t.receivedMs>p.receivedMs||t.receivedMs>cutoffMs||!side||typeof t.id!=="string"||!t.id||
        ids.has(t.id)||!Number.isFinite(t.size)||t.size<=0||!Number.isFinite(t.price)||t.price<=0){
       reason="IN_WINDOW_TRADE_INVALID_DUPLICATE_OR_LATE";break;
     }
     ids.add(t.id);
     const i=2-Math.floor((endMs-t.eventMs)/WINDOW);
     notionals[i]+=t.size*t.price;
     events.push({id:t.id,t:t.eventMs,receivedMs:t.receivedMs,aggressor:side,size:t.size*t.price});
   }
   if(reason){rows.push(invalid(v.venue,reason));continue;}
   if(notionals.some(n=>!Number.isFinite(n)||n<minUsdNotional)){
     rows.push(invalid(v.venue,"THIN_WINDOW_NOTIONAL"));continue;
   }
   // The prior helper assumes receipt<=window end; proof receipt defines the actual as-of cutoff.
   // Do not let it silently drop messages received during the configured lag.
   const lagged=events.map(e=>({...e,receivedMs:e.t}));
   const score=pressureDynamics({events:lagged,cutoffMs:endMs,coverageStartMs:p.fromMs,coverageEndMs:endMs,
      continuous:true,minTrades});
   if(!score.eligible){rows.push(invalid(v.venue,score.reason));continue;}
   rows.push({venue:v.venue,eligible:true,pressure:score.pressure,velocityPerSec:score.velocityPerSec,
      accelerationPerSecSquared:score.accelerationPerSecSquared,notionalByWindow:notionals,
      countByWindow:score.bins.map(x=>x.count),proofReceivedMs:p.receivedMs});
 }
 const accepted=rows.filter(r=>r.eligible);
 const signs=accepted.map(r=>Math.abs(r.accelerationPerSecSquared)<=accelerationDeadband?0:Math.sign(r.accelerationPerSecSquared));
 const disagreements=signs.includes(1)&&signs.includes(-1);
 return {paperOnly:true,pair:PAIR,cutoffMs,startMs,endMs,boundary:"(start,end]",windowMs:WINDOW,
  coverageEvidence:"Supplied continuity records validated, not independently observed by this function.",
  status:accepted.length<2?"INSUFFICIENT_VENUES":disagreements?"VENUE_DISAGREEMENT":"NO_OPPOSING_SIGNS",
  positive:signs.filter(x=>x===1).length,negative:signs.filter(x=>x===-1).length,neutral:signs.filter(x=>x===0).length,
  compositeAcceleration:null,perVenue:rows};
}
