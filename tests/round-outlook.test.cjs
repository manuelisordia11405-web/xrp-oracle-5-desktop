// Run from the repository root with node tests/round-outlook.test.cjs.
// Uses the deployed trade, timing and outlook functions with a controlled clock.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||'terminal-mobile.html','utf8').split('<script>')[1].split('</script>')[0];
new vm.Script(source);
const core=source.slice(0,source.indexOf('function bookRows('));
const logic=source.split('(function roundOutlook(){')[1].split('const box=document.createElement')[0];
const nodes=new Map(),store=new Map();
const document={hidden:false,createElement(){return {style:{},append(){},setAttribute(){},querySelectorAll(){return [];}};},
 addEventListener(){},getElementById(id){
 if(!nodes.has(id))nodes.set(id,{style:{setProperty(){}},dataset:{},parentElement:{style:{},append(){},before(){}},
 setAttribute(k,v){this[k]=v;},querySelectorAll(){return [];},replaceChildren(){}});
 return nodes.get(id);
}};
let count=0;
const env={document,window:{localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)}},
 ok:(cond,why)=>{assert.ok(cond,why);count++;},console};
function test(){
 const close=Date.UTC(2026,11,18,20,30),start=close-60000,c={close,open:close-900000,target:.76,appliedAt:close-780000};
 let t=close-600000;
 Date.now=()=>t;
 const eq=(x,y)=>Math.abs(x-y)<1e-10;
 // Exactly one print per second by default, verified by a real heartbeat.
 function prepare(side,left=600000,opts={}){
  t=close-left;
  const end=t-(opts.lag||0),spot=c.target+side*.002;
  state.wsOpen=true;state.mode='live';document.hidden=false;state.flowHeartbeat=t;
  state.spotTime=end;state.spot=spot;msiRisk=null;
  state.history={};pressureDisconnect(true);
  for(const sec of [60,300]){
   const at=Math.floor(t/(sec*1000))*sec*1000;
   state.history[sec]=[{t:at-sec*1000,o:spot,c:spot,l:spot,h:spot,v:10,msiFinal:true}];
  }
  state.model={a:state.history[60],m:{score:side*.5},sigma:.0006,historyFresh:true,tf:[{sec:300,m:{score:side*.54}}]};
  for(let i=0;i<=61;i++){
   if(opts.gap===i)continue;
   const dir=(opts.flip&&i>46)?-side:side;
   const buy=(i%5!==0)===(dir>0),p=opts.flat?spot:spot+(i-61)*side*.000003;
   pressureStore({trade_id:i+100,time:new Date(end-(61-i)*1000).toISOString(),side:buy?'sell':'buy',price:p,size:i===60&&opts.heavy?900:2});
  }
  pressureMark({time:new Date(end).toISOString(),last_trade_id:161},t);
  return pressureSnapshot(t);
 }
 for(const s of [-1,1]){
  for(const left of [900000,601000,600000,599999,301000,300000,299999,60001,60000,59000,15000,1000,1]){
   const d=prepare(s,left),v=outlook(t,c,d);
   ok(v.s===s&&v.ready,'matching direction '+s+' at '+left+' '+JSON.stringify(v));
   ok(!!v.minute===(left<=60000),'final minute timing');
   ok(d.total===120&&d.n===60,'previous trade excluded from volume');
   if(v.minute)ok(v.minute.left===Math.ceil(left/1000),'samples left');
  }
  let d=prepare(s);
  state.model.tf[0].m.score=-s;
  ok(outlook(t,c,d).s===s,'early reading independent of 5m');
  state.model.m.score=-s;
  ok(outlook(t,c,d).s===0,'opposing 1m');
  d=prepare(s,300000);state.model.tf[0].m.score=-s;
  ok(outlook(t,c,d).s===0,'opposing 5m');
  state.history[300][0].msiFinal=false;
  ok(!outlook(t,c,d).ready,'5m close pending');
  d=prepare(s);state.history[60][0].msiFinal=false;
  ok(!outlook(t,c,d).ready,'1m close pending');
  d=prepare(s);state.model.sigma=.009;
  ok(outlook(t,c,d).label==='Too close','volatility buffer');
  d=prepare(s);msiRisk={at:t,watch:{side:s,status:'developing'}};
  ok(outlook(t,c,d).label==='Reversal risk','reversal blocks lean');
  msiRisk.watch.status='false';ok(outlook(t,c,d).s===s,'expired warning');
  for(const left of [600000,300000,35000]){
   d=prepare(s,left,{heavy:true});ok(!outlook(t,c,d).s,'one trade');
   d=prepare(s,left,{flat:true});ok(!outlook(t,c,d).s,'flat price');
   d=prepare(s,left,{flip:true});ok(!outlook(t,c,d).s,'15s conflict');
   d=prepare(s,left,{gap:22});ok(!outlook(t,c,d).ready,'incomplete minute');
   d=prepare(s,left);state.spot=c.target-s*.002;
   ok(!outlook(t,c,d).ready,'price crossed before heartbeat');
   d=prepare(s,left);ok(!outlook(t,{...c,target:state.spot},d).s,'at target');
   ok(!outlook(t,{...c,target:state.spot+s*.0001},d).s,'near target');
   state.wsOpen=false;ok(!outlook(t,c,d).ready,'no websocket');
   state.wsOpen=true;document.hidden=true;ok(!outlook(t,c,d).ready,'hidden');
   document.hidden=false;state.mode='demo';ok(!outlook(t,c,d).ready,'demo');
   state.mode='live';replayClock=t;ok(!outlook(t,c,d).ready,'replay');replayClock=null;
   ok(!outlook(t+6001,c,d).ready,'stale trades');
  }
  d=prepare(s,0);ok(!outlook(t,c,d).ready,'expired');
  d=prepare(s,60000,{lag:1000});ok(!outlook(t,c,d).ready,'prior heartbeat');
  d=prepare(s,5000,{lag:2600});ok(!outlook(t,c,d).ready,'delayed heartbeat');
  // Late spot crosses. Even holding at that new price cannot pull the
  // projected average across this target before the last second.
  d=prepare(s,1000);state.spot=.76-s*.002;d.prints.at(-1).p=state.spot;
  const split=outlook(t,c,d);ok(split.label==='Split'&&!split.s,'conflict between average and spot');
  ok(Math.sign(split.minute.flat-c.target)===s,'implied average');
 }
 // Known values at all 60 boundaries, both sides of the target.
 for(const s of [-1,1])for(let i=0;i<=59;i++){
  const p=.76+s*.0004;
  const prints=Array.from({length:i+1},(_,j)=>({t:start+1000*j,p:j===i?.76:p}));
  const x=closingMinute({at:start+1000*i,prints,status:'ready'},c);
  ok(x.elapsed===i&&x.left===60-i&&x.have===i,'clock '+i);
  ok(i===0?x.avg===null:eq(x.avg,p),'use the price before boundary '+i);
  ok(eq(x.need*x.left+p*i,60*c.target),'required average '+i);
  ok(eq(x.flat,(p*i+.76*(60-i))/60),'flat continuation '+i);
 }
 const m={at:start+59000,prints:[{t:start+2000,p:.7601}],status:'ready',prior:{p:.7599,t:start-1000}};
 let x=closingMinute(m,c);ok(x.have===7&&!('need' in x),'gap withholds required price');
 m.at=start+1000;x=closingMinute(m,c);ok(x.have===1&&eq(x.avg,.7599),'previous fresh price');
 m.prior.t=start-4001;ok(!closingMinute(m,c).have,'stale sample withheld');
 m.at=close;ok(!closingMinute(m,c),'close excluded');
 m.at=start-1;ok(!closingMinute(m,c),'before final minute');
 // A point is never rewritten, fabricated from late readings, or carried to another target.
 for(const h of checkpoints){
  const due=close-h*1000;
  let d=prepare(1,h*1000),v=outlook(t,c,d),r={key:c.close+'|'+c.target,points:{}};
  const save=(at,seen,view=v,contract=c,data=d)=>recordPoint(r,contract,at,seen,data,view);
  const status=()=>pointStatus(r,c,due,h,c.open).label;
  ok(pointStatus(r,c,due-1,h,c.open).label==='Upcoming','prior');
  save(t-1,c.open);save(t,c.open,{...v,ready:false});save(t,t+1);save(t,c.open,v,{...c,appliedAt:t+1});
  save(t,c.open,v,c,{...d,at:t-1});save(t+10000,c.open);
  ok(!r.points[h]&&status()==='Checking','not scored early, invalid or late');
  ok(pointStatus(r,c,due+10000,h,c.open).label==='Missed','missed boundary');
  document.hidden=true;save(t,c.open);document.hidden=false;ok(!r.points[h],'no capture when hidden');
  save(t,c.open,{...v,label:'Mixed',s:0});save(t+1000,c.open);
  ok(status()==='Mixed'&&r.points[h].t===due,'first inconclusive result stays fixed');
  ok(getRound(c).points[h].label==='Mixed','reload retains original');
  ok(!getRound({...c,target:c.target+.01}).points[h],'different target');
  ok(!getRound({...c,close:close+900000}).points[h],'different close');
  r.points={};save(t+9999,c.open,v,c,{...d,at:t+9600});
  ok(status()==='UP lean'&&r.points[h].t===due+9999,'last eligible tick with actual timestamp');
 }
 window.localStorage.getItem=()=>{throw Error('disabled')};window.localStorage.setItem=()=>{throw Error('disabled')};
 let r=getRound(c);ok(!r.saved,'storage denied');
 const d=prepare(-1,60000);recordPoint(r,c,t,c.open,d,outlook(t,c,d));
 ok(r.points[60].s===-1&&!r.saved,'memory fallback');
}
vm.runInNewContext(core+'\n'+logic+'\n('+test.toString()+')()',env,{timeout:15000});
console.log(count+' round checks passed');
