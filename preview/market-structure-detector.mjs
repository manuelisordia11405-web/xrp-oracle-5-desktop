// Research diagnostics only. Bars are supplied in chronological receipt order and must be
// complete, contiguous and witnessed. A pivot's origin is not its availability timestamp.
const bp=(a,b)=>10000*(a/b-1);
const finite=x=>Number.isFinite(x)&&x>0;
const valid=(b)=>b&&Number.isSafeInteger(b.startMs)&&Number.isSafeInteger(b.endMs)&&Number.isSafeInteger(b.receivedMs)&&
 b.startMs>=0&&b.endMs>b.startMs&&b.receivedMs>=b.endMs&&b.complete===true&&
 [b.open,b.high,b.low,b.close].every(finite)&&b.low<=Math.min(b.open,b.close)&&b.high>=Math.max(b.open,b.close);
const pivotShapes=Object.freeze({
 HIGH:['TRIPLE_TOP','HEAD_AND_SHOULDERS'],
 LOW:['TRIPLE_BOTTOM','INVERSE_HEAD_AND_SHOULDERS']
});
function geometry(points,kind,c){
 const [a,b,m,d,z]=points;
 const top=a.type==='HIGH', dir=top?1:-1;
 const outer=[a.price,m.price,z.price];
 const min=Math.min(...outer),max=Math.max(...outer);
 const span=z.index-a.index;
 if(span<c.minPatternBars||span>c.maxPatternBars||
    points.slice(1).some((p,i)=>p.index-points[i].index<2))return null;
 const retraces=top?[-bp(b.price,Math.min(a.price,m.price)),-bp(d.price,Math.min(m.price,z.price))]
                    :[bp(b.price,Math.max(a.price,m.price)),bp(d.price,Math.max(m.price,z.price))];
 if(Math.min(...retraces)<c.minRetraceBps)return null;
 if(kind.startsWith('TRIPLE')){
   if(bp(max,min)>c.toleranceBps)return null;
 }else if(bp(Math.max(a.price,z.price),Math.min(a.price,z.price))>c.toleranceBps||
    dir*bp(m.price,top?Math.max(a.price,z.price):Math.min(a.price,z.price))<c.headProminenceBps)return null;
 // Log-linear neckline inherits only the two intervening confirmed pivots.
 const rate=(Math.log(d.price)-Math.log(b.price))/(d.index-b.index);
 return {idx:b.index,base:b.price,rate,outer:top?max:min,dir};
}
const extendedNeck=(p,i)=>p.base*Math.exp(p.rate*(i-p.idx));
const breakStatus=(p,i,close,c)=>{
 const neckline=extendedNeck(p,i);
 if(!finite(neckline)||p.dir*bp(p.outer,neckline)<=c.breakBps)return {neckline,reason:'NECKLINE_EXTRAPOLATED'};
 if(p.dir*bp(close,p.outer)>c.invalidBps)return {neckline,reason:'OPPOSITE_CLOSE'};
 if(p.dir*bp(close,neckline)<-c.breakBps)return {neckline,reason:'NECKLINE_CLOSE'};
 return {neckline,reason:null};
};
const defaults={barMs:60000,left:2,right:2,minPatternBars:5,maxPatternBars:40,maxCandidateBars:20,
 toleranceBps:20,minRetraceBps:35,breakBps:7,invalidBps:12,maxReceiptLagMs:10000,extendedShapes:false,headProminenceBps:35};
export function detectChartPatterns(bars,opts={}){
 const cfg={...defaults,...opts};
 if(!Array.isArray(bars)||!['barMs','left','right','minPatternBars','maxPatternBars','maxCandidateBars','maxReceiptLagMs'].every(k=>Number.isSafeInteger(cfg[k])&&cfg[k]>=1)||
    cfg.minPatternBars>cfg.maxPatternBars||typeof cfg.extendedShapes!=='boolean'||!['toleranceBps','minRetraceBps','breakBps','invalidBps','headProminenceBps'].every(k=>finite(cfg[k])))
    throw Error('invalid pattern parameters');
 const events=[],segment=[],highs=[],lows=[],active=new Map(),extended=new Map(),alternating=[],broken=new Set();
 let previous=null,priorBreakDirection=null,lastWitnessMs=null;
 const event=(type,b,detail={})=>{
  events.push({type,availableMs:b.receivedMs,knownBarEndMs:b.endMs,...detail});
 };
 const clear=()=>{
   segment.length=highs.length=lows.length=0;
   active.clear();extended.clear();alternating.length=0;broken.clear();priorBreakDirection=null;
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
  for(const [name,p] of extended){
   const {neckline,reason:status}=breakStatus(p,i,b.close,cfg);
   const reason=i-p.availableIndex>cfg.maxCandidateBars?'EXPIRED':status;
   if(!reason)continue;
   event(name+(reason==='NECKLINE_CLOSE'?'_CONFIRMED':'_INVALIDATED'),b,{
    candidateId:p.id,neckline:finite(neckline)?neckline:null,close:b.close,reason});
   extended.delete(name);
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
  if(cfg.extendedShapes){
   const q={...p,type};
   const prev=alternating.at(-1);
   let advanced=true;
   if(prev?.type===type){
    advanced=hi?price>prev.price:price<prev.price;
    if(advanced)alternating[alternating.length-1]=q;
   }else{
    alternating.push(q);
    if(alternating.length>5)alternating.shift();
   }
   if(advanced&&alternating.length===5)for(const name of pivotShapes[type]){
    if(extended.has(name))continue;
    const shape=geometry(alternating,name,cfg);
    if(!shape)continue;
    // No causal credit if a breakout or invalidation already occurred while the
    // last pivot was still waiting for its right-hand confirmation bars.
    if(segment.slice(j+1,i+1).some((bar,k)=>breakStatus(shape,j+1+k,bar.close,cfg).reason!==null))continue;
    const neckline=extendedNeck(shape,i);
    const ids=alternating.map(v=>v.id);
    const id=name+':'+ids.join('|');
    extended.set(name,{...shape,id,availableIndex:i});
    event(name+'_DEVELOPING',b,{candidateId:id,pivotIds:ids,neckline});
   }
  }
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
