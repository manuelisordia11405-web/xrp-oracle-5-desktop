// Paper-recorder reliability. Independent verification is injected by the harness.
// A self-reported digest, timestamp or successful run is NOT proof of durable receipt.
const MIN=60000,DAY=1440*MIN;
export const POLICY=Object.freeze({
 version:'recorder-24h-v1', minVerifiedUptime:.995, minVenueCoverage:.98,
 maxGapMinutes:3, maxDailyNewBytes:64*1024*1024, maxReceiptDelayMs:MIN-1,
 maxSourceAgeMs:15000
});
const fail=(reason)=>({status:'NOT_EVALUATED',reason,policy:POLICY});
const ts=n=>Number.isSafeInteger(n)&&n>0;
const hash=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const gap=xs=>{let start=-1, best=0;for(let i=0;i<xs.length;i++){
 if(xs[i]){start=-1;continue;}
 if(start<0)start=i;
 best=Math.max(best,i+1-start);
 }return best;};
export async function evaluateRecorder24h({startMs,endMs,asOfMs,venues,records,verifyReceipt}){
 if(!ts(startMs)||startMs%MIN!==0||endMs!==startMs+DAY||!ts(asOfMs)||asOfMs<endMs||
    !Array.isArray(venues)||!venues.length||venues.some(v=>typeof v!=='string'||!v)||
    new Set(venues).size!==venues.length||!Array.isArray(records)||typeof verifyReceipt!=='function')
    return fail('INVALID_OR_UNFINISHED_WINDOW');
 const expected=Array.from({length:1440},(_,i)=>startMs+i*MIN);
 const idx=new Map(expected.map((v,i)=>[v,i]));
 const slots=Array.from({length:1440},()=>[]);
 const coverage=Object.fromEntries(venues.map(v=>[v,Array(1440).fill(false)]));
 const bytesByVenue=Object.fromEntries(venues.map(v=>[v,0]));
 const observed=Array(1440).fill(false);
 const verifiedAt=Array(1440).fill(false);
 let badRecord=0,outside=0;
 for(const record of records){
   if(!record||!ts(record.slotMs)||record.slotMs%MIN!==0){badRecord++;continue;}
   if(!idx.has(record.slotMs)){outside++;continue;}
   slots[idx.get(record.slotMs)].push(record);
 }
 let duplicateSlots=0,verificationFailures=0,late=0,backfilled=0,clockErrors=0,bytes=0,verifiedRecords=0;
 const ids=new Map();
 for(const [i,slot] of slots.entries()){
   if(!slot.length)continue;
   observed[i]=true;
   if(slot.length!==1){duplicateSlots++;continue;}
   const r=slot[0],scheduled=expected[i];
   let v;
   try{v=await verifyReceipt(r)}catch{verificationFailures++;continue;}
   if(!v||v.slotMs!==scheduled||v.digest!==r.digest||!hash(v.digest)||typeof v.objectId!=='string'||!v.objectId||v.clock!=='UTC_MS'||
       !Number.isSafeInteger(v.storedBytes)||v.storedBytes<0||!Array.isArray(v.venues)){
      verificationFailures++;continue;
   }
   if(ids.has(v.objectId)){
      const prev=ids.get(v.objectId);verifiedAt[prev]=false;
      for(const venue of venues)coverage[venue][prev]=false;
      verificationFailures++;continue;
   }
   ids.set(v.objectId,i);verifiedRecords++;bytes+=v.storedBytes;
   if(!ts(v.witnessMs)||!ts(v.captureMs)||v.witnessMs<v.captureMs||v.witnessMs>asOfMs||v.captureMs<scheduled){clockErrors++;continue;}
   if(v.backfill!==false){backfilled++;continue;}
   if(v.witnessMs-scheduled>POLICY.maxReceiptDelayMs){late++;continue;}
   verifiedAt[i]=true;
   const unique=new Set();
   for(const e of v.venues) {
    if(!e||!Object.hasOwn(coverage,e.id))continue;
    if(unique.has(e.id)){coverage[e.id][i]=false;continue;}
    unique.add(e.id);
    if(Number.isSafeInteger(e.newBytes)&&e.newBytes>=0)bytesByVenue[e.id]+=e.newBytes;
    if(e.complete!==true||e.gapDetected!==false||!ts(e.lastSourceMs)||e.lastSourceMs>v.captureMs||
       v.captureMs-e.lastSourceMs>POLICY.maxSourceAgeMs)continue;
    coverage[e.id][i]=true;
   }
 }
 const uptime=sum(verifiedAt.map(Number))/1440;
 const perVenue=Object.fromEntries(venues.map(v=>[v,{
   usableMinutes:sum(coverage[v].map(Number)),coverage:sum(coverage[v].map(Number))/1440,
   longestGapMinutes:gap(coverage[v]),reportedNewBytes:bytesByVenue[v]
 }]));
 const day={
   expectedMinutes:1440, observedMinutes:sum(observed.map(Number)),
   missingMinutes:1440-sum(observed.map(Number)), verificationFailures, badRecord, outside,
   duplicateSlots,clockErrors,late,backfilled,verifiedRecords,verifiedMinutes:sum(verifiedAt.map(Number)),
   uptime,longestGapMinutes:gap(verifiedAt),independentlyVerifiedHeartbeatBytes:bytes,perVenue,
 };
 // Required venue storage also needs its own independently witnessed bounded accounting.
 let budget;
 try{budget=await verifyReceipt({kind:'storage-budget',startMs,endMs,expectedVenues:[...venues]});}catch{}
 const bn=budget?.periodNewBytes;
 const storageVerified=budget?.kind==='storage-budget'&&budget.startMs===startMs&&budget.endMs===endMs&&ts(budget.witnessMs)&&budget.witnessMs>=endMs&&budget.witnessMs<=asOfMs&&Number.isSafeInteger(bn)&&bn>=bytes&&Array.isArray(budget.venues)&&venues.every(v=>budget.venues.includes(v));
 const reasons=[];
 if(uptime<POLICY.minVerifiedUptime)reasons.push('UPTIME');
 if(day.longestGapMinutes>POLICY.maxGapMinutes)reasons.push('RECORDER_GAP');
 if(venues.some(v=>perVenue[v].coverage<POLICY.minVenueCoverage||perVenue[v].longestGapMinutes>POLICY.maxGapMinutes))reasons.push('VENUE_COVERAGE_OR_GAP');
 if(!storageVerified)reasons.push('STORAGE_UNVERIFIED');
 else if(bn>POLICY.maxDailyNewBytes)reasons.push('STORAGE_BUDGET');
 if(!verifiedRecords)reasons.push('NO_INDEPENDENT_RECEIPTS');
 return {status:reasons.length?'FAIL':'PASS',reasons,policy:POLICY,startMs,endMs,...day,
  storageVerified,periodNewBytes:storageVerified?bn:null,
  integrityNote:'Expected slots are generated independently. A verifier must attest immutable durable receipts and witnessed clocks; this evaluator cannot certify the verifier itself.'};
}
