#!/usr/bin/env python3
# Public, read-only historical fetch; writes JSON only to stdout. Keep raw captures local.

from data_rights_guard import require_data_rights
require_data_rights(['kalshi', 'coinbase', 'kraken', 'bitstamp'], ['collect', 'cache', 'backtest'])
from decimal import Decimal as D
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor,as_completed
import subprocess as sp,json,sys,hashlib
A='https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXXRP15M&min_close_ts=1797191100&max_close_ts=1797212700&limit=100'
def get(u):
 b=sp.check_output(['curl','-LfsS','--max-time','12',u],stderr=sp.PIPE)
 return json.loads(b,parse_float=D),hashlib.sha256(b).hexdigest()
def iso(s):return D(str(datetime.fromisoformat(s.replace('Z','+00:00')).timestamp()))
official,oh=get(A)
markets=sorted(((m,int(iso(m['close_time']))) for m in official['markets'] if m['status']=='finalized' and m['strike_type']=='greater_or_equal'),key=lambda x:x[1])
if official.get('cursor') or [c for _,c in markets] != list(range(1797191100,1797212701,900)):
 raise RuntimeError('Unexpected official market pagination or cohort')
for m,c in markets:
 if c-int(iso(m['open_time']))!=900 or m['result'] not in ('yes','no') or (
     D(m['expiration_value'])>=D(m['floor_strike'])) != (m['result']=='yes'):
  raise RuntimeError(f'Inconsistent official market metadata: {m["ticker"]}')

def pull(v,c):
 # Backfill 120 seconds plus 60 seconds of seed history.
 lower=c-180
 if v=='Coinbase':
  lim=1000; u=f'https://api.coinbase.com/api/v3/brokerage/market/products/XRP-USD/ticker?limit={lim}&start={lower}&end={c}'
  j,h=get(u); a=j['trades'];t=[(iso(x['time']),D(x['price']),str(x['trade_id'])) for x in a]
 elif v=='Kraken':
  lim=1000;u=f'https://api.kraken.com/0/public/Trades?pair=XRPUSD&since={lower*10**9}&count={lim}'
  j,h=get(u); result=j['result'];a=next(z for k,z in result.items() if k!='last');t=[(D(x[2]),D(x[0]),str(x[6])) for x in a]
  if len(a)>=lim and (not t or max(t)[0]<c): return [],u,h,'truncated_before_close'
 else:raise ValueError(v)
 if v!='Kraken' and len(a)>=lim:return [],u,h,'truncated'
 t=sorted((x for x in t if lower<=x[0]<c),key=lambda x:(x[0],int(x[2])))
 return t,u,h,'ok'
def bitstamp():
 u='https://www.bitstamp.net/api/v2/transactions/xrpusd/?time=day';j,h=get(u)
 return sorted((D(x['date']),D(x['price']),str(x['tid'])) for x in j),u,h,'ok'
results={}; errors=[]
with ThreadPoolExecutor(8) as e:
 futures={e.submit(pull,v,c):(v,c) for m,c in markets for v in ['Coinbase','Kraken']}
 futures[e.submit(bitstamp)]=('Bitstamp',0)
 for fut in as_completed(futures):
  k=futures[fut]
  try:results[k]=fut.result()
  except Exception as ex:errors.append((k,str(ex)))

# No imputation across a known transport/data gap. This captures public exchange
# event times, not what a live client actually had at the checkpoint.
out=[]
for m,c in markets:
 if m.get('result') not in ('yes','no') or not m['ticker'].startswith('KXXRP15M-'): continue
 for lead in (0,60):
  end=c-lead
  row=dict(ticker=m['ticker'],close=c,lead=lead,target=str(m['floor_strike']),truth='UP' if m['result']=='yes' else 'DOWN',venues={})
  for v in ('Coinbase','Kraken','Bitstamp'):
   t,u,h,status=results.get((v,c if v!='Bitstamp' else 0),([],None,None,'error'))
   if status!='ok' or not t: continue
   if v=='Bitstamp' and (t[0][0]>end-90 or t[-1][0]<end):continue
   before=sorted([q for q in t if end-90<=q[0]<end-60],key=lambda q:(q[0],int(q[2])))
   inside=sorted([q for q in t if end-60<=q[0]<end],key=lambda q:(q[0],int(q[2])))
   keep=before[-1:]+inside
   row['venues'][v]={'trades':[[str(t-end),str(p),i] for t,p,i in keep],'source':u,'sha256':h}
  out.append(row)
json.dump(dict(rows=out,source=A,sha256=oh,errors=errors),sys.stdout)

