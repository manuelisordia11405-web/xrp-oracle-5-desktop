import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareReadings,estimateRolling60} from './terminal-rolling-settlement.mjs';
import {createRollingFeeds} from './terminal-rolling-feeds.mjs';

const end=1800000000000,start=end-60000;
const trade=(eventMs,price,id=1,receivedMs=eventMs)=>({eventMs,receivedMs,id,price});
const filled=(price)=>Array.from({length:60},(_,i)=>trade(start+i*1000,price,i));
const window=(trades,attrs={})=>({trades,coveredFromMs:start,coveredThroughMs:end,...attrs});
const go=(series,asOfMs=end)=>estimateRolling60({endMs:end,asOfMs,series});
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-12,`${x} differs from ${y}`);

test('mean of second-by-second medians, not median of venue means',()=>{
 const priceAt=(fn)=>filled(.7855).map((r,i)=>({...r,price:fn(i)}));
 const x=go({Coinbase:window(priceAt(i=>i<20?.6:.8)),Kraken:window(priceAt(i=>i>=20&&i<40?.6:.8)),Bitstamp:window(priceAt(i=>i>=40?.6:.8))});
 assert.equal(x.quality,'SPOT_PROXY');assert.equal(x.points.length,60);
 close(x.value,.8);close(x.venues[0].mean,44/60);assert.ok(x.venues[0].mean<x.value);
});
test('whole-window venue cohort, starts at acknowledgement, no venue substitution or lookahead',()=>{
 const a=filled(.7853), b=filled(.7857);
 const x=go({Kraken:window(a),Coinbase:window(b),Bitstamp:window(b,{coveredFromMs:start+1})});
 close(x.value,.7855);assert.deepEqual(x.venues.map(v=>v.name),['Coinbase','Kraken']);
 assert.equal(go({Kraken:window(a),Coinbase:window(b,{coveredThroughMs:end-1}),Bitstamp:window(a.slice(32))}).value,null);
 const through=go({Kraken:window([...a,trade(end,.95,100)]),Coinbase:window([...b,trade(end-1,.96,100,end+1)])});
 close(through.value,.7855);
 const later=go({Kraken:window(a),Coinbase:window([...b,trade(end-1,.7858,100,end+1)])},end+1);
 assert.ok(later.value>through.value);
});
test('carry-forward includes 30 seconds but excludes more than 30: no arbitrary interpolation',()=>{
 const a=[trade(start,.7855),trade(start+30000,.7857,2)];
 const status=x=>go({Kraken:window(filled(.7854)),Coinbase:window(x)});
 assert.equal(status(a).quality,'SPOT_PROXY');assert.equal(status(a).venues.find(v=>v.name==='Coinbase').maxAgeMs,30000);
 assert.equal(status([a[0],trade(start+31000,.7857,2)]).quality,'NEED_TWO_VENUES');
 assert.equal(go({Kraken:window(filled(.7854)),Unrecognized:window(filled(.7856))}).value,null);
});
test('proximity, candle, spot and venue-split warnings are separate; equality is not a forecast',()=>{
 const x=go({Kraken:window(filled(.7853)),Coinbase:window(filled(.7858))});
 const r=compareReadings({estimate:x,current:.78535,target:.7855,candle:{open:.78575,close:.78535}});
 assert.deepEqual(r.warnings.map(w=>w.code),['NEAR_TARGET','TRADE_AVERAGE_CONFLICT','CANDLE_AVERAGE_CONFLICT','VENUE_SPLIT']);
 assert.equal(r.candleSide,'DOWN');close(r.priceToTarget,-.00015);close(r.estimateToTarget,.00005);close(r.priceToEstimate,-.0002);
 assert.equal(compareReadings({current:.7855,target:.7855}).spotSide,'AT TARGET');
 assert.equal(compareReadings({target:.7855,current:.7856,candle:{open:.8,close:.8}}).candleSide,'FLAT');
 assert.deepEqual(compareReadings({target:NaN,estimate:x,current:.7855}).warnings,[]);
});
test('public feed adapters accept only XRP/USD, wait for connection proof, and drop a disconnected source',()=>{
 const feeds=createRollingFeeds();
 const ackK={method:'subscribe',req_id:1,success:true,result:{channel:'trade',symbol:'XRP/USD'}};
 const ackC={type:'subscriptions',channels:['matches','heartbeat'].map(name=>({name,product_ids:['XRP-USD']}))};
 const ackB={event:'bts:subscription_succeeded',channel:'live_trades_xrpusd'};
 feeds.feed('Coinbase',ackC,start);feeds.feed('Kraken',ackK,start);feeds.feed('Bitstamp',ackB,start);
 for(let i=0;i<60;i++){
  const at=start+i*1000, stamp=new Date(at).toISOString();
  feeds.feed('Coinbase',{type:'match',product_id:'XRP-USD',trade_id:i,time:stamp,price:'0.7857'},at);
  feeds.feed('Coinbase',{type:'heartbeat',product_id:'XRP-USD',last_trade_id:i},at);
  feeds.feed('Kraken',{channel:'trade',type:'update',data:[{symbol:'XRP/USD',trade_id:i,timestamp:stamp,price:.7854}]},at);
  feeds.feed('Bitstamp',{event:'trade',channel:'live_trades_xrpusdt',data:{id:i,microtimestamp:String(at*1000),price:'0.91000'}},at);
 }
 close(feeds.snapshot(end).value,.78555);
 feeds.feed('Coinbase',{type:'heartbeat',product_id:'XRP-USD',last_trade_id:60},end);
 assert.equal(feeds.snapshot(end).value,null); // missing message seen by heartbeat, never guessed
 feeds.feed('Coinbase',{type:'match',product_id:'XRP-USD',trade_id:61,time:new Date(end).toISOString(),price:'0.7857'},end);
 assert.equal(feeds.snapshot(end).value,null); // trade-ID gap restarts window
 feeds.disconnect('Kraken');assert.equal(feeds.snapshot(end+5000).freshSpot?.venue,'Coinbase');
 feeds.reset();assert.equal(feeds.snapshot(end+5000).freshSpot,null);
});

