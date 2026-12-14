// Session-only XRP/USD tapes. No accounts, API keys, private data, orders, or writes.
import {estimateRolling60,VENUES} from './terminal-rolling-settlement.mjs';
const number=x=>typeof x==='number'||typeof x==='string'&&/^\d+(\.\d+)?$/.test(x)?Number(x):NaN;
const idOf=x=>{const id=number(x);return Number.isSafeInteger(id)&&id>=0?id:null;};
const LIVENESS={Coinbase:6000,Kraken:8000,Bitstamp:30000};
export function createRollingFeeds(){
 const db=new Map();
 const reset=()=>db.clear();
 const disconnect=name=>db.delete(name);
 function open(name,now){if(VENUES.includes(name))db.set(name,{start:now,heard:now,rows:new Map(),lastId:null,wantedId:null,heartbeatAt:null});}
 function touch(s,now){
  if(now<s.heard||now-s.heard>LIVENESS[s.name]){ s.start=now;s.rows.clear();s.lastId=null;s.wantedId=null;s.heartbeatAt=null; }
  s.heard=now;
 }
 function mark(name,now){const s=db.get(name);if(s){s.name=name;touch(s,now);}return s;}
 function add(name,id,eventMs,price,now){
  const s=mark(name,now);
  if(!s)return;
  if(id===null||!Number.isFinite(eventMs)||eventMs<0||eventMs>now||now-eventMs>30000||!Number.isFinite(price)||price<=0){
   open(name,now);return;
  }
  if(s.rows.has(id))return;
  // Coinbase explicitly documents dropped matches. Reset continuity on a trade-ID gap.
  if(name==='Coinbase'&&s.lastId!==null&&id!==s.lastId+1){s.start=now;s.rows.clear();}
  s.lastId=id;
  s.rows.set(id,{id,eventMs,receivedMs:now,price});
  for(const [k,r] of s.rows)if(r.eventMs<now-100000)s.rows.delete(k);
 }
 function feed(name,message,now){
  if(!message||!Number.isFinite(now))return;
  if(name==='Kraken'){
   if(message.method==='subscribe'&&message.req_id===1&&message.success&&
      message.result?.channel==='trade'&&message.result?.symbol==='XRP/USD')open(name,now);
   else if(message.channel==='heartbeat')mark(name,now);
   else if(message.channel==='trade'&&message.type==='update'&&Array.isArray(message.data)){
    for(const t of message.data)if(t.symbol==='XRP/USD')add(name,idOf(t.trade_id),Date.parse(t.timestamp),number(t.price),now);
   }
  }else if(name==='Coinbase'){
   if(message.type==='subscriptions'){
    const c=Array.isArray(message.channels)?message.channels:[];
    if(['matches','heartbeat'].every(n=>c.some(x=>x.name===n&&x.product_ids?.includes('XRP-USD'))))open(name,now);
    else disconnect(name);
   }else if(message.type==='match'&&message.product_id==='XRP-USD')
    add(name,idOf(message.trade_id),Date.parse(message.time),number(message.price),now);
   else if(message.type==='heartbeat'&&message.product_id==='XRP-USD'){
    const s=mark(name,now),id=idOf(message.last_trade_id);
    if(s&&id!==null){s.wantedId=id;s.heartbeatAt=now;}
   }else if(message.type==='error')disconnect(name);
  }else if(name==='Bitstamp'){
   if(message.event==='bts:subscription_succeeded'&&message.channel==='live_trades_xrpusd')open(name,now);
   else if(message.event==='trade'&&message.channel==='live_trades_xrpusd'){
    const t=message.data??{};
    add(name,idOf(t.id),number(t.microtimestamp)/1000,number(t.price_str??t.price),now);
   }else if(message.event==='bts:request_reconnect'||message.event==='bts:error')disconnect(name);
  }
 }
 function snapshot(now){
  const series={};let freshSpot=null;
  for(const [name,s] of db){
   if(now<s.heard||now-s.heard>LIVENESS[name])continue;
   if(name==='Coinbase'&&(s.wantedId===null||s.lastId===null||s.lastId<s.wantedId||now-s.heartbeatAt>LIVENESS.Coinbase))continue;
   for(const t of s.rows.values())if(t.receivedMs<=now&&t.eventMs<=now&&now-t.eventMs<=15000&&
      (!freshSpot||t.eventMs>freshSpot.eventMs||t.eventMs===freshSpot.eventMs&&name===freshSpot.venue&&t.id>freshSpot.id))freshSpot={...t,venue:name};
   series[name]={coveredFromMs:s.start,coveredThroughMs:now,trades:[...s.rows.values()]};
  }
  // Show what was known at the labeled wall-clock reading. Never use an exchange
  // event in the open second; arrivals can lag its event time.
  return {...estimateRolling60({endMs:Math.floor(now/1000)*1000,asOfMs:now,series}),freshSpot};
 }
 return {feed,snapshot,disconnect,reset};
}

export const extraVenueSockets=Object.freeze({
 Coinbase:{url:'wss://ws-feed.exchange.coinbase.com',
  subscribe:{type:'subscribe',product_ids:['XRP-USD'],channels:['matches','heartbeat']}},
 Bitstamp:{url:'wss://ws.bitstamp.net',
  subscribe:{event:'bts:subscribe',data:{channel:'live_trades_xrpusd'}}}
});
