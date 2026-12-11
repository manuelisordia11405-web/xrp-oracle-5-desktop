import { createHash } from 'node:crypto';
import { mkdir,writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const WINDOW=900000, HORIZON=300000, TRADE_FRESH=6000, AFTER=10000;
export const SOURCE='https://api.exchange.coinbase.com/products/XRP-USD/trades';
export function parseTape(raw,receivedMs){
 if(!Array.isArray(raw)||!raw.length||!Number.isSafeInteger(receivedMs))throw Error('COINBASE_TAPE_MISSING');
 const seen=new Set(),tape=[];
 for(const x of raw){
   const id=x.trade_id,atMs=Date.parse(x.time),price=Number(x.price),size=Number(x.size);
   if(!Number.isSafeInteger(id)||id<=0||seen.has(id)||!Number.isSafeInteger(atMs)||atMs>receivedMs||atMs<=0||
      !(price>0&&Number.isFinite(price))||!(size>0&&Number.isFinite(size))||!['buy','sell'].includes(x.side))
     throw Error('COINBASE_TAPE_INVALID');
   seen.add(id);tape.push({id,atMs,price,size,makerSide:x.side});
 }
 return tape.sort((a,b)=>b.atMs-a.atMs||b.id-a.id);
}
export function boundaryTrade(tape,boundaryMs){
 const row=tape.find(x=>x.atMs<=boundaryMs);
 if(!row||boundaryMs-row.atMs>TRADE_FRESH)throw Error('COINBASE_BOUNDARY_TRADE_STALE_OR_MISSING');
 return row;
}
export function pressure(tape,atMs){
 // Coinbase Exchange reports maker side. Taker buying therefore consumes maker sells.
 const oldest=tape.at(-1),from=atMs-60000;
 if(!oldest||oldest.atMs>from)return {buy:null,sell:null,trades:0,reason:'TAPE_DOES_NOT_COVER_60S'};
 const within=tape.filter(x=>x.atMs>from&&x.atMs<=atMs);
 const ids=within.map(x=>x.id).sort((a,b)=>a-b);
 if(!ids.length||ids.some((id,i)=>i>0&&id-ids[i-1]!==1))
   return {buy:null,sell:null,trades:within.length,reason:'TRADE_SEQUENCE_INCOMPLETE'};
 let buy=0,sell=0;
 for(const row of within){if(row.makerSide==='sell')buy+=row.size;else sell+=row.size;}
 return {buy:buy/(buy+sell),sell:sell/(buy+sell),trades:within.length,reason:null};
}
export async function runPilot({now=Date.now, waitUntil=async due=>{
 while(Date.now()<due)await new Promise(r=>setTimeout(r,Math.min(due-Date.now(),30000)));
},requestTape=async()=>{
 const r=await fetch(SOURCE+'?limit=100',{headers:{accept:'application/json'},signal:AbortSignal.timeout(4000)});
 if(!r.ok)throw Error('COINBASE_HTTP_'+r.status);
 return r.json();
},commit=async()=>{},note=()=>{}}={}){
 const started=now(),openMs=(Math.floor((started+5000)/WINDOW)+1)*WINDOW,
   closeMs=openMs+WINDOW,cutoff=closeMs-HORIZON;
 async function fetchAt(next,lower,upper){
   await waitUntil(next);
   const requestMs=now();
   if(requestMs<lower||requestMs>upper)throw Error('PILOT_REQUEST_OUTSIDE_TIMING_WINDOW');
   const raw=await requestTape(),observedMs=now();
   if(observedMs<requestMs||observedMs>upper)throw Error('PILOT_RECEIPT_OUTSIDE_TIMING_WINDOW');
   return {observedMs,tape:parseTape(raw,observedMs)};
 }
 const opening=await fetchAt(openMs+2000,openMs,openMs+AFTER);
 const target=boundaryTrade(opening.tape,openMs);
 note('Opening XRP-USD target locked; waiting for the five-minute checkpoint.');
 const snapshot=await fetchAt(cutoff-6000,cutoff-10000,cutoff);
 const quote=boundaryTrade(snapshot.tape,snapshot.observedMs);
 const recordedMs=now();
 if(recordedMs>cutoff||recordedMs<snapshot.observedMs)throw Error('CHECKPOINT_COMMIT_TOO_LATE');
 const side=quote.price===target.price?null:Number(quote.price>target.price);
 const checkpoint={scope:'exchange_proxy',source:SOURCE,id:'coinbase-xrp-usd-'+closeMs,
  openMs,closeMs,horizon:5,cutoffMs:cutoff,observedMs:snapshot.observedMs,recordedMs,
  target:target.price,targetTradeId:target.id,targetTradeMs:target.atMs,targetObservedMs:opening.observedMs,
  price:quote.price,quoteTradeId:quote.id,quoteMs:quote.atMs,quoteAgeMs:snapshot.observedMs-quote.atMs,
  distanceBps:(quote.price/target.price-1)*10000,targetSide:side,pressure:pressure(snapshot.tape,snapshot.observedMs),
  probUp:null,probDown:null,warning:null,noSignal:true,reason:'SERVER_FEATURE_PARITY_UNVERIFIED'};
 const serialized=JSON.stringify(checkpoint),sha256=createHash('sha256').update(serialized).digest('hex');
 await commit(checkpoint,sha256,serialized);
 if(now()>cutoff)throw Error('CHECKPOINT_COMMIT_TOO_LATE');
 note('Checkpoint committed before cutoff; awaiting exchange-proxy outcome.');
 const closing=await fetchAt(closeMs+2000,closeMs,closeMs+AFTER);
 const trade=boundaryTrade(closing.tape,closeMs);
 const outcome={scope:'exchange_proxy',source:'exchange_observed',id:checkpoint.id,closeMs,target:target.price,
   publishedMs:closing.observedMs,price:trade.price,tradeMs:trade.atMs,tradeId:trade.id,
   y:trade.price===target.price?null:Number(trade.price>target.price)};
 return {paperOnly:true,status:'COMPLETED_EXCHANGE_PROXY',checkpoint,sha256,outcome,
   targetSideCorrect:side===null||outcome.y===null?null:side===outcome.y,
   limitations:'No official Kalshi result, forecast score, performance estimate, or deployment.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const dir='paper-pilot-output';await mkdir(dir,{recursive:true});
 let report;
 try{report=await runPilot({note:console.log,commit:async(_,digest,serialized)=>{
   await writeFile(dir+'/pre-close-checkpoint.json',serialized+'\n',{flag:'wx'});
   console.log(new Date().toISOString()+' UTC FIXED_CHECKPOINT_SHA256 '+digest);
 }});}catch(e){report={paperOnly:true,status:'NO_RESULT',reason:e.message};process.exitCode=1;}
 await writeFile(dir+'/result.json',JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({status:report.status,reason:report.reason??null,checksum:report.sha256??null}));
}
