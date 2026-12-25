"""Read-only XRP desktop research monitor. Python 3.10+, standard library only.
Runs locally until stopped; does not place orders or change GitHub files.
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock, Thread
from urllib.request import Request, urlopen
import argparse
import json
import math
import sqlite3
import time

VERSION = "xrp-desktop-monitor-1"
HOST, PORT = "127.0.0.1", 17353
ORIGIN = "https://manuelisordia11405-web.github.io"
ROOT = Path(__file__).resolve().parent
CB = "https://api.exchange.coinbase.com/products/XRP-USD"
KAL = "https://external-api.kalshi.com/trade-api/v2/markets"
HORIZONS = (600, 360, 300, 180, 120, 60)
INTERVALS = {"trades": 2, "candles": 60, "book": 10, "market": 10, "settled": 60}
URLS = {"trades": CB + "/trades?limit=100",
        "candles": CB + "/candles?granularity=300",
        "book": CB + "/book?level=2",
        "market": KAL + "?series_ticker=KXXRP15M&status=open&limit=10",
        "settled": KAL + "?series_ticker=KXXRP15M&status=settled&limit=100"}


def number(v):
    if isinstance(v, bool):
        raise ValueError("Boolean is not a number")
    x = float(v)
    if not math.isfinite(x):
        raise ValueError("Invalid number")
    return x


def timestamp(s):
    if not isinstance(s, str):
        raise ValueError("Timestamp must include timezone")
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    if d.tzinfo is None:
        raise ValueError("Missing timezone")
    return d.timestamp()


def read_public(url):
    req = Request(url, headers={"Accept": "application/json", "User-Agent": VERSION})
    with urlopen(req, timeout=6) as response:
        if response.geturl() != url:
            raise ValueError("Unexpected feed redirect")
        raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise ValueError("Oversized response")
        return json.loads(raw)


def parse_trades(rows, now):
    if not isinstance(rows, list) or not rows:
        raise ValueError("Empty trade batch")
    result = {}
    for r in rows:
        t, p, size = timestamp(r["time"]), number(r["price"]), number(r["size"])
        ident = int(r["trade_id"])
        maker = r["side"]
        if p <= 0 or size <= 0 or ident <= 0 or maker not in ("buy", "sell") or t > now + 2:
            raise ValueError("Invalid trade")
        item = (t, ident, p, size, "sell" if maker == "buy" else "buy")
        if ident in result and result[ident] != item:
            raise ValueError("Conflicting trade")
        result[ident] = item
    return sorted(result.values())


def parse_candles(rows, now):
    result = {}
    for r in rows:
        t, lo, hi, op, close, vol = map(number, r[:6])
        if t % 300 or lo <= 0 or lo > min(op, close) or hi < max(op, close) or vol < 0:
            raise ValueError("Invalid candle")
        if t + 300 <= now:
            if t in result and result[t] != (t, lo, hi, op, close, vol):
                raise ValueError("Conflicting candle")
            result[t] = (t, lo, hi, op, close, vol)
    return sorted(result.values())


def contiguous_bars(bars, now, n=24):
    expected = math.floor(now / 300) * 300 - 300
    if len(bars) < n or bars[-1][0] != expected:
        return None
    tail = bars[-n:]
    if any(b[0] - a[0] != 300 for a, b in zip(tail, tail[1:])):
        return None
    return tail


def ema(series, n):
    a = series[0]
    for v in series[1:]:
        a += (v - a) * 2 / (n + 1)
    return a


def chart_role(bars, now):
    tail = contiguous_bars(bars, now)
    if tail is None:
        return role("WAIT", "Missing consecutive closed 5m candles")
    prices = [r[4] for r in tail]
    spread = ema(prices, 9) - ema(prices, 21)
    return role("READY", "Closed 5m EMA9 vs EMA21",
                direction="UP" if spread > 0 else "DOWN" if spread < 0 else "FLAT", spread=spread)


def pattern_role(bars, now):
    tail = contiguous_bars(bars, now, 13)
    if tail is None:
        return role("WAIT", "No consecutive closed 5m structure")
    prev, last = tail[:-1], tail[-1]
    hi, lo = max(r[2] for r in prev), min(r[1] for r in prev)
    label = "Close above prior range" if last[4] > hi else "Close below prior range" if last[4] < lo else "Wick rejection" if last[2] > hi or last[1] < lo else "Inside prior range"
    return role("READY", label, resistance=hi, support=lo, candle_time=last[0])


def parse_book(obj):
    def side(name, descending):
        levels = [(number(x[0]), number(x[1])) for x in obj[name]]
        if not levels or any(p <= 0 or v <= 0 for p, v in levels):
            raise ValueError("Invalid book")
        return sorted(levels, reverse=descending)[:10]
    bids, asks = side("bids", True), side("asks", False)
    if bids[0][0] >= asks[0][0]:
        raise ValueError("Crossed book")
    b, a = sum(x[1] for x in bids), sum(x[1] for x in asks)
    return {"bid": bids[0][0], "ask": asks[0][0], "bid_share": b / (a+b)}


def active_market(rows, now):
    candidates = []
    for r in rows:
        try:
            if not r["ticker"].startswith("KXXRP15M-") or r["status"] not in ("active", "open") or r["market_type"] != "binary":
                continue
            opened, close = timestamp(r["open_time"]), timestamp(r["close_time"])
            start = max(opened, close-900)
            target = number(r["floor_strike"])
            if target > 0 and start <= now < close and 0 < close - start <= 900.1:
                candidates.append({"ticker": r["ticker"], "start": start, "close": close, "target": target})
        except (KeyError, ValueError, TypeError):
            continue
    return candidates[0] if len(candidates) == 1 else None


def finalized(row, now):
    try:
        if not row["ticker"].startswith("KXXRP15M-") or row["market_type"] != "binary" or row["status"] != "finalized" or row["result"] not in ("yes", "no"):
            return None
        close, settled = timestamp(row["close_time"]), timestamp(row["settlement_ts"])
        target = number(row["floor_strike"])
        if not close <= settled <= now or target <= 0:
            return None
        return {"ticker": row["ticker"], "close": close, "target": target,
                "result": row["result"], "settled": settled}
    except (KeyError, ValueError, TypeError):
        return None


def role(status, detail, **extra):
    return {"status": status, "detail": detail, **extra}


class Tape:
    def __init__(self):
        self.rows = []
        self.continuous_since = None
        self.last_poll = None
        self.gap_count = 0

    def failure(self):
        self.continuous_since = None
        self.last_poll = None
        self.rows = []

    def ingest(self, rows, now):
        overlap = bool({r[1] for r in self.rows} & {r[1] for r in rows})
        if self.last_poll is None or now - self.last_poll > 8 or not overlap:
            if self.last_poll is not None:
                self.gap_count += 1
            self.rows = []
            self.continuous_since = now
        merged = {r[1]: r for r in self.rows}
        for r in rows:
            if r[1] in merged and merged[r[1]] != r:
                self.failure()
                raise ValueError("Conflicting trade identity")
            merged[r[1]] = r
        self.rows = sorted(r for r in merged.values() if r[0] >= now - 125)
        self.last_poll = now

    def spot(self, now):
        if self.last_poll is None or now-self.last_poll > 8 or not self.rows or now-self.rows[-1][0] > 8 or self.rows[-1][0] > now:
            return None
        return self.rows[-1][2]

    def flow(self, now):
        if self.spot(now) is None or self.continuous_since is None or now-self.continuous_since < 60:
            return role("WAIT", "60s trade coverage incomplete or stale")
        def window(start, end):
            rows = [r for r in self.rows if start < r[0] <= end]
            buy = sum(r[3] for r in rows if r[4] == "buy")
            sell = sum(r[3] for r in rows if r[4] == "sell")
            return buy, sell, len(rows)
        old_b, old_s, old_n = window(now-60, now-30)
        b, s, n = window(now-30, now)
        total = old_b+old_s+b+s
        if not total or not old_n or not n:
            return role("WAIT", "No verified trades in both intervals")
        return role("READY", "Observed aggressive trade flow (REST snapshots)",
                    buy_share=(old_b+b)/total, cvd=old_b+b-old_s-s,
                    trade_count=n+old_n, acceleration=(b-s-old_b+old_s)/30,
                    previous_delta=(old_b-old_s)/(old_b+old_s), recent_delta=(b-s)/(b+s))


def reversal_role(tape, now, momentum):
    if momentum["status"] != "READY":
        return role("WAIT", "Needs complete trade window")
    near = [r for r in tape.rows if now-35 <= r[0] <= now-30]
    p = tape.spot(now)
    if not near or p is None:
        return role("WAIT", "Missing 30s price comparison")
    direction = p - near[-1][2]
    previous, recent = momentum["previous_delta"], momentum["recent_delta"]
    opposed = (previous > .20 and recent < -.20 and direction < 0) or (previous < -.20 and recent > .20 and direction > 0)
    return role("WARNING" if opposed else "READY",
                "Pressure flipped with price movement; early warning, not confirmed reversal" if opposed else "No qualifying pressure-and-price flip")


class Journal:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS checkpoints(ticker TEXT, horizon INTEGER, close REAL, target REAL,
            captured REAL, payload TEXT, PRIMARY KEY(ticker,horizon));
            CREATE TABLE IF NOT EXISTS outcomes(ticker TEXT PRIMARY KEY, close REAL, target REAL,
            result TEXT, settled REAL);
        """)

    def capture(self, contract, horizon, now, payload):
        if now < contract["start"] or contract["close"]-now > horizon:
            return
        if now >= contract["close"] and payload["status"] != "MISSED":
            return
        self.db.execute("INSERT OR IGNORE INTO checkpoints VALUES(?,?,?,?,?,?)",
                        (contract["ticker"], horizon, contract["close"], contract["target"], now,
                         json.dumps(payload, allow_nan=False, sort_keys=True)))
        self.db.commit()

    def settle(self, outcome):
        current = self.db.execute("SELECT close,target,result,settled FROM outcomes WHERE ticker=?", (outcome["ticker"],)).fetchone()
        value = (outcome["close"], outcome["target"], outcome["result"], outcome["settled"])
        if current is not None and current != value:
            raise ValueError("Conflicting finalized outcome")
        if current is None:
            self.db.execute("INSERT INTO outcomes VALUES(?,?,?,?,?)", (outcome["ticker"], *value))
            self.db.commit()

    def counts(self):
        rows = self.db.execute("SELECT COUNT(*) FROM checkpoints").fetchone()[0]
        matched = self.db.execute("""SELECT COUNT(*) FROM checkpoints c JOIN outcomes o
             ON c.ticker=o.ticker AND c.close=o.close AND c.target=o.target""").fetchone()[0]
        return rows, matched

    def close(self):
        self.db.close()


