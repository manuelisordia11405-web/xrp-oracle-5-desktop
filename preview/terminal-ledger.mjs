// Offline, read-only presentation bridge. Never requests a URL or exposes score probabilities.
const LANES=["exchange_proxy","kalshi_official"];
const H=[5,3,1], WINDOW=10000, MAX_ROWS=3000, MAX_CHARS=3_000_000;
const MIN_TS=1577836800000,MAX_TS=4102444800000;
const ms=x=>Number.isSafeInteger(x)&&x>=MIN_TS&&x<MAX_TS;
const positive=x=>Number.isFinite(x)&&x>0;
const ident=x=>typeof x==="string"&&/^[A-Za-z0-9_.:-]{1,160}$/.test(x);
const scopeId=(s,id)=>ident(id)&&(s!=="kalshi_official"||id.startsWith("KXXRP15M-"));
const exactKey=r=>JSON.stringify([r.scope,r.id,r.closeMs,r.horizon]);
const marketKey=r=>JSON.stringify([r.scope,r.id,r.closeMs]);
const outcomeSource=s=>s==="exchange_proxy"?"exchange_observed":"kalshi_finalized";
const ATTEMPTS=new Set(["MISSED_CUTOFF","WRITE_FINISHED_AFTER_CUTOFF","NO_SIGNAL_MISSING_PRE_CLOSE_CONTRACT",
  "NO_SIGNAL_MISSING_TARGET","NO_SIGNAL_APPROVED_ADAPTER_REQUIRED","DUPLICATE_OR_UNCONFIRMED_WRITE",
  "MISSING_COMMIT_EVIDENCE","RECORDED_NO_SIGNAL"]);
const KNOWN_REASONS=new Set(["FEED_DISCONNECTED","QUOTE_STALE_MISSING_OR_FUTURE","FLOW_STALE_MISSING_OR_INVALID",
  "MODEL_UNAVAILABLE","MODEL_NO_SIGNAL","SERVER_ORACLE_NOT_PARITY_TESTED","NO_SIGNAL_APPROVED_ADAPTER_REQUIRED"]);
function safeRow(r){
 if(!r||!LANES.includes(r.scope)||!scopeId(r.scope,r.id)||!H.includes(r.horizon)||!ms(r.closeMs)||
    !positive(r.target)||typeof r.noSignal!=="boolean"||r.key!==exactKey(r))return false;
 const cutoff=r.closeMs-r.horizon*60000;
 return cutoff===r.dueMs&&ms(r.observedMs)&&r.observedMs>=cutoff-WINDOW&&r.observedMs<=cutoff;
}
function unique(items,key,accept){
 const found=new Map();
 for(const x of items){if(!accept(x))continue;const k=key(x);found.set(k,found.has(k)?null:x);}
 return found;
}
export function decodePrivateLedgerImport(text,{confirmedPrivateLocalFile=false}={}){
 if(confirmedPrivateLocalFile!==true)throw new TypeError("Select a private local export explicitly.");
 if(typeof text!=="string"||text.length>MAX_CHARS)throw new RangeError("Local export is not valid text or exceeds the offline import limit.");
 const input=JSON.parse(text);
 const array=(name,required=false)=>{
   const a=input?.[name];
   if(a===undefined&&!required)return [];
   if(!Array.isArray(a)||a.length>MAX_ROWS)throw new TypeError("Invalid local export array: "+name);
   return a;
 };
 const inputRows=array("rows",true);
 const inputReceipts=array("receipts",true);
 const inputOutcomes=array("outcomes");
 const inputAttempts=array("attempts");
 const counts={invalidRows:inputRows.filter(r=>!safeRow(r)).length,duplicateRows:0,missingReceipts:0,
   duplicateReceipts:0,mismatchedReceipts:0,lateOrInvalidReceipts:0,invalidAttempts:0};
 const rows=unique(inputRows,r=>r.key,safeRow),
       receipts=unique(inputReceipts,r=>r.checkpointKey,r=>r&&typeof r.checkpointKey==="string"&&r.checkpointKey.length<=250),
       outcomes=unique(inputOutcomes,marketKey,r=>r&&LANES.includes(r.scope)&&scopeId(r.scope,r.id)&&ms(r.closeMs)&&
         ms(r.publishedMs)&&r.publishedMs>=r.closeMs&&positive(r.target)&&r.source===outcomeSource(r.scope)&&[0,1].includes(r.y));
 const lanes={exchange_proxy:[],kalshi_official:[]};
 for(const [key,r]of rows){
   if(!r){counts.duplicateRows++;continue;}
   const a=receipts.get(key);
   if(!receipts.has(key)){counts.missingReceipts++;continue;}
   if(!a){counts.duplicateReceipts++;continue;}
   if(!ms(a.committedMs)||a.committedMs<r.observedMs||a.committedMs>r.dueMs){counts.lateOrInvalidReceipts++;continue;}
   if(typeof a.rowJson!=="string"||a.rowJson!==JSON.stringify(r)){counts.mismatchedReceipts++;continue;}
   const matching=outcomes.get(marketKey(r));
   const reasons=Array.isArray(r.reasons)?[...new Set(r.reasons.filter(x=>KNOWN_REASONS.has(x)))]:[];
   lanes[r.scope].push({scope:r.scope,id:r.id,horizon:r.horizon,closeMs:r.closeMs,cutoffMs:r.dueMs,target:r.target,
     observedMs:r.observedMs,reportedCommitMs:a.committedMs,
     state:r.noSignal?"NO SIGNAL (IMPORTED, UNVERIFIED)":"UNVERIFIED PAPER OBSERVATION",
     reasonCodes:r.noSignal?(reasons.length?reasons:["UNVERIFIED_REASON"]):[],
     matchingUnverifiedOutcomeMetadata:!!matching&&matching.target===r.target});
 }
 for(const a of Object.values(lanes))a.sort((a,b)=>a.reportedCommitMs-b.reportedCommitMs||a.id.localeCompare(b.id));
 const attempts=[];
 for(const a of inputAttempts){
   const due=a?.dueMs??a?.due_ms,written=a?.writtenMs??a?.written_ms,id=a?.marketId??a?.market_id??"";
   if(!a||!["scheduler",...LANES].includes(a.lane)||!H.includes(a.horizon)||!ms(due)||!ms(written)||
      !ATTEMPTS.has(a.status)||(id!==""&&!scopeId(a.lane,id))){counts.invalidAttempts++;continue;}
   attempts.push({lane:a.lane,marketId:id,horizon:a.horizon,cutoffMs:due,reportedWriteMs:written,
     reportedStatus:a.status==="RECORDED_NO_SIGNAL"?"REPORTED_NO_SIGNAL_ATTEMPT":a.status});
 }
 attempts.sort((a,b)=>a.cutoffMs-b.cutoffMs||a.lane.localeCompare(b.lane));
 return {status:"OFFLINE / UNVERIFIED",provenance:"PRIVATE LOCAL UNSIGNED EXPORT",
   eligibleForScoring:false,lanes,attempts,exclusions:counts};
}
