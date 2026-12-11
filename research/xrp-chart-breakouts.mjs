// Fixed-lookback range diagnostics on completed, witnessed bars; no trade signals.
export const RANGE_RULES=Object.freeze({barMs:60000,maxReceiptLagMs:10000,lookback:12,
 minEdgeTouches:2,minTouchSeparation:2,minRangeBp:35,maxRangeBp:220,
 edgeToleranceBp:10,breakBufferBp:8,reentryBufferBp:5,retestToleranceBp:10,
 followThroughBp:25,maxWatchBars:8});
const pos=v=>Number.isFinite(v)&&v>0;
const bp=(a,b)=>1e4*Math.log(a/b);
const valid=(r,c)=>r&&Number.isSafeInteger(r.startMs)&&r.startMs>=0&&Number.isSafeInteger(r.endMs)&&Number.isSafeInteger(r.receivedMs)&&
 r.endMs-r.startMs===c.barMs&&r.receivedMs>=r.endMs&&r.receivedMs-r.endMs<=c.maxReceiptLagMs&&r.complete===true&&
 [r.open,r.high,r.low,r.close].every(pos)&&r.low<=Math.min(r.open,r.close)&&r.high>=Math.max(r.open,r.close);
function edgeHits(bars,edge,col,c){
 let last=-Infinity,n=0;
 for(let i=0;i<bars.length;i++){
  if(i-last>=c.minTouchSeparation&&Math.abs(bp(bars[i][col],edge))<=c.edgeToleranceBp){last=i;n++;}
 }return n;
}
export function detectRangeBreakouts(bars,options={}){
 const {cutoffMs=Number.MAX_SAFE_INTEGER,...overrides}=options,c={...RANGE_RULES,...overrides};
 if(!Array.isArray(bars)||!Number.isSafeInteger(cutoffMs)||cutoffMs<0||
 !['barMs','maxReceiptLagMs','lookback','minEdgeTouches','minTouchSeparation','maxWatchBars'].every(k=>Number.isSafeInteger(c[k])&&c[k]>0)||
 !['minRangeBp','maxRangeBp','edgeToleranceBp','breakBufferBp','reentryBufferBp','retestToleranceBp','followThroughBp'].every(k=>pos(c[k]))||
 c.minRangeBp>=c.maxRangeBp||c.breakBufferBp>=c.followThroughBp||c.minEdgeTouches<2||c.lookback<4)throw Error('invalid range configuration');
 const events=[],window=[];
 let last=null,lastReceipt=null,active=null;
 const event=(type,b,data={})=>events.push({type,availableMs:b.receivedMs,knownBarEndMs:b.endMs,classification:'OBSERVED_STRUCTURE_ONLY',...data});
 const reset=(reason)=>{
  events.push({type:'COVERAGE_RESET',availableMs:lastReceipt,knownBarEndMs:null,classification:'OBSERVED_STRUCTURE_ONLY',reason,pendingId:active?.id??null});
  window.length=0;active=null;last=null;
 };
 for(const b of bars){
  const receipt=Number.isSafeInteger(b?.receivedMs)&&b.receivedMs>=0?b.receivedMs:null;
  if(receipt!==null&&receipt>cutoffMs)break;
  if(receipt!==null&&lastReceipt!==null&&receipt<lastReceipt){reset('RECEIPT_REGRESSED');continue;}
  if(receipt!==null)lastReceipt=receipt;
  if(!valid(b,c)||b.endMs>cutoffMs){reset('INVALID_UNFINISHED_OR_LATE');continue;}
  if(last&&b.startMs!==last.endMs){
    const end=last.endMs;reset(b.startMs<end?'OVERLAP':'GAP');if(b.startMs<end)continue;
  }
  last=b;
  if(active){
   const p=active; p.age++;
   const direction=p.direction;
   const closeDist=direction*bp(b.close,p.level);
   const extreme=direction>0?b.low:b.high;
   const tested=direction*bp(extreme,p.level)<=c.retestToleranceBp;
   const fields={candidateId:p.id,direction,level:p.level,close:b.close};
   if(closeDist<=-c.reentryBufferBp){
    event('FALSE_BREAKOUT_CONFIRMED',b,{...fields,reason:'CLOSED_BACK_INSIDE_WITHIN_WINDOW'});
    active=null;
   } else if(p.retestBarMs!==null&&closeDist>=c.followThroughBp&&b.endMs>p.retestBarMs){
    event('RETEST_FOLLOW_THROUGH_OBSERVED',b,fields);active=null;
   } else {
    if(tested&&closeDist>=c.breakBufferBp&&p.retestBarMs===null){
     p.retestBarMs=b.endMs;event('RETEST_HELD_ON_CLOSE',b,fields);
    }
    if(p.age>=c.maxWatchBars){event('WATCH_EXPIRED_UNRESOLVED',b,fields);active=null;}
   }
  } else if(window.length===c.lookback){
   const high=Math.max(...window.map(r=>r.high)),low=Math.min(...window.map(r=>r.low));
   const width=bp(high,low);
   if(width>=c.minRangeBp&&width<=c.maxRangeBp&&edgeHits(window,high,'high',c)>=c.minEdgeTouches&&edgeHits(window,low,'low',c)>=c.minEdgeTouches){
    const up=bp(b.close,high)>=c.breakBufferBp,down=bp(b.close,low)<=-c.breakBufferBp;
    if(up||down){
     const direction=up?1:-1,level=up?high:low;
     const id=direction+':'+window[0].startMs+':'+b.endMs;
     active={id,direction,level,age:0,retestBarMs:null};
     event('RANGE_BREAK_PENDING',b,{candidateId:id,direction,level,support:low,resistance:high,
       rangeStartMs:window[0].startMs,rangeEndMs:window.at(-1).endMs,close:b.close});
    }
   }
  }
  window.push(b);if(window.length>c.lookback)window.shift();
 }
 return events;
}
