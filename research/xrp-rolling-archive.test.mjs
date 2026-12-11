import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {openRollingArchive} from './xrp-rolling-archive.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const chunk=(segment,firstSeq,content,anchor=true)=>{const b=Buffer.from(content),t=10000+firstSeq*100;return [
 {segment,firstSeq,lastSeq:firstSeq,firstMs:t,lastMs:t,snapshotMs:anchor?t-10:null,anchor,bytes:b.length,sha256:sha(b)},b];};
const config={rawCapBytes:10};
function fixture(fn){
 const dir=mkdtempSync(join(tmpdir(),'xrp-private-archive-'));
 let a;const reopen=(settings=config)=>(a=openRollingArchive(dir,settings));
 try{reopen();fn(()=>a,dir,reopen);}finally{a?.close();rmSync(dir,{recursive:true,force:true});}
}
test('no silent raw loss; only whole explicitly exported segments make room',()=>fixture((get,dir,reopen)=>{
 const a=get(),first=chunk('first',1,'abc'),next=chunk('first',2,'def',false),second=chunk('second',10,'123456');
 assert.equal(a.appendChunk(...first).ok,true);
 assert.equal(a.appendChunk(...next).ok,true);
 assert.equal(a.appendChunk(...second).reason,'CAP_BLOCKED_UNEXPORTED_SEGMENTS');
 assert.equal(a.sealSegment('first'),true);
 assert.equal(a.acknowledgeExport('first',{exportRef:'first_export',chunkDigests:[first[0].sha256]}),false);
 assert.equal(a.appendChunk(...second).reason,'CAP_BLOCKED_UNEXPORTED_SEGMENTS');
 assert.equal(a.acknowledgeExport('first',{exportRef:'first_export',chunkDigests:[first[0].sha256,next[0].sha256]}),true);
 assert.deepEqual(a.appendChunk(...second),{ok:true,evicted:['first'],rawBytes:6});
 assert.equal(a.appendChunk(...chunk('first',3,'x',false)).reason,'FRESH_SNAPSHOT_REQUIRED');
 assert.equal(a.appendFeature({scope:'synthetic',roundId:'R1',observedMs:30000,values:{pressure:.4,missing:null}}),true);
 assert.equal(a.appendFeature({scope:'synthetic',roundId:'R1',observedMs:30000,values:{forbidden:'text'}}),false);
 assert.equal(a.proof().logicalRawBytes,6);assert.equal(a.proof().featureRecords,1);
 assert.equal(a.proof().evictedSegments,1);
 a.close();
 const b=reopen();
 assert.equal(b.proof().logicalRawBytes,6);assert.equal(b.proof().segments,1);
 const records=readFileSync(join(dir,'records.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
 assert.deepEqual(records.filter(q=>q.kind==='evict').map(q=>q.exportRef),['first_export']);
}));
test('bad hash, stale anchor, sequence gap, and oversize chunk fail without changes',()=>fixture((get)=>{
 const a=get(),c=chunk('a',10,'12345');
 assert.equal(a.appendChunk({...c[0],bytes:4},c[1]).reason,'INVALID_CHUNK_OR_DIGEST');
 assert.equal(a.appendChunk({...c[0],sha256:'0'.repeat(64)},c[1]).reason,'INVALID_CHUNK_OR_DIGEST');
 assert.equal(a.appendChunk({...c[0],snapshotMs:c[0].firstMs-5001},c[1]).reason,'FRESH_SNAPSHOT_REQUIRED');
 assert.equal(a.appendChunk(...c).ok,true);
 assert.equal(a.appendChunk(...chunk('a',12,'xx',false)).reason,'CONTINUATION_GAP_REQUIRES_NEW_SNAPSHOT');
 assert.equal(a.appendChunk(...chunk('b',100,'12345678901')).reason,'CHUNK_EXCEEDS_RAW_CAP');
 assert.equal(a.proof().logicalRawBytes,5);
}));
test('corrupt or orphan data fails closed and a second writer cannot open it',()=>fixture((get,dir,reopen)=>{
 const a=get();assert.throws(()=>openRollingArchive(dir,config),/EEXIST/);
 a.appendChunk(...chunk('x',10,'12345'));a.close();
 writeFileSync(join(dir,'chunks','x-10.bin'),'54321');
 assert.throws(()=>reopen(),/ARCHIVE_INTEGRITY_FAILURE/);
 writeFileSync(join(dir,'chunks','other-10.bin'),'x');
 assert.throws(()=>reopen(),/ORPHAN_OR_MISSING_CHUNK/);
}));
test('metadata quota is independent and does not cause raw eviction',()=>fixture((get,dir,reopen)=>{
 get().close();const a=reopen({...config,metadataCapBytes:80});
 assert.equal(a.appendChunk(...chunk('a',10,'1')).reason,'METADATA_CAP_REACHED');
 assert.equal(a.proof().logicalRawBytes,0);assert.equal(a.proof().metadataBytes,0);
}));
test('a forged eviction without verified export fails closed on reopen',()=>fixture((get,dir,reopen)=>{
 const a=get();a.appendChunk(...chunk('x',10,'12345'));a.close();
 const p=join(dir,'records.ndjson'),before=readFileSync(p,'utf8');
 writeFileSync(p,before+JSON.stringify({kind:'evict',segment:'x',exportRef:'forged',bytes:5})+'\n');
 assert.throws(()=>reopen(),/MANIFEST_EVICTION_WITHOUT_EXPORT/);
 assert.equal(readFileSync(join(dir,'chunks','x-10.bin'),'utf8'),'12345');
}));
