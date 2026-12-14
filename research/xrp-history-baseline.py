#!/usr/bin/env python3
"""Retrospective Coinbase XRP-USD candle proxy, not the Oracle or Kalshi."""

from data_rights_guard import require_data_rights
require_data_rights(['coinbase'], ['collect', 'backtest'])
from datetime import datetime,timezone
from concurrent.futures import ThreadPoolExecutor
import hashlib,json,math,subprocess,sys
from urllib.parse import urlencode
START=int(datetime(2026,11,29,tzinfo=timezone.utc).timestamp())
SPLIT=int(datetime(2026,12,3,tzinfo=timezone.utc).timestamp())
END=int(datetime(2026,12,11,tzinfo=timezone.utc).timestamp())
BASE='https://api.exchange.coinbase.com/products/XRP-USD/candles'
def iso(t): return datetime.fromtimestamp(t,timezone.utc).isoformat().replace('+00:00','Z')
def fetch(a):
    b=min(a+14400,END)
    url=BASE+'?'+urlencode({'granularity':60,'start':iso(a),'end':iso(b)})
    raw=subprocess.check_output(['curl','--fail','--silent','--show-error','--max-time','15',url])
    rows=json.loads(raw)
    if not isinstance(rows,list): raise ValueError('Invalid response')
    parsed={}
    for row in rows:
        if not isinstance(row,list) or len(row)!=6: raise ValueError('Invalid candle')
        ts,lo,hi,op,cl,vol=row
        if not a<=ts<b: continue
        if ts%60 or not all(type(v) in (int,float) and math.isfinite(v) for v in row) or not (0<lo<=min(op,cl)<=max(op,cl)<=hi and vol>=0):
            raise ValueError('Invalid candle values')
        if ts in parsed and parsed[ts]!=row: raise ValueError('Conflicting duplicate')
        parsed[ts]=row
    return parsed
def pick(rows,a,b):
    data=[]; missing=ties=0
    for start in range(a,b,900):
        candles=[rows.get(t) for t in range(start,start+900,60)]
        if None in candles: missing+=1; continue
        opening=candles[0][3]; final=candles[-1][4]
        if final==opening: ties+=1;continue
        observed={}
        for h in [5,3,1]:
            i=14-h
            spot=candles[i][4]; prev=candles[i-3][4]
            observed[h]=(int(spot>=opening),int(spot>=prev))
        data.append((int(final>opening),observed))
    return data,{'expected':(b-a)//900,'complete_untied':len(data),'missing_rounds':missing,'excluded_ties':ties}
def scores(data,probs):
    n=len(data)
    if not n:return None
    ys=[v[0] for v in data]
    return {'n':n,'correct':sum((p>=.5)==bool(y) for p,y in zip(probs,ys)),'accuracy':sum((p>=.5)==bool(y) for p,y in zip(probs,ys))/n,'brier':sum((p-y)**2 for p,y in zip(probs,ys))/n}
def main():
    rows={}
    for batch in ThreadPoolExecutor(max_workers=4).map(fetch,range(START,END,14400)): rows.update(batch)
    train,tr=pick(rows,START,SPLIT);test,te=pick(rows,SPLIT,END)
    result={'scope':'retrospective Coinbase exchange-price proxy; not prospective, not Oracle, not Kalshi', 'source':BASE,'utc_start_inclusive':iso(START),'utc_split':iso(SPLIT),'utc_end_exclusive':iso(END),'cutoff_rule':'Only candles whose end <= checkpoint; assumes candles available at their end, ingestion lag unknown','tie_rule':'Outcome ties excluded, comparator ties map UP; all 15 candles required','bars_expected':(END-START)//60,'bars_received':len(rows),'canonical_candle_sha256':hashlib.sha256(json.dumps([rows[t] for t in sorted(rows)],separators=(',',':')).encode()).hexdigest(),'train':tr,'holdout':te,'holdout_scores':{}}
    for h in [5,3,1]:
        base=(sum(y for y,_ in train)+1)/(len(train)+2)
        result['holdout_scores'][h]={'empirical_train':scores(test,[base]*len(test)),'target_side':scores(test,[f[h][0] for _,f in test]),'three_minute_momentum':scores(test,[f[h][1] for _,f in test])}
    print(json.dumps(result,indent=2))
def self_test():
    a=START
    candles={a+60*i:[a+60*i,1,200,100,90 if i<10 else 110,1] for i in range(15)}
    data,c=pick(candles,a,a+900)
    assert c['complete_untied']==1
    assert data==[(1,{5:(0,1),3:(1,1),1:(1,1)})],data
    assert scores(data,[0.25])=={'n':1,'correct':0,'accuracy':0,'brier':0.5625}
    assert pick({**candles,a+840:[a+840,1,200,100,100,1]},a,a+900)[1]['excluded_ties']==1
    del candles[a+600]
    assert pick(candles,a,a+900)[1]['missing_rounds']==1
    print('4 synthetic assertions passed')
if __name__=='__main__':
    self_test() if '--self-test' in sys.argv else main()
