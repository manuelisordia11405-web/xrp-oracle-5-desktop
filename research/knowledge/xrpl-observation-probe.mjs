const pairs={RLUSD:{currency:'524C555344000000000000000000000000000000',issuer:'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De'},USDC:{currency:'5553444300000000000000000000000000000000',issuer:'rGm7WCVp9gb4jZHWTEtGUr4dd74z2XuWhE'}};
const s=new WebSocket('wss://xrplcluster.com/'), books=Object.values(pairs).map(q=>({taker_gets:{currency:'XRP'},taker_pays:q,both:true}));
const stats={},market={},hist=[],ledgerSeen=new Set();let init=Date.now(),type=null,recv=0,gaps=0,prior=null,closed=false;
s.addEventListener('open',()=>s.send(JSON.stringify({api_version:2,id:'mon',command:'subscribe',streams:['ledger'],books})));
s.addEventListener('message', e=>{
const x=JSON.parse(e.data);
if(x.id==='mon'){console.log('subscription',x.status,x.error);return}
if(x.type==='ledgerClosed'){recv++;if(prior!==null&&x.ledger_index!==prior+1)gaps++;prior=x.ledger_index;return;}
if(x.type!=='transaction')return;
const tx=x.tx_json||x.transaction, meta=x.meta||{};
if(!type){type=x.type;console.log('first',Object.keys(x),tx?.TransactionType,'validated',x.validated,'has affected nodes',meta.AffectedNodes?.length,'has time',Boolean(x.close_time_iso||tx?.date))}
if(!x.validated||meta.TransactionResult!=='tesSUCCESS')return;
const hash=x.hash||tx?.hash;if(hash&&ledgerSeen.has(hash))return;if(hash)ledgerSeen.add(hash);
const at=Date.parse(x.close_time_iso);if(Number.isFinite(at))hist.push((Date.now()-at)/1000);
for(const item of meta.AffectedNodes||[]){
 const n=item.ModifiedNode||item.DeletedNode;if(n?.LedgerEntryType!=='Offer')continue;
 const f=n.FinalFields||{},p=n.PreviousFields||{};
 for(const [key,q] of Object.entries(pairs)){
  const is=(x)=>!!x&&x.currency?.toUpperCase()===q.currency&&x.issuer===q.issuer;
  const isBuy=typeof p.TakerGets==='string'&&is(p.TakerPays),isSell=typeof p.TakerPays==='string'&&is(p.TakerGets);
  if(!isBuy&&!isSell)continue;
  const u=isBuy?'TakerGets':'TakerPays',v=isBuy?'TakerPays':'TakerGets';
  if(typeof f[u]!=='string'||!is(f[v]))continue;
  const amount=(Number(p[u])-Number(f[u]))/1e6, cash=Number(p[v].value)-Number(f[v].value);
  if(!(amount>0&&cash>0))continue;
  if(item.DeletedNode&&f.Account===tx?.Account&&tx?.OfferSequence===f.Sequence)continue;
  const m=market[key]??(market[key]={buy:0,sell:0,modified:0,deleted:0,n:0,v:0,quote:0});
  m.n++;m.v+=amount;m.quote+=cash;m[isBuy?'buy':'sell']+=amount;m[item.ModifiedNode?'modified':'deleted']++;
  stats[tx.TransactionType]=(stats[tx.TransactionType]??0)+1;
 }
}
});
s.addEventListener('error',()=>console.log('socket error'));s.addEventListener('close',()=>{closed=true;});
setTimeout(()=>{console.log(JSON.stringify({duration:(Date.now()-init)/1000,ledgers:recv,skips:gaps,disconnectedBeforeEnd:closed,transactions:ledgerSeen.size,market,stats,age:hist.length?[Math.min(...hist),Math.max(...hist)]:null}));s.close()},90000);
