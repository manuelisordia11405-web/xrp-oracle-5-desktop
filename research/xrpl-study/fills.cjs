const ledgerFills=(()=>{
 const pairs={
  RLUSD:Object.freeze({currency:'524C555344000000000000000000000000000000',issuer:'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De'}),
  USDC:Object.freeze({currency:'5553444300000000000000000000000000000000',issuer:'rGm7WCVp9gb4jZHWTEtGUr4dd74z2XuWhE'}),
  USD_Bitstamp_IOU:Object.freeze({currency:'USD',issuer:'rvYAfWj5gh67oV6fW32ZzP3Aw4Eubs59B'})
 };
 const is=(a,b)=>a&&typeof a==='object'&&String(a.currency).toUpperCase()===b.currency&&a.issuer===b.issuer;
 const drops=x=>typeof x==='string'&&/^[0-9]+$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):NaN;
 const positive=n=>Number.isFinite(n)&&n>0;
 const hash=x=>typeof x==='string'&&/^[0-9A-F]{64}$/i.test(x);
 function read(m){
  const tx=m?.tx_json??m?.transaction,meta=m?.meta,h=m?.hash??tx?.hash,ledger=m?.ledger_hash;
  if(m?.type!=='transaction'||m.validated!==true||!hash(h)||!hash(ledger)||!Number.isSafeInteger(m.ledger_index)||
     meta?.TransactionResult!=='tesSUCCESS'||!Array.isArray(meta.AffectedNodes)||!['Payment','OfferCreate'].includes(tx?.TransactionType)||tx?.DomainID)return [];
  const at=Date.parse(m.close_time_iso);if(!Number.isFinite(at))return [];
  const out=[];
  for(const raw of meta.AffectedNodes){
   const n=raw.ModifiedNode||raw.DeletedNode;if(n?.LedgerEntryType!=='Offer'||!hash(n.LedgerIndex))continue;
   const p=n.PreviousFields,f=n.FinalFields;
   if(!p||!f||f.DomainID||f.Account===tx.Account)continue;
   for(const [pair,q] of Object.entries(pairs)){
    // The resting offer supplies TakerGets; its counterparty is the taker.
    const buy=typeof p.TakerGets==='string'&&is(p.TakerPays,q),sell=typeof p.TakerPays==='string'&&is(p.TakerGets,q);
    if(buy===sell)continue;
    const d=buy?'TakerGets':'TakerPays',u=buy?'TakerPays':'TakerGets';
    if(!is(f[u],q)||typeof p[u].value!=='string'||typeof f[u].value!=='string')continue;
    const x=drops(p[d]),y=drops(f[d]),before=Number(p[u].value),after=Number(f[u].value);
    if(!positive(x)||!Number.isSafeInteger(y)||y<0||!positive(before)||!Number.isFinite(after)||after<0)continue;
    const quantity=(x-y)/1e6,quote=before-after,price=quote/quantity;
    if(![quantity,quote,price].every(positive))continue;
    out.push({key:h.toUpperCase()+':'+n.LedgerIndex.toUpperCase(),ledger:ledger.toUpperCase(),index:m.ledger_index,at,pair,side:buy?'buy':'sell',quantity,quote,price});
   }
  }
  return out;
 }
 const closeEnough=(a,b)=>Math.abs(a-b)<=Math.max(1e-7,Math.abs(b)*1e-7);
 function compare(rows,byLedger,now){
  const newest=rows.at(-1), end=rows.at(-3); // allow for transaction messages arriving after the ledger event
  if(!newest||!end||now-newest.at>20000||now-end.at>26000||now-newest.at< -3000||rows[0].at>end.at-60000)return null;
  let prior=0, matched=0,needed=0,miss=0;const windows=[[],[]];
  for(const row of rows){
   if(row.at<=end.at-60000)continue;
   if(row.index>end.index)break;
   if(prior&&row.index!==prior+1)return null;prior=row.index;
   const a=[...(byLedger.get(row.index)?.values()??[])].filter(v=>v.pair==='RLUSD'&&v.ledger===row.hash&&Math.abs(v.at-row.at)<=1000);
   const x=a.reduce((p,q)=>p+q.quantity,0),z=a.reduce((p,q)=>p+q.quote,0);
   if(row.b)needed++;
   if(!closeEnough(x,row.b?.v??0)||!closeEnough(z,row.b?.pv??0)){miss++;continue;}
   if(row.b)matched++;
   windows[row.at>end.at-30000?1:0].push(...a);
  }
  if(miss)return {ready:false,matched,needed,reason:'Trade stream did not reconcile with '+miss+' ledger summaries.'};
  const all=windows.flat();
  if(all.length<6)return {ready:false,matched,needed,reason:'Only '+all.length+' classified fills in the covered minute; need six.'};
  const sum=(a,s)=>a.reduce((n,v)=>n+(!s||v.side===s?v.quantity:0),0);
  const volume=sum(all),buy=sum(all,'buy');
  const prev=windows[0].length>=4?sum(windows[0],'sell')/sum(windows[0]):null,
        last=windows[1].length>=4?sum(windows[1],'sell')/sum(windows[1]):null;
  return {ready:true,end:end.at,count:all.length,matched,needed,share:buy/volume,prev,last,volume,
          vwap:all.reduce((n,v)=>n+v.quote,0)/volume};
 }
 return {pairs,read,compare};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ledgerFills;
