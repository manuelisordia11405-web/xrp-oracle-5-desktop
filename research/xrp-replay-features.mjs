import {pressureDynamics} from "./xrp-pressure-dynamics.mjs";
import {replayBookTape} from "./xrp-book-replay.mjs";

// Offline feature provenance only. Callers must supply the start of the active
// recovery epoch and attach its independently verified coverage; never combine epochs.
export async function replayResearchFeatures({chunks,trades,cutoffMs,epochStartMs,epoch,coverageEndMs,tradeCoverageVerified}){
 if(!Number.isSafeInteger(cutoffMs)||!Number.isSafeInteger(epochStartMs)||epochStartMs>cutoffMs-45000)
   return {status:"NO_SIGNAL",reason:"RECONNECT_WARMUP",cutoffMs};
 if(!Number.isSafeInteger(epoch)||!Array.isArray(trades)||!tradeCoverageVerified)
   return {status:"NO_SIGNAL",reason:"TRADE_EPOCH_UNVERIFIED",cutoffMs};
 const book=await replayBookTape(chunks,{cutoffMs});
 if(book.status!=="REPLAYED_LOCAL_TAPE"||book.lastBookReceiptMs<epochStartMs)
   return {status:"NO_SIGNAL",reason:book.reason??"BOOK_FROM_OLD_EPOCH",cutoffMs};
 const active=trades.filter(x=>x.epoch===epoch&&x.receivedMs>=epochStartMs);
 const p=pressureDynamics({events:active,cutoffMs,coverageStartMs:epochStartMs,coverageEndMs,continuous:true});
 if(!p.eligible)return {status:"NO_SIGNAL",reason:p.reason,cutoffMs};
 return {status:"PAPER_FEATURES_ONLY",cutoffMs,epoch,epochStartMs,
   bookReceiptMs:book.lastBookReceiptMs,bookUpstreamVerified:book.upstreamVerified,
   features:{pressure:p.pressure,velocityPerSec:p.velocityPerSec,accelerationPerSecSquared:p.accelerationPerSecSquared,
     binCounts:p.bins.map(x=>x.count)},interpretation:"Local replay reconstruction, no signal or settlement claim."};
}
