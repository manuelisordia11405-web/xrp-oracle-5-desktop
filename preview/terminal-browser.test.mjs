// Fixture-only terminal regression entry point: node --test preview/terminal-browser.test.mjs
// This executes the production inline browser script in a minimal DOM with no network.
// It is not a visual viewport, Safari, deployment, CORS, or live-source test.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const html=readFileSync(new URL('./terminal.html',import.meta.url),'utf8');
const js=html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
assert.ok(js,'terminal inline script should exist');
const epoch=1800000000000;
function run(handler=async()=>{throw Error('fixture has no response');},{enableFixtureLive=true}={}) {
 let now=epoch;
 const elements=new Map(), callbacks=new Map();let seq=0;
 function node(){
  const o={textContent:'',style:{},children:[],value:'',attrs:{},setAttribute(k,v){o.attrs[k]=String(v)},replaceChildren(){o.children=[]},append(...c){o.children.push(...c)},prepend(c){o.children.unshift(c)}};
  Object.defineProperty(o,'lastChild',{get:()=>({remove:()=>o.children.pop()})});return o;
 }
 class Clock extends Date {constructor(...x){super(...(x.length?x:[now]));} static now(){return now;}}
 const el=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);};
 const sandbox=vm.createContext({Date:Clock,Intl,AbortSignal,console,
  document:{getElementById:el,createElement:node,createElementNS:node},setInterval(cb,delay){callbacks.set(++seq,{cb,delay});return seq},clearInterval(id){callbacks.delete(id)},setTimeout,clearTimeout,AbortController,
  fetch:async (url,opts)=>handler(url,opts,now)});
 const evaluate=s=>vm.runInContext(s,sandbox);
 // Activate the explicitly disabled live path only inside this networkless fixture.
 evaluate(enableFixtureLive?js.replace(/LIVE_SPOT_ENABLED\s*=\s*false/,'LIVE_SPOT_ENABLED=true'):js);
 return {el, get:id=>el(id).textContent, evaluate, clock:v=>{now=v;}, tick:delay=>[...callbacks.values()].filter(x=>x.delay===delay).forEach(x=>x.cb()), render:()=>evaluate('render()'),
   live:()=>evaluate("mode='live';poll()"), click:id=>el(id).onclick()};
}
const goodCandles=(n,step=60)=>Array.from({length:6},(_,i)=>[n/1000-step*(i+1),.7,.9,.75,.75-i*.005,400]);
const goodBook={bids:Array.from({length:5},(_,i)=>[.74-i*.01,12]),asks:Array.from({length:5},(_,i)=>[.76+i*.01,8])};
const good=(url,_o,n)=>{
 if(url.endsWith('/ticker'))return {price:'.75',time:new Date(n).toISOString()};
 if(url.includes('/trades'))return [{trade_id:1,time:new Date(n-1000).toISOString(),size:'2',side:'sell'},{trade_id:2,time:new Date(n-1000).toISOString(),size:'1',side:'buy'}];
 if(url.includes('/book'))return goodBook;
 return goodCandles(n);
};
const response=data=>({ok:true,json:async()=>data});
function blankProbabilities(str){
 assert.match(str,/NO SIGNAL/);
 for(const label of ['Target touch','Flip / reversal risk','Sustained crossing','Projected settlement']){
  const section=str.split(label)[1];assert.ok(section,label);
  assert.match(section,/^<\/div><div class="value">—<\/div>/,label);
 }
 assert.match(str,/Model UP \/ DOWN<\/span><b>— \/ —<\/b>/);
 assert.match(str,/Market midpoint<\/span><b>—<\/b>/);
 assert.match(str,/No scored forecast/);
}
test('OFF and synthetic DEMO show no probabilities or permanent ledger',()=>{
 const x=run();blankProbabilities(html);assert.equal(x.get('feed'),'OFFLINE');assert.equal(x.get('clock'),'—');assert.equal(x.get('price'),'—');
 x.click('demo');blankProbabilities(html);
 assert.equal(x.get('feed'),'SYNTHETIC DEMO');assert.match(x.get('chartSource'),/Synthetic/);
 assert.match(x.get('flowStatus'),/Synthetic/);assert.match(x.get('bookStatus'),/Synthetic/);
 assert.equal(x.get('cb'),'Not connected · no sample');assert.match(x.get('price'),/^\$/);
 assert.match(x.get('banner'),/DEMO ONLY.*synthetic/);
});
test('manual strike remains an unverified reference; countdown uses UTC quarter boundary',()=>{
 const x=run();x.click('demo');x.el('strike').value='0';x.click('apply');assert.match(x.get('strikeStatus'),/positive/);
 x.el('strike').value='2';x.click('apply');assert.match(x.get('strikeStatus'),/Synthetic/);assert.equal(x.get('side'),'BELOW');
 x.click('clear');assert.equal(x.get('side'),'—');
 x.clock(epoch+142000);x.render();assert.equal(x.get('clock'),'12:38');
 assert.match(html,/Local UTC quarter-hour, not contract expiry/);
});
test('current feed uses spot-only independent labels and expires by source event time',async()=>{
 const x=run(async (url,opts,n)=>response(url.endsWith('/ticker')?{price:'.75',time:new Date(n-24900).toISOString()}:good(url,opts,n)));
 await x.live();assert.equal(x.get('feed'),'SPOT FRESH');assert.match(x.get('chartSource'),/Coinbase/);
 assert.match(x.get('flowStatus'),/REST sample/);assert.match(x.get('flowNote'),/maker side inverted/);
 assert.equal(x.get('buy'),'Buy 67%');assert.equal(x.get('sell'),'Sell 33%');assert.match(x.get('bookStatus'),/REST snapshot/);
 x.clock(epoch+2000);x.render();assert.equal(x.get('price'),'—');assert.match(x.get('feed'),/STALE|OFFLINE/);
 assert.match(x.get('bookStatus'),/REST snapshot/);
});
test('gapped candles, duplicate conflicting trades, and partial book fail or correctly identify degraded coverage',async()=>{
 const x=run(async (url,opts,n)=>response(url.includes('/candles')?goodCandles(n,120):url.includes('/trades')?
 [{trade_id:1,time:new Date(n-1000).toISOString(),size:'2',side:'sell'},{trade_id:1,time:new Date(n-1000).toISOString(),size:'3',side:'buy'}]:
 url.includes('/book')?{bids:[[.74,3]],asks:[[.76,1]]}:good(url,opts,n)));
 await x.live();assert.equal(x.get('momentum'),'—');
 assert.doesNotMatch(x.get('buy'),/\d+%/);assert.doesNotMatch(x.get('sell'),/\d+%/);
 assert.match(x.get('bookStatus')+' '+x.get('bookNote'),/partial|unavailable|insufficient|1 level/i);
 assert.equal(x.get('price'),'$0.7500');
});
test('one failed REST source does not leave old values or clear valid independent sources',async()=>{
 const x=run(async (url,opts,n)=>url.includes('/book')?{ok:false,status:503}:response(good(url,opts,n)));
 await x.live();assert.match(x.get('bookStatus'),/Unavailable/);assert.equal(x.get('bdepth'),'Bid —');
 assert.equal(x.get('price'),'$0.7500');assert.equal(x.get('buy'),'Buy 67%');assert.match(x.get('chartSource'),/Coinbase/);
 assert.match(html,/Bitstamp XRP\/USD<\/span><b>Not connected/);assert.match(html,/Kraken XRP\/USD<\/span><b>Not connected/);
});
test('in-flight live receipt cannot overwrite synthetic mode',async()=>{
 const pending=[];
 const x=run((url,opts,n)=>new Promise(resolve=>pending.push(()=>resolve(response(good(url,opts,n))))));
 const live=x.live();x.click('demo');pending.forEach(fn=>fn());await live;
 assert.equal(x.get('feed'),'SYNTHETIC DEMO');assert.equal(x.get('cb'),'Not connected · no sample');assert.notEqual(x.get('price'),'$0.7500');
 assert.match(x.get('flowStatus'),/Synthetic/);blankProbabilities(html);
});

