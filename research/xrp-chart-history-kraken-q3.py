
from data_rights_guard import require_data_rights
require_data_rights(['kraken'], ['collect', 'cache', 'backtest'])
import csv, hashlib, io, json, zipfile
import subprocess, re
URL = 'https://assets.kraken.com/marketing/institutions/Kraken_OHLCVT_2026Q3.zip'
SIZE = 576348633
class RemoteArchive(io.RawIOBase):
    def __init__(self): self.pos=0; self.cache={}; self.etag=None
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self,off,whence=0):
        p=[off,self.pos+off,SIZE+off][whence]
        if p<0: raise ValueError('negative offset')
        self.pos=p
        return p
    def read(self,n=-1):
        n=min(SIZE-self.pos,n if n>=0 else SIZE-self.pos)
        if n<=0: return b''
        if n>16_000_000: raise ValueError('large read rejected')
        out=[]
        while n:
            lo=self.pos//1_048_576*1_048_576
            hi=min(SIZE-1,lo+1_048_575)
            if lo not in self.cache:
                r=subprocess.run(['curl','-fsSL','--max-time','30','--range',f'{lo}-{hi}','-D','/dev/stderr',URL],capture_output=True,check=True)
                headers=r.stderr.decode('iso-8859-1')
                etags=re.findall(r'^etag:\s*(\S+)',headers,flags=re.I|re.M)
                ranges=re.findall(r'^content-range:\s*(bytes [0-9-]+/[0-9]+)',headers,flags=re.I|re.M)
                if not etags or ranges!=[f'bytes {lo}-{hi}/{SIZE}'] or self.etag not in (etags[-1],None):
                    raise ValueError('unexpected archive range')
                self.etag=etags[-1]
                raw=r.stdout
                if len(raw)!=hi-lo+1: raise ValueError('truncated')
                self.cache[lo]=raw
            k=min(n,hi-self.pos+1)
            out.append(self.cache[lo][self.pos-lo:self.pos-lo+k])
            self.pos+=k;n-=k
        return b''.join(out)
ra=RemoteArchive()
with zipfile.ZipFile(ra) as a:
    names=[n for n in a.namelist() if n.split('/')[-1].upper().endswith('_1.CSV') and 'XRP' in n.upper() and 'USD' in n.upper()]
    exact=[n for n in names if n.split('/')[-1].upper()=='XRPUSD_1.CSV']
    if len(exact)!=1: raise ValueError(f'cannot disambiguate member {names}')
    n=exact[0]
    blob=a.read(n)
    m=a.getinfo(n)
    if hashlib.sha256(blob).hexdigest() != 'c68c49abbc565b6f6a1619913508f4194f329b4267b2af4e50d0d4b4475bc45c':
        raise ValueError('archive member changed; do not silently substitute')
    print(json.dumps(dict(source=URL,etag=ra.etag,archiveBytes=SIZE,member=n,memberCRC32=f'{m.CRC:08x}',memberSHA256=hashlib.sha256(blob).hexdigest(),bars=list(csv.reader(io.StringIO(blob.decode('ascii')))))))
