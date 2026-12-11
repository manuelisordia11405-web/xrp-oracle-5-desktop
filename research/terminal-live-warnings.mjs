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
