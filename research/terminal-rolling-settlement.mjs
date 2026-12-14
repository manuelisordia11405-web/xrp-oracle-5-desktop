// Personal research: this is a USD spot trade proxy, never the CF Benchmarks index.
import {ROUNDING_TICK_USD} from './terminal-settlement-boundary.mjs';
export const WINDOW_MS=60000, MAX_CARRY_MS=30000;
export const VENUES=Object.freeze(['Coinbase','Kraken','Bitstamp']);
const valid=x=>Number.isFinite(x)&&x>0;
const epoch=x=>Number.isFinite(x)&&x>=0;
const mean=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
const median=xs=>{const a=[...xs].sort((a,b)=>a-b),i=a.length>>1;return a.length%2?a[i]:(a[i-1]+a[i])/2;};

// End bound is exclusive and points are the close of each UTC second. All
// venues in the basket must be eligible for all 60 points, never rotate per tick.
// Historical replay must source independently covered intervals; observation-time
// equivalence to live cannot be inferred from exchange event timestamps.
export function estimateRolling60({endMs,asOfMs=endMs,series={}}={}){
 if(!Number.isSafeInteger(endMs)||endMs<WINDOW_MS||endMs%1000||!epoch(asOfMs)||asOfMs<endMs)
  return {value:null,quality:'INVALID_WINDOW',venues:[],excluded:[]};
 const startMs=endMs-WINDOW_MS, venues=[], excluded=[];
 for(const name of VENUES){
  const s=series[name];
  const exclude=reason=>excluded.push({name,reason});
  if(!s||!epoch(s.coveredFromMs)||s.coveredFromMs>startMs){exclude('WARMING_UP_OR_GAP');continue;}
  if(!epoch(s.coveredThroughMs)||s.coveredThroughMs<endMs){exclude('FEED_NOT_CURRENT');continue;}
  const t=(s.trades??[]).filter(r=>epoch(r.eventMs)&&r.eventMs<endMs&&
    epoch(r.receivedMs)&&r.receivedMs>=r.eventMs&&r.receivedMs<=asOfMs&&valid(r.price))
    .sort((a,b)=>a.eventMs-b.eventMs||(a.id??0)-(b.id??0));
  let j=0,last=null,maxAgeMs=0,tradeSeconds=0;const points=[];
  for(let edge=startMs+1000;edge<=endMs;edge+=1000){
   let newTrade=false;
   while(j<t.length&&t[j].eventMs<edge){last=t[j++];if(last.eventMs>=edge-1000)newTrade=true;}
   if(!last||edge-last.eventMs>MAX_CARRY_MS)break;
   if(newTrade)tradeSeconds++;
   maxAgeMs=Math.max(maxAgeMs,edge-last.eventMs);points.push(last.price);
  }
  if(points.length!==60){exclude('TRADE_TOO_OLD_OR_MISSING');continue;}
  venues.push({name,points,mean:mean(points),maxAgeMs,tradeSeconds});
 }
 if(venues.length<2)return {value:null,quality:'NEED_TWO_VENUES',startMs,endMs,venues,excluded};
 const points=Array.from({length:60},(_,i)=>median(venues.map(v=>v.points[i])));
 return {value:mean(points),quality:'SPOT_PROXY',startMs,endMs,venues,excluded,points};
}

export function compareReadings({estimate,current,target,candle}={}){
 const value=estimate?.value;
 const diff=(a,b)=>valid(a)&&valid(b)?a-b:null;
 const priceToTarget=diff(current,target), estimateToTarget=diff(value,target), priceToEstimate=diff(current,value);
 const direction=d=>d===null?null:Math.abs(d)<1e-10?'AT TARGET':d>0?'UP':'DOWN';
 const averageSide=direction(estimateToTarget), spotSide=direction(priceToTarget);
 const candleBody=direction(diff(candle?.close,candle?.open));
 const candleSide=candleBody==='AT TARGET'?'FLAT':candleBody;
 const directional=d=>d==='UP'||d==='DOWN';
 const warnings=[];
 if(estimateToTarget!==null&&Math.abs(estimateToTarget)<=ROUNDING_TICK_USD+1e-12)
  warnings.push({code:'NEAR_TARGET',text:'TOO CLOSE TO CALL: the average is within $0.00010 of the target.'});
 if(directional(averageSide)&&directional(spotSide)&&averageSide!==spotSide)
  warnings.push({code:'TRADE_AVERAGE_CONFLICT',text:'Last trade and the rolling average are on opposite sides of the target.'});
 if(directional(averageSide)&&directional(candleSide)&&averageSide!==candleSide)
  warnings.push({code:'CANDLE_AVERAGE_CONFLICT',text:'The latest completed Kraken candle points against the rolling average’s side of target.'});
 if(valid(value)&&valid(target)&&estimate.venues.length>=2){
  const means=estimate.venues.map(x=>x.mean);
  if(Math.min(...means)<=target&&Math.max(...means)>=target&&Math.min(...means)<Math.max(...means))
   warnings.push({code:'VENUE_SPLIT',text:'Eligible exchange averages straddle or touch the target.'});
 }
 return {priceToTarget,estimateToTarget,priceToEstimate,candleSide,averageSide,spotSide,warnings};
}
