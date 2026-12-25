import json
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from pathlib import Path
from threading import Thread, Event
from urllib.request import urlopen, Request
from urllib.error import HTTPError
import http.server

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from xrp_desktop_engine import *

T = 1800000000
def iso(t): return datetime.fromtimestamp(t, timezone.utc).isoformat()
def trade(i, t, maker="sell", p=1.0, size=2):
    return {"trade_id":i,"time":iso(t),"price":str(p),"size":str(size),"side":maker}
def candle_rows(n=24):
    return [[T-300*i,.9+i/10000,1.1+i/10000,1.,1.05-i/10000,10] for i in range(n,0,-1)]
def market(ticker="KXXRP15M-TEST", start=T-300, close=T+600):
    return {"ticker":ticker,"market_type":"binary","status":"active",
            "open_time":iso(start),"close_time":iso(close),"floor_strike":1.0}
def result():
    return {**market(start=T-900,close=T-30),"status":"finalized","settlement_ts":iso(T-10),"result":"yes"}

class TestData(unittest.TestCase):
    def test_maker_side_inverted(self):
        self.assertEqual(parse_trades([trade(1,T,"buy")],T)[0][4],"sell")
    def test_future_and_invalid(self):
        for row in (trade(1,T+3), trade(1,T,size=0), trade(1,T,p="nan")):
            with self.assertRaises(ValueError): parse_trades([row],T)
    def test_gap_and_duplicate(self):
        tape=Tape()
        a=parse_trades([trade(1,T-1)],T)
        tape.ingest(a,T)
        tape.ingest(a,T+1)
        self.assertEqual(len(tape.rows),1)
        tape.ingest(parse_trades([trade(2,T+2)],T+2),T+2)
        self.assertEqual(tape.gap_count,1)
        self.assertEqual(tape.continuous_since,T+2)
        self.assertIsNone(tape.spot(T+11))
    def test_conflicting_identity(self):
        tape=Tape(); tape.ingest(parse_trades([trade(1,T)],T),T)
        with self.assertRaises(ValueError): tape.ingest(parse_trades([trade(1,T,p=1.2)],T+1),T+1)
        self.assertIsNone(tape.spot(T+1))
    def test_book(self):
        b=parse_book({"bids":[[.9,30]],"asks":[[1.,10]]})
        self.assertEqual(b["bid_share"],.75)
        with self.assertRaises(ValueError):parse_book({"bids":[[1.1,30]],"asks":[[1.,10]]})

class TestChart(unittest.TestCase):
    def test_closed_only(self):
        bars=parse_candles(candle_rows()+[[T,.9,1.1,1,1,1]],T)
        self.assertEqual(len(bars),24)
        self.assertEqual(chart_role(bars,T)["direction"],"UP")
    def test_missing_bar(self):
        bars=parse_candles(candle_rows()[:-1],T)
        self.assertEqual(chart_role(bars,T)["status"],"WAIT")
    def test_next_close_not_fabricated(self):
        bars=parse_candles(candle_rows(),T)
        self.assertEqual(chart_role(bars,T+300)["status"],"WAIT")

class TestPattern(unittest.TestCase):
    def test_wick_not_breakout(self):
        rows=candle_rows();rows[-1]=[T-300,.95,1.3,1.02,1.05,3]
        self.assertEqual(pattern_role(parse_candles(rows,T),T)["detail"],"Wick rejection")
    def test_close_breakout(self):
        rows=candle_rows();rows[-1]=[T-300,.95,1.3,1.02,1.2,3]
        self.assertEqual(pattern_role(parse_candles(rows,T),T)["detail"],"Close above prior range")

class TestMomentum(unittest.TestCase):
    def build(self, flip=False):
        tape=Tape()
        for i in range(65):
            rows=[trade(j+1,T+j,"buy" if flip and j>=35 else "sell",p=1 if j<35 else .95) for j in range(max(0,i-4),i+1)]
            tape.ingest(parse_trades(rows,T+i),T+i)
        return tape
    def test_coverage_and_cvd(self):
        tape=self.build()
        self.assertEqual(tape.flow(T+59)["status"],"WAIT")
        flow=tape.flow(T+64)
        self.assertEqual(flow["status"],"READY")
        self.assertEqual(flow["buy_share"],1)
        self.assertEqual(flow["cvd"],120)
        self.assertEqual(flow["trade_count"],60)
    def test_disconnection_clears(self):
        tape=self.build();tape.failure()
        self.assertEqual(tape.flow(T+64)["status"],"WAIT")

class TestReversal(unittest.TestCase):
    def test_pressure_flip(self):
        tape=TestMomentum().build(True);now=T+64
        self.assertEqual(reversal_role(tape,now,tape.flow(now))["status"],"WARNING")
    def test_requires_complete_flow(self):
        self.assertEqual(reversal_role(Tape(),T,role("WAIT","missing"))["status"],"WAIT")

class TestSettlement(unittest.TestCase):
    def test_active_contract(self):
        c=active_market([market()],T)
        self.assertEqual(c["target"],1.0)
        self.assertIsNone(active_market([market(close=T-1)],T))
        self.assertIsNone(active_market([market(),market("KXXRP15M-OTHER")],T))
        self.assertIsNone(active_market([market("KXBTC15M-TEST")],T))
    def test_earlier_open(self):
        self.assertEqual(active_market([market(start=T-1500)],T)["start"],T-300)
    def test_official_final(self):
        self.assertEqual(finalized(result(),T)["result"],"yes")
        self.assertIsNone(finalized({**result(),"status":"settled"},T))
        self.assertIsNone(finalized({**result(),"settlement_ts":iso(T+1)},T))

