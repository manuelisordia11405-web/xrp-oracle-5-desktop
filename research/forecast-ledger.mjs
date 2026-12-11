// Paper research only. Times are UTC epoch milliseconds; no trading or networking.
export const HORIZONS = Object.freeze([5,3,1]);
export const WINDOW_MS = 10_000;
export const MAX_AGE_MS = 6_000;
const finite = Number.isFinite;
const positive = x => finite(x) && x > 0;
const prob = x => finite(x) && x >= 0 && x <= 1;
const ms = x => Number.isSafeInteger(x) && x > 0;
const key = (scope,id,close,horizon) => JSON.stringify([scope,id,close,horizon]);
const scoped = row => JSON.stringify([row.scope,row.id,row.closeMs]);
const isScope = s => s === "exchange_proxy" || s === "kalshi_official";
const directions = ["up","down"];

export function buildSnapshot({contract:c,horizon,nowMs,quote:q={},forecast:f={}}){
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

export const ledgerSchema = `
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
export async function appendSnapshot(db,row){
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

// `committedMs` is sampled by the worker strictly after a confirmed fresh insert.
// Evidence is stored separately so a missing/late receipt never mutates the original row.
export function checkpointReceipt(row,committedMs){
  if(!row||!ms(committedMs)||!ms(row.dueMs)||!ms(row.observedMs)||committedMs<row.observedMs||committedMs>row.dueMs||
     row.dueMs!==row.closeMs-row.horizon*60_000||row.observedMs<row.dueMs-WINDOW_MS) return null;
  return {checkpointKey:row.key,committedMs,rowJson:JSON.stringify(row)};
}

export async function persistCheckpoint(db,row,clock=Date.now){
  const inserted=await appendSnapshot(db,row);
  if(!inserted)return {status:"DUPLICATE_OR_UNCONFIRMED_WRITE",receipt:null};
  const receipt=checkpointReceipt(row,clock());
  if(!receipt)return {status:"WRITE_FINISHED_AFTER_CUTOFF",receipt:null};
  const saved=await db.prepare("INSERT INTO forecast_receipts (checkpoint_key,committed_ms,row_json) VALUES (?,?,?) ON CONFLICT DO NOTHING")
    .bind(receipt.checkpointKey,receipt.committedMs,receipt.rowJson).run();
  return saved?.meta?.changes===1?{status:"COMMITTED",receipt}:{status:"MISSING_COMMIT_EVIDENCE",receipt:null};
}

export async function appendCallTransition(db,row,receipt){
  const expected=receipt?checkpointReceipt(row,receipt.committedMs):null;
  if(!expected||receipt.checkpointKey!==row.key||expected.rowJson!==receipt.rowJson)return false;
  const serialized=JSON.stringify({noSignal:row.noSignal,probUp:row.probUp,warning:row.warning,reasons:row.reasons,modelVersion:row.modelVersion});
  // One SQL statement links to the latest prior state. No unchanged heartbeat or late insert can rewrite history.
  const sql=`
    WITH candidate AS (SELECT ? AS checkpoint_key,? AS scope,? AS market_id,? AS close_ms,? AS changed_ms,? AS state_json),
    previous AS (SELECT t.checkpoint_key,t.changed_ms,t.state_json FROM forecast_transitions t,candidate c
      WHERE t.scope=c.scope AND t.market_id=c.market_id AND t.close_ms=c.close_ms
      ORDER BY t.changed_ms DESC LIMIT 1)
    INSERT INTO forecast_transitions (checkpoint_key,scope,market_id,close_ms,changed_ms,state_json,prior_checkpoint_key)
    SELECT c.checkpoint_key,c.scope,c.market_id,c.close_ms,c.changed_ms,c.state_json,p.checkpoint_key
    FROM candidate c LEFT JOIN previous p ON 1=1
    WHERE (p.checkpoint_key IS NULL OR (c.changed_ms>p.changed_ms AND c.state_json<>p.state_json))
      AND EXISTS (SELECT 1 FROM forecast_receipts r WHERE r.checkpoint_key=c.checkpoint_key AND r.committed_ms=c.changed_ms AND r.row_json=?)
    ON CONFLICT DO NOTHING`;
  const r=await db.prepare(sql).bind(row.key,row.scope,row.id,row.closeMs,receipt.committedMs,serialized,receipt.rowJson).run();
  return r?.meta?.changes===1;
}

const mean = a => a.length ? a.reduce((x,y)=>x+y,0)/a.length : null;
const summary = (rows, outcomes) => {
  const matched = rows.flatMap(r => {
    const z = outcomes.get(scoped(r));
    return z && z.target===r.target ? [{r,y:z.y}] : [];
  });
  const scored = matched.filter(({r})=>!r.noSignal&&prob(r.probUp));
  const paired = scored.filter(({r})=>[0,1].includes(r.targetSide));
  const correct = ({r,y}) => r.probUp===.5?.5:Number(Number(r.probUp>.5)===y);
  return { recorded:rows.length, noSignal:rows.filter(r=>r.noSignal).length, matched:matched.length,
    scored:scored.length, coverage:matched.length?scored.length/matched.length:null,
    accuracy:mean(scored.map(correct)), brier:mean(scored.map(({r,y})=>(r.probUp-y)**2)),
    paired:{n:paired.length,oracleAccuracy:mean(paired.map(correct)),
      targetSideAccuracy:mean(paired.map(({r,y})=>Number(r.targetSide===y))),
      oracleBrier:mean(paired.map(({r,y})=>(r.probUp-y)**2)),
      targetSideBrier:mean(paired.map(({r,y})=>(r.targetSide-y)**2)),
      coinFlipBrier:paired.length?.25:null},
    calibration:Array.from({length:10},(_,i)=>{
      const a=scored.filter(({r})=>Math.min(9,Math.floor(r.probUp*10))===i);
      return {lower:i/10,n:a.length,meanProbability:mean(a.map(({r})=>r.probUp)),observedRate:mean(a.map(({y})=>y))};
    })};
};
export function scoreLedger(rows, results=[], reversalEvents=[], receipts=[]){
  // Ambiguous matches remain unscored. Official and proxy labels never mix.
  const outcomes=new Map();
  for(const z of results){
    if(!isScope(z.scope)||![0,1].includes(z.y)||!positive(z.target)||!ms(z.closeMs)||
      !ms(z.publishedMs)||z.publishedMs<z.closeMs||z.source!==
      (z.scope==="kalshi_official"?"kalshi_finalized":"exchange_observed")) continue;
    const k=scoped(z);
    outcomes.set(k,outcomes.has(k)?null:z);
  }
  const evidence=new Map(),seen=new Map();
  for(const q of receipts){
    if(!q||typeof q.checkpointKey!=="string")continue;
    evidence.set(q.checkpointKey,evidence.has(q.checkpointKey)?null:q);
  }
  for(const r of rows)if(r&&typeof r.key==="string")seen.set(r.key,seen.has(r.key)?null:r);
  const unique=[];
  const excluded={duplicateOrInvalid:0,missingOrMismatchedOrLateReceipt:0};
  for(const r of seen.values()){
    if(!r||!isScope(r.scope)||!HORIZONS.includes(r.horizon)||!positive(r.target)||r.key!==key(r.scope,r.id,r.closeMs,r.horizon)){
      excluded.duplicateOrInvalid++;continue;
    }
    const e=evidence.get(r.key);
    const expected=e?checkpointReceipt(r,e.committedMs):null;
    if(!expected||expected.rowJson!==e.rowJson){excluded.missingOrMismatchedOrLateReceipt++;continue;}
    unique.push({...r,committedMs:e.committedMs});
  }
  const groups={};
  for(const scope of ["exchange_proxy","kalshi_official"]){
    const selected=unique.filter(r=>r.scope===scope);
    groups[scope]=Object.fromEntries(HORIZONS.map(h=>[h,summary(selected.filter(r=>r.horizon===h),outcomes)]));
  }
  // Each event independently defines one exchange-price movement opportunity. Require complete
  // ordered observation coverage; undefined outcomes cannot create false alarms or misses.
  const reversals={};
  for(const scope of ["exchange_proxy","kalshi_official"]){
    reversals[scope]={};
    for(const h of HORIZONS){
      let early=0,after=0,simultaneous=0,falseAlarms=0,missed=0,n=0;const lead=[];
      const eventCounts=new Map();
      for(const e of reversalEvents) if(e.scope===scope) eventCounts.set(scoped(e),(eventCounts.get(scoped(e))??0)+1);
      for(const e of reversalEvents){
        if(e.scope!==scope||eventCounts.get(scoped(e))!==1||e.priceSource!=="exchange_observed"||
           e.complete!==true||!ms(e.openMs)||!ms(e.closeMs)||e.openMs>=e.closeMs||
           (e.moveMs!==null&&(!ms(e.moveMs)||e.moveMs<e.openMs||e.moveMs>e.closeMs||!directions.includes(e.direction)))) continue;
        const row=unique.find(r=>r.horizon===h&&scoped(r)===scoped(e)&&r.committedMs>=e.openMs&&r.target===e.target);
        if(!row) continue;
        n++;
        if(e.moveMs===null){if(row.warning) falseAlarms++;continue;}
        if(row.warning!==e.direction){missed++;if(row.warning)falseAlarms++;continue;}
        const delta=(e.moveMs-row.committedMs)/1000;
        lead.push(delta);
        if(delta>0)early++;else if(delta<0){after++;missed++;}else{simultaneous++;missed++;}
      }
      reversals[scope][h]={n,early,after,simultaneous,falseAlarms,missed,
        earlyPrecision:early+after+simultaneous+falseAlarms?early/(early+after+simultaneous+falseAlarms):null,
        meanSignedLeadSeconds:mean(lead), meanEarlyLeadSeconds:mean(lead.filter(x=>x>0))};
    }
  }
  return {groups,exchangePriceReversals:reversals,excluded};
}
