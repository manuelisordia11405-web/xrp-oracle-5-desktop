"""Research only. Reads the append-only capture. Prints aggregates, never raw fills."""
import collections as C, datetime as dt, json, math, statistics as st, sys
filename=sys.argv[1]
rows=[]
with open(filename) as f:
    for line in f:
        if line.endswith('\n'): rows.append(json.loads(line))
counts=C.Counter(r['type'] for r in rows); starts=[r for r in rows if r['type']=='start_or_resume']
if not starts: raise SystemExit('No verified start receipt')
start=starts[0]['config']['start'];end=starts[0]['config']['end'];duration=min(end,rows[-1]['t'])-start
def time(t):return dt.datetime.fromtimestamp(t/1000,dt.timezone.utc).isoformat() if t else None
valid_ledgers=[r for r in rows if r['type']=='ledger' and start<=r['rx']<=end and type(r.get('at')) is int]
reference=[r for r in rows if r['type']=='reference' and start<=r['received']<=end]
pairs=starts[0]['config']['pairs']; by_pair={}
warnings=C.defaultdict(C.Counter)
outcomes={r['id']:r for r in rows if r['type']=='outcome'};decisions=[r for r in rows if r['type']=='decision']
# A stable minute requires ledger receipts, no known issue, and enough fresh USD samples.
unstable=set()
for r in rows:
    if r['type']=='ledger_gap' or (r['type']=='ledger_connection' and r.get('state')=='down'):
        ms=r['t']//60000;unstable.update((ms-1,ms,ms+1))
notice=C.Counter(r['rx']//60000 for r in valid_ledgers)
refmin=C.defaultdict(list)
for r in reference:refmin[r['at']//60000].append(r)
for pair in pairs:
    fills=[r for r in rows if r['type']=='fill' and r.get('pair')==pair and start<=r['received']<=end]
    bins=C.defaultdict(list)
    for q in fills:bins[q['at']//60000].append(q)
    aligned={}
    for m,f in bins.items():
        if (m in unstable or m not in notice or len(refmin[m])<20):continue
        nearest=max(refmin[m],key=lambda r:r['at'])
        if nearest['at']%60000<52000:continue
        v=sum(q['quantity'] for q in f)
        if v>0:aligned[m]=(sum(q['quote'] for q in f)/v,nearest['p'])
    returns=[(math.log(p/aligned[m-1][0]),math.log(q/aligned[m-1][1])) for m,(p,q) in sorted(aligned.items()) if m-1 in aligned]
    corr=None
    if len(returns)>=20:
        a,b=zip(*returns)
        if st.pstdev(a)>0 and st.pstdev(b)>0:corr=st.correlation(a,b)
    receip=[(r['received']-r['at'])/1000 for r in fills]
    # Three contiguous minute buckets are an exploratory acceleration measure,
    # not a frozen rule. No interpolation over seconds or empty minutes.
    shares={m:sum(q['quantity'] for q in f if q['side']=='sell')/sum(q['quantity'] for q in f)
      for m,f in bins.items() if len(f)>=4 and m not in unstable and m in notice and sum(q['quantity'] for q in f)>0}
    changes=[shares[m]-shares[m-1] for m in shares if m-1 in shares]
    acceleration=[shares[m]-2*shares[m-1]+shares[m-2] for m in shares if m-1 in shares and m-2 in shares]
    by_pair[pair]={'sell_share_changes_n':len(changes),'sell_share_acceleration_n':len(acceleration),
        'median_abs_sell_share_change_pp':100*st.median(map(abs,changes)) if changes else None,
        'median_abs_sell_share_acceleration_pp':100*st.median(map(abs,acceleration)) if acceleration else None,
        'fills':len(fills),'active_fill_minutes':len(bins),'elapsed_fills_per_min':len(fills)*60000/duration if duration>0 else None,
        'observed_buy_xrp':sum(r['quantity'] for r in fills if r['side']=='buy'),'observed_sell_xrp':sum(r['quantity'] for r in fills if r['side']=='sell'),
        'median_ledger_close_to_receive_s':st.median(receip) if receip else None,
        'correlation_on_matched_consecutive_minute_returns':corr,'n_correlation_returns':len(returns)}
for d in decisions:
    z=warnings[(d['pair'],d['horizon'])];z['checkpoints']+=1
    if d['forecast'] is None:z['no_call']+=1;z['reason_'+str(d['reason'])]+=1
    y=outcomes.get(d['id'])
    if not y:z['pending']+=1;continue
    if y['status']!='observed':z[y['status']]+=1;continue
    z['observed_outcomes']+=1
    if y['direction']=='FLAT':z['flat_outcome']+=1
    if d.get('baseline') in ('UP','DOWN') and y['direction'] in ('UP','DOWN') and d['baseline']!=y['direction']:
        z['observed_reversals']+=1
        if d['forecast'] is None or d['forecast']!=y['direction']:z['missed_reversals']+=1
    if d['forecast'] is None:continue
    z['scored_alerts']+=1
    z['hit' if d['forecast']==y['direction'] else 'false_alert']+=1
    if d.get('baseline') in ('UP','DOWN'):
        z['paired_n']+=1
        z['paired_alert_correct']+=int(d['forecast']==y['direction'])
        z['paired_continuation_correct']+=int(d['baseline']==y['direction'])
summary=dict(first_utc=time(start),planned_stop_utc=time(end),observed_through_utc=time(rows[-1]['t']),
    elapsed_minutes=duration/60000,venue_counts=counts,minutes_with_ledger_notices=len(notice),minutes_with_20_reference_samples=sum(len(v)>=20 for v in refmin.values()),
    by_pair=by_pair,warnings={f'{p}/{h}s':dict(c) for (p,h),c in warnings.items()},
    limitation='Conservative matched-offer subset, no Kalshi settlement, no finding of predictive skill from overlap or low alert count.')
print(json.dumps(summary,indent=2))
