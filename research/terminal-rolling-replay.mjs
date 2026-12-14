// Offline replay. Input: bounded captures from terminal-rolling-replay-fetch.py.
// This scores against published official results but never reconstructs that index.
import {readFileSync} from 'node:fs';
import {checkDataRights} from './knowledge/data-rights-gate.mjs';
import {compareReadings,estimateRolling60,VENUES} from './terminal-rolling-settlement.mjs';
const rightsFile=process.env.XRP_RIGHTS_REQUEST;
const rights=checkDataRights({
 policy:JSON.parse(readFileSync(new URL('./knowledge/data-rights-policy.json',import.meta.url),'utf8')),
 catalog:JSON.parse(readFileSync(new URL('./knowledge/data-permissions.json',import.meta.url),'utf8')),
 request:rightsFile?JSON.parse(readFileSync(rightsFile,'utf8')):null,
 expectedSources:['kalshi','coinbase','kraken','bitstamp'],expectedActions:['backtest','validate']
});
if(!rights.allowed){console.error(rights.reason);process.exit(3);}
const input=JSON.parse(readFileSync(process.argv[2],'utf8'));
const tally={}, rows=[];
for(const x of input.rows){
 const {ticker,close,lead,truth,venues}=x,target=Number(x.target),endMs=(close-lead)*1000,startMs=endMs-60000;
 if(!/^KXXRP15M-/.test(ticker)||![0,60].includes(lead)||!['UP','DOWN'].includes(truth)||
    !Number.isFinite(target)||target<=0||!Number.isSafeInteger(endMs)||endMs%900000!==((900-lead)%900)*1000)
  throw new Error('Unexpected replay row');
 const byVenue=Object.fromEntries(VENUES.flatMap(name=>{
  if(!venues[name])return [];
  const a=venues[name].trades.map(r=>({offset:Number(r[0]),price:Number(r[1]),id:BigInt(r[2])}))
   .sort((a,b)=>a.offset-b.offset||(a.id<b.id?-1:a.id>b.id?1:0));
  return [[name,a.map((r,i)=>({eventMs:endMs+1000*r.offset,receivedMs:endMs+1000*r.offset,price:r.price,id:i}))]];
 }));
 const officialTruth=truth;
 const series=Object.fromEntries(Object.entries(byVenue).map(([name,trades])=>[name,{coveredFromMs:startMs,coveredThroughMs:endMs,trades}]));
 const est=estimateRolling60({endMs,series});
 const eligible=est.venues.map(v=>v.name);
 const stats=tally[lead]??={rounds:0,coverage:{},eligibleRounds:0,proxyMatched:0,priceMatched:0,priceAvailable:0,
  proxyMatchedOnPriceCohort:0,priceTies:0,proxyTies:0,near:0,spotConflict:0,candleConflict:0,venueSplit:0,anyWarning:0,wrongNotWarned:0,
  candles:Object.fromEntries(VENUES.map(v=>[v,{nonflat:0,flat:0,missing:0,disagreed:0}]))};
 stats.rounds++;stats.coverage[eligible.length]=(stats.coverage[eligible.length]??0)+1;
 const body={};
 for(const name of VENUES){
  const a=(byVenue[name]??[]).filter(r=>r.eventMs>=startMs&&r.eventMs<endMs),s=stats.candles[name];
  if(!a.length){s.missing++;continue;}
  body[name]={open:a[0].price,close:a.at(-1).price};
  if(body[name].open===body[name].close){s.flat++;continue;}
  s.nonflat++;s.disagreed+=Number((body[name].close>body[name].open?'UP':'DOWN')!==officialTruth);
 }
 if(est.value===null){rows.push({ticker,lead,target,officialTruth,eligible,estimate:null});continue;}
 const candidates=VENUES.flatMap(name=>{
  const r=byVenue[name]?.filter(q=>q.eventMs<endMs&&endMs-q.eventMs<=15000).at(-1);
  return r?[[name,r]]:[];
 });
 const spot=candidates.find(([n])=>n==='Kraken')??candidates.sort((a,b)=>b[1].eventMs-a[1].eventMs)[0];
 const d=compareReadings({estimate:est,current:spot?.[1].price,target,candle:body.Kraken});
 // Inclusive threshold is an explicit experiment label for comparability. Still
 // show actual spot equality as AT TARGET in the UI, not as a settlement.
 const call=side=>side==='AT TARGET'?'UP':side;
 const match=call(d.averageSide)===officialTruth, codes=d.warnings.map(x=>x.code);
 stats.eligibleRounds++;stats.proxyMatched+=Number(match);stats.proxyTies+=Number(d.averageSide==='AT TARGET');
 if(spot){stats.priceAvailable++;stats.priceMatched+=Number(call(d.spotSide)===officialTruth);stats.proxyMatchedOnPriceCohort+=Number(match);stats.priceTies+=Number(d.spotSide==='AT TARGET');}
 stats.near+=Number(codes.includes('NEAR_TARGET'));stats.spotConflict+=Number(codes.includes('TRADE_AVERAGE_CONFLICT'));
 stats.candleConflict+=Number(codes.includes('CANDLE_AVERAGE_CONFLICT'));stats.venueSplit+=Number(codes.includes('VENUE_SPLIT'));
 stats.anyWarning+=Number(codes.length>0);stats.wrongNotWarned+=Number(!match&&!codes.length);
 rows.push({ticker,lead,target,officialTruth,eligible,estimate:+est.value.toFixed(10),
  spot:spot?.[1].price??null,spotVenue:spot?.[0]??null,candle:d.candleSide,warnings:codes,match});
}
if(new Set(rows.map(x=>x.ticker+'/'+x.lead)).size!==rows.length)throw new Error('Duplicate replay row');
console.log(JSON.stringify({source:input.source,sha256:input.sha256,errors:input.errors,tally,rows},null,2));
