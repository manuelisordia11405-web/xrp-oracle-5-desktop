#!/usr/bin/env python3
"""Bounded noncommercial research recorder. Price reference only, no forecasts/trades."""

from data_rights_guard import require_data_rights
require_data_rights(['coinmetrics-community'], ['collect', 'cache'])
import datetime as dt
import json
import os
import sqlite3
import sys
import time
import urllib.parse
import urllib.request
from decimal import Decimal

BASE = "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics"
MINUTE = 60_000
WINDOWS = 1440
RECEIPT_TIMEOUT_MS = 20_000
MAX_AGE_MS = 75_000
FILE_CAP = 8 * 1024 * 1024
LICENSE = "Coin Metrics Community Data CC BY-NC 4.0"
ATTRIBUTION = "https://docs.coinmetrics.io/packages/coin-metrics-community-data"

def now_ms():
    return time.time_ns() // 1_000_000

def parse(payload, due, received):
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), list):
        raise ValueError("malformed envelope")
    if received < due or received > due + RECEIPT_TIMEOUT_MS:
        return ("LATE_OR_CLOCK", None, None)
    records = {}
    for row in payload["data"]:
        if row.get("asset") != "xrp": raise ValueError("unexpected asset")
        time_iso = row["time"]
        if not isinstance(time_iso, str) or not time_iso.endswith("Z"):
            raise ValueError("non-UTC time")
        t = int(dt.datetime.fromisoformat(time_iso.replace("Z", "+00:00")).timestamp()*1000)
        value = Decimal(row["ReferenceRateUSD"])
        if not value.is_finite() or value <= 0 or t % MINUTE: raise ValueError("bad rate")
        if t > received: raise ValueError("future source observation")
        if t in records and records[t] != value: raise ValueError("conflicting source timestamps")
        if t <= due: records[t] = value
    if not records: return ("NO_SOURCE_POINT", None, None)
    best = max(records)
    if due - best > MAX_AGE_MS: return ("STALE", best, None)
    return ("PRICE_POINT", best, str(records[best]))

def setup(path, start):
    db = sqlite3.connect(path)
    db.execute("PRAGMA synchronous=FULL")
    db.executescript("""
CREATE TABLE IF NOT EXISTS run(start_ms INTEGER PRIMARY KEY, slots INTEGER NOT NULL, source TEXT, license TEXT, attribution TEXT);
CREATE TABLE IF NOT EXISTS receipts(due_ms INTEGER PRIMARY KEY, started_ms INTEGER NOT NULL, received_ms INTEGER NOT NULL,
  status TEXT NOT NULL, event_ms INTEGER, price TEXT);
CREATE TRIGGER IF NOT EXISTS receipts_no_update BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT,'append-only'); END;
CREATE TRIGGER IF NOT EXISTS receipts_no_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'append-only'); END;
""")
    rows = db.execute("SELECT start_ms FROM run").fetchall()
    if rows and rows != [(start,)]: raise ValueError("run start differs")
    db.execute("INSERT OR IGNORE INTO run VALUES(?,?,?,?,?)",(start,WINDOWS,BASE,LICENSE,ATTRIBUTION))
    db.commit()
    return db

def record(path, start):
    db = setup(path,start)
    query = urllib.parse.urlencode(dict(assets="xrp",metrics="ReferenceRateUSD",frequency="1m",limit_per_asset=3))
    for i in range(WINDOWS):
        due=start+i*MINUTE
        if db.execute("SELECT 1 FROM receipts WHERE due_ms=?",(due,)).fetchone(): continue
        pause=max(0,(due+5000-now_ms())/1000)
        if pause: time.sleep(pause)
        begin=now_ms(); received=begin; status="MISSED_SLOT"; event=None; price=None
        if os.stat(path).st_size>=FILE_CAP:
            print("HALTED_STORAGE_CAP",flush=True)
            return
        if begin<=due+RECEIPT_TIMEOUT_MS:
            try:
                with urllib.request.urlopen(BASE+"?"+query,timeout=9) as response:
                    b=response.read(16385);received=now_ms()
                    if len(b)>16384: raise ValueError("oversize data")
                    status,event,price=parse(json.loads(b),due,received)
            except (OSError,ValueError,KeyError,ArithmeticError,TypeError):
                status="FEED_OR_SCHEMA_ERROR";received=now_ms()
        with db:
            db.execute("INSERT INTO receipts VALUES (?,?,?,?,?,?)",(due,begin,received,status,event,price))
        print(due,status,flush=True)
    print("RUN_COMPLETE",flush=True)

def selftest():
    t=1800000000000
    good={"data":[{"asset":"xrp","time":"2027-01-15T08:00:00.000000000Z","ReferenceRateUSD":"0.8"}]}
    assert parse(good,t,t+5000)==("PRICE_POINT",t,"0.8")
    assert parse(good,t+2*MINUTE,t+2*MINUTE+6000)[0]=="STALE"
    assert parse(good,t,t+21000)[0]=="LATE_OR_CLOCK"
    try:
        parse(good,t-MINUTE,t-MINUTE+5000)
        raise AssertionError("future price accepted")
    except ValueError: pass
    with setup(":memory:",t) as db:
        db.execute("INSERT INTO receipts VALUES (?,?,?,?,?,?)",(t,t,t,"PRICE_POINT",t,"0.8"))
        try:
            db.execute("UPDATE receipts SET price='1'")
            raise AssertionError("row mutable")
        except sqlite3.IntegrityError: pass
    print("Five synthetic assertion groups passed.")

if __name__=="__main__":
    if sys.argv[1:]==["--selftest"]: selftest()
    elif len(sys.argv)==3: record(sys.argv[1],int(sys.argv[2]))
    else: raise SystemExit("usage: recorder private.sqlite START_UTC_MS | --selftest")
