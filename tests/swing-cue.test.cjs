// Usage: node swing-cue.test.cjs path/to/terminal-mobile.html
// Runs the actual app functions without a network, exchange session or browser.
// The minimal element and drawing stubs check text, chart coordinates and state
// transitions, not CSS layout or browser compatibility.
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(process.argv[2]||'terminal-mobile.html','utf8').split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const nodes=new Map();
class Element{
 constructor(){
  this.style={setProperty(name,value){this[name]=value;}};
  this.value='';this.textContent='';this.classList={toggle(){}};this.children=[];this.dataset={};
 }
 set id(id){nodes.set(id,this);}
 set className(name){nodes.set('.'+name,this);}
 set innerHTML(value){
  if(value.includes('id="breakTrail"'))return;
  if(!value.includes('cueDetail'))throw Error('Unexpected initialization');
  this.fields=Array.from({length:5},()=>new Element());
 }
 get innerText(){return this.fields.map(f=>f.textContent).join(' ');}
 querySelectorAll(q){if(q==='b,strong,span,div')return this.fields;throw Error(q);}
 querySelector(q){if(q==='b')return this.fields[0];if(q==='.cueDetail')return this.fields[4];throw Error(q);}
 append(...items){this.children.push(...items)}
 replaceChildren(...items){this.children=items}
 click(){this.onclick()} before(){} setAttribute(){} addEventListener(){}
 getBoundingClientRect(){return {width:366,height:285};}
 getContext(){return ctx;}
}
const ctx=new Proxy({measureText(s){return {width:s.length*6.5};}},{get:(o,k)=>o[k]??(()=>{})});
const document={
 hidden:false,addEventListener(){},createElement(){return new Element();},
 querySelector(q){return nodes.get(q);},
 getElementById(id){if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);}
};
document.getElementById('chart').parentElement=new Element();
document.getElementById('flowBar').parentElement=new Element();
const disk=new Map();
const env={document,window:{devicePixelRatio:2,localStorage:{getItem(k){return disk.get(k)||null;},setItem(k,v){disk.set(k,v);}}},console};
const start=source.slice(0,source.indexOf('function bookRows('));
const structureFns=source.slice(source.indexOf('function sumFlow('),source.indexOf('function tapeEvidence('))+
  source.slice(source.indexOf('function structureBacked('),source.indexOf('function structureAdvance('));
