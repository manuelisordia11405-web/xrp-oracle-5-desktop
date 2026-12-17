// Run from the repository root with node tests/terminal-flow.test.cjs.
// Execute the page's real functions with a controlled clock and simulated feeds.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'terminal-mobile.html','utf8');
const source=html.split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const core=source.slice(0,source.indexOf('function bookRows('));
const dial=source.slice(source.indexOf('function spotMeter('),source.indexOf('function initSpotMeter('));
const nodes=new Map();
const document={hidden:false,createElement(){return {style:{},append(){},setAttribute(){},querySelectorAll(){return [];}};},addEventListener(){},getElementById(id){
 if(!nodes.has(id))nodes.set(id,{style:{setProperty(){}},dataset:{},parentElement:{style:{},append(){},before(){}},
  setAttribute(k,v){this[k]=v;},querySelectorAll(){return [];},replaceChildren(){}});
 return nodes.get(id);
}};
let checks=0;
const env={document,window:{localStorage:{getItem(){return null;}}},
 ok:(value,why)=>{assert.ok(value,why);checks++},console};
async function check(){
 const m=60000,T=Date.UTC(2026,11,17,16,30);
 let time=T;
 Date.now=()=>time;
 state.mode='live';state.wsOpen=true;
 const ready=(buy,n=7)=>({status:'ready',n,buy,sell:100-buy,total:100});
 for(const s of [1,-1]){
  const one=.5*s,broad=.22*s;
  const d=compareDirection(-one,broad,ready(s===1?25:75));
  ok(d.label==='Conflict'&&d.split,'opposite trends');
  ok(d.headline===(s===1?'1m bearish · Broader trend bullish':'1m bullish · Broader trend bearish'),'both directions named');
  ok(compareDirection(one,broad,ready(s===1?40:60)).label==='Conflict','60% opposing executions');
  ok(compareDirection(one,broad,ready(s===1?60:40)).label==='Aligned','60% aligned executions');
  ok(compareDirection(one,broad,ready(50)).label==='Mixed','even trade pressure');
  ok(compareDirection(one,broad,ready(s===1?40.1:59.9)).label==='Mixed','small imbalance');
  ok(compareDirection(one,broad,ready(s===1?75:25,4)).label==='Mixed','too few trades');
  ok(compareDirection(one,broad,{status:'incomplete'}).label==='Checking','missing pressure is not agreement');
  ok(compareDirection(one,-broad,{status:'incomplete'}).label==='Conflict','known conflict survives missing volume');
  ok(compareDirection(one,null,ready(s===1?60:40)).label==='Checking','partial alignment');
  ok(compareDirection(.15*s,-.15*s,ready(50)).label==='Mixed','dial threshold');
 }
 ok(compareDirection(-.75,.22,ready(25.9)).share==='74.1% sell','volume is not a probability');
 for(const buy of [59.99,40.01,60,40,71.25,82.96]){
  const d={...ready(buy),at:T},text=pressureText(d);
  paintComparison(T,d);paintSpotTape(text,d);
  ok($('minuteShare').textContent===text.buy&&describeSplit(d).startsWith(text.buy+' buy / '+text.sell+' sell'),'one display rounding rule '+buy);
  ok($('spotTapeValue').textContent.toLowerCase()===compareDirection(1,1,d).share,'headline rounds with tape '+buy);
  if(buy===59.99||buy===40.01)ok($('spotTapeValue').textContent.startsWith('<60%'),'no premature 60% '+buy);
 }
 ok(compareDirection(null,null,{status:'offline'}).label==='Checking','no data');
 ok(compareDirection(1,1,{status:'ready',n:0,total:0}).label==='Checking','no trades');
 // Check the native frame requirements, including every component of 30m and 4h.
 function bar(t,v=100){return {t,o:.73,l:.72,h:.75,c:.74,v,msiFinal:true};}
 state.spot=.74;state.spotTime=T;state.flowHeartbeat=T;
 const allFrames=()=>Object.fromEntries(baseFrames.map(u=>{
  const step=u*1000,end=Math.floor(T/step)*step;
  return [u,Array.from({length:12},(_,i)=>bar(end-(11-i)*step))];
 }));
 state.history=allFrames();
 const scores=[-.6,-.7,.8,.9,.9,0,-.6];
 const model={historyFresh:true,m:{score:-.6},a:[bar(T-m)],covered:frames,alignment:.22,tf:scores.map(score=>({m:{score}}))};
 state.model=model;
 ok(verifiedTrends(T,model).broader===.22,'verified dial');
 ok(trendSplit(T,model)&&!trendSplit(T,{...model,alignment:.10}),'same threshold on the dial and conflict checks');
 paintSpotMeter(T,.22,7,true,true);
 ok($('spotMeterCaption').textContent==='+22/100 · 7/7 loaded','coverage label');
 ok($('spotSplit').textContent==='3 bullish · 3 bearish · 1 flat','coverage distinct from vote');
 state.history[3600].at(-3).msiFinal=false;
 ok(!valid(verifiedTrends(T,model).broader),'incomplete 4h');
 state.history=allFrames();state.history[900].at(-3).msiFinal=false;
 ok(!valid(verifiedTrends(T,model).broader),'incomplete 30m');
 state.history=allFrames();state.history[60].at(-2).msiFinal=false;
 ok(!valid(verifiedTrends(T,model).one),'no provisional close');
 paintSpotMeter(T,.22,7,true,true);
 ok($('spotMeterCaption').textContent==='Checking · 6/7 verified'&&$('spotSplit').textContent.endsWith('· 1M'),'pending minute is named even when seven histories loaded');
 state.history[300].at(-2).msiFinal=false;
 paintSpotMeter(T,.22,7,true,true);
 ok($('spotMeterCaption').textContent==='Checking · 5/7 verified'&&$('spotSplit').textContent.endsWith('· 1M, 5M'),'two simultaneous closes pending');
 state.history[60].at(-2).msiFinal=true;
 paintSpotMeter(T,.22,7,true,true);
 ok($('spotSplit').textContent.endsWith('· 5M'),'remaining pending frame named');
 state.history=allFrames();
 ok(!valid(verifiedTrends(T+6001,model).broader),'stale ticker');
 paintSpotMeter(T+6001,.22,7,true,true);
 ok($('spotMeterCaption').textContent==='Checking live feed','stale ticker distinct from unverified history');
 // Assign increasing exchange IDs to trades from oldest to newest.
 const ages=[0,999,4999,5000,9999,10000,14999,15000,20000,24999,29999,30000,35999,44999,50000,55000,59999,60000,65000];
 const ticks=ages.map((age,i)=>({trade_id:100-i,price:.74,size:(i+1)*10,side:i%2?'buy':'sell',time:new Date(T-age).toISOString()}));
 const mark=()=>pressureMark({last_trade_id:100,time:new Date(T).toISOString()},T);
 function feed(skip=-1){
  pressureDisconnect(true);for(const [i,q] of ticks.entries())if(i!==skip)pressureStore(q);mark();return pressureSnapshot(T);
 }
 let d=feed();
 ok(d.status==='ready'&&d.n===17,'complete 60 seconds excluding old endpoint');
 for(const w of [5,15,30]){
  const row=d.speeds.find(q=>q.seconds===w);
  for(const side of ['buy','sell']){
   const expected=(a,b)=>ticks.reduce((v,q,i)=>v+(ages[i]>=a*1000&&ages[i]<b*1000&&q.side!==side?q.size:0),0)/w;
   ok(row[side].current===expected(0,w),'current '+side+w);
   ok(row[side].previous===expected(w,2*w),'previous '+side+w);
  }
 }
 for(const side of ['buy','sell'])ok(Math.abs(30*(d.speeds[2][side].current+d.speeds[2][side].previous)-d[side])<1e-9,'30s pair matches 60s '+side);
 ok(pressureSnapshot(T)===d,'snapshot cached');
 pressureStore(ticks[2]);ok(pressureSnapshot(T).n===17,'duplicate ignored');
 paintLiveFlow(T,d);
 ok($('flowState').textContent==='Conflict','conflict painted');
 ok($('speed-buy-5').dataset.change==='slower'&&$('speed-buy-5-prior').textContent==='was 10','buy rate compared in XRP/s');
 ok($('speed-sell-5').textContent.includes('4'),'seller rate in XRP/s');
 ok(formatSpeed({current:1,previous:0}).change==='faster','new selling or buying after quiet period');
 ok(formatSpeed({current:0,previous:0}).change==='steady','zero vs zero');
 ok(formatSpeed(null).text==='—','missing is not zero');
 d=feed(13);
 ok(d.status==='incomplete'&&d.speeds[0]&&d.speeds[1]&&!d.speeds[2],'older gap preserves only independently complete slices');
 d=feed(6);ok(d.speeds[0]&&!d.speeds[1]&&!d.speeds[2],'only 5s complete');
 d=feed(2);ok(d.speeds.every(x=>x===null),'recent gap hides all speeds');
 pressureStore(ticks[2]);ok(pressureSnapshot(T).status==='ready','gap recovered');
 pressureStore({...ticks[2],size:1});ok(!pressureSnapshot(T).speeds[0],'contradictory ID clears speed');
 feed();ok(pressureSnapshot(T+6001).status==='stale','stale heartbeat clears data');
 document.hidden=true;pressurePaint(T);ok($('speed-buy-5').textContent==='—'&&$('flowState').textContent==='Paused','app switch clears labels');document.hidden=false;
 pressureDisconnect(true);ok(!pressureSnapshot(T).speeds,'reconnect waits for heartbeat');
 state.mode='demo';pressurePaint(T);ok($('flowState').textContent==='Demo'&&$('speed-sell-15').textContent==='—','no live speeds in demo');state.mode='live';
 replayClock=T;pressurePaint(T);ok($('flowState').textContent==='Demo','no live speeds in replay');replayClock=null;
 // Known trade IDs on both sides of the 20s boundaries, newest ID at the end.
 function pressureCase(side,volumes,prices,opts={}){
  pressureDisconnect(true);state.spotTime=T;state.spot=.7412;state.flowHeartbeat=T;
  let id=100;
  const q=(age,buy,v,price)=>{
   id++;
   const msg={trade_id:id,side:buy?'sell':'buy',size:v,price,time:new Date(T-age).toISOString()};
   if(id!==opts.skip)pressureStore(msg);
   if(id===opts.conflict)pressureStore({...msg,price:price+.01});
  };
  q(60000,false,9999,.99);
  for(let i=0;i<3;i++){
   const isBuy=side==='buy',v=volumes[i],other=opts.others?.[i]??12;
   for(let j=0;j<5;j++){
    if(opts.thin===i&&j===2)continue;
    q(59999-i*20000-j*4000,j===1?!isBuy:isBuy,j===1?other:v/4,prices[i]);
   }
  }
  pressureMark({last_trade_id:id,time:new Date(T).toISOString()},T);
  return pressureSnapshot(T);
 }
 const flatPrices=[.7412,.7413,.7412];
 for(const side of ['buy','sell']){
  const subject=side==='buy'?'buyer':'seller';
  let v=pressureCase(side,[25,35,50],flatPrices);
  ok(v.slices.every((q,i)=>q[side]===[25,35,50][i]&&q.n===5),side+' chronological 20s bins');
  ok(v.slices[0].low===.7412&&v.slices[0].high===.7412,side+' exclude 60s endpoint');
  ok(effortAt(T,v).label==='Possible '+subject+' exhaustion',side+' stall');
  paintEffort(T,v);
  ok($('effortLine').dataset.active==='yes'&&$('effortDetail').textContent.includes('25 → 35 → 50'),side+' display matched volume');
  ok(msiRiskView({label:'1M'},T)[0].includes('Possible '+subject+' exhaustion'),side+' warning panel');
  ok(!effortAt(T+6001,v).warning,side+' stale');
  document.hidden=true;ok(!effortAt(T,v).warning,side+' hidden');document.hidden=false;
  state.wsOpen=false;ok(!effortAt(T,v).warning,side+' offline');state.wsOpen=true;
  for(const opts of [{thin:0},{thin:1},{thin:2},{skip:108},{conflict:110}]){
   v=pressureCase(side,[25,35,50],flatPrices,opts);
   ok(!effortAt(T,v).warning,side+' thin or incomplete '+JSON.stringify(opts));
  }
  for(const [vol,px] of [[[25,25,50],flatPrices],[[25,26,30],flatPrices],[[25,35,50],[.7412,.7415,.7416]],[[25,35,50],[.7412,.7433,.7412]],[[25,35,50],[.7412,.741,.7407]],[[6,7,8],flatPrices]]){
   ok(!effortAt(T,pressureCase(side,vol,px)).warning,side+' no false stall '+vol+px);
  }
  v=pressureCase(side,[78,61,43],flatPrices,{others:[22,39,57]});
  const faded=effortAt(T,v);
  ok(faded.kind==='fading'&&faded.trail==='78.0% → 61.0% → 43.0%',side+' fading share example');
  const move=side==='buy'?1:-1;
  const item={at:T-120000,side:move,level:state.spot-move*.0001};
  state.history=allFrames();state.chartTF=60;state.model=model;
  trailCache.set(60,{g:state.generation,end:T,events:[item]});
  paintEffort(T,v);
  ok($('effortState').textContent==='Breakout losing strength',side+' fading tied to a held level');
  item.side=-move;paintEffort(T,v);
  ok($('effortState').textContent===faded.label,side+' opposite break excluded');
  item.side=move;item.at=T;paintEffort(T,v);
  ok($('effortState').textContent===faded.label,side+' no pre-break flow attributed');
  item.at=T-120000;item.complete=true;paintEffort(T,v);
  ok($('effortState').textContent===faded.label,side+' finished breaks excluded');
  ok(!effortAt(T,pressureCase(side,[78,61,72],flatPrices,{others:[22,39,28]})).warning,side+' rebound');
  ok(!effortAt(T,pressureCase(side,[65,60,55],flatPrices,{others:[35,40,45]})).warning,side+' mild drift');
  const sparse=pressureCase(side,[25,35,50],flatPrices);
  sparse.slices[1].n=0;
  ok(effortAt(T,sparse).trail==='Pending',side+' no invented share');
 }
 pressureDisconnect(true);
 paintEffort(T,pressureSnapshot(T));
 ok($('effortLine').dataset.active==='no'&&$('effortTrail').textContent==='Pending','no old warning after reconnect');
 // Candle history. Only real aligned post-close responses may promote a candle.
 state.history={60:Array.from({length:25},(_,i)=>bar(T+(i-24)*m))};
 state.history[60].at(-3).msiFinal=false;
 const repair=minuteGap(T+12000,1);
 ok(repair?.start===T-2*m&&repair.end===T-m,'older provisional bar is still eligible for backfill');
 ok(analysisBars(60).length===1,'no analysis across a previous unverified slot');
 state.history[60].at(-3).msiFinal=true;
 ok(analysisBars(60).length===24,'verified backfill restores consecutive history');
 const raw=[[T/1000-60,.72,.75,.73,.74,100]];
 ok(readHistoryRows(raw,m,T)[0].msiFinal,'valid close');
 ok(!readHistoryRows(raw,m,T-1)[0].msiFinal,'open bar not final');
 ok(!readHistoryRows(raw.concat(raw),m,T).length,'duplicate candle rejected');
 for(const row of [[T/1000-60,.72,.73,.73,.74,100],[T/1000-60,.72,.75,.73,.74,0],[T/1000-59,.72,.75,.73,.74,100],[T/1000-60,0,.75,.73,.74,100]]){
  ok(!readHistoryRows([row],m,T).length,'malformed candle excluded');
 }
 state.history={60:[bar(T-m),bar(T)]};
 mergeFrameHistory(60,[{...bar(T-m),c:.721,msiFinal:false}],T+5);
 ok(state.history[60][0].c===.74&&state.history[60][0].msiFinal,'late partial response cannot overwrite final');
 const calls=[];
 let response=()=>raw;
 json=async url=>{calls.push({url,time});return response(url);};
 const resetJobs=(at)=>{
  state.generation++;state.history={};state.btcHistory=[];state.mode='live';pressureDisconnect(true);
  calls.length=0;historyJobs.clear();xrpMinuteJob=null;time=at;
  for(const key of historyKeys)historyJobs.set(key,{g:state.generation,through:at,at,tries:1,promise:null});
 };
 const settle=()=>Promise.all([...historyJobs.values()].map(j=>j.promise));
 const isMinute=r=>/XRP-USD\/candles\?granularity=60(?:&|$)/.test(r.url);
 // Simulate all sixty possible page-open offsets with a 1s render tick.
 for(let offset=0;offset<60;offset++){
  resetJobs(T-m+offset*1000);
  for(let i=0;i<=3;i++){time=T+i*1000;checkCandleCloses(time);await settle();}
  await settle();
  const first=calls.filter(isMinute);
  ok(receiptText(time).includes('2.0s later')&&!receiptText(T+m),'receipt timestamp '+offset);
  ok(first.length===1&&first[0].time===T+2000&&confirmedFrame(60,time),'offset '+offset);
 }
 resetJobs(T+25000);await requestHistoryFrame(60);ok(receiptText(time)==='','startup is not counted as latency');
 resetJobs(T-1);time=T+1199;checkCandleCloses(time);ok(!calls.length,'no early request');
 time=T+1200;pressureHeartbeat={id:9,at:T-100,received:time};checkCandleCloses(time);
 ok(!calls.length,'lagging exchange time waits');pressureHeartbeat.at=time;checkCandleCloses(time);checkCandleCloses(time);await settle();
 ok(calls.filter(isMinute).length===1,'single request at boundary');
 time=T+10000;checkCandleCloses(time);await settle();
 ok(calls.filter(isMinute).length===1,'no retry after success');
 resetJobs(T-5000);time=T+1500;response=()=>[];checkCandleCloses(time);await settle();
 time=T+4500;checkCandleCloses(time);await settle();ok(calls.filter(isMinute).length===1,'retry throttled');
 time=T+7500;checkCandleCloses(time);await settle();
 time=T+15000;checkCandleCloses(time);await settle();
 ok(calls.filter(isMinute).length===2&&!confirmedFrame(60,time),'bounded retry and no manufactured candle');
 // A streamed open bar can be present even if the first range omits the
 // final version. Change only the response, never the clock or the bar.
 resetJobs(T-5000);
 state.history[60]=Array.from({length:30},(_,i)=>bar(T-(30-i)*m));
 state.history[60].at(-1).msiFinal=false;
 response=url=>calls.filter(isMinute).length>1?raw:[[T/1000-120,.72,.75,.73,.74,100]];
 time=T+1700;checkCandleCloses(time);await settle();
 ok(!confirmedFrame(60,time)&&!receiptText(time),'older response cannot confirm a provisional bar');
 ok(calls.filter(isMinute)[0].url.includes(encodeURIComponent(new Date(T-32*m).toISOString())),'first scheduled request targets this close');
 time=T+2700;checkCandleCloses(time);await settle();
 ok(calls.filter(isMinute).length===1,'fast retry still waits for the next update');
 time=T+3700;checkCandleCloses(time);await settle();
 const retried=calls.filter(isMinute).map(q=>decodeURIComponent(q.url));
 ok(retried.length===2&&retried[1].endsWith('&start='+new Date(T-24*m).toISOString()+'&end='+new Date(T).toISOString()),'receives explicit closed time range');
 ok(confirmedFrame(60,time)&&receiptText(time).includes('3.7s later'),'actual first successful retry is measured');
 time=T+9000;response=()=>raw;await requestHistoryFrame(60,true);
 ok(receiptText(time).includes('3.7s later'),'redundant updates never overwrite first receipt');
 resetJobs(T-5000);time=T+15000;await requestHistoryFrame(60);
 ok(!receiptText(time),'return to tab after close is not a timing sample');
 time=T+24000;await requestHistoryFrame(60,true);
 ok(!receiptText(time),'manual reload cannot create a scheduled sample');
 resetJobs(T-5000);time=T+2100;response=()=>{throw Error('timeout')};
 checkCandleCloses(time);await settle();
 time=T+8400;response=()=>raw;checkCandleCloses(time);await settle();
 ok(confirmedFrame(60,time)&&receiptText(time).includes('8.4s later'),'recovery from failed request');
 ok(calls.filter(isMinute)[1].url.includes(encodeURIComponent(new Date(T-298*m).toISOString())),'rebuilds full history on initial failure');
 ok(calls.filter(q=>q.url.includes('BTC-USD')).length===1,'no additional BTC polling');
 for(const sec of baseFrames){
  const end=Math.floor(T/(sec*1000))*sec*1000;
  const url=historyUrl(sec,T,{g:state.generation,through:T});
  ok(sec===60?!url.includes('&start='):url.endsWith('&end='+encodeURIComponent(new Date(end).toISOString())),'correct boundary '+sec);
 }
 resetJobs(T-5000);time=T+1500;document.hidden=true;checkCandleCloses(time);
 document.hidden=false;state.mode='demo';checkCandleCloses(time);state.mode='live';replayClock=T;checkCandleCloses(time);
 ok(!calls.length,'hidden, demo and replay are idle');replayClock=null;
 let finish;response=()=>new Promise(r=>finish=r);
 const pending=requestHistoryFrame(60);ok(requestHistoryFrame(60)===pending,'requests coalesced');
 state.generation++;finish(raw);await pending;ok(!state.history[60],'discard stale generation');
 resetJobs(T-1);time=T+1700;
 response=url=>url.includes('BTC-USD')?new Promise(r=>finish=r):raw;
 checkCandleCloses(time);await historyJobs.get(60).promise;
 ok(confirmedFrame(60,time)&&historyJobs.get('btc').promise,'1m independent of slow BTC');
 finish([]);await settle();
 // As seen live, an accepted price may carry an older volume total. Use
 // the real scheduler and a stub exchange at every native candle boundary.
 const end=Date.UTC(2026,11,17);
 async function retryCase(sec,kind){
  const width=sec*1000,n=sec/60;
  resetJobs(end-1000);
  for(const k of historyKeys)if(k!==sec)historyJobs.delete(k);
  state.history[sec]=Array.from({length:30},(_,i)=>bar(end-(30-i)*width));
  state.history[sec].at(-1).msiFinal=false;
  for(let i=0;i<n;i++){
   if(kind==='partial'&&i===0)continue;
   cueMinutes.set(end-(n-i-1)*m,{g:state.generation,n:5,total:110,buy:70,sell:40,largest:25,largestSide:'buy',
    firstId:5*i+1,lastId:5*i+5});
  }
  const getBar=()=>state.history[sec].find(b=>b.t===end-width);
  const matched=()=>closedVolume(sec,getBar()).full;
  const label=sec+'s '+kind;
  response=url=>{
   const right=kind==='match'||kind==='fixed'&&calls.length>=2||kind==='late'&&calls.length===3;
   if(kind==='empty'&&calls.length===1)return [];
   return [[(end-width)/1000,.72,.75,.73,.74,(right||kind==='empty'?110:100)*n]];
  };
  for(const ms of [2000,3000,4000,6000,9000,10000,12000,59000]){
   time=end+ms;
   checkCandleCloses(time);checkCandleCloses(time);await settle();
   if(ms===2000&&kind==='fixed')ok(confirmedFrame(sec,time)&&!matched(),label+' mismatched total withheld');
   if(ms===4000&&kind==='fixed')ok(matched()?.total===110*n,label+' corrected immediately after the fast retry');
   if(ms===4000&&kind==='empty')ok(confirmedFrame(sec,time)&&!!matched(),label+' omitted close corrected');
   if(ms<10000&&kind==='late')ok(!matched(),label+' no premature split');
  }
  const expected=({match:1,fixed:2,late:3,persistent:3,partial:1,empty:2})[kind];
  ok(calls.length===expected,label+' bounded requests '+calls.length);
  ok(calls.every(r=>decodeURIComponent(r.url).endsWith('&end='+new Date(end).toISOString())),label+' no open candle requested');
  ok(new Set(calls.map(r=>r.url)).size===calls.length,label+' distinct aligned queries');
  ok(!!matched()===!['persistent','partial'].includes(kind),label+' no invented totals');
  if(kind==='fixed'&&sec===60)ok(receiptText(time).includes('2.0s later'),'volume recheck preserves original price receipt');
 }
 for(const seconds of baseFrames){
  for(const kind of ['match','fixed','late','persistent','partial','empty'])await retryCase(seconds,kind);
 }

}
// Run the real reversal module with its own lexical scope and DOM controls.
// A large sell group leaves the window between two diagnostic ticks. Keep
// the old array deliberately out of sync to detect a second rolling clock.
function checkReversal(){
 const T=Date.UTC(2026,11,17,15,44,40),M=60000;
 let time=T-1000;
 Date.now=()=>time;
 Object.assign(state,{generation:5,wsOpen:true,ws:{},mode:'live',spot:.77,spotTime:time,flowSince:T-130000,
  flowHeartbeat:time,history:{},model:null,samples:[],trades:[]});
 for(let i=80;i>=0;i--)state.samples.push({t:T-i*1000,p:.77-i*.00001});
 let id=0;
 const add=(t,v,buy)=>{
  const m={time:new Date(t).toISOString(),trade_id:++id,price:.77,size:v,side:buy?'sell':'buy'};
  pressureStore(m);state.trades.push({t,p:.77,v,side:buy?'buy':'sell'});
  return m;
 };
 const pulse=()=>{
  state.spotTime=time;state.flowHeartbeat=time;
  pressureMark({last_trade_id:id,time:new Date(time).toISOString()},time);
  pressurePaint(time);
  ok(!$('rev154State').textContent.includes('error'),'no reversal paint error');
 };
 pressureDisconnect(true);
 add(T-70000,1,true);
 for(let i=0;i<11;i++)add(T-60500+i,(105054-57887.72)/11,false);
 for(let i=0;i<95;i++){
  const buy=i%8!==0;
  add(T-58000+i*600,57887.72*(buy ? .8304/83 : .1696/12),buy);
 }
 pulse();
 const text=id=>$(id).textContent;
 ok(text('rev154Detail').includes('60s buy 45.8%')&&text('rev154Detail').includes('106 trades'),'old pressure before rollover');
 time=T;pulse();
 ok(text('rev154Detail').includes('60s buy 83.0% · sell 17.0%')&&text('rev154Detail').includes('95 trades'),'new pressure on the very next tick');
 ok(text('buy')==='83.0% BUY'&&text('minuteShare')==='83.0%'&&text('spotTapeValue')==='83.0% BUY','all pressure readouts advance together');
 ok(text('rev154Detail').includes(pressureText(pressureSnapshot(time)).count)&&text('rev154Detail').includes(new Date(T).toLocaleTimeString()),'volume and cutoff visible');
 const evidence=capture(time,reversalWindow(pressureSnapshot(time)));
 ok(evidence.count===95&&Math.abs(evidence.volume-57887.72)<1e-6&&Math.abs(evidence.flow-.6608)<1e-8,'new reversal evidence uses verified prints');
 ok(evidence.windows.reduce((sum,w)=>sum+w.n,0)===95,'20s bins use this minute');
 time=T+1000;
 const gap=add(time-10,10,true);
 pressureTape.delete(gap.trade_id);pulse();
 ok(text('buy')==='BUY —'&&text('minuteShare')==='—'&&!text('rev154Detail').includes('%'),'all panels pause on one missing id');
 ok(!capture(time,reversalWindow(pressureSnapshot(time))).tape,'no diagnostic on unverified volume');
 pressureStore(gap);pressurePaint(time);
 ok(text('rev154Detail').includes('96 trades')&&text('flowNote').includes('96 trades'),'recovered ID appears on both panels');
 time+=6001;pressurePaint(time);
 ok(!text('rev154Detail').includes('trades ·')&&text('buy')==='BUY —','stale minute cleared together');
 document.hidden=true;pressurePaint(time);
 ok(!text('rev154Detail').includes('%'),'hidden page clears minute');document.hidden=false;
 state.mode='demo';pressurePaint(time);
 ok(!text('rev154Detail').includes('%'),'no demo pressure passed to reversal panel');
 state.mode='live';pressureDisconnect(true);
 // The verification gap should not keep a completed check looking active.
 const origin=Math.floor(T/M)*M-M;
 const original={bar:origin,side:-1,level:.7694,close:.7683,tol:.0001,lastBar:origin,status:'Developing',
  events:[{at:origin+M,status:'Developing',why:'First close'}]};
 const seq={seen:origin,events:[original],wick:''};
 const follow=t=>({t,l:.767,h:.7689,o:.7683,c:.768,v:42,msiFinal:true});
 time=origin+2*M+7000;
 structureSession=structureAdvance(seq,null,null,0,time,null);
 ok(structuralReadout(false).n.includes('Missing reliable closed candle'),'missing close reported');
 time+=1000;structureFresh=true;
 structureSession=structureAdvance(structureSession,follow(origin+M),null,0,time,null);
 ok(structuralReadout(false).n.includes('1 of 3 follow-up closes checked')&&!structuralReadout(false).n.includes('Missing reliable'),'recovered close removes stale missing message');
 for(let n=2;n<=3;n++){
  time=origin+(n+1)*M+2000;
  structureSession=structureAdvance(structureSession,follow(origin+n*M),null,0,time,null);
 }
 const summary=structuralReadout(false);
 ok(summary.s==='DOWN · Volume unconfirmed'&&summary.n.includes('All three closed candles checked'),'volume result separate from missing close');
 ok(structureSession.events[0].complete&&structureSession.events[0].events[0].at===origin+M,'original warning time unchanged');
}
const moduleStart=source.indexOf('(function(){',source.indexOf('/* 15.4 - isolated'));
const moduleEnd=source.indexOf('\n})();',moduleStart);
if(moduleStart<0||moduleEnd<0)throw Error('Reversal module missing');
const reversal=source.slice(moduleStart,moduleEnd)+'\n('+checkReversal.toString()+')();\n})();';
const reversalDom={...document,querySelector(){return {prepend(){}}}};
vm.runInNewContext(core+'\n'+reversal,{...env,document:reversalDom},{timeout:30000});
nodes.clear();
vm.runInNewContext(core+'\n'+dial+'\n('+check.toString()+')()',env,{timeout:30000})
 .then(()=>console.log(checks+' flow and candle checks passed'))
 .catch(error=>{console.error(error);process.exitCode=1;});