class Engine:
    def __init__(self, journal):
        self.journal, self.tape = journal, Tape()
        self.bars, self.book, self.contract = [], None, None
        self.received, self.errors = {}, {}
        self.tracked = None

    def update(self, name, raw, now):
        if name == "trades":
            self.tape.ingest(parse_trades(raw, now), now)
        elif name == "candles":
            self.bars = parse_candles(raw, now)
        elif name == "book":
            self.book = parse_book(raw)
        elif name == "market":
            market = active_market(raw["markets"], now)
            if market and self.tracked and market["ticker"] == self.tracked["ticker"] and market != self.tracked:
                raise ValueError("Contract identity changed")
            self.contract = market
            if market:
                if self.tracked and self.tracked["ticker"] != market["ticker"]:
                    self.finish_round(now)
                self.tracked = market
        elif name == "settled":
            for r in raw["markets"]:
                o = finalized(r, now)
                if o:
                    self.journal.settle(o)
        self.received[name] = now
        self.errors.pop(name, None)

    def fail(self, name, error):
        self.errors[name] = str(error)[:150]
        if name == "trades":
            self.tape.failure()
        if name == "market":
            self.contract = None

    def finish_round(self, now):
        if self.tracked and now >= self.tracked["close"]:
            for h in HORIZONS:
                self.journal.capture(self.tracked, h, now, {"version": VERSION, "status": "MISSED", "spot": None,
                                     "roles": {}, "reason": "Checkpoint unavailable; not reconstructed"})
            self.tracked = None

    def snapshot(self, now):
        self.finish_round(now)
        def fresh(name, max_age):
            return name not in self.errors and 0 <= now-self.received.get(name, -1e20) <= max_age
        spot = self.tape.spot(now)
        flow = self.tape.flow(now)
        book = self.book if fresh("book", 25) else None
        contract = self.contract if fresh("market", 25) and self.contract and self.contract["start"] <= now < self.contract["close"] else None
        chart = chart_role(self.bars, now) if fresh("candles", 125) else role("WAIT", "Candle feed unavailable")
        pattern = pattern_role(self.bars, now) if fresh("candles", 125) else role("WAIT", "Candle feed unavailable")
        reversal = reversal_role(self.tape, now, flow)
        roles = {
            "data": role("READY" if spot is not None else "WAIT", "Coinbase spot proxy" if spot is not None else "Trade feed unavailable or stale", trade_gaps=self.tape.gap_count, book=book, errors=dict(self.errors)),
            "chart": chart, "momentum": flow, "pattern": pattern, "reversal": reversal,
            "settlement": role("READY", "Current public Kalshi contract; spot is not settlement", contract=contract) if contract else role("WAIT", "No verified active Kalshi contract")
        }
        # No forced direction, prediction, order or automatic change to the desktop model.
        complete = all(roles[k]["status"] == "READY" for k in ("data", "chart", "momentum", "pattern", "settlement"))
        summary = role("WARNING" if complete and reversal["status"]=="WARNING" else "READY" if complete and reversal["status"]=="READY" else "WAIT",
                       "Independent research observations only; not a settlement forecast")
        if self.tracked and now < self.tracked["close"]:
            left = self.tracked["close"] - now
            for h in HORIZONS:
                if 0 < left <= h:
                    observed = left > h-12
                    payload = {"version": VERSION, "status": summary["status"] if observed else "MISSED",
                               "spot": spot if observed else None, "roles": roles if observed else {},
                               "reason": "Checkpoint observed" if observed else "Checkpoint unavailable; not reconstructed"}
                    self.journal.capture(self.tracked, h, now, payload)
        count, resolved = self.journal.counts()
        roles["research"] = role("READY", "Local immutable checkpoints; matched finalized outcomes only",
                                 checkpoints=count, matched=resolved)
        return {"version": VERSION, "timestamp": now, "spot": spot, "contract": contract,
                "supervisor": summary, "roles": roles, "feed": "Coinbase XRP-USD spot / public Kalshi; polling, not streaming"}


