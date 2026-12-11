import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {openLedger,summarize,freeze,validTrade} from './xrp-kraken-10m-capture.mjs';
const due=1797015900000, sample={symbol:'XRP/USD',side:'buy',price:.77,qty:100,trade_id:1,timestamp:new Date(due-250).toISOString()};
test('reject parser future, wrong pair, unfounded aggressor side or corrupt values',()=>{
  assert.deepEqual(validTrade(sample,due-100),['1',due-250,due-100,.77,100,'buy']);
  assert.equal(validTrade(sample,due-251),null);
  assert.equal(validTrade({...sample,symbol:'BTC/USD'},due),null);
  assert.equal(validTrade({...sample,side:'unknown'},due),null);
  assert.equal(validTrade({...sample,price:Infinity},due),null);
});
test('only use strict pre-cutoff receipts and separate executed pressure from orders',()=>{
  const d=openLedger(':memory:');
  const trade=d.prepare('INSERT INTO xrp_trades VALUES (?,?,?,?,?,?)');
  d.prepare("INSERT INTO xrp_feed_events(observed_ms,code) VALUES (?,'trade_ready')").run(due-300001);
  trade.run('10',due-70_000,due-69_990,.768,30,'sell');
  trade.run('11',due-1000,due-900,.77,90,'buy');
  trade.run('12',due-25,due,.79,1000,'sell');
  trade.run('13',due,due+10,.8,1000,'buy');
  d.prepare('INSERT INTO xrp_books VALUES (?,?,?,?,?,?,?)').run(due-200,due-250,due-1000,.768,.77,500,200);
  d.prepare('INSERT INTO xrp_books VALUES (?,?,?,?,?,?,?)').run(due,due-50,due-1000,.769,.771,5000,200);
  const x=summarize(d,due,due+10);
  assert.equal(x.freshTrade.id,'11');assert.equal(x.coverage.count,2);assert.equal(x.coverage.fullFiveMinutes,true);
  assert.equal(x.candles[0],null);assert.equal(x.candles[4].close,.77);
  assert.equal(x.executedFlow.buy,90);assert.equal(x.executedFlow.sell,0);assert.equal(x.pressureAcceleration,2);
  assert.equal(x.orderBook.bids,500);
  d.close();
});
test('missing or stale inputs and late timer produce reasons, without fabricating values',()=>{
  const d=openLedger(':memory:');
  assert.equal(summarize(d,due,due).reason,'TRADE_FEED_NOT_READY');
  d.prepare("INSERT INTO xrp_feed_events(observed_ms,code) VALUES (?,'trade_ready')").run(due-150000);
  const s=summarize(d,due,due+3);
  assert.equal(s.reason,'NO_FRESH_TRADE'); assert.equal(s.orderBook,null); assert.equal(s.coverage.fullFiveMinutes,false);
  d.prepare('INSERT INTO xrp_trades VALUES (?,?,?,?,?,?)').run('1',due-16_000,due-15000,.77,10,'sell');
  assert.equal(summarize(d,due,due+3).reason,'NO_FRESH_TRADE');
  assert.equal(summarize(d,due,due+251).reason,'MISSED_CUTOFF');
  d.close();
});
test('a duplicate freeze cannot overwrite; durable receipt follows commit and survives reopen',()=>{
  const folder=mkdtempSync(join(tmpdir(),'xrp-collector-'));
  const path=join(folder,'test.sqlite');
  try {
    let d=openLedger(path);
    const stamps=[due+1,due+4]; const result=freeze(d,due,()=>stamps.shift());
    assert.equal(result.committed,due+4);
    assert.equal(freeze(d,due,()=>due+5),null);
    assert.throws(()=>d.exec('UPDATE xrp_checkpoints SET payload=\'{}\''),/immutable/);
    d.close();
    d=openLedger(path); assert.equal(d.prepare('SELECT observed_ms FROM xrp_checkpoint_receipts').get().observed_ms,due+4);
    const checkpoint=d.prepare('SELECT * FROM xrp_checkpoints').get();assert.equal(checkpoint.close_ms,due+600_000);
    assert.equal(JSON.parse(checkpoint.payload).reason,'TRADE_FEED_NOT_READY');d.close();
  }finally{rmSync(folder,{recursive:true,force:true});}
});
