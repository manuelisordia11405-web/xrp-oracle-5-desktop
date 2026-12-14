#!/usr/bin/env python3
"""Five-minute paired disagreements in the previously frozen XRP proxy experiment."""

from data_rights_guard import require_data_rights
require_data_rights(['coinbase'], ['collect', 'backtest'])
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
import hashlib,json,math,random,statistics,sys
EXPECTED='f9313ef9d9d23e072806947b59588ce4665cab3393e2b420a7f57e9c25fef95e'
def load(filename):
    spec=spec_from_file_location(filename,Path(__file__).with_name(filename+'.py'))
    obj=module_from_spec(spec); spec.loader.exec_module(obj)
    return obj
def exact(a,b):
    return min(1,2*sum(math.comb(a+b,k) for k in range(min(a,b)+1))/2**(a+b))
def interval(values):
    v=sorted(values)
    return [v[int((len(v)-1)*p)] for p in (.025,.975)]
def aggregate(groups):
    return {'n':sum(len(g) for g in groups),'delta':sum(sum(g) for g in groups)}
def boot(groups,n=20000):
    gen=random.Random(20261211);out=[]
    for _ in range(n):
        s=aggregate([gen.choice(groups) for _ in groups])
        out.append(s['delta']/s['n'])
    return interval(out)
def main():
    m=load('xrp-history-baseline')
    cmp=load('xrp-engine-compare')
    a,c,d=m.START,m.SPLIT,m.END
    b=int(datetime(2026,12,1,tzinfo=timezone.utc).timestamp()); rows={}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for batch in pool.map(m.fetch,range(a,d,14400)):rows.update(batch)
    candle_hash=hashlib.sha256(json.dumps([rows[t] for t in sorted(rows)],separators=(',',':')).encode()).hexdigest()
    if candle_hash!=EXPECTED: raise ValueError('Frozen candle-set digest mismatch: do not characterize a different sample')
    train,_=cmp.gather(rows,a,b,5); cal,_=cmp.gather(rows,b,c,5); obs,cov=cmp.gather(rows,c,d,5)
    ps=cmp.run_fit(train,cal,obs,'combined')
    ts=[]
    for t in range(c+900,d-900,900):
        bar=[rows.get(u) for u in range(t,t+900,60)]
        if None not in bar and cmp.features(bar,5) is not None and bar[-1][4]!=bar[0][3]:ts.append(t)
    if not len(obs)==len(ps)==len(ts)==757: raise ValueError('Unexpected membership')
    daily=defaultdict(lambda:{'delta_rows':[],'rescued':0,'newly_wrong':0})
    records=[]
    for (y,([strike],features)),p,t in zip(obs,ps,ts):
        hard=int(strike>=0); pred=int(p>=.5)
        day=m.iso(t)[:10]
        delta=int(pred==y)-int(hard==y)
        daily[day]['delta_rows'].append(delta)
        if not delta:continue
        group='rescued' if delta>0 else 'newly_wrong'; daily[day][group]+=1
        sign=1 if hard else -1
        vals={'absolute_distance_bps':abs(strike),'aligned_1min_return_bps':sign*features[0],'aligned_3min_return_bps':sign*features[1],'aligned_5min_return_bps':sign*features[2],'mean_5m_candle_range_bps':features[3],'recent_over_previous_5m_volume_ratio':math.expm1(features[4]),'model_probability_against_target_side':1-p if hard else p}
        records.append({'checkpoint_utc':m.iso(t+600),'classification':group,'hard_direction':hard,'combined_up_probability':p,'realized_up':y,'cutoff_features':vals})
    r=sum(x['rescued'] for x in daily.values()); w=sum(x['newly_wrong'] for x in daily.values())
    if (r,w)!=(30,20):raise ValueError('Fixed model results changed')
    descriptions={}
    for group in ('rescued','newly_wrong'):
        g=[x['cutoff_features'] for x in records if x['classification']==group]
        descriptions[group]={k:{'median':statistics.median(r[k] for r in g),'q1':statistics.quantiles([r[k] for r in g],n=4,method='inclusive')[0],'q3':statistics.quantiles([r[k] for r in g],n=4,method='inclusive')[2]} for k in g[0]}
    days={k:{'n':len(v['delta_rows']),'rescued':v['rescued'],'newly_wrong':v['newly_wrong'],'net':sum(v['delta_rows'])} for k,v in daily.items()}
    print(json.dumps({'scope':'Frozen retrospective Coinbase exchange proxy; neither Kalshi nor V15 spot/trade parity', 'candle_hash':candle_hash,'holdout':cov,'rescued':r,'newly_wrong':w,'net_correct':r-w,'accuracy_difference':(r-w)/len(obs),'exact_paired_binomial_two_sided_p_iid_reference':exact(r,w),'whole_utc_day_bootstrap_95pct_accuracy_difference':boot([v['delta_rows'] for v in daily.values()]),'uncertainty_note':'Eight daily blocks only; paired exact-test reference assumes independent discordance; block bootstrap exploratory. Cutoff-known feature summaries conditional on observed outcome and disagreement are descriptive; no gate chosen from holdout. Features assume timely closed candles, ingestion timestamps unavailable.','daily':days,'cutoff_feature_summary':descriptions,'disagreements':records},indent=2))
def self_test():
    assert abs(exact(3,0)-.25)<1e-12
    assert exact(5,5)==1
    assert boot([[1,0],[1,0]],n=100)==[.5,.5]
    assert aggregate([[1,0,-1],[1,1]])=={'n':5,'delta':2}
    print('4 synthetic assertions passed')
if __name__=='__main__':
    self_test() if '--self-test' in sys.argv else main()
