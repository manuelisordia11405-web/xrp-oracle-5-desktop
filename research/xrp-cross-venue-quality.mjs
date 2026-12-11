// XRP/USD public-feed capture quality only; not a forecast or settlement index.
const P='XRP/USD';
const venues=new Set(['coinbase','kraken','bitstamp']);
const number=x=>typeof x==='number'?x:typeof x==='string'&&x.trim()!==''?Number(x):NaN;
const pos=x=>Number.isFinite(x)&&x>0;
export function normalizeTrade(venue, raw, receivedAt, product=P) {
  if(!venues.has(venue)||product!==P||!Number.isSafeInteger(receivedAt))throw Error('unsupported venue/product or receipt');
  let id,price,size,eventAt,side=null,precisionMs=1;
  if(venue==='coinbase'){
    id=raw.trade_id;price=number(raw.price);size=number(raw.size);
    if(typeof raw.time!=='string'||!raw.time.endsWith('Z'))throw Error('invalid UTC trade time');
    eventAt=Date.parse(raw.time);
    // Coinbase Exchange REST: maker side.
    side=raw.side==='buy'?'sell':raw.side==='sell'?'buy':null;
    if(!side)throw Error('unknown Coinbase maker side');
  } else if(venue==='kraken') {
    if(!Array.isArray(raw)||raw.length<7)throw Error('missing Kraken trade ID');
    [price,size,eventAt,side]=raw;
    price=number(price);size=number(size);eventAt=Math.floor(number(eventAt)*1000);
    side=side==='b'?'buy':side==='s'?'sell':null;
    if(!side)throw Error('unknown Kraken trade side');
    id=raw[6];
  } else {
    id=raw.tid;price=number(raw.price);size=number(raw.amount);
    const seconds=number(raw.date);
    eventAt=Number.isSafeInteger(seconds)?seconds*1000:NaN;precisionMs=1000;
    // Do not infer signed aggressor pressure from Bitstamp's type field.
  }
  if(!((typeof id==='string'&&/^\d+$/.test(id))||Number.isSafeInteger(id)&&id>0)||!pos(price)||!pos(size)||!Number.isSafeInteger(eventAt)||eventAt<1||eventAt>receivedAt)throw Error('invalid or future trade');
  return Object.freeze({venue,product,id:String(id),price,size,eventAt,eventLatestAt:eventAt+precisionMs-1,receivedAt,side,precisionMs});
}
// Coverage must come from the collector; REST's last N rows do not establish coverage.
// cutoff is fixed across venues, and no received data later than cutoff are included.
export function venueSnapshot(venue,rows,{cutoff,binMs=15000,coverageStart=null,coverageThrough=null,maxAgeMs=5000,minTrades=3}={}) {
  if(!venues.has(venue)||!Number.isSafeInteger(cutoff)||!Number.isSafeInteger(binMs)||binMs<=0||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0||!Number.isSafeInteger(minTrades)||minTrades<1)throw Error('invalid parameters');
  const seen=new Map();const start=cutoff-3*binMs;
  let late=0,duplicates=0,ambiguous=0;
  for(const r of rows){
    if(r.venue!==venue||r.product!==P)continue;
    if(!Number.isSafeInteger(r.eventAt)||!Number.isSafeInteger(r.eventLatestAt)||!Number.isSafeInteger(r.receivedAt)||r.eventAt>r.receivedAt||r.eventLatestAt<r.eventAt||!pos(r.price)||!pos(r.size))return {venue,cutoff,status:'NO_SIGNAL',reason:'INVALID_TRADE'};
    if(r.receivedAt>cutoff||r.eventLatestAt>cutoff){late++;continue;}
    const prev=seen.get(r.id);
    if(prev){
      duplicates++;
      if(prev.eventAt!==r.eventAt||prev.eventLatestAt!==r.eventLatestAt||prev.price!==r.price||prev.size!==r.size||prev.side!==r.side)return {venue,cutoff,status:'NO_SIGNAL',reason:'CONFLICTING_TRADE_ID'};
      if(r.receivedAt>=prev.receivedAt)continue;
    }
    seen.set(r.id,r);
  }
  const latest=[...seen.values()].reduce((m,r)=>Math.max(m,r.eventAt),-Infinity);
  const base={venue,cutoff,late,duplicates,ageMs:Number.isFinite(latest)?cutoff-latest:null};
  if(base.ageMs===null||base.ageMs>maxAgeMs)return {...base,status:'NO_SIGNAL',reason:'STALE_OR_MISSING_TRADE'};
  if(venue==='bitstamp')return {...base,status:'REFERENCE_ONLY',reason:'AGGRESSOR_SIDE_UNVERIFIED'};
  if(!Number.isSafeInteger(coverageStart)||!Number.isSafeInteger(coverageThrough)||coverageStart>start||coverageThrough!==cutoff)return {...base,status:'NO_SIGNAL',reason:'COVERAGE_UNVERIFIED'};
  const bins=Array.from({length:3},()=>({buy:0,sell:0,count:0}));
  for(const r of seen.values()){
    if(r.eventAt<=start)continue;
    const i=Math.ceil((r.eventAt-start)/binMs)-1,j=Math.ceil((r.eventLatestAt-start)/binMs)-1;
    if(i!==j){ambiguous++;continue;}
    if(!['buy','sell'].includes(r.side))return {...base,status:'NO_SIGNAL',reason:'UNKNOWN_AGGRESSOR_SIDE'};
    bins[i][r.side]+=r.size;bins[i].count++;
  }
  if(ambiguous||bins.some(b=>b.count<minTrades))return {...base,status:'NO_SIGNAL',reason:ambiguous?'AMBIGUOUS_TIME_BIN':'INSUFFICIENT_TRADES',ambiguous,bins};
  const [old,prev,now]=bins.map(b=>(b.buy-b.sell)/(b.buy+b.sell));
  const sec=binMs/1000;
  return {...base,status:'OK',bins,imbalance:now,velocityPerSecond:(now-prev)/sec,accelerationPerSecond2:(now-2*prev+old)/sec**2};
}
export function compareSameCutoff(snapshots) {
  if(!snapshots.length||new Set(snapshots.map(s=>s.cutoff)).size!==1||new Set(snapshots.map(s=>s.venue)).size!==snapshots.length)throw Error('require unique venues and one cutoff');
  const eligible=snapshots.filter(s=>s.status==='OK'&&Number.isFinite(s.imbalance));
  return {cutoff:snapshots[0].cutoff,eligibleVenues:eligible.map(s=>s.venue),status:eligible.length>=2?'COMPARABLE':'NO_COMPARISON',agree:eligible.length>=2?new Set(eligible.map(s=>Math.sign(s.imbalance))).size===1:null};
}
