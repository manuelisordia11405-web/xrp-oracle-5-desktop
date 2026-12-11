// Closed-swing geometry only. Not a price path, forecast, probability, or breakout direction.
const F=Object.freeze({barMs:60000,minPerEdge:3,flatSlopeBpPerBar:.5,maxFitErrorBp:8,minOverlapBars:4,
 minWidthBp:8,maxForwardBars:35,maxLastOriginAgeBars:10});
function fit(p,anchor,d,px){
 const x=p.map(q=>(q.originMs-anchor)/d),y=p.map(q=>1e4*Math.log(q.price/px));
 const mx=x.reduce((a,b)=>a+b,0)/x.length,my=y.reduce((a,b)=>a+b,0)/y.length;
 const den=x.reduce((a,z)=>a+(z-mx)**2,0);
 if(!den)return null;
 const slope=x.reduce((a,z,i)=>a+(z-mx)*(y[i]-my),0)/den;
 const intercept=my-slope*mx;
 return {slope,intercept,maxError:Math.max(...x.map((z,i)=>Math.abs(y[i]-(slope*z+intercept))))};
}
export function classifyCompression(events,{cutoffMs,...overrides}={}){
 const c={...F,...overrides},no=(reason)=>({status:'NO_COMPRESSION',reason});
 if(!Array.isArray(events)||!Number.isSafeInteger(cutoffMs)||cutoffMs<=0||
   !['barMs','minPerEdge','minOverlapBars','maxForwardBars','maxLastOriginAgeBars'].every(k=>Number.isSafeInteger(c[k])&&c[k]>0)||c.minPerEdge<3||
   !['flatSlopeBpPerBar','maxFitErrorBp','minWidthBp'].every(k=>Number.isFinite(c[k])&&c[k]>0))throw Error('invalid compression parameters');
 let segment=[],last=-Infinity,hasReset=false;
 for(const e of events){
  if(!e||typeof e.type!=='string'||e.availableMs===null&&e.type==='COVERAGE_RESET')return no('UNWITNESSED_EVENT');
  if(!Number.isSafeInteger(e.availableMs)||e.availableMs<=0)return no('UNWITNESSED_EVENT');
  if(e.availableMs>cutoffMs)break;
  if(e.availableMs<last)return no('RECEIPT_ORDER');
  last=e.availableMs;
  if(e.type==='COVERAGE_RESET'){segment=[];hasReset=true;continue;}
  if(!['SWING_HIGH','SWING_LOW'].includes(e.type))continue;
  if(!Number.isSafeInteger(e.originMs)||e.originMs<=0||e.originMs>=e.availableMs||
     !Number.isFinite(e.price)||e.price<=0||typeof e.pivotId!=='string'||!e.pivotId)return no('INVALID_PIVOT');
  if(segment.some(s=>s.pivotId===e.pivotId||s.type===e.type&&s.originMs===e.originMs))return no('DUPLICATE_PIVOT');
  segment.push(e);
 }
 const ranges=['SWING_HIGH','SWING_LOW'].map(type=>segment.filter(s=>s.type===type).sort((a,b)=>a.originMs-b.originMs).slice(-c.minPerEdge));
 if(ranges.some(r=>r.length<c.minPerEdge))return no(hasReset?'MISSING_POST_RESET_PIVOTS':'INSUFFICIENT_PIVOTS');
 const [highs,lows]=ranges;
 const from=Math.max(highs[0].originMs,lows[0].originMs),to=Math.min(highs.at(-1).originMs,lows.at(-1).originMs);
 if(to-from<c.minOverlapBars*c.barMs)return no('INSUFFICIENT_SHARED_TIME');
 if(ranges.some(r=>cutoffMs-r.at(-1).originMs>c.maxLastOriginAgeBars*c.barMs))return no('STALE_PIVOTS');
 const anchor=from,ref=lows[0].price;
 const u=fit(highs,anchor,c.barMs,ref),l=fit(lows,anchor,c.barMs,ref);
 if(!u||!l||Math.max(u.maxError,l.maxError)>c.maxFitErrorBp)return no('LINE_FIT_TOO_LOOSE');
 const w0=u.intercept-l.intercept, ds=l.slope-u.slope;
 if(!(ds>0))return no('PARALLEL_OR_DIVERGING');
 const now=(cutoffMs-anchor)/c.barMs,current=w0-ds*now;
 if(w0<=c.minWidthBp||current<c.minWidthBp)return no('ALREADY_CROSSED_OR_TOO_NARROW');
 const forward=current/ds;
 if(!Number.isFinite(forward)||forward>c.maxForwardBars)return no('INTERSECTION_TOO_DISTANT');
 const sign=s=>s>c.flatSlopeBpPerBar?1:s< -c.flatSlopeBpPerBar?-1:0;
 const family=({'0,1':'ASCENDING_TRIANGLE','-1,0':'DESCENDING_TRIANGLE','-1,1':'SYMMETRICAL_TRIANGLE','1,1':'RISING_WEDGE','-1,-1':'FALLING_WEDGE'})[[sign(u.slope),sign(l.slope)].join()];
 if(!family)return no('UNCLASSIFIED_SLOPES');
 return {status:'OBSERVED_COMPRESSION',family,cutoffMs,availableMs:cutoffMs,latestPivotReceivedMs:Math.max(...highs.concat(lows).map(q=>q.availableMs)),
   highSlopeBpPerBar:u.slope,lowSlopeBpPerBar:l.slope,projectedWidthAtCutoffBp:current,
   intersectionProjectionMs:Math.round(cutoffMs+forward*c.barMs),intersectionBarsAhead:forward,
   fitMaxResidualBp:Math.max(u.maxError,l.maxError),pivotIds:{highs:highs.map(q=>q.pivotId),lows:lows.map(q=>q.pivotId)},
   interpretation:'Fitted-line intersection only; no breakout direction or timing forecast.'};
}
