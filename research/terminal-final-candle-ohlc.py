#!/usr/bin/env python3
"""Close-only candle diagnostic for Dec 10 UTC, separate from 60s trade replay."""

from data_rights_guard import require_data_rights
require_data_rights(['kalshi', 'coinbase', 'bitstamp'], ['collect', 'backtest'])
import json
import subprocess
from datetime import UTC, datetime
from decimal import Decimal
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

start=int(datetime(2026,12,10,tzinfo=UTC).timestamp())
end=start+86400
step=240*60
def iso(t):
    return datetime.fromtimestamp(t,UTC).isoformat().replace('+00:00','Z')
def load(item):
    v,a=item
    b=a+step-60
    links={
        'Coinbase':f'https://api.exchange.coinbase.com/products/XRP-USD/candles?granularity=60&start={iso(a)}&end={iso(b)}',
        'Bitstamp':f'https://www.bitstamp.net/api/v2/ohlc/xrpusd/?step=60&limit=240&start={a}&end={b}',
    }
    x=json.loads(subprocess.check_output(['curl','-fsSL','--max-time','20',links[v]]),parse_float=Decimal)
    if v=='Coinbase':
        data={r[0]:(Decimal(r[3]),Decimal(r[4]),Decimal(r[5])) for r in x}
    else:
        data={int(r['timestamp']):(Decimal(r['open']),Decimal(r['close']),Decimal(r['volume'])) for r in x['data']['ohlc']}
    return v, {t:oh for t,oh in data.items() if a<=t<=b}, links[v]
tables={v:{} for v in ('Coinbase','Bitstamp')}
sources=[]
with ThreadPoolExecutor(5) as pool:
    for v,data,url in pool.map(load,((v,a) for v in tables for a in range(start,end,step))):
        tables[v].update(data)
        sources.append(url)
archive=json.loads((Path(__file__).resolve().parents[1]/'research-data'/'settlements.json').read_text(),parse_float=Decimal)
matched={}
for r in archive['rows']:
    c=int(datetime.fromisoformat(r['close_time']).timestamp())
    if start<c<=end and r['strike_type']=='greater_or_equal' and r['result'] in ('yes','no'):
        if c in matched:
            raise RuntimeError('Duplicate close in archive')
        matched[c]=r['result']=='yes'
def measure(prices):
    out=dict(eligible=0,nonflat=0,flat=0,disagreed=0,missing=0)
    for c,up in matched.items():
        o,close,vol=prices.get(c-60,(0,0,0))
        if vol<=0:
            out['missing']+=1
            continue
        out['eligible']+=1
        if o==close:
            out['flat']+=1
        else:
            out['nonflat']+=1
            out['disagreed']+=int((close>o)!=up)
    return out
print(json.dumps(dict(windowStart=iso(start),windowEnd=iso(end),archivedRounds=len(matched),
                      candleResults={v:measure(a) for v,a in tables.items()},sources=sources),indent=2))
