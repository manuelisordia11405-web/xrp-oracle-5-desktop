// Paper research only. Inputs are normalized observations of one connected exchange stream.
// Book levels use [price, quantity] arrays sorted best to worst by the caller.
const positive=x=>Number.isFinite(x)&&x>0;
const add=(xs)=>xs.reduce((a,b)=>a+b,0);
const ratio=(a,b)=>a+b>0?(a-b)/(a+b):null;
const mid=b=>(b.bids[0][0]+b.asks[0][0])/2;
const validLevel=l=>Array.isArray(l)&&positive(l[0])&&positive(l[1]);
const validBook=b=>Array.isArray(b.bids)&&Array.isArray(b.asks)&&b.bids.length>=5&&b.asks.length>=5&&
  b.bids.slice(0,5).every((l,i)=>validLevel(l)&&(!i||l[0]<b.bids[i-1][0]))&&
  b.asks.slice(0,5).every((l,i)=>validLevel(l)&&(!i||l[0]>b.asks[i-1][0]))&&b.bids[0][0]<b.asks[0][0];
const timestamped=(x,t)=>Number.isSafeInteger(x.eventMs)&&Number.isSafeInteger(x.receivedMs)&&
  x.eventMs<=x.receivedMs&&x.receivedMs<=t;
function ordered(xs){
  return xs.every((x,i)=>!i||(x.eventMs>=xs[i-1].eventMs&&x.receivedMs>=xs[i-1].receivedMs));
}
const lastBefore=(xs,t)=>xs.findLast(x=>x.eventMs<=t);
function topEvent(a,b){
  const [[bp,bn]]=b.bids, [[ap,an]]=b.asks, [[oldBp,oldBn]]=a.bids, [[oldAp,oldAn]]=a.asks;
  return (bp>=oldBp?bn:0)-(bp<=oldBp?oldBn:0)-(ap<=oldAp?an:0)+(ap>=oldAp?oldAn:0);
}
function pace(mids){
  const r=mids.slice(1).map((v,i)=>Math.log(v/mids[i])*1e4);
  let variance=0,up=0,down=0,score=0;
  for(let i=0;i<r.length;i++){
    if(i>=4){
      const z=r[i]/Math.max(.2,Math.sqrt(variance));
      up=Math.max(0,up+z-.5);
      down=Math.max(0,down-z-.5);
      score=up>=down?up:-down;
    }
    variance=i?.8*variance+.2*r[i]**2:r[i]**2;
  }
  return {volatility5sBps:Math.sqrt(variance),accelerationBps:add(r.slice(-3))-add(r.slice(-6,-3)),
    cusumScore:score,changeCandidate:Math.abs(score)>=4};
}

export function microstructureAt({books,trades,cutoffMs,bookContinuous=false,tradesContinuous=false}){
  if(!Number.isSafeInteger(cutoffMs)||!Array.isArray(books)||!Array.isArray(trades))
    throw new TypeError("invalid paper snapshot");
  const B=books.filter(x=>timestamped(x,cutoffMs));
  const T=trades.filter(x=>timestamped(x,cutoffMs)&&x.eventMs>cutoffMs-60_000);
  const start=lastBefore(B,cutoffMs-60_000),last=B.at(-1);
  const range=B.filter(x=>x.eventMs>cutoffMs-60_000);
  const tape=start?[start,...range]:[];
  const reason=[];
  if(!bookContinuous||!start||!last||!ordered(B)||tape.length<2||tape.some(b=>!validBook(b))||
     tape.some((b,i)=>i&&b.eventMs-tape[i-1].eventMs>3_000)||cutoffMs-last.eventMs>3_000)
    reason.push("NO_SIGNAL_BOOK_STALE_OR_GAPPED");
  const ids=new Set();
  if(!tradesContinuous||T.length<1||!ordered(T)||T.some(t=>
    !Number.isSafeInteger(t.tradeId)||ids.has(t.tradeId)||!ids.add(t.tradeId)||
    !positive(t.size)||!["buy","sell"].includes(t.makerSide)))
    reason.push("NO_SIGNAL_TRADES_GAPPED_OR_EMPTY");
  if(reason.length) return {eligible:false,reason};
  const depth=b=>[add(b.bids.slice(0,5).map(l=>l[1])),add(b.asks.slice(0,5).map(l=>l[1]))];
  const [oldBid,oldAsk]=depth(start),[bid,ask]=depth(last);
  const mids=Array.from({length:13},(_,i)=>mid(lastBefore(tape,cutoffMs-60_000+i*5_000)));
  // Coinbase Exchange side is the resting maker; the aggressor is opposite.
  const volumeBuy=add(T.filter(t=>t.makerSide==="sell").map(t=>t.size));
  const volumeSell=add(T.filter(t=>t.makerSide==="buy").map(t=>t.size));
  return {eligible:true,bookImbalance:ratio(bid,ask),
    orderFlowImbalance:add(tape.slice(1).map((b,i)=>topEvent(tape[i],b))),
    bidDepthChange:(bid-oldBid)/oldBid,askDepthChange:(ask-oldAsk)/oldAsk,
    spreadBps:1e4*(last.asks[0][0]-last.bids[0][0])/mid(last),
    volumeBuy,volumeSell,aggressorImbalance:ratio(volumeBuy,volumeSell),
    lastBookAgeMs:cutoffMs-last.eventMs,tradeCount:T.length,...pace(mids)};
}
