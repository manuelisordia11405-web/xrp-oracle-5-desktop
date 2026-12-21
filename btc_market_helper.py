"""Personal read-only BTC market helper. Run with Python 3 on the computer
where you use the Terminal. Stop with Ctrl+C. No account or API key required.
Only the current public KXBTC15M market and recent final results are requested.
"""
import json
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.request import Request, urlopen

ORIGIN = "https://manuelisordia11405-web.github.io"
PAGE = ORIGIN + "/xrp-oracle-5-desktop/bitcoin-mobile.html"
ADDRESS = ("127.0.0.1", 17352)
API = "https://external-api.kalshi.com/trade-api/v2/markets"
FIELDS = ("ticker","event_ticker","status","open_time","close_time","floor_strike",
          "strike_type","result","expiration_value","custom_strike","yes_ask_dollars","no_ask_dollars")
cache = {}

def markets(group):
    limit = 5 if group != "settled" else 100
    url = f"{API}?series_ticker=KXBTC15M&limit={limit}&status={group if group != 'quote' else 'open'}"
    ts, rows = cache.get(group, (0, None))
    if group != "quote" and time.monotonic()-ts < 8 and rows is not None:
        return rows
    request = Request(url, headers={"Accept":"application/json"})
    with urlopen(request, timeout=7) as response:
        if response.geturl() != url:
            raise ValueError("Unexpected feed URL")
        items = json.loads(response.read(2000000))["markets"]
    rows = [{key:m.get(key) for key in FIELDS} for m in items
            if m.get("ticker","").startswith("KXBTC15M-")]
    cache[group] = time.monotonic(), rows
    return rows

class Reader(BaseHTTPRequestHandler):
    def allowed(self):
        return (self.headers.get("Host") == "127.0.0.1:17352" and
                self.headers.get("Origin") == ORIGIN and self.path in ("/open","/settled","/quote"))

    def reply(self, code, body=b""):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_OPTIONS(self):
        if self.allowed():
            self.reply(204)
        else:
            self.send_error(403)

    def do_GET(self):
        if not self.allowed():
            self.send_error(403)
            return
        try:
            data = markets(self.path[1:])
        except (OSError, ValueError, KeyError, TypeError):
            self.reply(503, b'{"error":"Public market data unavailable"}')
            return
        self.reply(200, json.dumps({"markets":data}).encode())

if __name__ == "__main__":
    with HTTPServer(ADDRESS, Reader) as server:
        print("Keep this window open. Select Kalshi sync and enable the computer helper.")
        print("Press Ctrl+C to stop. No orders or sign-in.")
        webbrowser.open(PAGE + "#marketSync")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