class TestResearch(unittest.TestCase):
    def setUp(self): self.j=Journal(":memory:")
    def tearDown(self): self.j.close()
    def test_immutable_checkpoint(self):
        c=active_market([market()],T)
        self.j.capture(c,600,T,{"status":"READY","price":1})
        self.j.capture(c,600,T+1,{"status":"WAIT","price":2})
        row=self.j.db.execute("SELECT payload FROM checkpoints").fetchone()
        self.assertEqual(json.loads(row[0])["price"],1)
    def test_no_hindsight_or_false_match(self):
        c=active_market([market()],T)
        self.j.capture(c,600,T+601,{"status":"READY"})
        self.assertEqual(self.j.counts(),(0,0))
        self.j.capture(c,600,T+601,{"status":"MISSED"})
        self.j.settle(finalized(result(),T))
        self.assertEqual(self.j.counts(),(1,0))
    def test_matching_and_conflict(self):
        c=active_market([market()],T)
        self.j.capture(c,600,T,{"status":"WAIT"})
        o={"ticker":c["ticker"],"close":c["close"],"target":c["target"],"result":"yes","settled":T+610}
        self.j.settle(o); self.j.settle(o)
        self.assertEqual(self.j.counts(),(1,1))
        with self.assertRaises(ValueError):self.j.settle({**o,"result":"no"})
    def test_missing_and_persistence(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"journal.db"
            j=Journal(path);e=Engine(j)
            e.update("market",{"markets":[market()]},T+30)
            e.snapshot(T+30)
            e.snapshot(T+601)
            rows=j.db.execute("SELECT payload FROM checkpoints").fetchall()
            self.assertEqual(len(rows),6)
            self.assertTrue(all(json.loads(r[0])["status"]=="MISSED" for r in rows))
            j.close();j=Journal(path)
            self.assertEqual(j.counts(),(6,0));j.close()

class TestSupervisor(unittest.TestCase):
    def test_no_forced_forecast(self):
        j=Journal(":memory:");e=Engine(j)
        e.update("market",{"markets":[market()]},T)
        x=e.snapshot(T)
        self.assertEqual(x["supervisor"]["status"],"WAIT")
        self.assertIsNone(x["spot"])
        self.assertNotIn("forecast",x)
        self.assertEqual(len(x["roles"]),7)
        e.fail("market", "timeout")
        self.assertIsNone(e.snapshot(T+1)["contract"])
        j.close()

class TestBackground(unittest.TestCase):
    def test_engine_continues_without_browser(self):
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"journal.db";shared=Shared();stop=Event();errors=[]
            def fetch(url):
                now=time.time()
                if url==URLS["trades"]: return [trade(1,now-1)]
                if url==URLS["candles"]: return []
                if url==URLS["book"]: return {"bids":[[.9,30]],"asks":[[1.,10]]}
                if url==URLS["market"]: return {"markets":[market(start=now-303,close=now+597)]}
                return {"markets":[]}
            def worker():
                j=Journal(path)
                try: run_monitor(Engine(j),shared,stop,fetch)
                except Exception as exc: errors.append(exc)
                finally: j.close()
            thread=Thread(target=worker);thread.start()
            try:
                deadline=time.monotonic()+5
                while time.monotonic()<deadline:
                    x=shared.get()
                    if x and x["contract"]: break
                    time.sleep(.1)
                else: self.fail("No active fixture")
                t=x["timestamp"]
                time.sleep(1.1)
                self.assertGreater(shared.get()["timestamp"],t)
            finally:
                stop.set();thread.join(5)
            self.assertFalse(thread.is_alive())
            self.assertFalse(errors)
            j=Journal(path);self.assertGreater(j.counts()[0],0);j.close()

class TestLocalAPI(unittest.TestCase):
    def test_read_only_and_stale(self):
        s=Shared()
        server=http.server.ThreadingHTTPServer(("127.0.0.1",0),handler(s))
        thread=Thread(target=server.serve_forever,daemon=True);thread.start()
        url=f"http://127.0.0.1:{server.server_port}"
        try:
            with self.assertRaises(HTTPError) as err: urlopen(url+"/api/status")
            self.assertEqual(err.exception.code,503)
            s.set({"timestamp":time.time(),"version":VERSION})
            with urlopen(Request(url+"/api/status",headers={"Origin":ORIGIN})) as r:
                self.assertEqual(r.status,200)
                self.assertEqual(r.headers["Access-Control-Allow-Origin"],ORIGIN)
            for req in (Request(url+"/api/status",headers={"Origin":"https://other.example"}),Request(url+"/private.db"),Request(url+"/api/status",method="POST")):
                with self.assertRaises(HTTPError):urlopen(req)
            s.set({"timestamp":time.time()-20})
            with self.assertRaises(HTTPError) as err:urlopen(url+"/api/status")
            self.assertEqual(err.exception.code,503)
        finally:
            server.shutdown();server.server_close();thread.join()

if __name__ == "__main__":
    unittest.main()
