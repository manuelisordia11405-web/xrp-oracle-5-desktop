/* XRP desktop only: read-only optional status client; no forecast changes. */
(() => {
  "use strict";
  const panel = document.getElementById("desktopMonitor");
  if (!panel) return;
  const status = document.getElementById("desktopMonitorStatus");
  const detail = document.getElementById("desktopMonitorDetail");
  const list = document.getElementById("desktopMonitorRoles");
  const toggle = document.getElementById("desktopMonitorToggle");
  const names = {data:"Data",chart:"5m chart",momentum:"Momentum",pattern:"Pattern",
    reversal:"Reversal",settlement:"Kalshi target",research:"Research journal"};
  const local = location.hostname === "127.0.0.1" && location.port === "17353";
  const endpoint = local ? "/api/status" : "http://127.0.0.1:17353/api/status";
  let enabled = local, flight = false, generation = 0;
  const set = (s, d) => { status.textContent = s; detail.textContent = d; };
  function clear(s,d) { set(s,d); list.replaceChildren(); }
  function paint(x) {
    if (!x || x.version !== "xrp-desktop-monitor-1" ||
        !Number.isFinite(x.timestamp) || Date.now()/1000-x.timestamp > 8 ||
        x.timestamp-Date.now()/1000 > 2 || !x.supervisor || !x.roles) {
      throw Error("Invalid or stale heartbeat");
    }
    set("Engine connected · "+x.supervisor.status, x.supervisor.detail +
      " • " + new Date(x.timestamp*1000).toLocaleTimeString());
    list.replaceChildren(...Object.entries(names).map(([key,name]) => {
      const role = x.roles[key];
      const line = document.createElement("div");
      line.className = "split";
      const title = document.createElement("b");
      title.textContent = name;
      const content = document.createElement("span");
      content.textContent = role ? role.status+" · "+role.detail : "WAIT · missing";
      if (key === "research" && role && Number.isInteger(role.checkpoints) && Number.isInteger(role.matched)) {
        content.textContent += " · "+role.checkpoints+" checkpoints / "+role.matched+" matched";
      }
      line.append(title,content);
      return line;
    }));
  }
  async function poll() {
    if (!enabled || flight || document.hidden) return;
    const version = generation;
    flight = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const r = await fetch(endpoint, {cache:"no-store", signal:controller.signal});
      if (!r.ok) throw Error("Monitor unavailable");
      const x = await r.json();
      if (enabled && version === generation) paint(x);
    } catch {
      if (enabled && version === generation) clear("Engine unavailable",
        "Start xrp_desktop_engine.py on this computer. The monitor does not run inside GitHub Pages.");
    } finally {
      clearTimeout(timer);
      flight = false;
    }
  }
  function update() {
    toggle.textContent = enabled ? "Disconnect status" : "Connect local engine";
    toggle.setAttribute("aria-pressed", String(enabled));
    if (!enabled) clear("Not connected", "Optional always-running research engine; browser indicators remain independent.");
    else { clear("Checking engine…", "Local read-only heartbeat"); poll(); }
  }
  toggle.addEventListener("click", () => { enabled = !enabled; generation++; update(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && enabled) { clear("Checking engine…", "Refreshing after tab resume"); poll(); }
  });
  setInterval(poll, 3000);
  update();
})();
