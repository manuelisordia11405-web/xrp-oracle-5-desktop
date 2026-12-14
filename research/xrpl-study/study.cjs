'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pairs,read}=require('./fills.cjs');
const {promisify}=require('node:util'), run=promisify(require('node:child_process').execFile);
const QR='https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=xrp&metrics=ReferenceRateUSD&frequency=1s&limit_per_asset=7&paging_from=end';
const MODEL='xrpl-fade-v1-subset', DAY=86400000, H=[30,60,180,300];
const side=(r,eps=.0001)=>r>=eps?'UP':r<=-eps?'DOWN':'FLAT';
const fade=(a,b,past)=>{
 if(a.n<4||b.n<4||!past)return null;
 if(past==='DOWN'&&a.sell>=.65&&a.sell-b.sell>=.15)return 'UP';
 if(past==='UP'&&a.sell<=.35&&b.sell-a.sell>=.15)return 'DOWN';
 return null;
};
function volume(a){const s=a.reduce((z,x)=>z+(x.side==='sell'?x.quantity:0),0),v=a.reduce((z,x)=>z+x.quantity,0);return {n:a.length,v,sell:v>0?s/v:null,vwap:v>0?a.reduce((z,x)=>z+x.quote,0)/v:null};}
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function chain(prev,body){return digest(prev+'\n'+JSON.stringify(body));}
function validRef(row,t){const at=Date.parse(row?.time),p=typeof row?.ReferenceRateUSD==='string'&&/^\d+(?:\.\d+)?$/.test(row.ReferenceRateUSD)?Number(row.ReferenceRateUSD):NaN;return row?.asset==='xrp'&&Number.isFinite(at)&&p>0&&Number.isFinite(p)&&at<=t+1000&&t-at<20000?{at,p,received:t}:null;}
if(require.main!==module){module.exports={side,fade,volume,chain,validRef};}else {
const dir=path.resolve(process.argv[2]||'.'), data=path.join(dir,'research-events.ndjson'), lock=path.join(dir,'collector.pid'), config=path.join(dir,'study.json');
function touch(v){const t=path.join(dir,'status.tmp');fs.writeFileSync(t,JSON.stringify(v)+'\n',{mode:0o600});fs.renameSync(t,path.join(dir,'status.json'));}
const token=crypto.randomUUID();const fdlock=fs.openSync(lock,'wx',0o600);fs.writeFileSync(fdlock,token);fs.closeSync(fdlock);
const owns=()=>{try{return fs.readFileSync(lock,'utf8')===token;}catch{return false;}};
let cfg;
try{cfg=JSON.parse(fs.readFileSync(config));}catch(e){
 if(e.code!=='ENOENT')throw e;
 const start=Date.now();cfg={start,end:start+DAY,model:MODEL,pairs:Object.keys(pairs),mode:'private noncommercial observational research, not Kalshi or trading'};
 fs.writeFileSync(config,JSON.stringify(cfg)+'\n',{flag:'wx',mode:0o600});
}
const tmp=fs.existsSync(data)?fs.readFileSync(data,'utf8'):'',lastLine=tmp.trim().split('\n').at(-1);
if(tmp&&!tmp.endsWith('\n'))throw Error('Partial ledger line; manual validation required before restart.');
let hash=lastLine?JSON.parse(lastLine).hash:'0'.repeat(64);
const fd=fs.openSync(data,'a',0o600);
let x=[],ref=[],pending=new Map(),seen=new Map(),rs=new Set(),closed=false, socket=null, nextWS=0, nextHTTP=0,query=false, retry=0, sid=0;
let connSince=null,lastLedger=0,lastLedgerReceived=0,lastCheck=0,rounds=0,nextMinute=Math.ceil(Date.now()/60000)*60000, timer;
function emit(type,v){if(!owns())process.exit(91);const body={t:Date.now(),type,...v}; const next=chain(hash,body);fs.appendFileSync(fd,JSON.stringify({...body,prev:hash,hash:next})+'\n');hash=next;return body;}
function flush(){fs.fsyncSync(fd);}
function clean(signal){if(closed)return;closed=true;clearInterval(timer);try{socket?.close();}catch{}emit('stop',{signal});flush();touch({status:'stopped',signal,pid:process.pid,now:Date.now(),...cfg,hash});fs.closeSync(fd);fs.unlinkSync(lock);process.exit(0);}
process.on('SIGTERM',()=>clean('SIGTERM'));process.on('SIGINT',()=>clean('SIGINT'));
if(tmp){
 const old=new Map(), done=new Set(), decisions=new Set();
 for(const line of tmp.trim().split('\n')){const r=JSON.parse(line);if(r.type==='decision'){old.set(r.id,r);decisions.add(r.id);} if(r.type==='outcome')done.add(r.id);}
 for(const [id,r] of old)if(!done.has(id)){if(r.due>=Date.now()-12000)pending.set(id,r);else emit('outcome',{id,due:r.due,status:'missing_after_interruption'});}
}
emit('start_or_resume',{pid:process.pid,config:cfg,node:process.version});flush();
function disconnect(reason){if(!socket)return;const w=socket;socket=null;connSince=null;lastLedger=0;lastLedgerReceived=0;nextWS=Date.now()+Math.min(180000,15000*2**Math.min(4,retry++));emit('ledger_connection',{state:'down',reason,nextWS});try{w.close();}catch{}}
function connect(){if(socket||Date.now()<nextWS||Date.now()>=cfg.end)return;
 const w=new WebSocket('wss://xrplcluster.com/'), attempt=++sid; socket=w;lastLedgerReceived=Date.now();
 w.onopen=()=>{if(w!==socket)return;w.send(JSON.stringify({command:'subscribe',id:'study',api_version:2,streams:['ledger'],books:Object.values(pairs).map(q=>({taker_gets:{currency:'XRP'},taker_pays:q,both:true}))}));};
 w.onerror=()=>{if(w===socket)disconnect('socket_error');};w.onclose=()=>{if(w===socket)disconnect('remote_close');};
 w.onmessage=e=>{if(w!==socket||closed)return;const rx=Date.now();let m;try{m=JSON.parse(e.data);}catch{return;}
 if(m.id==='study'){if(m.status!=='success'){disconnect('subscribe_'+(m.error||'failed'));return;}connSince=rx;emit('ledger_connection',{state:'up',attempt});return;}
 if(!connSince)return;
 if(m.type==='ledgerClosed'&&Number.isSafeInteger(m.ledger_index)&&m.ledger_index>lastLedger){
   const i=m.ledger_index;
   if(lastLedger&&i!==lastLedger+1){emit('ledger_gap',{from:lastLedger,to:i});connSince=rx;}
   lastLedger=i;lastLedgerReceived=rx;retry=0;emit('ledger',{index:i,at:(m.ledger_time+946684800)*1000,rx});return;
 }
 if(m.type!=='transaction')return;
 for(const f of read(m)){if(f.at>rx+3000||rx-f.at>18000||seen.has(f.key))continue;seen.set(f.key,rx);
    const {key,ledger,...v}=f;const v2={...v,received:rx,event:digest(key).slice(0,24)};
    x.push(v2);emit('fill',v2);}
 };
}
async function quote(now){if(query||now<nextHTTP)return;query=true;nextHTTP=now+10000;
 try{const {stdout}=await run('curl',['-sS','--max-time','8','--write-out','\\n%{http_code}',QR],{timeout:9000,maxBuffer:160000});
   const i=stdout.lastIndexOf('\n'),status=Number(stdout.slice(i+1));
   if(status===429)nextHTTP=now+60000;
   if(status!==200)throw Error('HTTP_'+status);
   const j=JSON.parse(stdout.slice(0,i)), rx=Date.now();if(closed||!owns())return;
   if(!Array.isArray(j.data)||!j.data.length||j.data.length>7)throw Error('reference_shape');
   for(const row of j.data){const v=validRef(row,rx);if(!v||rs.has(v.at))continue;rs.add(v.at);ref.push(v);emit('reference',v);}
 }catch(e){if(!closed)emit('reference_gap',{error:e.message});}
 finally{query=false;}
}
function lastAt(t,until,age){return ref.reduce((a,b)=>b.at<=t&&t-b.at<=age&&b.received<=until&&(!a||b.at>a.at)?b:a,null);}
function commit(now,bucket){if(now-bucket>2500){emit('decision_gap',{bucket,reason:'late_checkpoint'});return;}
 const anchor=lastAt(now,now,12000), prior=anchor&&lastAt(anchor.at-30000,now,12000);
 const priorDir=prior?side(Math.log(anchor.p/prior.p)):null;
 const connected=connSince&&connSince<=now-70000&&lastLedgerReceived&&now-lastLedgerReceived<18000;
 const cut=now-8000;
 for(const pair of Object.keys(pairs)){
  const own=x.filter(q=>q.pair===pair&&q.received<=now&&q.at<=cut&&q.at>cut-60000);
  const a=volume(own.filter(q=>q.at<=cut-30000)),b=volume(own.filter(q=>q.at>cut-30000));
  const forecast=connected&&anchor?fade(a,b,priorDir):null;
  const reason=!connected?'ledger_gap_or_warmup':!anchor||!prior?'reference_gap':a.n<4||b.n<4?'sparse_classified_fills':!forecast?'no_fade_pattern':null;
  for(const horizon of H){
   const id=pair+':'+bucket+':'+horizon;
   const d=emit('decision',{id,bucket,pair,horizon,created:now,due:now+horizon*1000,cut,model:MODEL,anchor:anchor?.p??null,anchorAt:anchor?.at??null,baseline:priorDir,forecast,reason,integrity:'classified_subset_not_reconciled',
    features:{earlier:a,later:b,pressureChange:a.sell===null||b.sell===null?null:b.sell-a.sell,refPrior:prior?.p??null}});
   pending.set(id,d);
  }
 }
 rounds++;flush();
}
function score(now){
 for(const [id,d] of pending){
  if(now<d.due)continue;
  if(!d.anchor){emit('outcome',{id,due:d.due,status:'missing_anchor'});pending.delete(id);continue;}
  const at=ref.reduce((a,b)=>b.at>=d.due&&b.at<=d.due+12000&&b.received>=d.due&&(!a||b.at<a.at)?b:a,null);
  if(at){emit('outcome',{id,due:d.due,status:'observed',at:at.at,received:at.received,return:Math.log(at.p/d.anchor),direction:side(Math.log(at.p/d.anchor))});pending.delete(id);}
  else if(now>d.due+27000){emit('outcome',{id,due:d.due,status:'missing_outcome'});pending.delete(id);}
 }
}
timer=setInterval(()=>{if(!owns())process.exit(91);const now=Date.now();
 if(now>=cfg.end+330000){clean('study_end');return;}
 if(socket&&now-lastLedgerReceived>25000)disconnect('validated_stream_silent');
 connect();if(now<cfg.end+325000)quote(now);score(now);
 if(now>=nextMinute&&nextMinute<cfg.end){commit(now,nextMinute);nextMinute=Math.ceil((now+1)/60000)*60000;}
 if(now-lastCheck>=15000){lastCheck=now;x=x.filter(a=>a.at>=now-180000);ref=ref.filter(a=>a.at>=now-420000);
   for(const [k,t] of seen)if(t<now-120000)seen.delete(k);rs=new Set(ref.map(r=>r.at));flush();
   touch({status:'running',pid:process.pid,now,...cfg,connection:connSince?'up':'down',lastLedger,lastRef:ref.at(-1)?.at??null,bufferedFills:x.length,pending:pending.size,newCheckpoints:rounds,hash});}
},250);
}
