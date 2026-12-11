import assert from "node:assert/strict";
import test from "node:test";
import {packBookTape,unpackBookTape} from "./xrp-book-tape-archive.mjs";
const frames=[{seq:7,receivedMs:100,kind:"snapshot",raw:'{"bids":[["1.0","2"]]}'},
  {seq:8,receivedMs:101,kind:"l2update",raw:'{"changes":[["buy","1.0","0"]]}' }];
const opt={venue:"coinbase_exchange",stream:"XRP-USD"};
test("round trip retains zero-quantity deletion and exact source payload",async()=>{
 const x=await packBookTape(frames,opt);
 assert.equal(x.status,"UPSTREAM_SEQUENCE_NOT_VERIFIED");
 assert.deepEqual((await unpackBookTape(x.body,x.sha256)).rows,frames);
 await assert.rejects(unpackBookTape(x.body,"bad"),/digest/);
});
test("gaps, missing anchors and oversize packets never look complete",async()=>{
 assert.equal((await packBookTape([frames[0],{...frames[1],seq:9}],opt)).status,"GAP_OR_INVALID_FRAME");
 assert.equal((await packBookTape(frames.slice(1),opt)).status,"MISSING_BOOK_ANCHOR");
 assert.equal((await packBookTape(frames,{...opt,maxBytes:3})).status,"COMPRESSED_SIZE_CAP");
});

test("capture buffer mutation during gzip cannot change the stored count",async()=>{
 const live=frames.map(r=>({...r}));
 const p=packBookTape(live,opt);live.push({...live[1],seq:9});live[0].raw="different";
 const x=await p, y=await unpackBookTape(x.body,x.sha256);
 assert.equal(x.rows,2);assert.equal(x.lastSeq,8);assert.deepEqual(y.rows,frames);
});
