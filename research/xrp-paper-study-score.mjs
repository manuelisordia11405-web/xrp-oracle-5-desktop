// XRP paper study. The caller must verify official outcome records independently.
import {comparePublishedSettlement} from './terminal-settlement-boundary.mjs';
export const LEADS=[10,5,3,1];
const side=n=>Number.isFinite(n)?(n>0?'UP':n<0?'DOWN':null):null;
const directional=x=>x==='UP'||x==='DOWN';
const countOk=(f)=>f&&Number.isSafeInteger(f.count)&&f.count>=10&&[f.buy,f.sell].every(Number.isFinite)&&f.buy>=0&&f.sell>=0&&f.buy+f.sell>0;
const flowSide=f=>!countOk(f)?null:f.buy/(f.buy+f.sell)>=.60?'UP':f.sell/(f.buy+f.sell)>=.60?'DOWN':null;
const exactDecimal=x=>typeof x==='string'&&/^0*\d+\.\d+$/.test(x)?x.replace(/^0+(?=\d)/,'').replace(/0+$/,'').replace(/\.$/,''):null;
export function paperDiagnostics(row){
 const x=row.input??{}, i=row.info??{};
 const due=row.cutoffMs, price=i.spot, target=Number(row.target);
 const baseline=(Number.isFinite(price)&&price>0&&target>0)?side(price-target):null;
 const continuous=ms=>Number.isSafeInteger(x.coverage?.knownContinuousSince)&&x.coverage.knownContinuousSince<=due-ms&&
  Array.isArray(x.coverage?.gaps)&&!x.coverage.gaps.length;
 const current=continuous(60000)?flowSide(x.executedFlow):null;
 const prior=continuous(120000)?flowSide(x.priorFlow):null;
 const flip=current&&prior&&current!==prior?current:null;
 return {baseline,pressure:current,candles:directional(i.candleSide)?i.candleSide:null,
  momentum:continuous(300000)?side(x.momentum):null,book:directional(i.bookSide)?i.bookSide:null,
  distance:baseline?price-target:null,pressureFlip:flip,reversalChallenge:flip&&baseline&&flip!==baseline?flip:null};
}
export function scorePaper({calls,verifiedOutcomes}){
 const stats=Object.fromEntries(LEADS.map(h=>[h,{frozenRows:0,missingReceipt:0,unverified:0,noCall:0,
  verifiedDirectional:0, metrics:{},adjudicated:[]}]));
 const resolved=new Map(),conflicted=new Set();
 for(const o of verifiedOutcomes??[]){
  if(!o||o.sourceKind!=='OFFICIAL_VERIFIED'||typeof o.sourceRef!=='string'||!o.sourceRef||
     !/^KXXRP15M-[A-Z0-9-]+$/.test(o.marketId??'')||!Number.isSafeInteger(o.closeMs)||
     !Number.isSafeInteger(o.verifiedMs)||o.verifiedMs<o.closeMs||!directional(o.outcome)||!exactDecimal(o.target))continue;
  // A supplied official rounded value is an additional consistency check, not a result proxy.
  if(Object.hasOwn(o,'officialSettlementValue')&&
     comparePublishedSettlement(o.target,o.officialSettlementValue)!==o.outcome){
   conflicted.add(o.marketId);continue;
  }
  if(resolved.has(o.marketId)&&JSON.stringify(resolved.get(o.marketId))!==JSON.stringify(o))conflicted.add(o.marketId);
  else resolved.set(o.marketId,o);
 }
 const group=new Map();
 for(const row of calls??[]){
  if(!row||typeof row.marketId!=='string'||!Number.isSafeInteger(row.closeMs)||!Number.isSafeInteger(row.cutoffMs))continue;
  const h=(row.closeMs-row.cutoffMs)/60000;
  if(!LEADS.includes(h))continue;
  const k=JSON.stringify([row.marketId,row.cutoffMs]),rows=group.get(k)??[]; rows.push(row);group.set(k,rows);
 }
 const unique=new Set(), complete=new Map();
 let duplicates=0;
 for(const rows of group.values()){
  if(rows.length!==1){duplicates+=rows.length;continue;}
  const row=rows[0], h=(row.closeMs-row.cutoffMs)/60000, s=stats[h];
  if(row.lane!=='LIVE_PAPER')continue;
  s.frozenRows++;
  const t=row.targetRegistrationMs;
  if(![t,row.ackMs,row.input?.at,row.input?.committed].every(Number.isSafeInteger)||t>=row.cutoffMs||
   row.input.at!==row.cutoffMs||row.input.committed<row.cutoffMs||row.ackMs<row.input.committed||
   row.ackMs-row.cutoffMs>250){s.missingReceipt++;continue;}
  if(!directional(row.info?.call)){s.noCall++;continue;}
  const p=row.input.freshTrade;
  if(!p||![p.event_ms,p.received_ms].every(Number.isSafeInteger)||p.received_ms>=row.cutoffMs||
    p.event_ms>p.received_ms||row.cutoffMs-p.event_ms>15000||
    p.price!==row.info.spot||!exactDecimal(row.target)||Number(row.target)!==row.info.target) {
    s.missingReceipt++;continue;
  }
  const o=resolved.get(row.marketId);
  if(!o||conflicted.has(row.marketId)||o.closeMs!==row.closeMs||exactDecimal(o.target)!==exactDecimal(row.target)){
   s.unverified++;continue;
  }
  unique.add(row.marketId);
  const hs=complete.get(row.marketId)??new Set(); hs.add(h);complete.set(row.marketId,hs);
  s.verifiedDirectional++;
  const d=paperDiagnostics(row);
  // This rule was locked prospectively as price side. A flip challenger must be separately frozen to score.
  const comparisons={paper:row.info.call,baseline:d.baseline,pressure:d.pressure,candles:d.candles,momentum:d.momentum,
    book:d.book,aligned:row.info.label==='PRICE_AND_FLOW_ALIGNED'?row.info.call:null,
    reversal:row.challengerVersion==='pressure-flip-v1'&&row.frozenReversalCall===d.reversalChallenge?d.reversalChallenge:null};
  const adjudicated={marketId:row.marketId,outcome:o.outcome,decisions:{}};
  for(const [name,decision] of Object.entries(comparisons)){
   if(!directional(decision))continue;
   const x=s.metrics[name]??{scored:0,correct:0,pairedBaselineN:0,pairedBaselineCorrect:0};
   x.scored++;x.correct+=Number(decision===o.outcome);
   if(d.baseline){x.pairedBaselineN++;x.pairedBaselineCorrect+=Number(d.baseline===o.outcome);}
   adjudicated.decisions[name]={side:decision,correct:decision===o.outcome};
   s.metrics[name]=x;
  }
  s.adjudicated.push(adjudicated);
 }
 for(const s of Object.values(stats))for(const m of Object.values(s.metrics)){
  m.accuracy=m.correct/m.scored;
  m.baselineAccuracyOnSameRows=m.pairedBaselineN?m.pairedBaselineCorrect/m.pairedBaselineN:null;
 }
 return {independentlyVerifiedUniqueRounds:unique.size,verifiedAllFourRounds:[...complete.values()].filter(h=>h.size===4).length,duplicatesExcluded:duplicates,horizons:stats};
}