const buttons=source.slice(source.indexOf("$('chartTools').replaceChildren"),source.indexOf('for(let b of document.querySelectorAll(\'[data-tab]\')'));
if(!buttons.length||!start.includes('function readSwingTest('))throw Error('Expected the Terminal chart and swing cue.');
function run(){
// Artificial, reversible price sequences around the same swing in both directions.
const anchor=.7412, fixedEnd=Date.UTC(2026,11,17), clock=fixedEnd+4000;
function sample(kind,side=1,sec=60){
 const p=(n)=>Number((anchor+side*n/10000).toFixed(6));
 const base=Array.from({length:32},(_,i)=>{
  const c= -8+i%3/2+Math.sin(i*.47)*2;
  return [c-1,c+1,c-2,c];
 });
 base[27]=[-7,0,-8,-5];
 base[28]=[-5,-3,-7,-6];
 base[29]=[-6,-4,-8,-7];
 base[30]=[-7,-3,-8,-4];
 base[31]=[-4,-2,-6,-3];
 const breakout=[-3,6,-4,5],touch=[5,6,0,4],follow=[4,9,3,7],inside=[5,6,-4,-3];
 let current=[4,6,2,5];
 switch(kind){
 case 'watch':current=[-4,-3,-5,-4];break;
 case 'test':current=[-3,3,-4,2];break;
 case 'faded':current=[-3,4,-5,-3];break;
 case 'wick':base.push([-3,4,-4,-2]);current=[-2,-1,-4,-3];break;
 case 'first':base.push(breakout);break;
 case 'risk':base.push(breakout);current=inside;break;
 case 'retesting':base.push(breakout);current=touch;break;
 case 'hold':base.push(breakout,touch);break;
 case 'wickRetest':base.push(breakout,[5,6,-3,4]);break;
 case 'same':base.push(breakout,[5,6,-2,0]);break;
 case 'fail':base.push(breakout,inside);current=[-3,-2,-6,-4];break;
 case 'laterFail':base.push(breakout,touch,follow,inside);current=[-3,-2,-6,-4];break;
 case 'none':base.push(breakout,follow);break;
 case 'twoCloses':base.push(breakout,follow,follow);break;
 case 'noTouch':base.push(breakout,follow,follow,follow);break;
 case 'pastTouch':base.push(breakout,touch,follow,follow);break;
 case 'past':base.push(breakout,follow,follow,follow,inside);current=[-3,-2,-6,-4];break;
 case 'deadline':base.push(breakout,follow,follow,touch);break;
 case 'newPivot':base.push(breakout,[5,10,3,7],[7,8,4,6],touch);break;
 case 'backAtRisk':base.push(breakout,touch);current=inside;break;
 default: throw Error(kind);
 }
 return [...base,current].map(([o,h,l,c],i)=>({t:fixedEnd+(i-base.length)*sec*1000,o:p(o),h:p(side>0?h:l),l:p(side>0?l:h),c:p(c),v:100,msiFinal:i!==base.length}));
}
function testLogic(assert){
 for(const s of [1,-1]){
  const proof={buy:s>0?70:30,sell:s>0?30:70,total:100,n:5,largest:30,largestSide:'buy'};
  const read=(kind,d=proof)=>{const rows=sample(kind,s),open=rows.pop();return readSwingTest(rows,pivots(rows),open,d);};
  const cases={faded:s>0?'Back below':'Back above',test:'Testing '+(s>0?'resistance':'support'),first:'Closed '+(s>0?'above':'below'),risk:'Break at risk',retesting:'Retesting',hold:'Break held',wick:'Wick only',fail:'Break failed',laterFail:'Break failed',same:'Retest',none:'Still '+(s>0?'above':'below'),deadline:'Break held',wickRetest:'Break held',newPivot:'Break held',backAtRisk:'Break at risk'};
  for(const [kind,want] of Object.entries(cases)){
   const r=read(kind);assert(r.title===want&&r.price===anchor,[s,kind,want,JSON.stringify(r)].join(' '));
  }
  assert(read('past').title!=='Break failed','outside tracking window');
  assert(read('twoCloses').why==='No retest yet','second close still open '+s);
  assert(read('noTouch').why==='No retest · Complete','third close ends the check '+s);
  assert(read('pastTouch').why==='Retested · Complete','previous retest preserved '+s);
  assert(read('hold',null).title==='Retest','no volume');
  assert(read('hold',{buy:50,sell:50,total:100}).title==='Retest','even flow');
  assert(read('hold',{buy:proof.sell,sell:proof.buy,total:100}).title==='Retest','opposition');
  assert(read('hold',{buy:0,sell:0,total:0}).title==='Retest','zero flow');
  // The wick on the first break becomes a new pivot after two more closes.
  for(const [name,sec] of frames){
   const p=x=>s===1?x:Number((1.54-x).toFixed(4));
   const bars=Array.from({length:23},(_,i)=>[.7679,i===19?.7695:.7683,.7676,.7679]);
   bars.push([.7679,.7731,.7678,.7701],[.7701,.7714,.77,.771],[.771,.7725,.7708,.772],
    [.772,.7739,.7719,.7736],[.7736,.7739,.7735,.7738]);
   const rows=bars.map(([o,h,l,c],i)=>({o:p(o),h:p(s>0?h:l),l:p(s>0?l:h),c:p(c),
    t:fixedEnd+(i-27)*sec*1000,v:100,msiFinal:i!==27}));
   const open=rows.pop(),pv=pivots(rows),old=rows.slice(0,-1),oldPv=pivots(old);
   const before=collectBreaks({rows:old,sec,m:{pv:oldPv}})[0];
   const cue=readSwingTest(rows,pv,open,null),events=collectBreaks({sec,rows,m:{pv}});
   const label=name+' overlapping levels '+s;
   assert(!before.complete&&before.level===p(.7695),label+' first break active');
   assert(cue.price===p(.7731)&&cue.why==='Awaiting retest',label+' newer cue');
   assert(events[0].level===cue.price&&!events[0].complete,label+' marker and history agree');
   assert(events[1].complete&&events[1].level===before.level&&events[1].at===before.at,label+' original retained');
  }
 }
}
// No network. Supply deterministic native candle histories and trade messages.
function minuteSample(side,share,n,firstId,peak=30){
 return {total:100,n,buy:side>0?share:100-share,sell:side>0?100-share:share,
  firstId,lastId:firstId+n-1,largest:peak,largestSide:side>0?'buy':'sell',epoch:pressureEpoch,g:state.generation};
}
function prefixMinutes(end,sec,side,share=70,firstId=2){
 for(let j=0;j<sec/60-1;j++){
  cueMinutes.set(end-sec*1000+(j+1)*60000,minuteSample(side,share,5,firstId+j*5));
 }
}
function fixture(kind='hold',s=1,sec=60,volume='ok'){
 const rows=sample(kind,s,sec),unit=sec===1800?900:sec===14400?3600:sec,count=sec/unit;
 const base=rows.flatMap(b=>Array.from({length:b.msiFinal?count:1},(_,i)=>({...b,t:b.t+unit*1000*i,v:b.v*unit/60})));
 Object.assign(state,{mode:'live',wsOpen:true,spot:rows.at(-1).c,spotTime:clock-10,flowHeartbeat:clock,flowSince:clock-300000,chartTF:sec,historyTime:clock,history:{[unit]:base},trades:[]});
 if(unit!==60)state.history[60]=sample('watch',s);
 pressureDisconnect(true);
 const offset=5*(sec/60-1);
 if(volume!=='onlyLast')prefixMinutes(fixedEnd,sec,s);
 const high=s>0?'sell':'buy',low=s>0?'buy':'sell';
 const trade=(id,dt,side,size)=>pressureStore({trade_id:id+offset,price:anchor,size,side,time:new Date(fixedEnd+dt).toISOString()});
 trade(1,-61000,high,100);
 trade(2,-60000,high,20);
 if(volume!=='gap')trade(3,-48000,high,20);
 trade(4,-35000,low,30);
 trade(5,-12000,high,10);
 trade(6,-6000,high,20);
 trade(7,0,low,800);
 trade(8,3500,low,100);
 if(volume==='conflict')trade(4,-35000,high,80);
 pressureMark({time:new Date(clock-100).toISOString(),last_trade_id:8+offset},clock);
 state.model=model();
 return rows;
}
// Compare the same verified close in the chart cue, timeframe row and history.
function testUpdates(ok){
 const read=(kind,s,proof)=>{
  const rows=sample(kind,s),open=rows.pop();
  return readSwingTest(rows,pivots(rows),open,proof);
 };
 const evidence=(s,share,n=5)=>minuteSample(s,share,n,10);
 for(const s of [1,-1]){
  const side=s>0?'buying':'selling';
  for(const [share,n,strong] of [[50,12,false],[50.1,15,false],[59.99,17,false],[60,4,false],[100,1,false],[60,5,true],[90,50,true]]){
   const r=read('hold',s,evidence(s,share,n));
   ok(r.title===(strong?'Break held':'Retest'),'threshold '+[s,share,n]);
   if(share>50&&share<60)ok(r.why==='Weak '+side,'small lead '+s);
   if(n<5)ok(r.why==='Fewer than 5 trades','thin volume '+s);
   if(strong)ok(r.why==='Strong '+side,'strong volume '+s);
  }
  ok(read('hold',s,{buy:90,sell:10,total:100}).title==='Retest','missing count');
  for(const [label,sec] of frames){
   fixture('hold',s,sec);
   const tf=()=>state.model.tf.find(x=>x.sec===sec);
   const paint=()=>{state.model=model();msiPaint();draw(state.model);};
   $('breakTrail').open=true;paint();
   const original=trailCache.get(sec).events.find(e=>e.level===anchor&&e.side===s);
   ok(original?.at===fixedEnd-sec*1000&&original?.state==='Break held',label+' exact break clock '+s);
   ok(!original?.proof&&original?.steps.at(-1)?.proof?.n===5,label+' evidence belongs to correct close '+s);
   ok($('breakLatest').textContent.includes('$0.7412')&&$('breakList').children.length>=1,label+' history expanded');
   ok($('candleClock').textContent.startsWith(label+' closes in'),label+' close clock');
   ok(valid(timeframeReading(tf(),clock,state.model)),label+' verified row '+s);
   const native=state.history[sec===1800?900:sec===14400?3600:sec].at(-2);
   native.msiFinal=false;paint();
   ok(!valid(timeframeReading(tf(),clock,state.model))&&!tf().m&&msiFrame(clock,sec).issue,label+' suppress provisional close '+s);
   ok($('breakLatest').textContent.includes('Last verified'),label+' history is marked old while checking');
   native.msiFinal=true;paint();
   ok(valid(timeframeReading(tf(),clock,state.model))&&!msiFrame(clock,sec).issue,label+' recovered row');
   state.spotTime=clock-7000;paint();
   ok(!valid(timeframeReading(tf(),clock,state.model)),label+' stale row');
   state.spotTime=clock;state.flowHeartbeat=clock-7000;paint();
   ok(!valid(timeframeReading(tf(),clock,state.model)),label+' old heartbeat');
   state.flowHeartbeat=clock;paint();
   const ev=end=>({sec,rows:end,m:{pv:pivots(end)}});
   const seq=sample('laterFail',s,sec).slice(0,-1);
   const origin=seq[32].t+sec*1000;
   cueMinutes.clear();
   for(const b of seq)b.v=100*sec/60;
   const id=2+5*(sec/60-1),finalId=id+9+5*(sec/60-1);
   prefixMinutes(origin,sec,s,66);
   cueMinutes.set(origin,minuteSample(s,66,9,id));
   prefixMinutes(origin+sec*1000,sec,s,69,id+9);
   cueMinutes.set(origin+sec*1000,minuteSample(s,69,8,finalId));
   const history=n=>collectBreaks(ev(seq.slice(0,n))).find(e=>e.level===anchor&&e.side===s);
   const first=history(33),held=history(34),last=history(36);
   ok(first?.at===origin&&first?.state==='Awaiting retest'&&first?.steps.length===0,label+' break alone');
   ok(held?.at===origin&&held?.steps.length===1&&held?.state==='Break held',label+' held after retest');
   ok(last?.at===origin&&last?.state==='Break failed'&&last?.failedAt===fixedEnd,label+' failure stays tied to first break');
   ok(last?.steps[0].proof.n===8&&last?.steps[0].label.includes('Break held')&&last?.proof?.n===9,label+' held evidence survives later failure');
   ok(!last?.steps.at(-1)?.proof&&last?.complete,label+' no backfilled volume on failure');
   ok(!collectBreaks(ev(sample('wick',s,sec).slice(0,-1))).some(e=>e.level===anchor&&e.side===s),label+' wick excluded');
   ok(collectBreaks(ev(sample('past',s,sec).slice(0,-1))).every(e=>e.level!==anchor||!e.failedAt),label+' failure window stops at three');
   cueMinutes.set(origin+sec*1000,minuteSample(s,50.1,10,finalId));
   ok(history(34)?.state==='Retest',label+' weak volume in history');
   cueMinutes.set(origin+sec*1000,{...evidence(s,95),g:state.generation-1});
   ok(!history(34)?.steps[0]?.proof,label+' never mix sessions');
  }
 }
 $('breakTrail').open=false;
 ok(closeClock(fixedEnd+22000,60)==='1M closes in 00:38','one-minute clock');
 ok(closeClock(fixedEnd+299999,300)==='5M closes in 00:01','last 5m second');
 ok(closeClock(fixedEnd,900)==='15M closes in 15:00','quarter hour resets');
 ok(closeClock(fixedEnd,86400)==='1D closes in 24:00:00','UTC day');
 ok(elapsedBreak(250000)==='4m'&&elapsedBreak(90000000)==='1d 1h','break ages');
}

function testReliability(ok){
 const M=60000,T=fixedEnd,originalNow=Date.now;
 function stream(s,plan){
  pressureDisconnect(true);
  let id=0,t=T-plan.length*M;
  Date.now=()=>t;
  const order=(at,positive,size)=>{
   const msg={trade_id:++id,price:anchor,size,side:(positive===(s>0))?'sell':'buy',time:new Date(at).toISOString()};
   pressureStore(msg);return msg;
  };
  order(t-1000,true,1000);
  for(const pack of plan){
   const start=t;t+=M;
   const parts=pack==='block'?[96,-1,-1,-1,-1]:pack==='half'?[50,20,-10,-10,-10]:
    pack==='below'?[49.99,20.01,-10,-10,-10]:
    pack===82?[18,18.5,-7,-6.5,22.75,22.75,-2.25,-2.25]:
    [pack/3,pack/3,pack/3,-(100-pack)/2,-(100-pack)/2];
   const dates=parts.length===8?[3,12,24,39,48,51,55,59]:[2,14,29,44,58];
   parts.forEach((v,j)=>{const q=order(start+dates[j]*1000,v>0,Math.abs(v));pressureStore(q);});
   const mark={last_trade_id:id,time:new Date(t).toISOString()};
   pressureMark(mark,t);cueVolume(t);
  }
  Object.assign(state,{spot:anchor,spotTime:T,flowHeartbeat:T});
  const d=pressureSnapshot(T),b={t:T-plan.length*M,v:100*plan.length,msiFinal:true};
  return {d,b,proof:proofForClose(plan.length*60,b),lastId:id};
 }
 function fakeFrame(sec,b){return {sec,bar:b,m:{score:.2}};}
 function record(sec,b,t){
  state.chartTF=sec;state.model={historyFresh:true};
  splitCache=comparisonFor(fakeFrame(sec,b));paintComparison(T,t);
 }
 function makeFrame(rows,sec=60){
  return {sec,rows,bar:rows.at(-1),m:{pv:pivots(rows)}};
 }
 for(const s of [1,-1]){
  fixture('hold',s);
  const side=s>0?'buy':'sell';
  const opposite=s>0?'sell':'buy';
  const prior=sumFlow([10,10,10,10,10].map(v=>({side,v})));
  const tape=values=>({prior,recent:sumFlow(values.map(v=>({v:Math.abs(v),side:v>0?side:opposite})))});
  ok(!structureBacked(tape([96,-1,-1,-1,-1]),s),'one print does not corroborate structure '+s);
  ok(!structureBacked(tape([50,20,-10,-10,-10]),s),'half of volume cannot corroborate structure '+s);
  ok(structureBacked(tape([25,25,20,-15,-15]),s),'distributed volume corroborates structure '+s);
  ok(!structureBacked(tape([25,25,20,-15,-15]),-s),'opposing volume cannot corroborate structure '+s);
  for(const sec of [60,300]){
   const plan=sec===60?['block']:[70,70,70,70,'block'];
   const {d,b,proof}=stream(s,plan);
   const rows=sample('hold',s,sec),open=rows.pop();rows.at(-1).v=b.v;
   const read=readSwingTest(rows,pivots(rows),open,proof);
   ok(d[side]===96&&d.total===100&&d.n===5&&d.largest===96&&d.largestSide===side,'exact single print '+s+sec);
   ok(gradeRetest(proof,s).strong===false&&read.why==='One trade dominates'&&read.title==='Retest','no strong call '+s+sec);
   ok(compareDirection(s,s,d).label==='One trade','single trade cannot align trends '+s+sec);
   ok(compareDirection(-s,s,d).label==='Conflict','trend conflict preserved '+s+sec);
   ok(effortAt(T,d).kind==='concentrated','no exhaustion from one trade '+s+sec);
   record(sec,b,d);
   ok($('tradeWarning').textContent.includes('96.0%')&&$('minuteShare').textContent===(s>0?'96.0%':'4.0%'),'share remains visible '+s+sec);
   ok($('splitDetail').textContent.includes('Remaining volume'),'discloses remaining volume '+s+sec);
   $('flowBar').parentElement={style:{}};
   pressurePaint(T);
   ok($('spotTapeValue').textContent==='96.0% '+side.toUpperCase()&&$('spotTapeNote').textContent.includes('One trade 96.0%'),'dominant trade reaches the top summary '+s+sec);
   ok($('flowNote').textContent.includes('accounted for 96.0%')&&$('flowState').textContent==='One trade','pressure and summary share the warning '+s+sec);
  }
  ok(!gradeRetest(stream(s,['half']).proof,s).strong,'50% is included '+s);
  ok(gradeRetest(stream(s,['below']).proof,s).strong,'49.99% is below limit '+s);
  const {proof,d,b}=stream(s,[27,27,27,27,82]);
  ok(proof.full?.n===28&&Math.abs(proof.full[side]-190)<1e-8,'5m exact 38 percent '+s);
  ok(d[side]===82&&d.live15[side]/d.live15.total===.91,'rolling 82 and 91 percent '+s);
  ok(gradeRetest(proof,s).label==='Volume conflict','a final burst does not confirm the full candle '+s);
  record(300,b,d);
  ok($('closedShare').textContent===(s>0?'38.0%':'62.0%')&&$('shortShare').textContent===(s>0?'91.0%':'9.0%'),'comparison values '+s);
  ok($('tradeWarning').textContent.includes('disagree'),'direction disagreement named '+s);
  record(300,b,{...d,live15:{...d.live15,largest:d.live15.total*.7}});
  ok(['disagree','15s','70.0%'].every(x=>$('tradeWarning').textContent.includes(x)),'short trade warning preserves candle conflict '+s);
  ok(!proofForClose(300,{...b,msiFinal:false}),'open candle excluded '+s);
  const confirmed=stream(s,[70,70,70,70,70]);
  ok(gradeRetest(confirmed.proof,s).strong,'verified full support '+s);
  pressurePaint(T);
  ok(!$('spotTapeNote').textContent.includes('One trade')&&$('spotTapeValue').textContent==='70.0% '+side.toUpperCase(),'top warning clears with distributed trade flow '+s);
  const displayTotal=25644.1889,exact=displayTotal.toLocaleString(undefined,{maximumFractionDigits:4})+' XRP';
  ok(describeSplit({...confirmed.d,total:displayTotal,buy:displayTotal*.7,sell:displayTotal*.3}).includes(exact),'detail matches pressure bar precision '+s);
  const middle=cueMinutes.get(T-2*M);
  cueMinutes.delete(T-2*M);cueRevision++;
  const hole=proofForClose(300,b);
  ok(hole.have===4&&!hole.full&&!gradeRetest(hole,s).strong,'missing minute '+s);
  record(300,b,confirmed.d);
  ok($('closedShare').textContent==='4/5 min','coverage instead of made-up split '+s);
  for(const altered of [{g:-1},{lastId:middle.lastId+1},{firstId:middle.firstId+1,lastId:middle.lastId+1},{largest:0}]){
   cueMinutes.set(T-2*M,{...middle,...altered});
   ok(!proofForClose(300,b).full,'invalid minute '+s+JSON.stringify(altered));
  }
  cueMinutes.set(T-2*M,middle);
  ok(!proofForClose(300,{...b,v:501}).full,'volume mismatch '+s);
  ok(!gradeRetest({...confirmed.proof,full:{...confirmed.proof.full,largest:300}},s).strong,'large print earlier in the candle '+s);
  const before=cueMinutes.get(T);
  pressureStore({trade_id:before.firstId,price:anchor,size:999,side:'buy',time:new Date(T-58000).toISOString()});
  ok(!proofForClose(300,b)&&pressureSnapshot(T).live15?.total>0,'a contradictory final-minute trade removes that proof '+s);
  $('flowBar').parentElement={style:{}};pressurePaint(T);
  ok($('buy').textContent==='BUY —'&&$('minuteShare').textContent==='—','no stale 60s fallback on a gap '+s);
  const mark=stream(s,[70,70,70,70,70]);
  const late={trade_id:mark.lastId+1,price:anchor,size:2000,side:'buy',time:new Date(T).toISOString()};
  pressureStore(late);
  pressureMark({last_trade_id:late.trade_id,time:new Date(T).toISOString()},T);
  cueVolume(T);
  ok(pressureSnapshot(T).largest===2000&&proofForClose(300,b).full.total===500,'boundary fill belongs to rolling only '+s);
  state.wsOpen=false;paintComparison(T,pressureSnapshot(T));
  ok($('closedShare').textContent==='—'&&$('shortShare').textContent==='—','no stale comparison '+s);
  state.wsOpen=true;
 }
 Date.now=originalNow;
 // Follow price from the breakout, and separately from the actual observed
 // retest. Price-only history never backfills a retest that was not seen.
 for(const s of [1,-1]){
  observed.clear();pressureDisconnect(true);
  const seq=sample('laterFail',s).slice(0,-1);
  const first=seq[32],test=seq[33],testAt=test.t+M;
  const at=(i)=>makeFrame(seq.slice(0,i));
  ok(followResult(seq.slice(0,35),32,s,anchor,M)==='pending','two closes pending '+s);
  ok(followResult(seq,32,s,anchor,M)==='failed','third close failure '+s);
  const initialRegime=regimeAt(seq,32);
  const further={...seq.at(-1),t:seq.at(-1).t+M,c:first.c,h:Math.max(first.h,anchor+.01),l:Math.min(first.l,anchor-.01)};
  seq.push(further);
  ok(followResult(seq,33,s,anchor,M)==='failed','failure before recovery '+s);
  ok(regimeAt(seq,32)===initialRegime,'no future regime data '+s);
  for(const [label,diff] of [['held',0],['held',1],['faded',-.5]]){
   const held=seq.slice(0,36).map(b=>({...b}));
   held[35]={...held[35],o:anchor,c:anchor+s*(.0005+.0001*diff),l:anchor-.005,h:anchor+.005};
   ok(followResult(held,32,s,anchor,M)===label,'terminal distance '+s+diff);
   held[34].msiFinal=false;
   ok(followResult(held,32,s,anchor,M)==='pending','unverified follow-up '+s+diff);
  }
  const replay=measureResults(at(37),true);
  ok(!observed.size&&!replay.strong.All.n&&!replay.strong.All.pending,'no invented historical retests '+s);
  cueMinutes.set(testAt,minuteSample(s,70,5,15));
  measureResults(at(37),true);
  ok(!observed.size,'no late credited retest '+s);
  const live=measureResults(at(34),true);
  ok(live.strong.All.pending===1&&live.strong.All.n===0,'starts after a retest '+s);
  measureResults(at(34),true);
  ok(observed.size===1,'deduplication '+s);
  ok(measureResults(at(36),true).strong.All.pending===1,'price check and retest check have separate clocks '+s);
  const stats=measureResults(at(37),true);
  ok(stats.strong.All.failed===1&&stats.strong.All.n===1&&!stats.strong.All.pending,'one completed retest '+s);
  ok(stats.strong[regimeAt(seq,33)].failed===1,'regime at retest '+s);
  for(const population of [stats.strong,stats.price]){
   ok(population.All.n===regimes.reduce((sum,k)=>sum+population[k].n,0),'totals across regimes '+s);
   ok(population.All.n===population.All.held+population.All.faded+population.All.failed,'outcomes are exclusive '+s);
  }
  const saved=terminalStorage.getItem(resultKey);
  ok(!saved.includes(String(anchor))&&!saved.includes('buy')&&!saved.includes('price'),'no prices or trades saved '+s);
  observed.clear();cueMinutes.clear();restoreObservations();
  ok(measureResults(at(37),false).strong.All.failed===1,'restored local observation '+s);
  ok(!measureResults(makeFrame(seq,300),false).strong.All.n,'timeframes isolated '+s);
  invalidateObserved(testAt);
  ok(!observed.size,'revoke contradictory evidence '+s);
  const body=resultTable('Retests',stats.strong).children[2];
  ok(body.children.length===4&&body.children[3].children[4].textContent==='1','results rendered '+s);
 }
 const save=window.localStorage.setItem;
 window.localStorage.setItem=()=>{throw Error('Storage blocked');};saveObservations();
 ok(!resultLocal,'storage unavailable degrades to session');
 window.localStorage.setItem=save;
}

function runUiTests(){
 const results=[],ok=(v,msg)=>{if(!v)results.push(msg);checks++};
 let checks=0;
 const title=()=>$('levelCue').querySelector('b').textContent;
 const explain=()=>$('levelCue').querySelector('.cueDetail').textContent;
 const marker=document.querySelector('.cueMark');
 const paint=()=>{state.model=model();msiPaint();draw(state.model)};
 testLogic(ok);testUpdates(ok);testReliability(ok);
 for(const [label,sec] of frames){
  for(const s of [1,-1]){
   fixture('hold',s,sec);paint();
   ok(title()==='Break held',label+' held '+s+' '+$('levelCue').innerText);
   ok(!marker.hidden&&parseFloat(marker.style.top)>0,label+' marker');
   ok(explain().includes(s>0?'70.0%':'30.0%')&&explain().includes('Current 60s volume'),label+' historical vs current');
   ok(pressureSnapshot(clock).buy>pressureSnapshot(clock).sell?s<0:s>0,label+' pressure flipped after closed retest');
   if(sec>60){
    fixture('hold',s,sec,'onlyLast');paint();
    ok(title()==='Retest'&&$('levelCue').innerText.includes('Full split unavailable'),label+' one minute cannot confirm full retest '+s);
    ok($('closedShare').textContent==='1/'+sec/60+' min',label+' incomplete fraction '+s);
   }
   for(const v of ['gap','conflict']){
    fixture('hold',s,sec,v);paint();
    ok(title()==='Retest'&&$('levelCue').innerText.includes('unverified'),label+' '+v+' blocks hold');
   }
   for(const [k,want] of [['first',s>0?'Closed above':'Closed below'],['risk','Break at risk'],['fail','Break failed'],['wick','Wick only'],['faded',s>0?'Back below':'Back above'],['test',s>0?'Testing resistance':'Testing support']]){
    fixture(k,s,sec);paint();ok(title()===want,label+' '+s+' '+k+' got '+title());
   }
   fixture('hold',s,sec);paint();state.wsOpen=false;msiPaint();
   ok(title()==='Swing check'&&marker.hidden,label+' disconnected');
   fixture('hold',s,sec);state.spotTime=clock-8000;paint();
   ok(title()==='Swing check'&&marker.hidden,label+' stale spot');
   fixture('hold',s,sec);state.flowHeartbeat=clock-8000;paint();
   ok(title()==='Swing check'&&marker.hidden,label+' stale heartbeat');
   fixture('hold',s,sec);
   const native=state.history[sec===1800?900:sec===14400?3600:sec];
   native.splice(-3,1);paint();
   ok(title()==='Swing check'&&marker.hidden,label+' missing prior bar');
   fixture('hold',s,sec);state.history[sec===1800?900:sec===14400?3600:sec].at(-2).msiFinal=false;state.flowSince=clock;paint();
   ok(title()==='Swing check'&&marker.hidden,label+' unverified final');
  }
 }
 fixture();paint();state.mode='demo';msiPaint();ok(title()==='Swing check'&&marker.hidden,'demo clear');
 fixture();paint();replayClock=clock;msiPaint();ok(title()==='Swing check'&&marker.hidden,'replay clear');replayClock=null;
 fixture();paint();pressureDisconnect(true);state.flowHeartbeat=0;msiPaint();
 ok(title()==='Swing check'&&marker.hidden,'clear after reconnect');
 for(const [label,sec] of frames){
  fixture('hold',1,sec);state.chartTF=0;
  [...$('chartTools').children].find(b=>b.textContent===label).click();
  ok(title()==='Break held'&&state.chartTF===sec&&!marker.hidden,label+' selector');
 }
 fixture();paint();pressureStore({trade_id:2,price:anchor,size:99,side:'buy',time:new Date(fixedEnd-60000).toISOString()});paint();
 ok(title()==='Retest'&&explain().includes('No complete minute'),'late conflict revokes evidence');
 fixture();state.history[60].at(-2).v=125;paint();
 ok(title()==='Retest','candle and tape volume conflict');
 fixture();state.history[60].at(-2).msiFinal=false;paint();
 ok(title()==='Swing check'&&!valid(timeframeReading(state.model.tf.at(-1),clock,state.model)),'a full trade minute cannot bypass a pending exchange close');
 fixture();state.history[60].at(-2).msiFinal=false;state.history[60].at(-2).v=125;paint();
 ok(title()==='Swing check','partial live volume blocks unverified close');
 fixture();state.history[60][2].msiFinal=false;paint();
 ok(title()==='Break held','verified recent series after old issue');
 fixture();state.history[60].at(-3).h=0;paint();
 ok(title()==='Swing check','malformed high');
 fixture();paint();document.hidden=true;msiPaint();ok(title()==='Swing check'&&marker.hidden,'app hidden');document.hidden=false;
 fixture('hold',1,1800);state.history[900].at(-3).msiFinal=false;state.flowSince=clock;paint();ok(title()==='Swing check','missing first part in 30m');
 fixture('hold',1,14400);state.history[3600].at(-4).msiFinal=false;state.flowSince=clock;paint();ok(title()==='Swing check','missing middle part in 4h');
 return {checks,results};
}
 const result=runUiTests();
 console.log(result.checks+' checks, '+result.results.length+' failed');
 if(result.results.length)throw Error(result.results.join('\n'));
}
vm.runInNewContext('Date.now=()=>Date.UTC(2026,11,17)+4000;\n'+start+'\n'+structureFns+'\n'+buttons+'\n('+run.toString()+')();',env,{timeout:30000,filename:'offline-tests.js'});
