// Personal, browser-session market observations. No account, order, or settlement endpoints.
import {KrakenL2,parseKrakenBook,losslessJSONSupported} from './terminal-kraken-book.mjs';
import {assessTargetProximity} from './terminal-settlement-boundary.mjs';
import {observeAbsorption} from './terminal-absorption.mjs';
export function createTape({checksum=losslessJSONSupported()}={}){
 const levels=new KrakenL2();
 let ready=null, book=null, ticks=new Map();
 function reset(){ready=null; book=null; levels.state=null; ticks.clear();}
 function prune(now){for(const [id,row] of ticks)if(row.event<now-380000)ticks.delete(id);}
 function ingest(raw,received){
  let x;
  try{x=JSON.parse(raw)}catch{return false;}
  if(x.method==='subscribe'&&x.success&&x.result?.symbol==='XRP/USD'&&x.result?.channel==='trade'){
   if(ready===null)ready=received;
   return true;
  }
  if(x.channel==='book'&&checksum){
   try{book=levels.ingest(parseKrakenBook(raw),received);}catch{book=null;levels.state=null;}
   return book!==null;
  }
  if(x.channel!=='trade'||x.type!=='update'||ready===null||!Array.isArray(x.data))return false;
  // A bad trade cannot preserve an apparent complete window.
  for(const row of x.data){
   const event=Date.parse(row.timestamp);
   if(row.symbol!=='XRP/USD'||!['buy','sell'].includes(row.side)||!Number.isSafeInteger(row.trade_id)||
      !Number.isFinite(event)||event>received||received-event>15000||!Number.isFinite(row.price)||row.price<=0||
      !Number.isFinite(row.qty)||row.qty<=0){ready=received;continue;}
   if(!ticks.has(row.trade_id))ticks.set(row.trade_id,{id:row.trade_id,event,received,price:row.price,qty:row.qty,side:row.side});
  }
  prune(received);
  return true;
 }
 const side=n=>n>0?'UP':n<0?'DOWN':null;
 function snapshot(now,target){
  prune(now);
  const all=[...ticks.values()].filter(r=>r.received<=now&&r.event<=now).sort((a,b)=>a.event-b.event||a.id-b.id);
  const last=all.at(-1), spot=last&&now-last.event<=15000?last.price:null;
  const cutoff=Math.floor(now/60000)*60000;
  const bins=Array.from({length:5},(_,i)=>{const at=cutoff-300000+i*60000,r=all.filter(q=>q.event>=at&&q.event<at+60000);
   return ready!==null&&ready<=at&&r.length?{at,open:r[0].price,high:Math.max(...r.map(x=>x.price)),low:Math.min(...r.map(x=>x.price)),close:r.at(-1).price}:null;});
  const pressure=(a,b)=>{
   if(ready===null||ready>a)return null;
   const r=all.filter(q=>q.event>=a&&q.event<b);
   if(r.length<10)return {n:r.length,buyPct:null,side:null};
   const total=r.reduce((n,q)=>n+q.qty,0), ratio=r.filter(q=>q.side==='buy').reduce((n,q)=>n+q.qty,0)/total;
   return {n:r.length,buyPct:ratio*100,side:ratio>=.6?'UP':ratio<=.4?'DOWN':null};
  };
  const current=pressure(now-60000,now),prior=pressure(now-120000,now-60000);
  const delta=spot!==null&&Number.isFinite(target)&&target>0?spot-target:null;
  const bias=delta===null?null:side(delta);
  const strongFlip=current?.side&&prior?.side&&current.side!==prior.side?current.side:null;
  const flip=strongFlip&&bias&&strongFlip!==bias?strongFlip:null;
  const depth=book&&now>=book.event&&now-book.event<=20000?book:null;
  const three=bins.slice(-3);
  const candleDirection=three.every(Boolean)?(three[0].close<three[1].close&&three[1].close<three[2].close?'UP':
    three[0].close>three[1].close&&three[1].close>three[2].close?'DOWN':null):null;
  const momentum=bins.every(Boolean)?(bins.at(-1).close/bins[0].open-1)*100:null;
  const absorption=observeAbsorption(all,now,ready);
  const minute=all.filter(q=>q.event>=now-60000&&q.event<=now);
  const proximity=assessTargetProximity({target,spot,now,spotMs:last?.event,minute:{
   covered:ready!==null&&ready<=now-60000,count:minute.length,
   low:minute.reduce((p,q)=>Math.min(p,q.price),Infinity),high:minute.reduce((p,q)=>Math.max(p,q.price),-Infinity)}});
  return {absorption,proximity,spot,lastTrade:last??null,spotEvent:spot!==null?last.event:null,bias,delta,depth,pressure:current,candleDirection,momentum,flip,
   agreement:bias&&current?.side===bias&&candleDirection===bias?'ALIGNED':'PRICE ONLY',ready,bins,checksum};
 }
 return {ingest,snapshot,reset};
}
