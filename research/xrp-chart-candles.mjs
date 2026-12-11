// Morphology only: diagnostic names, not probabilities, predictions, or trade instructions.
// Caller supplies witnessed OHLC bars in receipt order. Open/late bars never form labels.
const CFG=Object.freeze({barMs:60000,maxReceiptLagMs:10000,contextBars:3,contextMinBps:20,
 dojiMaxBodyRange:.10,wickBodyMin:2,oppositeWickBodyMax:.25,maxWickShapeBodyRange:.4});
const pos=v=>Number.isFinite(v)&&v>0;
const valid=b=>b&&Number.isSafeInteger(b.startMs)&&b.startMs>=0&&Number.isSafeInteger(b.endMs)&&
 Number.isSafeInteger(b.receivedMs)&&b.complete===true&&b.receivedMs>=b.endMs&&b.startMs<b.endMs&&
 [b.open,b.high,b.low,b.close].every(pos)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
function parts(b){
 const max=Math.max(b.open,b.close),min=Math.min(b.open,b.close);
 return {body:max-min,upper:b.high-max,lower:min-b.low,range:b.high-b.low,min,max,dir:Math.sign(b.close-b.open)};
}
export function detectClosedCandles(bars,{cutoffMs=Number.MAX_SAFE_INTEGER,...overrides}={}){
 const c={...CFG,...overrides};
 if(!Array.isArray(bars)||!Number.isSafeInteger(cutoffMs)||cutoffMs<0||
   !['barMs','maxReceiptLagMs','contextBars'].every(k=>Number.isSafeInteger(c[k])&&c[k]>0)||
   !['contextMinBps','dojiMaxBodyRange','wickBodyMin','oppositeWickBodyMax','maxWickShapeBodyRange'].every(k=>pos(c[k]))||
   c.dojiMaxBodyRange>=c.maxWickShapeBodyRange||c.maxWickShapeBodyRange>=1)throw Error('invalid candle configuration');
 let last=null,seenReceipt=null,prior=[];
 const events=[];
 const reset=(time,reason)=>{events.push({kind:'COVERAGE_RESET',availableMs:time,reason});last=null;prior=[];};
 for(const b of bars){
  const receipt=Number.isSafeInteger(b?.receivedMs)&&b.receivedMs>=0?b.receivedMs:null;
  if(receipt!==null&&receipt>cutoffMs)break; // later arrivals cannot affect cutoff prefix
  if(receipt!==null&&seenReceipt!==null&&receipt<seenReceipt){reset(seenReceipt,'RECEIPT_REGRESSED');continue;}
  if(receipt!==null)seenReceipt=receipt;
  if(!valid(b)||b.endMs>cutoffMs||b.endMs-b.startMs!==c.barMs||b.receivedMs-b.endMs>c.maxReceiptLagMs){reset(seenReceipt,'INVALID_UNFINISHED_OR_LATE');continue;}
  if(last&&b.startMs!==last.endMs){
   const end=last.endMs;reset(receipt,b.startMs<end?'DUPLICATE_OR_OVERLAP':'NONCONTIGUOUS');
   if(b.startMs<end)continue;
  }
  let context='UNKNOWN';
  if(prior.length===c.contextBars){
    const change=10000*Math.log(prior.at(-1).close/prior[0].open);
    context=change>c.contextMinBps?'UP':change< -c.contextMinBps?'DOWN':'FLAT';
  }
  const p=parts(b);
  if(p.range===0){prior.push(b);if(prior.length>c.contextBars)prior.shift();last=b;continue;}
  const tol=p.range*1e-10;
  const emit=(kind,name=kind)=>events.push({kind,name,barEndMs:b.endMs,availableMs:b.receivedMs,context,classification:'SHAPE_ONLY'});
  if(p.body<=c.dojiMaxBodyRange*p.range+tol)emit('DOJI');
  else if(p.body<=c.maxWickShapeBodyRange*p.range+tol){
   const longLower=p.lower+tol>=c.wickBodyMin*p.body&&p.upper<=c.oppositeWickBodyMax*p.body+tol;
   const longUpper=p.upper+tol>=c.wickBodyMin*p.body&&p.lower<=c.oppositeWickBodyMax*p.body+tol;
   if(longLower)emit('LONG_LOWER_WICK',context==='DOWN'?'HAMMER':context==='UP'?'HANGING_MAN':'LONG_LOWER_WICK');
   if(longUpper)emit('LONG_UPPER_WICK',context==='UP'?'SHOOTING_STAR':context==='DOWN'?'INVERTED_HAMMER':'LONG_UPPER_WICK');
  }
  if(last&&p.body>c.dojiMaxBodyRange*p.range+tol){
   const q=parts(last);
   if(q.range>0&&q.body>c.dojiMaxBodyRange*q.range&&p.dir===-q.dir&&p.min<=q.min+tol&&p.max>=q.max-tol&&(p.min<q.min-tol||p.max>q.max+tol))
     emit(p.dir>0?'BULLISH_ENGULFING':'BEARISH_ENGULFING');
  }
  prior.push(b);if(prior.length>c.contextBars)prior.shift();last=b;
 }
 return events;
}
const labelMap=Object.freeze({
 SWING_HIGH:'Confirmed swing high',SWING_LOW:'Confirmed swing low',INITIAL_STRUCTURE_BREAK:'Initial structure break',
 BOS:'Break of structure (continuation)',CHOCH:'Change of character (opposite break)',
 DOUBLE_TOP_DEVELOPING:'Double top developing',DOUBLE_TOP_CONFIRMED:'Double top confirmed on close',DOUBLE_TOP_INVALIDATED:'Double top invalidated',
 DOUBLE_BOTTOM_DEVELOPING:'Double bottom developing',DOUBLE_BOTTOM_CONFIRMED:'Double bottom confirmed on close',DOUBLE_BOTTOM_INVALIDATED:'Double bottom invalidated',
 COVERAGE_RESET:'Insufficient coverage; context reset'
});
export function displayPatternLabel(code){return Object.hasOwn(labelMap,code)?labelMap[code]:null;}
