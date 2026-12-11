import {buildSnapshot,persistCheckpoint,appendCallTransition} from "./forecast-ledger.mjs";

const MIN=60_000, ROUND=15*MIN, URL="https://api.exchange.coinbase.com/products/XRP-USD/trades?limit=500";
export function plan(scheduledMs){
  if(!Number.isSafeInteger(scheduledMs)||scheduledMs%MIN) throw new TypeError("invalid minute");
  const dueMs=scheduledMs+MIN;
  const closeMs=(Math.floor(dueMs/ROUND)+1)*ROUND;
  return {dueMs,closeMs,openMs:closeMs-ROUND,horizon:(closeMs-dueMs)/MIN};
}
export function parseTape(raw, receivedMs){
  if(!Array.isArray(raw)||raw.length===0||raw.length>500) throw new TypeError("invalid Coinbase response");
  const trades=raw.map(r=>{
    const id=r.trade_id,t=Date.parse(r.time),p=Number(r.price),v=Number(r.size);
    if(!Number.isSafeInteger(id)||!Number.isFinite(t)||!(p>0&&Number.isFinite(p))||
       !(v>0&&Number.isFinite(v))||!["buy","sell"].includes(r.side)) throw new TypeError("invalid trade");
    return {id,t,p,v,buy:r.side==="sell"};
  }).filter(r=>r.t<=receivedMs).sort((a,b)=>a.id-b.id);
  const contiguous=trades.length>0&&trades.every((r,i)=>!i||(r.id===trades[i-1].id+1&&r.t>=trades[i-1].t));
  const head=trades.at(-1);
  const window=trades.filter(r=>r.t>=receivedMs-MIN);
  const complete=contiguous&&trades[0].t<=receivedMs-MIN;
  let v=0,b=0;
  for(const r of window){v+=r.v;if(r.buy)b+=r.v}
  const share=complete&&v>0?b/v:null;
  return {contiguous,trades:trades.filter(r=>r.t>=receivedMs-75_000),
    quote:{connected:!!head,atMs:head?.t,price:head?.p,
      flowAtMs:share===null?null:head.t,buy:share,sell:share===null?null:1-share}};
}
const run=(db,sql,...args)=>db.prepare(sql).bind(...args).run();
const first=(db,sql,...args)=>db.prepare(sql).bind(...args).first();
const all=async(db,sql,...args)=>(await db.prepare(sql).bind(...args).all()).results;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

