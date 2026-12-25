"""Offline repository Design check: parse IDs and validate JS syntax."""
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import tempfile

ROOT=Path(__file__).resolve().parents[1]
class Checker(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids=[]
        self.code=[]
        self.active=False
        self.scripts=[]
        self.sources=[]
    def handle_starttag(self,tag,attrs):
        attrs=dict(attrs)
        if "id" in attrs: self.ids.append(attrs["id"])
        if tag=="script":
            if "src" in attrs: self.sources.append(attrs["src"])
            else: self.active=True; self.code=[]
    def handle_data(self,data):
        if self.active: self.code.append(data)
    def handle_endtag(self,tag):
        if tag=="script" and self.active:
            self.scripts.append("".join(self.code));self.active=False
p=Checker();p.feed((ROOT/"index.html").read_text())
for id in ("desktopMonitor","desktopMonitorStatus","desktopMonitorDetail","desktopMonitorToggle","desktopMonitorRoles","chart","buy","sell","direction","liveBtn","demoBtn"):
    assert p.ids.count(id)==1,id
assert p.sources.count("./xrp-desktop-monitor.js")==1
for s in p.scripts:
    with tempfile.NamedTemporaryFile(suffix=".js",mode="w") as f:
        f.write(s);f.flush()
        subprocess.run(["node","--check",f.name],check=True)
subprocess.run(["node","--check",str(ROOT/"xrp-desktop-monitor.js")],check=True)
print("XRP desktop monitor IDs, original controls, and script syntax verified.")
