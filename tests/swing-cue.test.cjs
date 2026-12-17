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
const env={document,window:{devicePixelRatio:2,localStorage:{getItem(){return null;}}},console};
const start=source.slice(0,source.indexOf('function bookRows('));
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
  const proof={buy:s>0?70:30,sell:s>0?30:70,total:100,n:5};
  const read=(kind,d=proof)=>{const rows=sample(kind,s),open=rows.pop();return readSwingTest(rows,pivots(rows),open,d);};
  const cases={faded:s>0?'Back below':'Back above',test:'Testing '+(s>0?'resistance':'support'),first:'Closed '+(s>0?'above':'below'),risk:'Break at risk',retesting:'Retesting',hold:'Break held',wick:'Wick only',fail:'Break failed',laterFail:'Break failed',same:'Retest',none:'Still '+(s>0?'above':'below'),deadline:'Break held',wickRetest:'Break held',newPivot:'Break held',backAtRisk:'Break at risk'};
  for(const [kind,want] of Object.entries(cases)){
   const r=read(kind);assert(r.title===want&&r.price===anchor,[s,kind,want,JSON.stringify(r)].join(' '));
  }
  assert(read('past').title!=='Break failed','outside tracking window');
  assert(read('hold',null).title==='Retest','no volume');
  assert(read('hold',{buy:50,sell:50,total:100}).title==='Retest','even flow');
  assert(read('hold',{buy:proof.sell,sell:proof.buy,total:100}).title==='Retest','opposition');
  assert(read('hold',{buy:0,sell:0,total:0}).title==='Retest','zero flow');
 }
}
// No network. Supply deterministic native candle histories and trade messages.
function fixture(kind='hold',s=1,sec=60,volume='ok'){
 const rows=sample(kind,s,sec),unit=sec===1800?900:sec===14400?3600:sec,count=sec/unit;
 const base=rows.flatMap(b=>Array.from({length:b.msiFinal?count:1},(_,i)=>({...b,t:b.t+unit*1000*i,v:b.v})));
 Object.assign(state,{mode:'live',wsOpen:true,spot:rows.at(-1).c,spotTime:clock-10,flowHeartbeat:clock,flowSince:clock-300000,chartTF:sec,historyTime:clock,history:{[unit]:base},trades:[]});
 if(unit!==60)state.history[60]=sample('watch',s);
 pressureDisconnect(true);
 const high=s>0?'sell':'buy',low=s>0?'buy':'sell';
 const trade=(id,dt,side,size)=>pressureStore({trade_id:id,price:anchor,size,side,time:new Date(fixedEnd+dt).toISOString()});
 trade(1,-61000,high,100);
 trade(2,-60000,high,20);
 if(volume!=='gap')trade(3,-48000,high,20);
 trade(4,-35000,low,30);
 trade(5,-12000,high,10);
 trade(6,-6000,high,20);
 trade(7,0,low,800);
 trade(8,3500,low,100);
 if(volume==='conflict')trade(4,-35000,high,80);
 pressureMark({time:new Date(clock-100).toISOString(),last_trade_id:8},clock);
 state.model=model();
 return rows;
}
// Compare the same verified close in the chart cue, timeframe row and history.
function testUpdates(ok){
 const read=(kind,s,proof)=>{
  const rows=sample(kind,s),open=rows.pop();
  return readSwingTest(rows,pivots(rows),open,proof);
 };
 const evidence=(s,share,n=5)=>({total:100,n,buy:s>0?share:100-share,sell:s>0?100-share:share,g:state.generation,epoch:pressureEpoch});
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
   cueMinutes.set(origin,evidence(s,66,9));
   cueMinutes.set(origin+sec*1000,evidence(s,69,8));
   const history=n=>collectBreaks(ev(seq.slice(0,n))).find(e=>e.level===anchor&&e.side===s);
   const first=history(33),held=history(34),last=history(36);
   ok(first?.at===origin&&first?.state==='Awaiting retest'&&first?.steps.length===0,label+' break alone');
   ok(held?.at===origin&&held?.steps.length===1&&held?.state==='Break held',label+' held after retest');
   ok(last?.at===origin&&last?.state==='Break failed'&&last?.failedAt===fixedEnd,label+' failure stays tied to first break');
   ok(last?.steps[0].proof.n===8&&last?.steps[0].label.includes('Break held')&&last?.proof?.n===9,label+' held evidence survives later failure');
   ok(!last?.steps.at(-1)?.proof&&last?.complete,label+' no backfilled volume on failure');
   ok(!collectBreaks(ev(sample('wick',s,sec).slice(0,-1))).some(e=>e.level===anchor&&e.side===s),label+' wick excluded');
   ok(collectBreaks(ev(sample('past',s,sec).slice(0,-1))).every(e=>e.level!==anchor||!e.failedAt),label+' failure window stops at three');
   cueMinutes.set(origin+sec*1000,evidence(s,50.1,10));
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

function runUiTests(){
 const results=[],ok=(v,msg)=>{if(!v)results.push(msg);checks++};
 let checks=0;
 const title=()=>$('levelCue').querySelector('b').textContent;
 const explain=()=>$('levelCue').querySelector('.cueDetail').textContent;
 const marker=document.querySelector('.cueMark');
 const paint=()=>{state.model=model();msiPaint();draw(state.model)};
 testLogic(ok);testUpdates(ok);
 for(const [label,sec] of frames){
  for(const s of [1,-1]){
   fixture('hold',s,sec);paint();
   ok(title()==='Break held',label+' held '+s+' '+$('levelCue').innerText);
   ok(!marker.hidden&&parseFloat(marker.style.top)>0,label+' marker');
   ok(explain().includes(s>0?'70.0%':'30.0%')&&explain().includes('Current 60s volume'),label+' historical vs current');
   ok(pressureSnapshot(clock).buy>pressureSnapshot(clock).sell?s<0:s>0,label+' pressure flipped after closed retest');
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
vm.runInNewContext('Date.now=()=>Date.UTC(2026,11,17)+4000;\n'+start+'\n'+buttons+'\n('+run.toString()+')();',env,{timeout:30000,filename:'offline-tests.js'});
