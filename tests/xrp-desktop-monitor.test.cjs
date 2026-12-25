const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), vm = require("node:vm"), path = require("node:path");
const script=fs.readFileSync(path.join(__dirname,"..","xrp-desktop-monitor.js"),"utf8");
function harness(local=true){
 class Element {
   constructor(){this.textContent="";this.children=[];this.handlers={};this.attrs={};}
   replaceChildren(...items){this.children=items;}
   append(...items){this.children.push(...items);}
   setAttribute(k,v){this.attrs[k]=v}
   addEventListener(k,v){this.handlers[k]=v;}
   click(){this.handlers.click?.()}
 }
 const ids=Object.fromEntries(["desktopMonitor","desktopMonitorStatus","desktopMonitorDetail","desktopMonitorRoles","desktopMonitorToggle"].map(id=>[id,new Element()]));
 const hooks={}, timers=[];
 let data, bad=false, requests=0;
 const ctx={document:{getElementById:id=>ids[id],createElement:()=>new Element(),hidden:false,addEventListener:(k,v)=>hooks[k]=v},
   location:{hostname:local?"127.0.0.1":"manuelisordia11405-web.github.io",port:local?"17353":""},
   fetch:async()=>{requests++;if(bad)throw Error("offline");return {ok:true,json:async()=>data};},
   setInterval:f=>timers.push(f),setTimeout,clearTimeout,AbortController,Date,Number,Object,String,Error};
 const fixture=()=>({version:"xrp-desktop-monitor-1",timestamp:Date.now()/1000,supervisor:{status:"WAIT",detail:"fixture"},
   roles:Object.fromEntries(["data","chart","momentum","pattern","reversal","settlement","research"].map(k=>[k,{status:"READY",detail:"test",checkpoints:1,matched:0}]))});
 data=fixture();
 vm.runInNewContext(script,ctx);
 return {ids,hooks,ctx,timers,fixture,get requests(){return requests},setData(x){data=x},fail(){bad=true}};
}
const flush=()=>new Promise(r=>setImmediate(r));
test("local status is read-only, displays all seven roles, clears on stale",async()=>{
 const h=harness();await flush();
 assert.match(h.ids.desktopMonitorStatus.textContent,/Engine connected/);
 assert.equal(h.ids.desktopMonitorRoles.children.length,7);
 h.setData({...h.fixture(),timestamp:Date.now()/1000-20});await h.timers[0]();
 assert.match(h.ids.desktopMonitorStatus.textContent,/unavailable/);
 assert.equal(h.ids.desktopMonitorRoles.children.length,0);
});
test("public page opts in; disconnect drops role details; hidden tab skips poll",async()=>{
 const h=harness(false);await flush();assert.equal(h.requests,0);
 h.ids.desktopMonitorToggle.click();await flush();assert.equal(h.requests,1);
 h.ctx.document.hidden=true;await h.timers[0]();assert.equal(h.requests,1);
 h.ids.desktopMonitorToggle.click();assert.equal(h.ids.desktopMonitorStatus.textContent,"Not connected");
 assert.equal(h.ids.desktopMonitorRoles.children.length,0);
});
test("bad or unknown status payload fails closed",async()=>{
 const h=harness();await flush();h.fail();await h.timers[0]();
 assert.match(h.ids.desktopMonitorStatus.textContent,/unavailable/);
});
