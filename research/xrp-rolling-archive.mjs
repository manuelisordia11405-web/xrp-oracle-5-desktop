import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,openSync,closeSync,appendFileSync,readFileSync,writeFileSync,statSync,lstatSync,readdirSync,unlinkSync,fsyncSync} from 'node:fs';
import {join} from 'node:path';
// One private local writer. Logical file-byte caps, not filesystem allocation or backup capacity.
const sha=b=>createHash('sha256').update(b).digest('hex');
const safe=Number.isSafeInteger;
const name=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(s);
const num=n=>safe(n)&&n>=0;
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const line=o=>Buffer.from(JSON.stringify(o)+'\n');
const scope=bytes=>Buffer.isBuffer(bytes)||bytes instanceof Uint8Array;
function persist(p,bytes){
  const fd=openSync(p,'a',0o600);
  try{appendFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
}
export function openRollingArchive(directory,{rawCapBytes,metadataCapBytes=2_000_000,maxAnchorAgeMs=5000}={}){
 if(!safe(rawCapBytes)||rawCapBytes<=0||!safe(metadataCapBytes)||metadataCapBytes<=0||!num(maxAnchorAgeMs))
   throw TypeError('invalid archive caps');
 if(!existsSync(directory))mkdirSync(directory,{mode:0o700});
 const st=lstatSync(directory);
 if(!st.isDirectory()||(st.mode&0o077)!==0)throw Error('PRIVATE_DIRECTORY_REQUIRED');
 const chunksPath=join(directory,'chunks'),journal=join(directory,'records.ndjson'),lock=join(directory,'writer.lock');
 if(!existsSync(chunksPath))mkdirSync(chunksPath,{mode:0o700});
 const cs=lstatSync(chunksPath);
 if(!cs.isDirectory()||(cs.mode&0o077)!==0)throw Error('PRIVATE_CHUNK_DIRECTORY_REQUIRED');
 if(existsSync(journal)&&(!lstatSync(journal).isFile()||(lstatSync(journal).mode&0o077)!==0))
   throw Error('PRIVATE_MANIFEST_REQUIRED');
 const lockfd=openSync(lock,'wx',0o600);
 let closed=false,failed=false,journalBytes=0,raw=0;
 const segments=new Map(),features=[],ever=new Set(),evictions=[];
 const check=()=>{if(closed||failed)throw Error('ARCHIVE_NOT_WRITABLE');};
 const filename=r=>r.segment+'-'+r.firstSeq+'.bin';
 function apply(r){
  if(r.kind==='chunk'){
   let seg=segments.get(r.segment);
   if(seg?.sealed||(!seg&&ever.has(r.segment)))throw Error('MANIFEST_SEGMENT_TRANSITION_INVALID');
   if(!seg){seg={rows:[],sealed:false,exported:false,exportRef:null};segments.set(r.segment,seg);}
   seg.rows.push(r);raw+=r.bytes;ever.add(r.segment);
  }else if(r.kind==='seal'){
   const s=segments.get(r.segment);if(!s||s.sealed)throw Error('MANIFEST_SEAL_INVALID');s.sealed=true;
  }else if(r.kind==='feature')features.push(r);
  else if(r.kind==='export'){
   const s=segments.get(r.segment);
   if(!s?.sealed||s.exported||!name(r.exportRef)||!Array.isArray(r.chunkDigests)||
      r.chunkDigests.length!==s.rows.length||s.rows.some((x,i)=>x.sha256!==r.chunkDigests[i]))throw Error('MANIFEST_EXPORT_INVALID');
   s.exported=true;s.exportRef=r.exportRef;
  }else if(r.kind==='evict'){
   const s=segments.get(r.segment),bytes=s?.rows.reduce((a,x)=>a+x.bytes,0);
   if(!s?.exported||r.exportRef!==s.exportRef||bytes!==r.bytes)throw Error('MANIFEST_EVICTION_WITHOUT_EXPORT');
   raw-=bytes;segments.delete(r.segment);evictions.push(r);
  }
  else throw Error('UNRECOGNIZED_MANIFEST_RECORD');
 }
 const room=(...records)=>journalBytes+records.reduce((a,r)=>a+line(r).length,0)<=metadataCapBytes;
 function record(r){const b=line(r);persist(journal,b);journalBytes+=b.length;apply(r);}
 function verify(r){
   const path=join(chunksPath,filename(r)),s=lstatSync(path);
   if(!s.isFile()||s.size!==r.bytes||sha(readFileSync(path))!==r.sha256)throw Error('ARCHIVE_INTEGRITY_FAILURE');
 }
 function proof(){
   const expected=new Map();
   for(const [segment,s] of segments){
     const a=s.rows[0];
     if(!a||a.anchor!==true||!num(a.snapshotMs)||a.snapshotMs>a.firstMs||a.firstMs-a.snapshotMs>maxAnchorAgeMs)
       throw Error('MISSING_OR_STALE_SNAPSHOT_ANCHOR');
     for(let i=0;i<s.rows.length;i++){
       const r=s.rows[i],p=s.rows[i-1];
       if(!name(r.segment)||r.segment!==segment||!num(r.firstSeq)||!num(r.lastSeq)||r.lastSeq<r.firstSeq||
          !num(r.firstMs)||!num(r.lastMs)||r.lastMs<r.firstMs||!num(r.bytes)||r.bytes<=0||!digest(r.sha256)
          ||p&&(r.anchor!==false||r.snapshotMs!==null||p.lastSeq+1!==r.firstSeq||r.firstMs<p.lastMs))
          throw Error('MANIFEST_CONTINUATION_INVALID');
       const file=filename(r);
       if(expected.has(file))throw Error('MANIFEST_CHUNK_DUPLICATED');
       expected.set(file,r);
     }
   }
   const actual=readdirSync(chunksPath);
   if(actual.length!==expected.size||actual.some(n=>!expected.has(n)))throw Error('ORPHAN_OR_MISSING_CHUNK');
   for(const r of expected.values())verify(r);
   const total=actual.reduce((a,n)=>a+statSync(join(chunksPath,n)).size,0);
   if(total!==raw||total>rawCapBytes||journalBytes>metadataCapBytes)throw Error('ARCHIVE_CAP_VIOLATION');
   return {logicalRawBytes:total,rawCapBytes,metadataBytes:journalBytes,metadataCapBytes,
    chunks:actual.length,segments:segments.size,featureRecords:features.length,evictedSegments:evictions.length};
 }
 const close=()=>{if(!closed){closed=true;closeSync(lockfd);unlinkSync(lock);}};
 try{
   if(existsSync(journal)){
     const b=readFileSync(journal);journalBytes=b.length;
     if(b.length&&(b.at(-1)!==10||b.length>metadataCapBytes))throw Error('MANIFEST_TRUNCATED_OR_OVER_CAP');
     for(const l of b.toString('utf8').split('\n').filter(Boolean))apply(JSON.parse(l));
   }
   proof();
 }catch(e){close();throw e;}
 return {
   close,proof,
   appendChunk(h,bytes){
     check();
     if(!h||!name(h.segment)||!scope(bytes)||!num(h.firstSeq)||!num(h.lastSeq)||h.lastSeq<h.firstSeq||
        !num(h.firstMs)||!num(h.lastMs)||h.lastMs<h.firstMs||!num(h.bytes)||h.bytes<=0||
        h.bytes!==bytes.byteLength||!digest(h.sha256)||h.sha256!==sha(bytes))return {ok:false,reason:'INVALID_CHUNK_OR_DIGEST'};
     const seg=segments.get(h.segment),prev=seg?.rows.at(-1);
     if(seg?.sealed)return {ok:false,reason:'SEGMENT_SEALED'};
     if(!prev&&(ever.has(h.segment)||h.anchor!==true||!num(h.snapshotMs)||h.snapshotMs>h.firstMs||
        h.firstMs-h.snapshotMs>maxAnchorAgeMs))return {ok:false,reason:'FRESH_SNAPSHOT_REQUIRED'};
     if(prev&&(h.anchor!==false||h.snapshotMs!=null||prev.lastSeq+1!==h.firstSeq||h.firstMs<prev.lastMs))
       return {ok:false,reason:'CONTINUATION_GAP_REQUIRES_NEW_SNAPSHOT'};
     if(h.bytes>rawCapBytes)return {ok:false,reason:'CHUNK_EXCEEDS_RAW_CAP'};
     let projected=raw+h.bytes;
     const purge=[];
     for(const [id,s]of segments){
       if(projected<=rawCapBytes)break;
       if(id===h.segment||!s.sealed||!s.exported)continue;
       const size=s.rows.reduce((a,r)=>a+r.bytes,0);projected-=size;
       purge.push({segment:id,s,r:{kind:'evict',segment:id,bytes:size,exportRef:s.exportRef}});
     }
     if(projected>rawCapBytes)return {ok:false,reason:'CAP_BLOCKED_UNEXPORTED_SEGMENTS'};
     const row={kind:'chunk',segment:h.segment,firstSeq:h.firstSeq,lastSeq:h.lastSeq,firstMs:h.firstMs,
       lastMs:h.lastMs,snapshotMs:h.anchor?h.snapshotMs:null,anchor:h.anchor,bytes:h.bytes,sha256:h.sha256};
     if(!room(...purge.map(x=>x.r),row))return {ok:false,reason:'METADATA_CAP_REACHED'};
     try{
       for(const x of purge){for(const r of x.s.rows)verify(r);record(x.r);for(const r of x.s.rows)unlinkSync(join(chunksPath,filename(r)));}
       const fd=openSync(join(chunksPath,filename(row)),'wx',0o600);
       try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
       record(row);
       return {ok:true,evicted:purge.map(x=>x.segment),rawBytes:raw};
     }catch(e){failed=true;throw e;}
   },
   sealSegment(segment){
     check();const s=segments.get(segment),r={kind:'seal',segment};
     if(!s||s.sealed||!room(r))return false;
     try{record(r);return true;}catch(e){failed=true;throw e;}
   },
   acknowledgeExport(segment,{exportRef,chunkDigests}={}){
     // Caller must already have verified the complete destination copy. An acknowledgement
     // cannot itself prove retention on another system.
     check();const s=segments.get(segment),r={kind:'export',segment,exportRef,chunkDigests};
     if(!s?.sealed||s.exported||!name(exportRef)||!Array.isArray(chunkDigests)||
        chunkDigests.length!==s.rows.length||s.rows.some((x,i)=>x.sha256!==chunkDigests[i])||!room(r))return false;
     try{for(const x of s.rows)verify(x);record(r);return true;}catch(e){failed=true;throw e;}
   },
   appendFeature({scope,roundId,observedMs,values}={}){
     check();
     if(!['exchange_proxy','synthetic'].includes(scope)||!name(roundId)||!num(observedMs)||
        !values||Array.isArray(values)||typeof values!=='object'||Object.keys(values).length>20||
        Object.entries(values).some(([k,v])=>!name(k)||v!==null&&typeof v!=='boolean'&&!Number.isFinite(v)))return false;
     const r={kind:'feature',scope,roundId,observedMs,values};
     if(line(r).length>1500||!room(r))return false;
     try{record(r);return true;}catch(e){failed=true;throw e;}
   }
 };
}
