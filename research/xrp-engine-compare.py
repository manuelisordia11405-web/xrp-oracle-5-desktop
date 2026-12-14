#!/usr/bin/env python3
"""Retrospective Coinbase XRP-USD engine comparison, paper research only.
Run from research/: python3 xrp-engine-compare.py
"""

from data_rights_guard import require_data_rights
require_data_rights(['coinbase'], ['collect', 'model', 'validate'])
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor
from importlib.util import spec_from_file_location,module_from_spec
from pathlib import Path
import hashlib,json,math,sys
def load_history():
    spec=spec_from_file_location('history_baseline',Path(__file__).with_name('xrp-history-baseline.py'))
    m=module_from_spec(spec)
    spec.loader.exec_module(m)
    return m
def sig(z): return 1/(1+math.exp(-max(-32,min(32,z))))
def dot(w,x):return sum(a*b for a,b in zip(w,x))
def fit(xs,ys,l2=.03):
    w=[0.0]*len(xs[0])
    for _ in range(700):
        g=[l2*v if i else 0.0 for i,v in enumerate(w)]
        for x,y in zip(xs,ys):
            e=(sig(dot(w,x))-y)/len(ys)
            for i,v in enumerate(x):g[i]+=e*v
        w=[v-.12*d for v,d in zip(w,g)]
    return w
def features(c,h):
    i=14-h
    spot=c[i][4]
    ret=lambda a,b:1e4*math.log(a/b)
    bars=c[i-4:i+1]
    prev=c[i-9:i-4]
    vol=sum(r[5] for r in bars)
    prevvol=sum(r[5] for r in prev)
    if not prevvol:return None
    return ([ret(spot,c[0][3])],[*(ret(spot,c[i-d][4]) for d in [1,3,5]),sum(ret(r[2],r[1]) for r in bars)/5,math.log1p(vol/prevvol)])
