// Paper-only exchange-price label, not a Kalshi result. One label per 15m round.
export function deriveReversalEvent(contract,samples,{maxGapMs=10000,thresholdBps=5}={}){
  if(!contract || typeof contract.id!=="string" || !Number.isSafeInteger(contract.closeMs) ||
     !["exchange_proxy","kalshi_official"].includes(contract.scope) ||
     !Number.isFinite(contract.target)||contract.target<=0||!Array.isArray(samples)||
     !Number.isSafeInteger(maxGapMs)||maxGapMs<=0||!Number.isFinite(thresholdBps)||thresholdBps<=0)
    throw new TypeError("invalid contract, tape, or labeling configuration");
  const close=contract.closeMs,open=close-900000,anchor=open-60000;
  const within=samples.filter(s=>s?.tMs>=anchor-maxGapMs&&s.tMs<=close);
  if(within.some(s=>!Number.isSafeInteger(s.tMs)||!Number.isFinite(s.price)||s.price<=0))return null;
  for(let i=1;i<within.length;i++)if(within[i].tMs<=within[i-1].tMs)return null;
  const a=within.findLastIndex(s=>s.tMs<=anchor),o=within.findLastIndex(s=>s.tMs<=open);
  if(a<0||o<=a||within.at(-1).tMs<close-maxGapMs) return null;
  for(let i=a+1;i<within.length;i++)if(within[i].tMs-within[i-1].tMs>maxGapMs)return null;
  if(open-within[o].tMs>maxGapMs) return null;
  const openPrice=within[o].price;
  const priorBps=10000*Math.log(openPrice/within[a].price);
  if(Math.abs(priorBps)<thresholdBps)return null; // no established trend; not a negative example
  const sign=Math.sign(priorBps);
  const crossed=within.slice(o+1).find(s=>sign*10000*Math.log(s.price/openPrice)<=-thresholdBps);
  return {id:contract.id,scope:contract.scope,target:contract.target,closeMs:close,openMs:open,
    priceSource:"exchange_observed",complete:true,moveMs:crossed?.tMs??null,
    direction:crossed?(sign>0?"down":"up"):null,model:"round-open-reversal-v1",
    priorBps,thresholdBps,maxGapMs};
}