export async function collect(scheduledMs,env,{clock=Date.now,wait=sleep,fetcher=null}={}){
  const s=plan(scheduledMs),db=env.LEDGER,checkpoint=[5,3,1].includes(s.horizon);
  if(!db) throw new Error("D1 LEDGER binding unavailable");
  const attempt=async(lane,id,status)=>{
    const started=clock();
    const saved=await run(db,"INSERT INTO attempts VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",s.dueMs,lane,id,s.horizon,started,status);
    const acknowledged=clock();
    if(saved?.success!==true||saved.meta?.changes!==1||!Number.isSafeInteger(started)||!Number.isSafeInteger(acknowledged)||acknowledged<started)return;
    const evidence=await run(db,"INSERT INTO attempt_acknowledgments VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      s.dueMs,lane,id,started,acknowledged,status);
    if(evidence?.success!==true||evidence.meta?.changes!==1)throw new Error("Attempt acknowledgment was not saved");
  };
  // A single opt-in 10-minute timing probe. Never reaches a market adapter or the forecast schema.
  if(s.horizon===10 && env.CLOCK_ONLY_TEN_MINUTE_DUE_MS===String(s.dueMs)){
    await attempt("clock_test_10","",clock()>s.dueMs?"MISSED_CUTOFF":"NO_SIGNAL_CLOCK_TEST_ONLY");
    return;
  }
  if(clock()>s.dueMs){if(checkpoint) await attempt("scheduler","","MISSED_CUTOFF");return}
  // Live venue collection is disabled until a rights-approved adapter is explicitly reviewed and wired.
  // Fixture tests may inject isolated traffic; the scheduled entrypoint has no adapter.
  if(typeof fetcher!=="function"){if(checkpoint)await attempt("scheduler","","NO_SIGNAL_APPROVED_ADAPTER_REQUIRED");return}
  if(clock()<s.dueMs-8_000) await wait(s.dueMs-8_000-clock());
  if(clock()>s.dueMs){if(checkpoint) await attempt("scheduler","","MISSED_CUTOFF");return}
  let tape=null, receivedMs;
  try{
    const r=await fetcher(URL,{headers:{accept:"application/json"},signal:AbortSignal.timeout(4500)});
    if(!r.ok) throw new Error("feed returned HTTP "+r.status);
    const data=await r.json();receivedMs=clock();
    tape=parseTape(data,receivedMs);
  }catch(e){receivedMs=clock();console.warn("Coinbase capture unavailable",e?.name)}
  // Tentative opening target: first observed Coinbase trade at or after the UTC round boundary.
  // A valid tape straddles the boundary without a trade-ID gap. Never take a later quote as opening.
  if(tape?.contiguous && receivedMs<=s.dueMs && tape.trades[0]?.t<s.openMs){
    const a=tape.trades.find(r=>r.t>=s.openMs);
    if(a&&a.t<=s.openMs+10_000)
      await run(db,"INSERT INTO proxy_targets VALUES (?,?,?) ON CONFLICT DO NOTHING",s.closeMs,a.p,receivedMs);
  }
  // Resolve only our explicit Coinbase proxy: last trade strictly before close.
  // Require observed trades on both sides of the boundary and a gap-free batch.
  if(tape?.contiguous && tape.trades[0]?.t<s.openMs && tape.trades.at(-1)?.t>=s.openMs){
    const x=tape.trades.findLast(r=>r.t<s.openMs);
    const opened=await first(db,"SELECT target FROM proxy_targets WHERE close_ms=?",s.openMs);
    if(opened && x && x.t>=s.openMs-10_000 && x.p!==opened.target){
      await run(db,"INSERT INTO proxy_outcomes VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
        s.openMs,opened.target,x.p,x.t,receivedMs,Number(x.p>opened.target));
    }
  }
  if(checkpoint){
    const proxy={id:"CB-XRP-USD-"+s.closeMs,scope:"exchange_proxy",closeMs:s.closeMs,
      target:(await first(db,"SELECT target FROM proxy_targets WHERE close_ms=? AND seen_ms<=?",s.closeMs,s.dueMs))?.target};
    const official=await all(db,"SELECT ticker AS id,close_ms AS closeMs,target FROM official_inputs WHERE close_ms=? AND seen_ms<=? AND seen_ms<close_ms",s.closeMs,s.dueMs);
    if(!official.length) await attempt("kalshi_official","","NO_SIGNAL_MISSING_PRE_CLOSE_CONTRACT");
    for(const c of [proxy,...official.map(x=>({...x,scope:"kalshi_official"}))]){
      if(!(c.target>0)){await attempt(c.scope,c.id,"NO_SIGNAL_MISSING_TARGET");continue}
      const nowMs=clock();
      const row=buildSnapshot({contract:c,horizon:s.horizon,nowMs,quote:tape?.quote,
        forecast:{noSignal:true,reason:"SERVER_ORACLE_NOT_PARITY_TESTED"}});
      if(!row){await attempt(c.scope,c.id,"MISSED_CUTOFF");continue}
      const persisted=await persistCheckpoint(db,row,clock);
      if(persisted.receipt)await appendCallTransition(db,row,persisted.receipt);
      await attempt(c.scope,c.id,persisted.status==="COMMITTED"?"RECORDED_NO_SIGNAL":persisted.status);
    }
  }
  // Useful for evaluating price paths, never treated as a retroactive forecast.
  if(tape) await run(db,"INSERT INTO tape_batches VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
    s.dueMs,receivedMs,Number(tape.contiguous),JSON.stringify(tape.trades));
  // Bound raw storage row count; forecasts and attempts are never pruned.
  if(s.dueMs%ROUND===0) await run(db,"DELETE FROM tape_batches WHERE minute_ms<?",s.dueMs-7*24*60*MIN);
}
export default {scheduled(controller,env,ctx){ctx.waitUntil(collect(controller.scheduledTime,env));}};
