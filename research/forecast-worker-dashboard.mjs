// Dashboard bundle: research forecast-ledger.mjs storage portion + forecast-worker.mjs. Paper-only.
// Paper research only. Times are UTC epoch milliseconds; no trading or networking.
const HORIZONS = Object.freeze([5,3,1]);
const WINDOW_MS = 10_000;
const MAX_AGE_MS = 6_000;
const finite = Number.isFinite;
const positive = x => finite(x) && x > 0;
const prob = x => finite(x) && x >= 0 && x <= 1;
const ms = x => Number.isSafeInteger(x) && x > 0;
const key = (scope,id,close,horizon) => JSON.stringify([scope,id,close,horizon]);
const scoped = row => JSON.stringify([row.scope,row.id,row.closeMs]);
const isScope = s => s === "exchange_proxy" || s === "kalshi_official";
const directions = ["up","down"];

function buildSnapshot({contract:c,horizon,nowMs,quote:q={},forecast:f={}}){
  if (!c || !isScope(c.scope) || typeof c.id !== "string" || !c.id.trim() ||
      !ms(c.closeMs) || !positive(c.target) || !HORIZONS.includes(horizon) || !ms(nowMs))
    throw new TypeError("invalid contract or checkpoint");
  const dueMs = c.closeMs - horizon*60_000;
  // Late jobs cannot backdate a forecast or write a substitute checkpoint.
  if(nowMs < dueMs-WINDOW_MS || nowMs > dueMs || nowMs >= c.closeMs) return null;
  const age = ms(q.atMs) ? nowMs-q.atMs : null;
  const fresh = age !== null && age >= 0 && age <= MAX_AGE_MS && positive(q.price);
  const flowAge = ms(q.flowAtMs) ? nowMs-q.flowAtMs : null;
  const flowValid = flowAge !== null && flowAge >= 0 && flowAge <= MAX_AGE_MS &&
    prob(q.buy) && prob(q.sell) && Math.abs(q.buy+q.sell-1)<1e-6;
  const legitimate = q.connected === true && fresh;
  const timelyForecast = ms(f.atMs) && f.atMs <= nowMs && nowMs-f.atMs <= MAX_AGE_MS;
  const reasons = [];
  if(q.connected !== true) reasons.push("FEED_DISCONNECTED");
  if(!fresh) reasons.push("QUOTE_STALE_MISSING_OR_FUTURE");
  if(!flowValid) reasons.push("FLOW_STALE_MISSING_OR_INVALID");
  if(!timelyForecast || !prob(f.probUp) || typeof f.version !== "string" || !f.version.trim()) reasons.push("MODEL_UNAVAILABLE");
  if(f.noSignal === true) reasons.push(typeof f.reason === "string" && f.reason.trim() ? f.reason : "MODEL_NO_SIGNAL");
  const usable = reasons.length === 0;
  const warning = usable && directions.includes(f.warning)
    ? f.warning : null;
  return {
    key:key(c.scope,c.id,c.closeMs,horizon), scope:c.scope,id:c.id,closeMs:c.closeMs,target:c.target,
    horizon,dueMs,observedMs:nowMs,quoteMs:ms(q.atMs)&&q.atMs<=nowMs?q.atMs:null,quoteAgeMs:age,
    price:legitimate?q.price:null,distance:legitimate?q.price-c.target:null,
    distanceBps:legitimate?10_000*(q.price/c.target-1):null,
    buy:flowValid&&q.connected===true?q.buy:null,sell:flowValid&&q.connected===true?q.sell:null,flowAgeMs:flowAge,
    probUp:usable?f.probUp:null,probDown:usable?1-f.probUp:null,modelVersion:typeof f.version==="string"?f.version:null,
    warning,noSignal:!usable,reasons,
    targetSide:legitimate?(q.price>c.target?1:q.price<c.target?0:null):null
  };
}