class Shared:
    def __init__(self):
        self.lock, self.value = Lock(), None
    def set(self, value):
        with self.lock:
            self.value = value
    def get(self):
        with self.lock:
            return self.value


def run_monitor(engine, shared, stop, fetch=read_public):
    # Independent schedules prevent one slow endpoint from blocking other roles.
    due = {k: 0 for k in URLS}
    pending = {}
    with ThreadPoolExecutor(max_workers=len(URLS)) as pool:
        while not stop.is_set():
            now = time.time()
            for name, f in list(pending.items()):
                if f.done():
                    del pending[name]
                    try:
                        engine.update(name, f.result(), now)
                    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
                        engine.fail(name, error)
                        due[name] = max(due[name], now+5)
            for name, url in URLS.items():
                if name not in pending and due[name] <= now:
                    pending[name] = pool.submit(fetch, url)
                    due[name] = now+INTERVALS[name]
            shared.set(engine.snapshot(now))
            stop.wait(0.5)


def handler(shared):
    class Reader(BaseHTTPRequestHandler):
        def permitted(self):
            return self.headers.get("Host") == f"{HOST}:{self.server.server_port}" and self.headers.get("Origin") in (None, f"http://{HOST}:{self.server.server_port}", ORIGIN)

        def response(self, code, body=b"", kind="application/json"):
            self.send_response(code)
            if self.headers.get("Origin") == ORIGIN:
                self.send_header("Access-Control-Allow-Origin", ORIGIN)
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if body:
                self.wfile.write(body)

        def do_OPTIONS(self):
            self.response(204 if self.permitted() and self.path == "/api/status" else 403)

        def do_GET(self):
            if not self.permitted():
                self.response(403)
                return
            if self.path == "/api/status":
                value = shared.get()
                if value is None or not 0 <= time.time()-value["timestamp"] <= 5:
                    self.response(503, b'{"error":"Monitor heartbeat missing or stale"}')
                else:
                    self.response(200, json.dumps(value, allow_nan=False).encode())
                return
            files = {"/": ("index.html", "text/html; charset=utf-8"),
                     "/index.html": ("index.html", "text/html; charset=utf-8"),
                     "/xrp-desktop-monitor.js": ("xrp-desktop-monitor.js", "text/javascript; charset=utf-8"),
                     "/research.html": ("research.html", "text/html; charset=utf-8")}
            item = files.get(self.path)
            if item and self.headers.get("Origin") != ORIGIN:
                try:
                    self.response(200, (ROOT/item[0]).read_bytes(), item[1])
                except OSError:
                    self.response(404)
            else:
                self.response(404)
        def log_message(self, *args):
            pass
    return Reader


def main():
    from threading import Event
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--journal", type=Path, default=Path.home()/".xrp-oracle"/"desktop-monitor.sqlite3")
    args = parser.parse_args()
    args.journal.parent.mkdir(parents=True, exist_ok=True)
    shared, stop = Shared(), Event()
    # Journal created on monitor thread; SQLite operations remain single-threaded.
    def worker():
        journal = Journal(args.journal)
        try:
            run_monitor(Engine(journal), shared, stop)
        finally:
            journal.close()
    server = ThreadingHTTPServer((HOST, PORT), handler(shared))
    thread = Thread(target=worker, daemon=True)
    thread.start()
    print(f"XRP desktop monitor running: http://{HOST}:{PORT}/")
    print(f"Private local checkpoint journal: {args.journal}. Ctrl+C stops the engine.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        server.server_close()
        thread.join(10)


if __name__ == "__main__":
    main()
