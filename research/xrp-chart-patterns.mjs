// Research diagnostics only. Bars are supplied in chronological receipt order and must be
// complete, contiguous and witnessed. A pivot's origin is not its availability timestamp.
const bp=(a,b)=>10000*(a/b-1);
const finite=x=>Number.isFinite(x)&&x>0;
const valid=(b)=>b&&Number.isSafeInteger(b.startMs)&&Number.isSafeInteger(b.endMs)&&Number.isSafeInteger(b.receivedMs)&&
 b.startMs>=0&&b.endMs>b.startMs&&b.receivedMs>=b.endMs&&b.complete===true&&
 [b.open,b.high,b.low,b.close].every(finite)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
const defaults={barMs:60000,left:2,right:2,minPatternBars:5,maxPatternBars:40,maxCandidateBars:20,
 toleranceBps:20,minRetraceBps:35,breakBps:7,invalidBps:12,maxReceiptLagMs:10000};
export function detectChartPatterns(bars,opts={}){
 const cfg={...defaults,...opts};
 if(!Array.isArray(bars)||!['barMs','left','right','minPatternBars','maxPatternBars','maxCandidateBars','maxReceiptLagMs'].every(k=>Number.isSafeInteger(cfg[k])&&cfg[k]>=1)||
    cfg.minPatternBars>cfg.maxPatternBars||!['toleranceBps','minRetraceBps','breakBps','invalidBps'].every(k=>finite(cfg[k])))
    throw Error('invalid pattern parameters');
 const events=[],segment=[],highs=[],lows=[],active=new Map(),broken=new Set();
 let previous=null,priorBreakDirection=null,lastWitnessMs=null;
 const event=(type,b,detail={})=>{
  events.push({type,availableMs:b.receivedMs,knownBarEndMs:b.endMs,...detail});
 };
 const clear=()=>{
   segment.length=highs.length=lows.length=0;
   active.clear();broken.clear();priorBreakDirection=null;
 };
 for(const b of bars){
  const receipt=Number.isSafeInteger(b?.receivedMs)&&b.receivedMs>=0?b.receivedMs:null;
  const receiptRegressed=receipt!==null&&lastWitnessMs!==null&&receipt<lastWitnessMs;
  if(receipt!==null&&!receiptRegressed)lastWitnessMs=receipt;
  if(!valid(b)||b.endMs-b.startMs!==cfg.barMs||b.receivedMs-b.endMs>cfg.maxReceiptLagMs||receiptRegressed){
    events.push({type:'COVERAGE_RESET',availableMs:lastWitnessMs,knownBarEndMs:null,reason:receiptRegressed?'RECEIPT_REGRESSED':'INVALID_OR_LATE_BAR'});
    clear();previous=null;continue;
  }
  if(previous&&b.startMs!==previous.endMs){
    event('COVERAGE_RESET',b,{reason:'NONCONTIGUOUS_BAR'});
    clear();
    // Don't restart on a duplicate/overlap; wait for a new non-overlapping bar.
    if(b.startMs<previous.endMs)continue;
  }
  previous=b;
  const i=segment.length;segment.push(b);
  for(const [type,p] of active){
   const top=type==='DOUBLE_TOP';
   const unconfirmedTooLong=i-p.availableIndex>cfg.maxCandidateBars;
   const invalid=top?bp(b.close,p.outer)>cfg.invalidBps:bp(b.close,p.outer)<-cfg.invalidBps;
   const confirm=top?bp(b.close,p.neckline)<-cfg.breakBps:bp(b.close,p.neckline)>cfg.breakBps;
   if(invalid||unconfirmedTooLong||confirm){
    event(type+(confirm&&!invalid&&!unconfirmedTooLong?'_CONFIRMED':'_INVALIDATED'),b,{
     candidateId:p.id,neckline:p.neckline,close:b.close,reason:invalid?'OPPOSITE_CLOSE':unconfirmedTooLong?'EXPIRED':'NECKLINE_CLOSE'});
    active.delete(type);
   }
  }
  const upper=highs.at(-1),lower=lows.at(-1);
  for(const [dir,p] of [[1,upper],[-1,lower]]){
   if(!p||broken.has(p.id)||dir*bp(b.close,p.price)<=cfg.breakBps)continue;
   const type=priorBreakDirection===null?'INITIAL_STRUCTURE_BREAK':priorBreakDirection===dir?'BOS':'CHOCH';
   event(type,b,{direction:dir,pivotId:p.id,level:p.price,close:b.close});
   broken.add(p.id);priorBreakDirection=dir;
  }
  if(i<cfg.left+cfg.right)continue;
  const j=i-cfg.right;const center=segment[j];
  const neighbors=segment.slice(j-cfg.left,i+1).filter((_,k)=>k!==cfg.left);
  const hi=neighbors.every(n=>n.high<center.high),lo=neighbors.every(n=>n.low>center.low);
  // Outside-bar pivots yield ambiguous same-bar high/low ordering: no swing.
  if(hi===lo)continue;
  const type=hi?'HIGH':'LOW',price=hi?center.high:center.low;
  const p={id:type+':'+center.endMs,originMs:center.endMs,availableMs:b.receivedMs,index:j,price};
  const pivots=hi?highs:lows,first=pivots.at(-1);pivots.push(p);
  event('SWING_'+type,b,{pivotId:p.id,originMs:p.originMs,price:p.price});
  if(!first||j-first.index<cfg.minPatternBars||j-first.index>cfg.maxPatternBars||
     Math.abs(bp(price,first.price))>cfg.toleranceBps)continue;
  const between=segment.slice(first.index+1,j);
  const neck=hi?Math.min(...between.map(c=>c.low)):Math.max(...between.map(c=>c.high));
  const retrace=hi?-bp(neck,Math.min(price,first.price)):bp(neck,Math.max(price,first.price));
  if(retrace<cfg.minRetraceBps)continue;
  const name=hi?'DOUBLE_TOP':'DOUBLE_BOTTOM';
  if(active.has(name))continue;
  const outer=hi?Math.max(price,first.price):Math.min(price,first.price);
  // By the time the second pivot is known, a prior neckline break is not a new causal call.
  if(segment.slice(j+1,i+1).some(c=>hi?bp(c.close,neck)<-cfg.breakBps||bp(c.close,outer)>cfg.invalidBps:bp(c.close,neck)>cfg.breakBps||bp(c.close,outer)<-cfg.invalidBps))continue;
  const id=name+':'+first.originMs+':'+p.originMs;
  active.set(name,{id,neckline:neck,outer,availableIndex:i});
  event(name+'_DEVELOPING',b,{candidateId:id,firstPivotId:first.id,secondPivotId:p.id,neckline:neck});
 }
 return events;
}