const ledgerSchema = `
CREATE TABLE IF NOT EXISTS forecasts (
  checkpoint_key TEXT PRIMARY KEY, scope TEXT NOT NULL, market_id TEXT NOT NULL,
  close_ms INTEGER NOT NULL, horizon INTEGER NOT NULL CHECK(horizon IN (5,3,1)),
  observed_ms INTEGER NOT NULL CHECK(observed_ms < close_ms),
  row_json TEXT NOT NULL, UNIQUE(scope,market_id,close_ms,horizon)
);
CREATE TRIGGER IF NOT EXISTS forecasts_no_update BEFORE UPDATE ON forecasts
BEGIN SELECT RAISE(ABORT,'forecast ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS forecasts_no_delete BEFORE DELETE ON forecasts
BEGIN SELECT RAISE(ABORT,'forecast ledger is append-only'); END;
`;
async function appendSnapshot(db,row){
  if(row === null) return false;
  if(!row || !isScope(row.scope) || !HORIZONS.includes(row.horizon) || !ms(row.closeMs)||
     !ms(row.observedMs) || !positive(row.target) ||
     row.observedMs < row.closeMs-row.horizon*60_000-WINDOW_MS ||
     row.observedMs > row.closeMs-row.horizon*60_000 ||
     row.key !== key(row.scope,row.id,row.closeMs,row.horizon)) throw new TypeError("invalid snapshot");
  const result = await db.prepare(
    "INSERT INTO forecasts (checkpoint_key,scope,market_id,close_ms,horizon,observed_ms,row_json) VALUES (?,?,?,?,?,?,?) ON CONFLICT(checkpoint_key) DO NOTHING"
  ).bind(row.key,row.scope,row.id,row.closeMs,row.horizon,row.observedMs,JSON.stringify(row)).run();
  return result?.meta?.changes === 1;
}


const MIN=60_000, ROUND=15*MIN, URL="https://api.exchange.coinbase.com/products/XRP-USD/trades?limit=500";
function plan(scheduledMs){
  if(!Number.isSafeInteger(scheduledMs)||scheduledMs%MIN) throw new TypeError("invalid minute");
  const dueMs=scheduledMs+MIN;
  const closeMs=(Math.floor(dueMs/ROUND)+1)*ROUND;
  return {dueMs,closeMs,openMs:closeMs-ROUND,horizon:(closeMs-dueMs)/MIN};
}
function parseTape(raw, receivedMs){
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

async function collect(scheduledMs,env,{clock=Date.now,wait=sleep,fetcher=fetch}={}){
  const s=plan(scheduledMs),db=env.LEDGER,checkpoint=[5,3,1].includes(s.horizon);
  if(!db) throw new Error("D1 LEDGER binding unavailable");
  const attempt=(lane,id,status)=>run(db,"INSERT INTO attempts VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",s.dueMs,lane,id,s.horizon,clock(),status);
  if(clock()>s.dueMs){if(checkpoint) await attempt("scheduler","","MISSED_CUTOFF");return}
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
      await appendSnapshot(db,row);
      await attempt(c.scope,c.id,clock()<=s.dueMs?"RECORDED_NO_SIGNAL":"WRITE_FINISHED_AFTER_CUTOFF");
    }
  }
  // Useful for evaluating price paths, never treated as a retroactive forecast.
  if(tape) await run(db,"INSERT INTO tape_batches VALUES (?,?,?,?) ON CONFLICT DO NOTHING",
    s.dueMs,receivedMs,Number(tape.contiguous),JSON.stringify(tape.trades));
  // Bound raw storage row count; forecasts and attempts are never pruned.
  if(s.dueMs%ROUND===0) await run(db,"DELETE FROM tape_batches WHERE minute_ms<?",s.dueMs-7*24*60*MIN);
}
export default {fetch(){return new Response(null,{status:404})},scheduled(controller,env,ctx){ctx.waitUntil(collect(controller.scheduledTime,env));}};
