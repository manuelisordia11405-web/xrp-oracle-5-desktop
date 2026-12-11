import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openSyntheticRound,COMMITTED_MS,CLOSE_MS} from './xrp-paper-round.mjs';

test('actual SQLite stores a dated receipt before a separately matched later outcome',async()=>{
 const round=openSyntheticRound();
 try{
  assert.equal(round.settle(CLOSE_MS+1000).status,'OUTCOME_NOT_AVAILABLE');
  assert.equal((await round.capture()).result.status,'COMMITTED');
  assert.deepEqual(round.inspect(COMMITTED_MS).counts,{rows:1,receipts:1,outcomes:0,matched:0,scored:0});
  assert.equal(round.settle().status,'SYNTHETIC_OUTCOME_RECORDED');
  assert.deepEqual(round.inspect().counts,{rows:1,receipts:1,outcomes:1,matched:1,scored:1});
  assert.equal(round.inspect().evidence.receipts[0].rowJson,JSON.stringify(round.inspect().evidence.rows[0]));
  assert.equal((await round.capture()).result.status,'ROUND_ALREADY_RESOLVED');
 }finally{round.close();}
});

test('confirmed duplicate cannot turn a previously late checkpoint into a usable one',async()=>{
 const round=openSyntheticRound();
 try{
  assert.equal((await round.capture({clock:()=>CLOSE_MS-300000+1})).result.status,'WRITE_FINISHED_AFTER_CUTOFF');
  assert.equal((await round.capture()).result.status,'DUPLICATE_OR_UNCONFIRMED_WRITE');
  round.settle();
  const r=round.inspect();
  assert.deepEqual(r.counts,{rows:1,receipts:0,outcomes:1,matched:0,scored:0});
  assert.equal(r.excluded.missingOrMismatchedOrLateReceipt,1);
 }finally{round.close();}
});

test('on-disk SQLite close/reopen retains proof and accepts exactly one later result',async t=>{
 let folder;
 try{folder=mkdtempSync(join(tmpdir(),'xrp-round-test-'));}
 catch(error){if(error.code==='EROFS'){t.skip('read-only test environment');return;}throw error;}
 const file=join(folder,'synthetic.sqlite');let round;
 try{
  round=openSyntheticRound(file);await round.capture();round.close();round=null;
  round=openSyntheticRound(file);
  assert.equal(round.inspect().counts.receipts,1);
  assert.equal((await round.capture()).result.status,'DUPLICATE_OR_UNCONFIRMED_WRITE');
  assert.equal(round.settle().status,'SYNTHETIC_OUTCOME_RECORDED');round.close();round=null;
  round=openSyntheticRound(file);
  assert.equal(round.settle().status,'DUPLICATE_OUTCOME');
  assert.deepEqual(round.inspect().counts,{rows:1,receipts:1,outcomes:1,matched:1,scored:1});
 }finally{round?.close();rmSync(folder,{recursive:true,force:true});}
});