test('shipped configuration keeps live-source path disabled without calling network',async()=>{
 assert.match(js,/LIVE_SPOT_ENABLED\s*=\s*false/);
 let calls=0;const x=run(async()=>{calls++;throw Error('network must not run');},{enableFixtureLive:false});
 x.click('live');await Promise.resolve();assert.equal(calls,0);assert.equal(x.get('price'),'—');
});

test('future source events and crossed or unsorted books cannot appear healthy',async()=>{
 const x=run(async (url,opts,n)=>response(url.endsWith('/ticker')?{price:'.75',time:new Date(n+5000).toISOString()}:
 url.includes('/book')?{bids:goodBook.bids.slice().reverse(),asks:goodBook.asks}:good(url,opts,n)));
 await x.live();assert.equal(x.get('price'),'—');assert.match(x.get('feed'),/STALE|OFFLINE/);
 assert.match(x.get('bookStatus'),/unavailable|stale|invalid/i);
 assert.equal(x.get('buy'),'Buy 67%');
});

test('demo timer changes chart, price, executed pressure and resting liquidity; OFF clears the display',()=>{
 const x=run(undefined,{enableFixtureLive:false});x.click('demo');
 const tiles=['price','buy','bdepth','clock'];
 const initial=tiles.map(x.get), candles=JSON.stringify(x.el('plot').children);
 x.clock(epoch+12000);x.tick(12000);x.tick(1000);
 const later=tiles.map(x.get);
 for(let i=0;i<tiles.length;i++)assert.notEqual(later[i],initial[i],tiles[i]);
 assert.notEqual(JSON.stringify(x.el('plot').children),candles);
 x.click('off');x.clock(epoch+24000);x.tick(12000);x.tick(1000);
 assert.equal(x.get('feed'),'OFFLINE');assert.equal(x.get('price'),'—');assert.equal(x.get('clock'),'—');
});
