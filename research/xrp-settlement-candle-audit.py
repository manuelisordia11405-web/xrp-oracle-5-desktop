
from data_rights_guard import require_data_rights
require_data_rights(['kalshi', 'coinbase', 'bitstamp'], ['collect', 'backtest'])
import subprocess
import datetime as d, json
from tempfile import TemporaryDirectory
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal as D
from pathlib import Path
# Fixed historical cohort; no orders, credentials, or forward fills.
archive = json.loads((Path(__file__).resolve().parents[1] / 'research-data/settlements.json').read_text())['rows']
cache_dir = TemporaryDirectory(prefix='xrp-boundary-audit-')
cache = Path(cache_dir.name)
start=int(d.datetime.fromisoformat('2026-12-10T00:00:00+00:00').timestamp())
end=int(d.datetime.fromisoformat('2026-12-11T00:00:00+00:00').timestamp())
step=240*60
def iso(s): return d.datetime.fromtimestamp(s,d.UTC).isoformat().replace('+00:00','Z')
def load(job):
 venue,a=job; b=a+step-60
 url={'Coinbase':f'https://api.exchange.coinbase.com/products/XRP-USD/candles?granularity=60&start={iso(a)}&end={iso(b)}','Bitstamp':f'https://www.bitstamp.net/api/v2/ohlc/xrpusd/?step=60&limit=240&start={a}&end={b}'}[venue]
 try:
  f=cache / f'{venue}-{a}.json'
  if not f.exists():
   f.write_bytes(subprocess.check_output(["curl","-fsS","--max-time","20",url]))
  raw=json.loads(f.read_text(),parse_float=D)
  return venue, ({x[0]:(x[3],x[2],x[4]) for x in raw} if venue=='Coinbase' else {int(x['timestamp']):(D(x['low']),D(x['high']),D(x['close'])) for x in raw['data']['ohlc']}), None
 except Exception as e: return venue,{},str(e)
data={v:{} for v in ('Coinbase','Bitstamp')}
with ThreadPoolExecutor(5) as pool:
 for v,x,err in pool.map(load,((v,a) for v in data for a in range(start,end,step))):
  data[v].update(x)
  if err: print(v,err)
tick=D('.0001')
print('lead, matched, opposite sides, per venue [flags, directional flags, correct flags, outside, correct outside, ties], examples')
for lead in (10,5,3,1,0):
 n=split=0; per={v:[0,0,0,0,0,0] for v in data}; examples=[]
 for r in archive:
  close=int(d.datetime.fromisoformat(r['close_time']).timestamp())
  if not start<close<=end: continue
  t=close-(lead+1)*60; target=D(str(r['floor_strike']))
  if any(t not in x for x in data.values()): continue
  n+=1; signs=[]
  for v,x in data.items():
   l,h,p=x[t]; delta=p-target; y=r['result']=='yes'
   sign=(delta>0)-(delta<0); signs.append(sign)
   band=max(tick,h-l); near=abs(delta)<=band; c=sign!=0 and (sign>0)==y
   a=per[v]; a[0]+=near;a[1]+=near and sign!=0;a[2]+=near and c
   a[3]+=not near;a[4]+=not near and c;a[5]+=sign==0
  split+=signs[0]*signs[1]<0
  if signs[0]*signs[1]<0 and len(examples)<2:
   examples.append((r['ticker'],str(target),r['result'],*[str(x[t][2]) for x in data.values()]))
 print(lead,n,split,per,examples)
print({v:len(x) for v,x in data.items()})