def gather(rows,a,b,h):
    good=[]; reasons={'missing_candle':0,'tie':0,'missing_feature':0,'purged':0}
    for t in range(a,b,900):
        # Drop boundary rounds so feature/label windows do not abut another partition.
        if t==a or t==b-900: reasons['purged']+=1;continue
        c=[rows.get(u) for u in range(t,t+900,60)]
        if None in c:reasons['missing_candle']+=1;continue
        fs=features(c,h)
        if fs is None:reasons['missing_feature']+=1;continue
        if c[-1][4]==c[0][3]:reasons['tie']+=1;continue
        good.append((int(c[-1][4]>c[0][3]),fs))
    return good,{'expected':(b-a)//900,'included':len(good),'NO_SIGNAL':reasons['missing_candle']+reasons['missing_feature'],'exclusions':reasons}
def score(obs,ps):
    n=len(obs)
    if not n:return {'n':0}
    bins=[[] for _ in range(10)]
    for (y,_),p in zip(obs,ps):bins[min(9,int(10*p))].append((y,p))
    return {'n':n,'correct':sum((p>=.5)==bool(y) for (y,_),p in zip(obs,ps)),
            'accuracy':sum((p>=.5)==bool(y) for (y,_),p in zip(obs,ps))/n,
            'brier':sum((p-y)**2 for (y,_),p in zip(obs,ps))/n,
            'log_loss':-sum(math.log(max(1e-12,p if y else 1-p)) for (y,_),p in zip(obs,ps))/n,
            'calibration':[{'range':[i/10,(i+1)/10],'n':len(b),'mean_probability':sum(p for y,p in b)/len(b),'observed_up':sum(y for y,p in b)/len(b)} for i,b in enumerate(bins) if b]}
def run_fit(train,cal,test,key):
    pick=lambda r:[*r[1][0],*r[1][1]] if key=='combined' else r[1][0 if key=='strike_only' else 1]
    f=[pick(r) for r in train]; n=len(f)
    m=[sum(vals)/n for vals in zip(*f)]
    sd=[math.sqrt(sum((v-u)**2 for v in vals)/n) or 1 for vals,u in zip(zip(*f),m)]
    scale=lambda x:[1,*((v-u)/s for v,u,s in zip(x,m,sd))]
    w=fit([scale(x) for x in f],[r[0] for r in train])
    raw=lambda r:dot(w,scale(pick(r)))
    cw=fit([[1,raw(r)] for r in cal],[r[0] for r in cal],.005)
    return [sig(dot(cw,[1,raw(r)])) for r in test]
def compare(rows,a,b,c,d,h):
    train,tr=gather(rows,a,b,h);cal,ca=gather(rows,b,c,h);test,te=gather(rows,c,d,h)
    result={'train':tr,'calibration':ca,'holdout':te}
    if min(len(train),len(cal),len(test))<20 or any(len(set(r[0] for r in g))<2 for g in [train,cal]):
        result['status']='insufficient_data';return result
    wrong=[i for i,r in enumerate(test) if (r[1][0][0]>=0)!=bool(r[0])]
    p={key:run_fit(train,cal,test,key) for key in ['strike_only','candle_indicators_only','combined']}
    p['hard_target_side']=[float(r[1][0][0]>=0) for r in test]
    p['empirical_train']=[(sum(r[0] for r in train)+1)/(len(train)+2)]*len(test)
    result['engines']={k:{'all':score(test,v),'wrong_target_subset':score([test[i] for i in wrong],[v[i] for i in wrong])} for k,v in p.items()}
    return result
def main():
    m=load_history()
    a,c,d=m.START,m.SPLIT,m.END
    b=int(datetime(2026,12,1,tzinfo=timezone.utc).timestamp())
    rows={}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for batch in pool.map(m.fetch,range(a,d,14400)):rows.update(batch)
    data={'scope':'Retrospective Coinbase XRP/USD opening-vs-closing spot proxy; not Oracle, not Kalshi, not prospective.',
          'full_oracle':'Unavailable: required pre-cutoff trade, book, and contextual inputs not present in candles; no proxy substituted for parity.',
          'source':m.BASE,'boundaries_utc':[m.iso(t) for t in [a,b,c,d]],'bars_received':len(rows),'bars_expected':(d-a)//60,
          'canonical_candle_sha256':hashlib.sha256(json.dumps([rows[t] for t in sorted(rows)],separators=(',',':')).encode()).hexdigest(),
          'model':'fixed features; training-only scaling and L2 logistic, subsequent Platt-style calibration, held-out testing; all variants matched by horizon, two boundary rounds excluded per partition.',
          'features':'strike=log(checkpoint close / first candle open); indicator-only=1,3,5-minute returns, trailing mean candle range, trailing5/previous5 volume ratio; combined=all six. No order-book or pressure proxy.',
          'cutoff':'assumes complete candles become available at end; actual ingestion latency unknown.',
          'wrong_target_subset':'diagnostic conditional on realized label; not a live selector or estimate of overall accuracy.',
          'horizons':{h:compare(rows,a,b,c,d,h) for h in [5,3,1]}}
    print(json.dumps(data,indent=2))
def self_test():
    a=1700000100
    rows={a+60*i:[a+60*i,80,120,100,90 if i%15<10 else 110,2] for i in range(60)}
    ok,d=gather(rows,a,a+3600,5)
    assert len(ok)==2 and d['exclusions']['purged']==2
    assert all(y==1 and fs[0][0]<0 for y,fs in ok),ok
    nextc=[rows[a+60*i] for i in range(15)]
    marked=[*nextc[:10],*([[0,1,3,2,2,2]]*5)]
    assert features(nextc,5)==features(marked,5)
    del rows[a+60*18]
    assert gather(rows,a,a+3600,5)[1]['NO_SIGNAL']==1
    s=score([(1,None),(0,None)],[.8,.1])
    assert s['correct']==2 and abs(s['brier']-.025)<1e-12 and len(s['calibration'])==2
    print('5 synthetic assertions passed')
if __name__=='__main__':
    self_test() if '--self-test' in sys.argv else main()
