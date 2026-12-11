// Paper-only per-evaluation journal. No source connections and no historical reconstruction.
const SCOPE=["exchange_proxy","kalshi_official"];
const ms=x=>Number.isSafeInteger(x)&&x>0;
const token=x=>typeof x==='string'&&x.length>0&&x.length<=160;
const P=x=>Number.isFinite(x)&&x>=0&&x<=1;
export const MAX_WRITE_AGE_MS=2000;

function draftFor(event,startedMs){
 const {scope,marketId,closeMs,modelVersion,eventId,sourceReceivedMs,evaluatedMs,state}=event??{};
 if(!SCOPE.includes(scope)||![marketId,modelVersion,eventId].every(token)||!ms(closeMs)||!ms(evaluatedMs)||
    !ms(startedMs)||evaluatedMs>startedMs||startedMs-evaluatedMs>MAX_WRITE_AGE_MS||startedMs>=closeMs||
    !state||typeof state.noSignal!=="boolean"||
    (sourceReceivedMs!==null&&(!ms(sourceReceivedMs)||sourceReceivedMs>evaluatedMs)))return null;
 if(state.noSignal?state.probUp!==null:!P(state.probUp)||!ms(sourceReceivedMs))return null;
 const reason=state.reason??null,warning=state.warning??null;
 if(reason!==null&&!token(reason)||warning!==null&&!["up","down"].includes(warning)||state.noSignal&&!reason)return null;
 const eventKey=JSON.stringify([scope,marketId,closeMs,modelVersion,eventId]);
 const stateJson=JSON.stringify({noSignal:state.noSignal,probUp:state.probUp,reason,warning});
 return {eventKey,scope,marketId,closeMs,modelVersion,eventId,sourceReceivedMs,evaluatedMs,stateJson};
}
export async function appendPredictionEvaluation(db,event,{clock=Date.now}={}){
 const draft=draftFor(event,clock());
 if(!draft)return {status:"INVALID_OR_RETROACTIVE"};
 const staged=await db.prepare(`
   WITH c AS (SELECT ? AS event_key,? AS scope,? AS market_id,? AS close_ms,? AS model_version,? AS event_id,? AS receipt_ms,? AS eval_ms,? AS state_json),
   prior AS (SELECT e.event_key,e.eval_ms,e.state_json FROM prediction_events e JOIN prediction_event_receipts r USING(event_key), c
     WHERE e.scope=c.scope AND e.market_id=c.market_id AND e.close_ms=c.close_ms AND e.model_version=c.model_version
     ORDER BY r.commit_ms DESC LIMIT 1)
   INSERT INTO prediction_events (event_key,scope,market_id,close_ms,model_version,event_id,source_received_ms,eval_ms,state_json,prior_event_key)
   SELECT c.event_key,c.scope,c.market_id,c.close_ms,c.model_version,c.event_id,c.receipt_ms,c.eval_ms,c.state_json,p.event_key
   FROM c LEFT JOIN prior p ON 1=1
   WHERE p.event_key IS NULL OR (c.eval_ms>p.eval_ms AND c.state_json<>p.state_json)
   ON CONFLICT DO NOTHING`)
  .bind(draft.eventKey,draft.scope,draft.marketId,draft.closeMs,draft.modelVersion,draft.eventId,
    draft.sourceReceivedMs,draft.evaluatedMs,draft.stateJson).run();
 if(staged?.meta?.changes!==1)return {status:"DUPLICATE_UNCHANGED_OR_OUT_OF_ORDER"};
 const commitMs=clock();
 if(!ms(commitMs)||commitMs<draft.evaluatedMs||commitMs-draft.evaluatedMs>MAX_WRITE_AGE_MS||commitMs>=draft.closeMs)
   return {status:"LATE_DRAFT_UNQUALIFIED"};
 // DB trigger authenticates relationship/order against the latest qualified predecessor at receipt insertion.
 // A stale concurrency predecessor is retained only as an unqualified draft, never as a late rewrite.
 const result=await db.prepare("INSERT INTO prediction_event_receipts (event_key,commit_ms) VALUES (?,?) ON CONFLICT DO NOTHING")
  .bind(draft.eventKey,commitMs).run();
 return result?.meta?.changes===1?{status:"PAPER_CHANGE_RECORDED",eventKey:draft.eventKey,commitMs}:{status:"UNCONFIRMED_DRAFT"};
}
