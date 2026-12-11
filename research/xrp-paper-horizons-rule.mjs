// XRP Price Action v1. Offline paper rule; no orders, network, or settlement probabilities.
export const RULE_VERSION='xrp-paper-price-action-horizons-v1';
const side=n=>n>0?'UP':n<0?'DOWN':null;
const finitePositive=n=>Number.isFinite(n)&&n>0;
const ints=(...xs)=>xs.every(Number.isSafeInteger);
const pct=(a,b)=>+(100*a/b).toFixed(1);
export function paperPriceAction({target,registeredMs,cutoffMs,closeMs,receiptMs,checkpoint}={}){
  const no=(reason)=>({version:RULE_VERSION,call:'NO_CALL',reason,probability:null});
  if(!finitePositive(target)||!ints(registeredMs,cutoffMs,closeMs)||registeredMs>=cutoffMs||
     ![600000,300000,180000,60000].includes(closeMs-cutoffMs)) return no('INVALID_OR_LATE_TARGET');
  const x=checkpoint;
  if(!x||x.at!==cutoffMs||x.reason!==null||!ints(x.evaluated,receiptMs)||x.evaluated<cutoffMs||receiptMs<x.evaluated||
     receiptMs-cutoffMs>250) return no('MISSING_OR_LATE_CHECKPOINT');
  const p=x.freshTrade;
  if(!p||!finitePositive(p.price)||!ints(p.event_ms,p.received_ms)||p.event_ms>p.received_ms||p.received_ms>=cutoffMs||
     cutoffMs-p.event_ms>15000) return no('NO_FRESH_PRE_CUTOFF_PRICE');
  const call=side(p.price-target);
  if(!call)return no('PRICE_TIED_WITH_TARGET');
  // Two consecutive close-to-close moves require three observed, consecutive full minute buckets.
  const candles=(x.candles??[]).slice(-3);
  const start=cutoffMs-180000;
  const observed=ints(x.coverage?.knownContinuousSince)&&x.coverage.knownContinuousSince<=start&&
    Array.isArray(x.coverage.gaps)&&x.coverage.gaps.length===0;
  const candleSide=observed&&candles.length===3&&candles.every((c,i)=>c&&c.from===start+60000*i&&finitePositive(c.close)&&
    Number.isSafeInteger(c.count)&&c.count>0)
    ? (candles[0].close<candles[1].close&&candles[1].close<candles[2].close?'UP':
       candles[0].close>candles[1].close&&candles[1].close>candles[2].close?'DOWN':null) : null;
  const f=x.executedFlow;
  const buyPct=observed&&f&&Number.isSafeInteger(f.count)&&f.count>=10&&
    Number.isFinite(f.buy)&&Number.isFinite(f.sell)&&f.buy>=0&&f.sell>=0&&finitePositive(f.buy+f.sell)?pct(f.buy,f.buy+f.sell):null;
  const flowSide=buyPct===null?null:f.buy/(f.buy+f.sell)>=0.60?'UP':f.sell/(f.buy+f.sell)>=0.60?'DOWN':null;
  const b=x.orderBook;
  const bookSide=b&&ints(b.server_ms,b.received_ms)&&b.server_ms<=b.received_ms&&b.received_ms<cutoffMs&&
    cutoffMs-b.server_ms<=20000&&Number.isFinite(b.imbalance)&&Math.abs(b.imbalance)<=1?side(b.imbalance):null;
  return {version:RULE_VERSION,call,label:candleSide===call&&flowSide===call?'PRICE_AND_FLOW_ALIGNED':'BASELINE_ONLY',
          target,spot:p.price,candleSide,flowSide,buyPct,bookSide,probability:null};
}
