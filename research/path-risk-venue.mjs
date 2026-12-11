const isN=Number.isFinite;
const med=a=>{const b=[...a].sort((x,y)=>x-y), i=b.length>>1;return b.length%2?b[i]:(b[i-1]+b[i])/2};
const observed=(sample,cutoff)=>isN(sample.eventMs)&&isN(sample.receivedMs)&&sample.eventMs<=sample.receivedMs&&sample.receivedMs<=cutoff;
const unique=items=>new Set(items.map(x=>x.venue)).size===items.length;

export function freshComposite(quotes,cutoff,{maxAgeMs=2000,maxSpreadBps=25,maxDispersionBps=20,minVenues=2}={}){
  if(!isN(cutoff)||!Array.isArray(quotes)||!unique(quotes)||!Number.isSafeInteger(minVenues)||minVenues<2||![maxAgeMs,maxSpreadBps,maxDispersionBps].every(x=>isN(x)&&x>=0)) throw new TypeError("invalid composite input");
  const used=[],rejected=[];
  for(const q of quotes){
    const good=typeof q.venue==="string"&&q.venue.length&&q.pair==="XRP/USD"&&q.integrity===true&&observed(q,cutoff)&&cutoff-q.eventMs<=maxAgeMs&&isN(q.bid)&&isN(q.ask)&&q.bid>0&&q.ask>q.bid;
    const mid=good?(q.bid+q.ask)/2:NaN, spread=good?1e4*(q.ask-q.bid)/mid:NaN;
    if(!isN(mid)||!isN(spread)||spread>maxSpreadBps){rejected.push(q.venue);continue}
    used.push({venue:q.venue,mid,spreadBps:spread,eventAgeMs:cutoff-q.eventMs,receiptAgeMs:cutoff-q.receivedMs});
  }
  const price=used.length?med(used.map(x=>x.mid)):null;
  const dispersionBps=used.length>1?1e4*(Math.max(...used.map(x=>x.mid))-Math.min(...used.map(x=>x.mid)))/price:null;
  const status=used.length<minVenues?"INSUFFICIENT_VENUES":dispersionBps>maxDispersionBps?"VENUE_DISAGREEMENT":"PAPER_ONLY";
  return {status,price:status==="PAPER_ONLY"?price:null,dispersionBps,used,rejected};
}

export function flowAcceleration(venues,cutoff,{windowMs=30000,coverageLagMs=0,minNotional=1000,minVenues=2}={}){
  if(!isN(cutoff)||!Array.isArray(venues)||!unique(venues)||!(windowMs>0)||!isN(windowMs)||!isN(coverageLagMs)||coverageLagMs<0||!(minNotional>0)||!isN(minNotional)||!Number.isSafeInteger(minVenues)||minVenues<2)throw new TypeError("invalid flow inputs");
  const values=[],rejected=[],end=cutoff-coverageLagMs,start=end-2*windowMs,split=end-windowMs;
  for(const v of venues){
    const ok=typeof v.venue==="string"&&v.venue.length&&v.pair==="XRP/USD"&&v.complete===true&&isN(v.coveredFromMs)&&isN(v.coveredToMs)&&v.coveredFromMs<=start&&v.coveredToMs>=end&&isN(v.coverageProofReceivedMs)&&v.coveredToMs<=v.coverageProofReceivedMs&&v.coverageProofReceivedMs<=cutoff&&Array.isArray(v.trades);
    if(!ok){rejected.push(v.venue);continue}
    const arr=[{total:0,signed:0},{total:0,signed:0}],ids=new Set();let invalid=false;
    for(const t of v.trades){
      if(!isN(t.eventMs)){invalid=true;break}
      if(t.eventMs<start||t.eventMs>=end)continue;
      // Receiving a purportedly in-window trade late invalidates as-of coverage.
      if(!observed(t,cutoff)||!["buy","sell"].includes(t.takerSide)||!(t.usdNotional>0)||!isN(t.usdNotional)||typeof t.id!=="string"||!t.id||ids.has(t.id)){invalid=true;break}
      ids.add(t.id);const d=arr[t.eventMs<split?0:1];d.total+=t.usdNotional;d.signed+=t.usdNotional*(t.takerSide==="buy"?1:-1);
    }
    if(invalid||arr.some(d=>!isN(d.total)||d.total<minNotional||!isN(d.signed))){rejected.push(v.venue);continue}
    const [old,recent]=arr.map(d=>d.signed/d.total);
    values.push({venue:v.venue,prior:old,recent,acceleration:recent-old});
  }
  if(values.length<minVenues)return {status:"INSUFFICIENT_COVERAGE",acceleration:null,values,rejected};
  return {status:"PAPER_ONLY",acceleration:med(values.map(v=>v.acceleration)),positive:values.filter(v=>v.acceleration>0).length,negative:values.filter(v=>v.acceleration<0).length,values,rejected};
}

export function restingDepthChange(prior,current,cutoff,{maxAgeMs=2000,maxSpanMs=30000,minStartingUsd=1000}={}){
  if(!isN(cutoff)||!isN(maxAgeMs)||maxAgeMs<0||!isN(maxSpanMs)||maxSpanMs<=0||!isN(minStartingUsd)||minStartingUsd<=0)throw new TypeError("invalid depth settings");
  const valid=s=>s&&typeof s.venue==="string"&&s.venue.length&&s.integrity===true&&s.coverageComplete===true&&s.pair==="XRP/USD"&&observed(s,cutoff)&&s.anchor>0&&isN(s.anchor)&&s.bandBps>0&&isN(s.bandBps)&&[s.bidUsd,s.askUsd].every(x=>isN(x)&&x>=0);
  if(!valid(prior)||!valid(current)||prior.venue!==current.venue||prior.anchor!==current.anchor||prior.bandBps!==current.bandBps||prior.eventMs>=current.eventMs||current.eventMs-prior.eventMs>maxSpanMs||cutoff-current.eventMs>maxAgeMs)return {status:"NO_COMPARABLE_BOOK",bidDrawdown:null,askDrawdown:null};
  const drawdown=(a,b)=>a>=minStartingUsd?1-b/a:null;
  return {status:"DISPLAYED_DEPTH_ONLY",bidDrawdown:drawdown(prior.bidUsd,current.bidUsd),askDrawdown:drawdown(prior.askUsd,current.askUsd)};
}
