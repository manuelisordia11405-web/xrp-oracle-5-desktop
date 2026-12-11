// Pure paper feed supervisor. One venue/instrument/channel per state.
// Persist emitted gap events; do not claim provider completeness where IDs are not sequential.
export function makeCapture({sequenced=false,heartbeatMs=10000,baseRetryMs=1000,maxRetryMs=30000}={}){
 if(!Number.isSafeInteger(heartbeatMs)||heartbeatMs<=0||!Number.isSafeInteger(baseRetryMs)||
    baseRetryMs<=0||!Number.isSafeInteger(maxRetryMs)||maxRetryMs<baseRetryMs)
    throw Error("invalid supervisor settings");
 return{sequenced,heartbeatMs,baseRetryMs,maxRetryMs,phase:"WAIT_SNAPSHOT",epoch:0,
   seenMs:null,last:null,lastRaw:null,failures:0,retryMs:null};
}
export function advance(s,event){
 const {kind,atMs,seq,raw}=event??{};
 if(!Number.isSafeInteger(atMs)||atMs<=0||(s.seenMs!==null&&atMs<s.seenMs))
   return {state:s,actions:[{kind:"REJECT_INVALID_RECEIPT"}]};
 const disconnect=reason=>{
   if(s.phase==="BACKOFF")return{state:s,actions:[]};
   const n=s.failures+1, retryMs=atMs+Math.min(s.maxRetryMs,s.baseRetryMs*2**Math.min(16,n-1));
   return{state:{...s,phase:"BACKOFF",failures:n,retryMs},actions:[
     {kind:"GAP",epoch:s.epoch,fromMs:s.seenMs,toMs:atMs,reason},{kind:"CLOSE_SOCKET"}]};
 };
 if(kind==="tick"){
   if(s.phase==="BACKOFF"&&atMs>=s.retryMs)return{
     state:{...s,phase:"WAIT_SNAPSHOT",seenMs:atMs,retryMs:null,last:null,lastRaw:null},
     actions:[{kind:"RECONNECT_REQUIRE_SNAPSHOT"}]};
   if(s.phase!=="BACKOFF"&&s.seenMs!==null&&atMs-s.seenMs>s.heartbeatMs)return disconnect("HEARTBEAT_TIMEOUT");
   return {state:s,actions:[]};
 }
 if(kind==="disconnect")return disconnect("SOCKET_DISCONNECT");
 if(s.phase==="BACKOFF")return{state:s,actions:[{kind:"IGNORE_BACKOFF_FRAME"}]};
 if(kind==="heartbeat")return{state:{...s,seenMs:atMs},actions:[]};
 if(kind==="snapshot"){
   if(typeof raw!=="string"||(s.sequenced&&!Number.isSafeInteger(seq)))return disconnect("INVALID_SNAPSHOT");
   const stable=s.phase==="LIVE";
   return {state:{...s,phase:"LIVE",epoch:s.epoch+1,seenMs:atMs,last:s.sequenced?seq:null,lastRaw:raw,
      failures:stable?0:s.failures},
     actions:[{kind:"START_EPOCH",epoch:s.epoch+1,upstreamVerified:s.sequenced}]};
 }
 if(kind!=="delta"||typeof raw!=="string")return disconnect("INVALID_DELTA");
 if(s.phase!=="LIVE")return{state:{...s,seenMs:atMs},actions:[{kind:"IGNORE_NEEDS_SNAPSHOT"}]};
 if(s.sequenced){
   if(!Number.isSafeInteger(seq))return disconnect("INVALID_SEQUENCE");
   if(seq===s.last)return raw===s.lastRaw?
      {state:{...s,seenMs:atMs},actions:[{kind:"DROP_EXACT_DUPLICATE"}]}:disconnect("CONFLICTING_DUPLICATE");
   if(seq!==s.last+1)return disconnect("SEQUENCE_GAP_OR_REORDER");
 }
 return{state:{...s,seenMs:atMs,last:s.sequenced?seq:null,lastRaw:raw,failures:0},
   actions:[{kind:"ACCEPT_DELTA",epoch:s.epoch,upstreamVerified:s.sequenced}]};
}
