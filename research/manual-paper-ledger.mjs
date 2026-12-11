// Offline, paper only. No networking, orders, exchange credentials, or claims of official settlement.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {readFileSync,openSync,closeSync,lstatSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {WINDOW_MS,MAX_AGE_MS} from './forecast-ledger.mjs';

const SCHEMA=readFileSync(new URL('./manual-paper-ledger.sql',import.meta.url),'utf8');
const APP_ID=0x58525050, VERSION=1;
const integer=x=>Number.isSafeInteger(x)&&x>0;
const positive=x=>Number.isFinite(x)&&x>0;
const token=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=160&&!/\p{Cc}/u.test(x);
const hash=s=>createHash('sha256').update(s).digest('hex');
const sqlOutcome='SELECT * FROM paper_reported_outcomes WHERE market_id=? AND close_ms=?';
const sqlRound='SELECT * FROM paper_checkpoints WHERE market_id=? AND close_ms=? ORDER BY due_ms';
const direction=(a,b)=>a>b?'UP':a<b?'DOWN':null;
const ID=x=>/^[a-z][a-zA-Z0-9_]{0,47}$/.test(x);

function normalizeIndicators(indicators,evaluatedMs){
 if(!indicators||typeof indicators!=='object'||Array.isArray(indicators)||Object.keys(indicators).length>24)
  throw new TypeError('invalid indicator map');
 const out=Object.create(null);
 for(const [k,v] of Object.entries(indicators).sort(([a],[b])=>a.localeCompare(b))){
  if(!ID(k)||!v||typeof v!=='object'||!Number.isFinite(v.value)||!token(v.source)
     ||!integer(v.observedMs)||!integer(v.receivedMs)||v.observedMs>v.receivedMs||v.receivedMs>evaluatedMs)
    throw new TypeError('invalid or future-dated indicator: '+k);
  out[k]={value:v.value,source:v.source,observedMs:v.observedMs,receivedMs:v.receivedMs};
 }
 return out;
}
function capturePayload(x,started){
 const {marketId,target,closeMs,dueMs,evaluatedMs,call,reason=null,probUp=null,modelVersion=null,indicators={}}=x??{};
 if(!token(marketId)||!positive(target)||![closeMs,dueMs,evaluatedMs,started].every(integer)||dueMs>=closeMs||
  !['UP','DOWN','NO_CALL'].includes(call)||reason!==null&&!token(reason)||modelVersion!==null&&!token(modelVersion))
   throw new TypeError('invalid checkpoint');
 if(evaluatedMs>started||evaluatedMs<dueMs-WINDOW_MS||started>dueMs)return null;
 const values=normalizeIndicators(indicators,evaluatedMs);
 const spot=values.spotPrice;
 const freshSpot=!!spot&&positive(spot.value)&&evaluatedMs-spot.observedMs<=MAX_AGE_MS;
 if(call==='NO_CALL'){
  if(probUp!==null||!reason)throw new TypeError('NO CALL needs a reason and no probability');
 }else if(!modelVersion||!freshSpot||!Number.isFinite(probUp)||probUp<0||probUp>1||direction(probUp,.5)!==call){
  throw new TypeError('a directional call needs a fresh spot price and matching model confidence');
 }
 return {marketId,target,closeMs,dueMs,evaluatedMs,call,reason,probUp,modelVersion,indicators:values,
  baselineDirection:freshSpot?direction(spot.value,target):null};
}
function protectFile(file){
 if(file===':memory:')return;
 if(typeof file!=='string'||!file)throw new TypeError('database path is required');
 try{
  const f=lstatSync(file);
  if(!f.isFile()||f.mode&0o077)throw new Error('ledger must be a regular file with owner-only permissions');
 }catch(e){
  if(e.code!=='ENOENT')throw e;
  closeSync(openSync(file,'wx',0o600));
 }
}
export function openManualPaperLedger(file,{clock=Date.now}={}){
 protectFile(file);
 const db=new DatabaseSync(file);
 try{
  const appId=db.prepare('PRAGMA application_id').get().application_id;
  const version=db.prepare('PRAGMA user_version').get().user_version;
  const hasTables=db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").get().n>0;
  if((appId!==APP_ID||version!==VERSION)&&(hasTables||appId!==0||version!==0))throw new Error('not a compatible private paper ledger');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000;');
  if(appId===0)db.exec('BEGIN IMMEDIATE;\n'+SCHEMA+'\nPRAGMA application_id='+APP_ID+'; PRAGMA user_version='+VERSION+'; COMMIT;');
 }catch(e){db.close();throw e;}
 function captureCheckpoint(input){
  const started=clock(),p=capturePayload(input,started);
  if(!p)return {status:'REJECTED_OUTSIDE_CHECKPOINT_WINDOW'};
  if(db.prepare(sqlOutcome).get(p.marketId,p.closeMs))return {status:'REJECTED_ALREADY_RESOLVED'};
  const json=JSON.stringify(p);
  const result=db.prepare("INSERT INTO paper_checkpoints(market_id,close_ms,due_ms,target,evaluated_ms,write_started_ms,direction,payload) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(market_id,close_ms,due_ms) DO NOTHING")
   .run(p.marketId,p.closeMs,p.dueMs,p.target,p.evaluatedMs,started,p.call,json);
  if(result.changes!==1)return {status:'DUPLICATE_UNCHANGED'};
  const acknowledgedMs=clock();
  if(!integer(acknowledgedMs)||acknowledgedMs<started||acknowledgedMs>p.dueMs)return {status:'SAVED_WITHOUT_ON_TIME_RECEIPT',checkpointId:result.lastInsertRowid};
  db.prepare('INSERT INTO paper_checkpoint_receipts VALUES(?,?,?)').run(result.lastInsertRowid,acknowledgedMs,hash(json));
  return {status:'RECORDED_ON_TIME',checkpointId:result.lastInsertRowid,acknowledgedMs,call:p.call};
 }
 function recordOutcome(o){
  const {marketId,target,closeMs,result,reference,settlementPrice=null}=o??{},capturedMs=clock();
  if(!token(marketId)||!positive(target)||!integer(closeMs)||!integer(capturedMs)||
    !['UP','DOWN','VOID'].includes(result)||!token(reference)||
    settlementPrice!==null&&!positive(settlementPrice))throw new TypeError('invalid user-reported outcome');
  if(capturedMs<closeMs)return {status:'REJECTED_PRE_CLOSE'};
  if(!db.prepare(sqlRound).all(marketId,closeMs).some(r=>r.target===target))return {status:'REJECTED_ROUND_MISMATCH'};
  const before=db.prepare(sqlOutcome).get(marketId,closeMs);
  if(before)return {status:before.result===result&&before.reference===reference&&before.settlement_price===settlementPrice?
   'DUPLICATE_UNCHANGED':'CONFLICT_OUTCOME_NOT_OVERWRITTEN'};
  const saved=db.prepare("INSERT INTO paper_reported_outcomes VALUES(?,?,?,?,?,'USER_REPORTED',?,?) ON CONFLICT DO NOTHING")
   .run(marketId,closeMs,target,capturedMs,result,reference,settlementPrice);
  return {status:saved.changes===1?'RECORDED_USER_REPORTED':'CONFLICT_OUTCOME_NOT_OVERWRITTEN',capturedMs,source:'USER_REPORTED'};
 }
 function evidence(){
  return db.prepare(`SELECT p.*, r.acknowledged_ms, r.payload_sha256, o.result AS reported_result, o.captured_ms AS outcome_captured_ms,
    o.source AS outcome_source, o.reference AS outcome_reference, o.settlement_price
    FROM paper_checkpoints p LEFT JOIN paper_checkpoint_receipts r ON r.checkpoint_id=p.id
    LEFT JOIN paper_reported_outcomes o ON p.market_id=o.market_id AND p.close_ms=o.close_ms AND p.target=o.target
    ORDER BY p.close_ms,p.market_id,p.due_ms`).all().map(r=>{
     const payload=JSON.parse(r.payload);
     const onTime=integer(r.acknowledged_ms)&&r.acknowledged_ms>=r.write_started_ms&&r.acknowledged_ms<=r.due_ms&&
      r.payload_sha256===hash(r.payload)&&payload.marketId===r.market_id&&payload.target===r.target&&
      payload.closeMs===r.close_ms&&payload.dueMs===r.due_ms&&payload.evaluatedMs===r.evaluated_ms&&payload.call===r.direction;
     return {payload,onTime,writeStartedMs:r.write_started_ms,acknowledgedMs:r.acknowledged_ms,
      outcome:r.outcome_source?{result:r.reported_result,source:r.outcome_source,capturedMs:r.outcome_captured_ms,
      reference:r.outcome_reference,settlementPrice:r.settlement_price}:null};
    });
 }
 return {captureCheckpoint,recordOutcome,evidence,scorecard:()=>scoreManualPaper(evidence()),close:()=>db.close()};
}
function scoreManualPaper(evidence){
 const groups=new Map();
 const safe=(a,b)=>b?a/b:null;
 const zero=()=>({recorded:0,receiptMissing:0,noCall:0,userReportedMatches:0,void:0,scored:0,correct:0,
  brierSum:0,paired:0,pairedCorrect:0,baselineCorrect:0,pairedModelBrierSum:0,baselineBrierSum:0});
 for(const r of evidence){
  const p=r.payload,k=JSON.stringify([p.closeMs-p.dueMs,p.modelVersion]),g=groups.get(k)??zero();groups.set(k,g);
  g.recorded++;
  if(!r.onTime){g.receiptMissing++;continue;}
  if(p.call==='NO_CALL')g.noCall++;
  const y=r.outcome?.source==='USER_REPORTED'&&r.outcome.capturedMs>=p.closeMs?r.outcome.result:null;
  if(!y)continue;
  if(y==='VOID'){g.void++;continue;}
  g.userReportedMatches++;
  if(p.call==='NO_CALL')continue;
  g.scored++;g.correct+=Number(p.call===y);
  const brier=(p.probUp-Number(y==='UP'))**2;
  g.brierSum+=brier;
  if(p.baselineDirection){
   g.paired++;g.pairedCorrect+=Number(p.call===y);g.baselineCorrect+=Number(p.baselineDirection===y);
   g.pairedModelBrierSum+=brier;g.baselineBrierSum+=Number(p.baselineDirection!==y);
  }
 }
 return {label:'USER_REPORTED_ONLY_UNVERIFIED',officialScored:0,groups:[...groups].map(([k,g])=>{
  const [horizonMs,modelVersion]=JSON.parse(k);
  return {horizonMs,modelVersion,recorded:g.recorded,receiptMissing:g.receiptMissing,noCall:g.noCall,
   userReportedMatches:g.userReportedMatches,void:g.void,scored:g.scored,correct:g.correct,
   coverage:safe(g.scored,g.userReportedMatches),accuracy:safe(g.correct,g.scored),brier:safe(g.brierSum,g.scored),
   paired:{n:g.paired,modelAccuracy:safe(g.pairedCorrect,g.paired),targetSideAccuracy:safe(g.baselineCorrect,g.paired),
    modelBrier:safe(g.pairedModelBrierSum,g.paired),targetSideBrier:safe(g.baselineBrierSum,g.paired),coinFlipBrier:g.paired?.25:null}};
 })};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [verb,file]=process.argv.slice(2);
 if(!['capture','outcome','scorecard','inspect'].includes(verb)||!file||file===':memory:')
  throw new Error('Usage: node research/manual-paper-ledger.mjs capture|outcome|scorecard|inspect /private/ledger.sqlite');
 const ledger=openManualPaperLedger(file);
 try{
  const input=()=>JSON.parse(readFileSync(0,'utf8'));
  const result=verb==='capture'?ledger.captureCheckpoint(input()):verb==='outcome'?ledger.recordOutcome(input()):
   verb==='scorecard'?ledger.scorecard():ledger.evidence();
  console.log(JSON.stringify(result,null,2));
 }finally{ledger.close();}
}
