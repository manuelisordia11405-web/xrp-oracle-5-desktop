// Read-only alert heuristics for personal paper research. They do not change a frozen call.
const good=n=>Number.isFinite(n)&&n>0;
const side=(v,t)=>v>t?'UP':v<t?'DOWN':null;
const age=(now,t,max)=>Number.isFinite(t)&&t<=now&&now-t<=max;
export function warnings({now,target,lastTrade,book,pressure}={}){
 if(!good(target)||!good(now))return [];
 const seen=good(lastTrade?.price)&&age(now,lastTrade.event,300000);
 const fresh=seen&&age(now,lastTrade.event,15000);
 const printSide=seen?side(lastTrade.price,target):null;
 const quoteOk=book&&age(now,book.event,3000)&&good(book.bid)&&good(book.ask)&&book.bid<book.ask&&
        (book.ask-book.bid)/target<=.0002;
 const quoteSide=quoteOk&&side(book.bid,target)===side(book.ask,target)?side(book.bid,target):null;
 const out=[];
 if(quoteSide&&printSide&&printSide!==quoteSide)
  out.push({code:'QUOTE_TRADE_DIVERGENCE',side:quoteSide,detail:`Bid and ask are both ${quoteSide==='UP'?'above':'below'} target; ${fresh?'the latest trade is':'the last trade is stale and was'} on the other side.`});
 else if(quoteOk&&book.bid<=target&&book.ask>=target)
  out.push({code:'TARGET_INSIDE_SPREAD',side:null,detail:'The target sits between bid and ask. A small move could change the side.'});
 else if(quoteSide&&!fresh)
  out.push({code:'QUOTE_SIDE_ONLY',side:quoteSide,detail:`Fresh quotes lean ${quoteSide}; no fresh executed trade confirms it.`});
 if(fresh&&Math.abs(lastTrade.price-target)/target<=.0005)
  out.push({code:'NEAR_TARGET',side:printSide,detail:'The last trade is within 0.05% of target. The side can change on a small move.'});
 if(fresh&&printSide&&['UP','DOWN'].includes(pressure?.side)&&pressure.side!==printSide&&pressure.n>=10)
  out.push({code:'PRESSURE_AGAINST_PRICE',side:pressure.side,detail:`Traded volume leans ${pressure.side} against the price side; watch for a cross.`});
 return out;
}

// Precision mode: different exchange snapshots, on the same side, across time.
// A confirmed trade is evidence of a cross, not a forecast of settlement.
export const HOLD_MS=1000, MAX_QUOTE_GAP_MS=3000;
export function createCrossTracker(){
 let active=null, marketTarget=null;
 function reset(){active=null;marketTarget=null;}
 function observe({now,target,lastTrade,book}={}){
  if(target!==marketTarget){active=null;marketTarget=target;}
  const base=warnings({now,target,lastTrade,book});
  const mismatch=base.find(x=>x.code==='QUOTE_TRADE_DIVERGENCE');
  const quoteOk=good(target)&&book&&age(now,book.event,MAX_QUOTE_GAP_MS)&&good(book.bid)&&good(book.ask)&&book.bid<book.ask
    &&(book.ask-book.bid)/target<=.0002;
  const quoteDirection=quoteOk&&side(book.bid,target)===side(book.ask,target)?side(book.bid,target):null;
  if(active&&(!quoteDirection||quoteDirection!==active.side||book.event<active.last||book.event-active.last>MAX_QUOTE_GAP_MS))active=null;
  if(!active&&mismatch&&quoteDirection){
   active={side:quoteDirection,first:book.event,last:book.event,seenAt:now,n:1,heldAt:null,confirmedAt:null};
  }
  if(!active)return null;
  if(book.event>active.last){active.last=book.event;active.n++;}
  if(active.heldAt===null&&active.n>=2&&active.last-active.first>=HOLD_MS)active.heldAt=now;
  if(active.confirmedAt===null&&good(lastTrade?.price)&&age(now,lastTrade.event,15000)
     &&lastTrade.event>=active.first&&side(lastTrade.price,target)===active.side)active.confirmedAt=now;
  return {...active,stage:active.confirmedAt!==null?'TRADE_CONFIRMED':active.heldAt!==null?'QUOTES_HELD':'QUOTE_CROSS'};
 }
 return {observe,reset};
}
