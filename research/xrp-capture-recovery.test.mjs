import assert from "node:assert/strict";
import test from "node:test";
import {makeCapture,advance} from "./xrp-capture-recovery.mjs";
const event=(kind,atMs,seq,raw="frame")=>({kind,atMs,seq,raw});
const a=(s,k,t,q,v)=>advance(s,event(k,t,q,v));
test("sequence gap closes socket; reconnect requires a fresh snapshot",()=>{
 let s=makeCapture({sequenced:true});
 s=a(s,"snapshot",100,100).state;
 let r=a(s,"delta",120,102);assert.equal(r.actions[0].reason,"SEQUENCE_GAP_OR_REORDER");
 s=a(r.state,"tick",1120).state;
 r=a(s,"delta",1130,103);assert.equal(r.actions[0].kind,"IGNORE_NEEDS_SNAPSHOT");
 r=a(r.state,"snapshot",1140,105);assert.equal(r.state.epoch,2);
 assert.equal(a(r.state,"delta",1150,106).actions[0].kind,"ACCEPT_DELTA");
});
test("identical repeated IDs are dropped, conflicting IDs surface a gap",()=>{
 let s=a(makeCapture({sequenced:true}),"snapshot",100,8).state;
 s=a(s,"delta",101,9,"A").state;
 assert.equal(a(s,"delta",102,9,"A").actions[0].kind,"DROP_EXACT_DUPLICATE");
 assert.equal(a(s,"delta",102,9,"B").actions[0].reason,"CONFLICTING_DUPLICATE");
});
test("heartbeat watchdog and capped backoff hand off to the host loop",()=>{
 let s=makeCapture({heartbeatMs:100,baseRetryMs:10,maxRetryMs:15});
 s=a(s,"heartbeat",100).state;
 let r=a(s,"tick",201);assert.equal(r.actions[0].reason,"HEARTBEAT_TIMEOUT");assert.equal(r.state.retryMs,211);
 s=a(r.state,"tick",211).state;
 r=a(s,"disconnect",220);assert.equal(r.state.retryMs,235);
});
test("unsequenced streams never masquerade as provider-verified",()=>{
 const s=a(makeCapture(),"snapshot",100).state;
 assert.equal(a(s,"delta",101).actions[0].upstreamVerified,false);
 assert.equal(a(s,"delta",99).actions[0].kind,"REJECT_INVALID_RECEIPT");
});

