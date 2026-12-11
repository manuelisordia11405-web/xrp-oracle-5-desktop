import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KrakenL2,parseKrakenBook,bookChecksum} from './terminal-kraken-book.mjs';
const t=1797015900000, timestamp=new Date(t).toISOString();
const levels=(start,sign)=>Array.from({length:10},(_,i)=>({price:((start+sign*i)/100000).toFixed(5),qty:'1.20000000'}));
const a=levels(77010,1),b=levels(77000,-1);
function packet(type,asks,bids,checksum,stamp=timestamp){return {channel:'book',type,data:[{symbol:'XRP/USD',timestamp:stamp,asks,bids,checksum}]};}
test('preserve exchange decimals; trim to subscribed depth, validate CRC and capture top five',()=>{
  const p=packet('snapshot',a,b,bookChecksum(a,b));
  const raw=JSON.stringify(p).replace(/("(?:price|qty)":)"([0-9.]+)"/g,'$1$2');
  const parsed=parseKrakenBook(raw);
  assert.equal(parsed.data[0].asks[0].qty,'1.20000000');
  const book=new KrakenL2();
  assert.deepEqual(book.ingest(parsed,t+1),{event:t,received:t+1,bid:.77,ask:.7701,bids:6,asks:6});
  const newTop={price:'0.77001',qty:'8.00000000'};
  const next=[newTop,...b.slice(0,9)];
  const delta=packet('update',[],[newTop],bookChecksum(a,next),new Date(t+1).toISOString());
  assert.equal(book.ingest(delta,t+2).bid,.77001);
  assert.equal(book.state.bids.size,10);
});
test('discard bad checksum, cannot resume with updates, stale or wrong pair never qualifies',()=>{
  const book=new KrakenL2();
  const p=packet('snapshot',a,b,bookChecksum(a,b));
  assert.ok(book.ingest(p,t+1));
  assert.equal(book.ingest(packet('update',[],[],1),t+2),null);
  assert.equal(book.state,null);
  assert.equal(book.ingest(packet('update',[],[],bookChecksum(a,b)),t+2),null);
  assert.equal(book.ingest(p,t+10001),null);
  p.data[0].symbol='BTC/USD';
  assert.equal(book.ingest(p,t+2),null);
});
test('portable fallback keeps numeric lexemes without editing string values',()=>{
 const raw=String.raw`{"not-a-price":"\"price\":4.12","price":0.77000,"qty":5.012000,"checksum":42}`;
 assert.deepEqual(parseKrakenBook(raw,{forceFallback:true}),
  {'not-a-price':'"price":4.12',price:'0.77000',qty:'5.012000',checksum:42});
});
