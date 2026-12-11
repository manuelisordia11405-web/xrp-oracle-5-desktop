import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openManualPaperLedger} from './manual-paper-ledger.mjs';

const closeMs=1800000000000,dueMs=closeMs-600000,marketId='PAPER-XRP-01',target=.7692;
const makeCall=(changes={})=>({marketId,target,closeMs,dueMs,evaluatedMs:dueMs-100,call:'UP',probUp:.62,
 modelVersion:'test-only',indicators:{spotPrice:{value:.7689,source:'synthetic-spot',observedMs:dueMs-200,receivedMs:dueMs-150},
 momentumBps:{value:2.5,source:'synthetic-spot',observedMs:dueMs-200,receivedMs:dueMs-150}},...changes});
const outcome=(changes={})=>({marketId,target,closeMs,result:'UP',reference:'synthetic-fixture',...changes});
const timed=()=>{let ms=dueMs-50;const db=openManualPaperLedger(':memory:',{clock:()=>ms});return {db,move:value=>{ms=value}};};

test('timed call preserves indicators; exact later outcome scores only against paired baseline',()=>{
 const {db,move}=timed();try{
  assert.equal(db.captureCheckpoint(makeCall()).status,'RECORDED_ON_TIME');
  assert.equal(db.captureCheckpoint(makeCall()).status,'DUPLICATE_UNCHANGED');
  assert.equal(db.recordOutcome(outcome()).status,'REJECTED_PRE_CLOSE');
  assert.equal(db.scorecard().groups[0].scored,0);
  move(closeMs+50);
  assert.equal(db.recordOutcome(outcome({target:.77})).status,'REJECTED_ROUND_MISMATCH');
  assert.equal(db.recordOutcome(outcome()).source,'USER_REPORTED');
  assert.equal(db.recordOutcome(outcome()).status,'DUPLICATE_UNCHANGED');
  assert.equal(db.recordOutcome(outcome({result:'DOWN'})).status,'CONFLICT_OUTCOME_NOT_OVERWRITTEN');
  const [row]=db.evidence();assert.equal(row.payload.indicators.momentumBps.value,2.5);
  assert.equal(row.onTime,true);assert.equal(row.outcome.reference,'synthetic-fixture');
  const report=db.scorecard(),[g]=report.groups;
  assert.equal(report.officialScored,0);assert.equal(g.horizonMs,600000);assert.equal(g.scored,1);
  assert.equal(g.paired.targetSideAccuracy,0);assert.equal(g.paired.modelAccuracy,1);assert.equal(g.brier,(.62-1)**2);
 }finally{db.close();}
});
test('NO CALL is stored explicitly and fails to score even with later outcome',()=>{
 const {db,move}=timed();try{
  const no=makeCall({call:'NO_CALL',probUp:null,reason:'NO_FRESH_TRADE',indicators:{}});
  assert.equal(db.captureCheckpoint(no).call,'NO_CALL');
  move(closeMs+50);db.recordOutcome(outcome());
  const g=db.scorecard().groups[0];
  assert.equal(g.noCall,1);assert.equal(g.userReportedMatches,1);assert.equal(g.scored,0);
  assert.equal(g.coverage,0);assert.equal(g.accuracy,null);assert.equal(g.paired.n,0);
 }finally{db.close();}
});
test('late input and late DB receipt cannot be recovered or scored through duplicate',()=>{
 let clock=[dueMs-50,dueMs+5,dueMs-25,dueMs+1,closeMs+50], i=0;
 const db=openManualPaperLedger(':memory:',{clock:()=>clock[i++]});try{
  assert.equal(db.captureCheckpoint(makeCall()).status,'SAVED_WITHOUT_ON_TIME_RECEIPT');
  assert.equal(db.captureCheckpoint(makeCall()).status,'DUPLICATE_UNCHANGED');
  assert.equal(db.captureCheckpoint(makeCall({marketId:'different',evaluatedMs:dueMs+1})).status,'REJECTED_OUTSIDE_CHECKPOINT_WINDOW');
  assert.equal(db.recordOutcome(outcome()).source,'USER_REPORTED');
  assert.equal(db.scorecard().groups[0].receiptMissing,1);assert.equal(db.scorecard().groups[0].scored,0);
 }finally{db.close();}
});
test('future and stale indicators, fabricated confidence, and mismatched calls fail closed',()=>{
 const {db}=timed();try{
  const num=(value,observedMs,receivedMs)=>({value,source:'test',observedMs,receivedMs});
  for(const x of [
   {indicators:{spotPrice:num(.77,dueMs-200,dueMs-10)}},
   {indicators:{spotPrice:num(.77,dueMs-9000,dueMs-8000)}},
   {probUp:.3},{probUp:1.1},{modelVersion:null},{call:'NO_CALL',reason:'invalid'},
   {call:'NO_CALL',probUp:null,reason:null}
  ])assert.throws(()=>db.captureCheckpoint(makeCall(x)),TypeError);
  assert.deepEqual(db.evidence(),[]);
 }finally{db.close();}
});
test('VOID never scores, and checkpoints cannot change the round target',()=>{
 const {db,move}=timed();try{
  db.captureCheckpoint(makeCall());move(dueMs+59900);
  assert.throws(()=>db.captureCheckpoint(makeCall({target:.8,dueMs:dueMs+60000,evaluatedMs:dueMs+59800,call:'NO_CALL',probUp:null,reason:'NO_FRESH_TRADE',indicators:{}})),/target is immutable/);
  move(closeMs+1);db.recordOutcome(outcome({result:'VOID'}));
  const g=db.scorecard().groups[0];assert.equal(g.void,1);assert.equal(g.scored,0);
 }finally{db.close();}
});
test('SQLite triggers reject in-place edits, deletes, orphaned receipts and mismatched outcomes',()=>{
 const schema=readFileSync(new URL('./manual-paper-ledger.sql',import.meta.url),'utf8');
 const sqlite=new DatabaseSync(':memory:');try{
  sqlite.exec(schema);
  sqlite.prepare('INSERT INTO paper_checkpoints VALUES (?,?,?,?,?,?,?,?,?)').run(1,marketId,closeMs,dueMs,target,dueMs-80,dueMs-50,'UP','{}');
  assert.throws(()=>sqlite.exec("UPDATE paper_checkpoints SET direction='DOWN'"),/append-only/);
  assert.throws(()=>sqlite.exec('DELETE FROM paper_checkpoints'),/append-only/);
  const insert=sqlite.prepare('INSERT INTO paper_checkpoint_receipts VALUES(?,?,?)');
  assert.throws(()=>insert.run(2,dueMs,'0'.repeat(64)),/on time/);
  assert.throws(()=>insert.run(1,dueMs+1,'0'.repeat(64)),/on time/);
  insert.run(1,dueMs,'0'.repeat(64));assert.throws(()=>sqlite.exec('DELETE FROM paper_checkpoint_receipts'),/append-only/);
  const save=sqlite.prepare('INSERT INTO paper_reported_outcomes VALUES(?,?,?,?,?,?,?,?)');
  assert.throws(()=>save.run(marketId,closeMs,.77,closeMs,'UP','USER_REPORTED','example',null),/exact recorded round/);
  save.run(marketId,closeMs,target,closeMs,'UP','USER_REPORTED','example',null);
  assert.throws(()=>sqlite.exec("UPDATE paper_reported_outcomes SET result='DOWN'"),/append-only/);
 }finally{sqlite.close();}
});
test('separate on-disk database persists through reopens without touching another existing DB',t=>{
 let folder;
 try{folder=mkdtempSync(join(tmpdir(),'paper-ledger-'));}catch(e){if(e.code==='EROFS'||e.code==='EACCES'){t.skip('suite executor is read-only');return;}throw e;}
 let db;
 try{
  const path=join(folder,'paper.sqlite');
  db=openManualPaperLedger(path,{clock:()=>dueMs-50});db.captureCheckpoint(makeCall());db.close();db=null;
  db=openManualPaperLedger(path,{clock:()=>closeMs+100});db.recordOutcome(outcome());db.close();db=null;
  db=openManualPaperLedger(path);assert.equal(db.scorecard().groups[0].scored,1);db.close();db=null;
  const other=join(folder,'other.sqlite');db=new DatabaseSync(other);db.exec('CREATE TABLE unrelated (x INTEGER)');db.close();db=null;
  assert.throws(()=>openManualPaperLedger(other),/owner-only|not a compatible/);
 }finally{db?.close();rmSync(folder,{recursive:true,force:true});}
});
