// Offline replay. Archive integrity and capture order do not establish upstream completeness.
import {unpackBookTape} from './xrp-book-tape-archive.mjs';
const resets=new Set(['disconnect','close','error','gap','open','reconnect']);
function key(x,allowZero=false){
 if(typeof x!=='string'||!/^\d+(\.\d{1,18})?$/.test(x)||x.length>40)throw Error('invalid decimal');
 const [whole,fraction='']=x.split('.');
 const n=BigInt(whole)*10n**18n+BigInt(fraction.padEnd(18,'0'));
 if(n===0n&&!allowZero)throw Error('zero price');return n;
}
function snapshotSide(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error('missing depth');
 const m=new Map();
 for(const pair of rows){
  if(!Array.isArray(pair)||pair.length!==2)throw Error('invalid level');
  const [price,size]=pair;const p=key(price);
  if(m.has(p)||key(size)===0n)throw Error('duplicate or invalid snapshot level');
  m.set(p,{price,size});
 }
 return m;
}
function top(m,n,desc){
 return [...m.entries()].sort(([a],[b])=>a<b?(desc?1:-1):a>b?(desc?-1:1):0).slice(0,n);
}
const best=(m,high)=>{let v;for(const k of m.keys()){if(v===undefined||(high?k>v:k<v))v=k;}return v;};
const unavailable=(reason,extra={})=>({status:'NO_BOOK',reason,upstreamVerified:false,...extra});
export async function replayBookTape(chunks,{cutoffMs,product='XRP-USD',depth=5,maxAgeMs=5000}={}){
 if(!Array.isArray(chunks)||!chunks.length||!Number.isSafeInteger(cutoffMs)||cutoffMs<1||
    !Number.isSafeInteger(depth)||depth<1||depth>100||!Number.isSafeInteger(maxAgeMs)||maxAgeMs<0)return unavailable('INVALID_ARGUMENT');
 let sequence=null,receipt=null,prior=null,stream=null,bids=null,asks=null,lastEvent=null,lastBookReceipt=null,reason='MISSING_SNAPSHOT';
 let covered=false,finished=false,snapshotWithoutEventTime=false;
 try{
 for(const chunk of chunks){
  if(finished)break;
  if(!chunk||typeof chunk.sha256!=='string'||!/^[a-f0-9]{64}$/.test(chunk.sha256)||!chunk.body)return unavailable('INVALID_ARCHIVE_REFERENCE');
  if(chunk.sha256===prior)return unavailable('DUPLICATE_CHUNK');
  let tape;
  try{tape=await unpackBookTape(chunk.body,chunk.sha256);}catch{return unavailable('ARCHIVE_INTEGRITY_FAILURE')}
  if(tape.previousDigest!==prior||!Array.isArray(tape.rows)||!tape.rows.length||typeof tape.stream!=='string'||!tape.stream||
    typeof tape.venue!=='string'||!['coinbase','coinbase-exchange','coinbase_exchange'].includes(tape.venue.toLowerCase())||
    stream!==null&&tape.stream!==stream)return unavailable('CHAIN_OR_STREAM_MISMATCH');
  prior=chunk.sha256;stream=tape.stream;
  for(const r of tape.rows){
   if(!Number.isSafeInteger(r?.seq)||r.seq<0||!Number.isSafeInteger(r.receivedMs)||r.receivedMs<1||
     (sequence!==null&&r.seq!==sequence+1)||(receipt!==null&&r.receivedMs<receipt))return unavailable('CAPTURE_GAP_OR_DUPLICATE');
   sequence=r.seq;receipt=r.receivedMs;
   if(receipt>cutoffMs){covered=true;finished=true;break}
   if(receipt===cutoffMs)covered=true;
   if(resets.has(r.kind)){
    bids=asks=null;lastEvent=lastBookReceipt=null;reason='DISCONNECTED_OR_RESET';continue;
   }
   if(typeof r.raw!=='string')return unavailable('INVALID_RAW_FRAME');
   let f;
   try{f=JSON.parse(r.raw)}catch{return unavailable('INVALID_RAW_FRAME')}
   if(!f||typeof f!=='object'||Array.isArray(f)||typeof f.type!=='string')return unavailable('INVALID_FRAME');
   if(f.type==='subscriptions'||f.type==='heartbeat')continue;
   if(f.type==='error'){bids=asks=null;lastEvent=lastBookReceipt=null;reason='EXCHANGE_ERROR';continue;}
   if(f.type!=='snapshot'&&f.type!=='l2update')return unavailable('UNSUPPORTED_FRAME');
   if(f.product_id!==product||!(r.kind===f.type||f.type==='l2update'&&['update','delta'].includes(r.kind)))return unavailable('FRAME_KIND_OR_PRODUCT_MISMATCH');
   let event=null;
   if(f.time!==undefined) {
    if(typeof f.time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(f.time))return unavailable('INVALID_EVENT_TIME');
    const millisecond=Date.parse(f.time);
    // Preserve conservative causality when a sub-ms event would truncate to the boundary.
    event=millisecond+(/\.\d{3}[0-9]*[1-9][0-9]*Z$/.test(f.time)?1:0);
    if(!Number.isSafeInteger(event)||event>receipt||event>cutoffMs)return unavailable('EVENT_AFTER_RECEIPT_OR_CUTOFF');
   }
   if(f.type==='snapshot'){
    if(bids&&event!==null&&lastEvent!==null&&event<lastEvent)return unavailable('EVENT_TIME_REGRESSION');
    try{bids=snapshotSide(f.bids);asks=snapshotSide(f.asks)}catch{return unavailable('INVALID_SNAPSHOT_DEPTH')}
    lastEvent=event;lastBookReceipt=receipt;snapshotWithoutEventTime=event===null;reason=null;
   } else {
    if(!bids||!asks)continue; // ignore deltas after disconnect until a full snapshot
    if(event===null)return unavailable('MISSING_DELTA_EVENT_TIME');
    if(lastEvent!==null&&event<lastEvent)return unavailable('EVENT_TIME_REGRESSION');
    if(!Array.isArray(f.changes)||!f.changes.length)return unavailable('INVALID_DELTA');
    try {
     for(const change of f.changes) {
      if(!Array.isArray(change)||change.length!==3)throw Error('invalid tuple');
      const [side,price,size]=change;
      const dst=side==='buy'?bids:side==='sell'?asks:null;
      if(!dst)throw Error('invalid side');
      const p=key(price);if(key(size,true)===0n)dst.delete(p);else dst.set(p,{price,size});
     }
    }catch{return unavailable('INVALID_DELTA')}
    lastEvent=event;lastBookReceipt=receipt;
   }
   const bid=best(bids,true),ask=best(asks,false);
   if(bid===undefined||ask===undefined||bid>=ask){bids=asks=null;lastEvent=lastBookReceipt=null;reason='CROSSED_OR_EMPTY_BOOK';}
  }
 }
 }catch{return unavailable('INCOMPLETE_ARCHIVE')}
 if(!covered)return unavailable('CUTOFF_NOT_WITNESSED');
 if(!bids||!asks)return unavailable(reason??'MISSING_SNAPSHOT');
 if(bids.size<depth||asks.size<depth)return unavailable('INSUFFICIENT_DEPTH');
 if(cutoffMs-lastBookReceipt>maxAgeMs||lastEvent!==null&&cutoffMs-lastEvent>maxAgeMs)return unavailable('STALE_BOOK');
 return {status:'REPLAYED_LOCAL_TAPE',venue:'coinbase',product,cutoffMs,lastBookReceiptMs:lastBookReceipt,lastBookEventMs:lastEvent,
   snapshotWithoutEventTime,upstreamVerified:false,
   bids:top(bids,depth,true).map(x=>x[1]),asks:top(asks,depth,false).map(x=>x[1])};
}
