import {test} from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {packBookTape} from './xrp-book-tape-archive.mjs';
import {replayBookTape} from './xrp-book-replay.mjs';
globalThis.crypto??=webcrypto;
const epoch=1_800_000_000_000, cutoffMs=epoch+400, product_id='XRP-USD';
const row=(seq,t,f,kind=f.type)=>({seq,receivedMs:epoch+t,kind,raw:JSON.stringify(f)});
const snap=(seq=1,t=0,bids=[['0.80','5'],['0.79','5']])=>row(seq,t,{type:'snapshot',product_id,bids,asks:[['0.82','5'],['0.83','5']]});
const delta=(seq=2,t=200,changes=[['buy','0.80','0'],['buy','0.795','7']],et=t)=>row(seq,t,{type:'l2update',product_id,time:new Date(epoch+et).toISOString(),changes});
const beat=(seq=3,t=401)=>row(seq,t,{type:'heartbeat',product_id});
const opts={cutoffMs,depth:2};
const pack=(rows,previousDigest=null)=>packBookTape(rows,{venue:'coinbase',stream:'fixture',previousDigest});
test('absolute updates zero-delete; replay stops at receipt cutoff, not event time',async()=>{
 const a=await pack([snap(),delta()]);
 const b=await pack([delta(3,401,[['buy','0.81','25']],399)],a.sha256);
 const r=await replayBookTape([a,b],opts);
 assert.equal(r.status,'REPLAYED_LOCAL_TAPE'); assert.equal(r.upstreamVerified,false);
 assert.deepEqual(r.bids,[{price:'0.795',size:'7'},{price:'0.79',size:'5'}]);
});
test('disconnect invalidates depth until fresh snapshot; prior levels do not leak',async()=>{
 const close=row(2,10,{},'disconnect');
 assert.equal((await replayBookTape([await pack([snap(),close,beat()])],opts)).reason,'DISCONNECTED_OR_RESET');
 const r=await replayBookTape([await pack([snap(),close,snap(3,300,[['0.78','4'],['0.77','3']]),beat(4)])],opts);
 assert.equal(r.bids[0].price,'0.78');
});
test('incomplete cutoff, stale depth, event time mismatch, archived corruption',async()=>{
 const a=await pack([snap(),delta(),beat()]);
 assert.equal((await replayBookTape([a],{...opts,cutoffMs:epoch+450})).reason,'CUTOFF_NOT_WITNESSED');
 assert.equal((await replayBookTape([a],{...opts,maxAgeMs:100})).reason,'STALE_BOOK');
 assert.equal((await replayBookTape([await pack([snap(),delta(2,200,undefined,500),beat()])],opts)).reason,'EVENT_AFTER_RECEIPT_OR_CUTOFF');
 assert.equal((await replayBookTape([{...a,sha256:'1'.repeat(64)}],opts)).reason,'ARCHIVE_INTEGRITY_FAILURE');
});
test('invalid depth and chain or duplicate archived chunk rejected',async()=>{
 const a=await pack([snap(),delta()]);
 assert.equal((await replayBookTape([a,a],opts)).reason,'DUPLICATE_CHUNK');
 const b=await pack([snap(4),beat(5)],a.sha256);
 assert.equal((await replayBookTape([a,b],opts)).reason,'CAPTURE_GAP_OR_DUPLICATE');
 const c=await pack([snap(1,0,[['0.82','4']]),beat(2)],null);
 assert.equal((await replayBookTape([c],opts)).reason,'CROSSED_OR_EMPTY_BOOK');
});

test('accepts actual Coinbase Exchange collector venue and stream metadata',async()=>{
 const a=await packBookTape([snap(),delta(),beat()],{venue:'coinbase_exchange',stream:'XRP-USD'});
 const r=await replayBookTape([a],opts);
 assert.equal(r.status,'REPLAYED_LOCAL_TAPE');assert.equal(r.upstreamVerified,false);
});