test('research page displays live and estimated prices plus conflict, and clears on hidden tab',async()=>{
 const [{readFile},{runInNewContext},features,feed,comp,warn,abs,bound]=await Promise.all([
  import('node:fs/promises'),import('node:vm'),import('./terminal-live-features.mjs'),
  import('./terminal-rolling-feeds.mjs'),import('./terminal-rolling-settlement.mjs'),import('./terminal-live-warnings.mjs'),
  import('./terminal-absorption.mjs'),import('./terminal-settlement-boundary.mjs')]);
 const html=await readFile(new URL('./terminal-live-kraken-preview.html',import.meta.url),'utf8');
 const fields=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,{textContent:'',dataset:{},valueAsNumber:id==='target'?.7855:NaN,
  replaceChildren(...rows){this.textContent=rows.map(r=>r.textContent).join('');}
 }]));
 let uiNow=start,refresh,onHide;
 const document={hidden:false,getElementById:id=>fields.get(id),createElement:()=>({textContent:''}),addEventListener(name,fn){if(name==='visibilitychange')onHide=fn;}};
 const sockets=new Map();
 class MockSocket {
  constructor(url){sockets.set(url,this);}
  send(){}
  close(){this.closed=true;}
  message(data){this.onmessage({data:JSON.stringify(data)});}
 }
 const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .+;$/gm,'');
 runInNewContext(source,{...features,...feed,...comp,...warn,...abs,...bound,document,WebSocket:MockSocket,
  Date:class extends Date{static now(){return uiNow;}},setInterval(cb){refresh=cb;},setTimeout:()=>1,clearTimeout(){}});
 fields.get('start').onclick();
 const c=sockets.get('wss://ws-feed.exchange.coinbase.com'), k=sockets.get('wss://ws.kraken.com/v2'), b=sockets.get('wss://ws.bitstamp.net');
 c.onopen();k.onopen();b.onopen();
 c.message({type:'subscriptions',channels:['matches','heartbeat'].map(name=>({name,product_ids:['XRP-USD']}))});
 k.message({method:'subscribe',req_id:1,success:true,result:{channel:'trade',symbol:'XRP/USD'}});
 b.message({event:'bts:subscription_succeeded',channel:'live_trades_xrpusd'});
 refresh();
 assert.match(fields.get('rollingPrice').textContent,/two complete/);
 for(let i=0;i<60;i++){
  uiNow=start+i*1000;const stamp=new Date(uiNow).toISOString(),kraken=i===59?.7854:.7856;
  c.message({type:'match',product_id:'XRP-USD',trade_id:i,time:stamp,price:'0.78555'});
  c.message({type:'heartbeat',product_id:'XRP-USD',last_trade_id:i});
  k.message({channel:'trade',type:'update',data:[{symbol:'XRP/USD',trade_id:i,timestamp:stamp,price:kraken,side:'sell',qty:1}]});
  b.message({event:'trade',channel:'live_trades_xrpusd',data:{id:i,microtimestamp:String(uiNow*1000),price:'0.78555'}});
 }
 uiNow=end;refresh();
 assert.match(fields.get('currentVenuePrice').textContent,/\$0\.78540 · Kraken/);
 assert.equal(fields.get('rollingPrice').textContent,'$0.78555');
 assert.equal(fields.get('settlementTarget').textContent,'$0.78550');
 assert.equal(fields.get('estimateDistance').textContent,'+$0.00005');
 assert.match(fields.get('closedBody').textContent,/DOWN/);
 assert.match(fields.get('settlementWatch').textContent,/TOO CLOSE TO CALL.*opposite sides.*candle points against/);
 k.onclose();refresh();
 assert.equal(fields.get('rollingPrice').textContent,'$0.78555'); // two remaining independent venues
 assert.doesNotMatch(fields.get('estimateSources').textContent,/Kraken/);
 document.hidden=true;onHide();
 assert.equal(fields.get('settlementWatch').hidden,true);
 assert.equal(fields.get('rollingPrice').textContent,'—');
 assert.ok(c.closed&&k.closed&&b.closed);
});
