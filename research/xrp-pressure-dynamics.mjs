// Experimental coverage-checked pressure dynamics, not trading signals.
export function pressureDynamics({events,cutoffMs,coverageStartMs,coverageEndMs,continuous,minTrades=3}){
 if(!Number.isSafeInteger(cutoffMs)||!Array.isArray(events)||!Number.isSafeInteger(minTrades)||minTrades<1)
   throw new TypeError("invalid input");
 if(!continuous||!Number.isSafeInteger(coverageStartMs)||!Number.isSafeInteger(coverageEndMs)||
    coverageStartMs>cutoffMs-45000||coverageEndMs!==cutoffMs)
   return {eligible:false,reason:"INCOMPLETE_45S_COVERAGE"};
 const bins=Array.from({length:3},()=>({buy:0,sell:0,count:0})),seen=new Set();
 for(const e of events){
   if(!Number.isSafeInteger(e.t)||!Number.isSafeInteger(e.receivedMs)) return {eligible:false,reason:"INVALID_TIMESTAMP"};
   if(e.receivedMs>cutoffMs||e.t>cutoffMs||e.t<=cutoffMs-45000) continue;
   if(e.t>e.receivedMs||!["buy","sell"].includes(e.aggressor)||!Number.isFinite(e.size)||e.size<=0||
      e.id===undefined||seen.has(e.id)) return {eligible:false,reason:"INVALID_OR_DUPLICATE_TRADE"};
   seen.add(e.id);
   const i=2-Math.floor((cutoffMs-e.t)/15000);
   bins[i][e.aggressor]+=e.size;bins[i].count++;
 }
 if(bins.some(b=>b.count<minTrades)) return {eligible:false,reason:"SPARSE_WINDOW",bins};
 const [old,prior,now]=bins.map(b=>(b.buy-b.sell)/(b.buy+b.sell));
 return {eligible:true,bins,pressure:now,velocityPerSec:(now-prior)/15,
   accelerationPerSecSquared:(now-2*prior+old)/225};
}
export function normalizeAggressor(venue,side){
 if(venue==="coinbase_exchange") return side==="buy"?"sell":side==="sell"?"buy":null;
 if(venue==="kraken_ws_v2") return side==="buy"||side==="sell"?side:null;
 return null;
}
