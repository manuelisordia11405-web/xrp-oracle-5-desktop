// Local one-round proof harness. All values and clocks are synthetic.
// No networking, production credentials, model evaluation, or public archival.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildSnapshot, persistCheckpoint, appendCallTransition, ledgerSchema, scoreLedger } from './forecast-ledger.mjs';

export const FIXTURE_ID='SYNTHETIC-PAPER-ROUND-01';
export const CLOSE_MS=1800000000000, OBSERVED_MS=CLOSE_MS-300000-1000, COMMITTED_MS=OBSERVED_MS+250;
const contract=Object.freeze({id:FIXTURE_ID,scope:'exchange_proxy',closeMs:CLOSE_MS,target:.80});
const outcome=Object.freeze({...contract,publishedMs:CLOSE_MS+1500,y:1,source:'exchange_observed'});
const SCHEMA=`
CREATE TABLE IF NOT EXISTS synthetic_round_outcomes (
 market_id TEXT PRIMARY KEY, captured_ms INTEGER NOT NULL, result_json TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS synthetic_round_outcomes_no_update BEFORE UPDATE ON synthetic_round_outcomes
BEGIN SELECT RAISE(ABORT,'synthetic outcome is append-only'); END;
CREATE TRIGGER IF NOT EXISTS synthetic_round_outcomes_no_delete BEFORE DELETE ON synthetic_round_outcomes
BEGIN SELECT RAISE(ABORT,'synthetic outcome is append-only'); END;
`;

export function openSyntheticRound(file=':memory:',{receiptMigration}={}){
  const sqlite=new DatabaseSync(file);
  try {
   sqlite.exec('PRAGMA foreign_keys=ON;');
   sqlite.exec(ledgerSchema);
   sqlite.exec(receiptMigration??readFileSync(new URL('./forecast-ledger-migrations/0004_checkpoint_receipts.sql',import.meta.url),'utf8'));
   sqlite.exec(SCHEMA);
  }catch(error){sqlite.close();throw error;}
  const db={prepare(sql){return {bind(...args){return {async run(){
    const r=sqlite.prepare(sql).run(...args);return {meta:{changes:Number(r.changes)}};
  }};}};}};

  function readEvidence(asOfMs){
    const rows=sqlite.prepare('SELECT row_json FROM forecasts WHERE market_id=?').all(FIXTURE_ID)
      .map(x=>JSON.parse(x.row_json)).filter(r=>r.observedMs<=asOfMs);
    const receipts=sqlite.prepare('SELECT checkpoint_key,committed_ms,row_json FROM forecast_receipts WHERE committed_ms<=?').all(asOfMs)
      .map(x=>({checkpointKey:x.checkpoint_key,committedMs:x.committed_ms,rowJson:x.row_json}));
    const outcomes=sqlite.prepare('SELECT result_json FROM synthetic_round_outcomes WHERE market_id=? AND captured_ms<=?').all(FIXTURE_ID,asOfMs)
      .map(x=>JSON.parse(x.result_json));
    return {rows,receipts,outcomes,reversalEvents:[]};
  }

  return {
    close:()=>sqlite.close(),
    async capture({clock=()=>COMMITTED_MS}={}){
     if(sqlite.prepare('SELECT 1 AS present FROM synthetic_round_outcomes WHERE market_id=?').get(FIXTURE_ID))
       return {synthetic:true,result:{status:'ROUND_ALREADY_RESOLVED',receipt:null}};
     const row=buildSnapshot({contract,horizon:5,nowMs:OBSERVED_MS,
       quote:{atMs:OBSERVED_MS-100,flowAtMs:OBSERVED_MS-100,connected:true,price:.801,buy:.55,sell:.45},
       forecast:{atMs:OBSERVED_MS,probUp:.66,version:'fixture-not-an-oracle',warning:'up'}});
     const result=await persistCheckpoint(db,row,clock);
     if(result.receipt)await appendCallTransition(db,row,result.receipt);
     return {synthetic:true,result};
    },
    settle(nowMs=outcome.publishedMs){
      if(!Number.isSafeInteger(nowMs)||nowMs<outcome.publishedMs)return {synthetic:true,status:'OUTCOME_NOT_AVAILABLE'};
      const r=sqlite.prepare('INSERT INTO synthetic_round_outcomes VALUES (?,?,?) ON CONFLICT DO NOTHING')
        .run(FIXTURE_ID,nowMs,JSON.stringify(outcome));
      return {synthetic:true,status:r.changes===1?'SYNTHETIC_OUTCOME_RECORDED':'DUPLICATE_OUTCOME'};
    },
    inspect(asOfMs=Number.MAX_SAFE_INTEGER){
      const e=readEvidence(asOfMs);
      const report=scoreLedger(e.rows,e.outcomes,e.reversalEvents,e.receipts);
      const summary=report.groups.exchange_proxy[5];
      return {synthetic:true,counts:{rows:e.rows.length,receipts:e.receipts.length,outcomes:e.outcomes.length,
        matched:summary.matched,scored:summary.scored},evidence:e,excluded:report.excluded};
    }
  };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [step,file]=process.argv.slice(2);
 if(!['capture','settle','inspect'].includes(step)||!file||file===':memory:')throw Error('Usage: node research/xrp-paper-round.mjs capture|settle|inspect /path/to/private-synthetic.sqlite');
 const round=openSyntheticRound(file);
 try { console.log(JSON.stringify(await round[step](),null,2)); }finally{round.close();}
}
