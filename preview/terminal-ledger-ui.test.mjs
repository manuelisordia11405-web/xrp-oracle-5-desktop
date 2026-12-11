import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
class El {
 constructor(){this.children=[];this.events={};this.value='';this.disabled=true;this.localText='';}
 get textContent(){return this.localText+this.children.map(x=>x.textContent).join(' ')}
 set textContent(s){this.localText=s;this.children=[]}
 append(...items){this.children.push(...items);}
 replaceChildren(...items){this.children=items;this.localText='';}
 addEventListener(n,f){this.events[n]=f;}
}
test('private ledger preview displays unverified metadata only and clears or rejects pending and late imports',async()=>{
 const ids=['ledgerFile','ledgerClear','ledgerImportStatus','ledgerImportDetails'];
 const html=readFileSync(new URL('./terminal.html',import.meta.url),'utf8');
 for(const name of ids)assert.ok(html.includes('id="'+name+'"'));
 assert.ok(html.includes('type="module" src="./terminal-ledger-ui.mjs"'));
 const es=Object.fromEntries(ids.map(id=>[id,new El()]));
 globalThis.document={getElementById:id=>es[id],createElement:()=>new El()};
 const oldFetch=globalThis.fetch;
 globalThis.fetch=()=>{throw Error('unexpected network request');};
 try {
  await import('./terminal-ledger-ui.mjs');
  const {ledgerFile:file,ledgerClear:clear,ledgerImportStatus:status,ledgerImportDetails:details}=es;
  const closeMs=Date.parse('2026-12-11T04:45:00Z'),horizon=5,dueMs=closeMs-300000,observedMs=dueMs-500;
  const row={key:JSON.stringify(['exchange_proxy','TEST-XRP',closeMs,horizon]),scope:'exchange_proxy',id:'TEST-XRP',target:1.5,closeMs,horizon,dueMs,observedMs,noSignal:false,probUp:.9973};
  const receipt={checkpointKey:row.key,committedMs:dueMs-200,rowJson:JSON.stringify(row)};
  const join=r=>JSON.stringify({rows:[row],receipts:[r]});
  file.files=[{size:900,text:async()=>join(receipt)}];
  await file.events.change();
  assert.match(status.textContent,/OFFLINE \/ UNVERIFIED/);
  assert.match(details.textContent,/TEST-XRP/);
  assert.doesNotMatch(details.textContent,/\.9973|99\.73%/);
  clear.events.click();
  assert.equal(details.textContent,'');
  assert.equal(file.value,'');
  file.files=[{size:900,text:async()=>join({...receipt,committedMs:dueMs+1})}];
  await file.events.change();
  assert.match(details.textContent,/1 excluded/);
  assert.doesNotMatch(details.textContent,/TEST-XRP/);
  let complete;
  file.files=[{size:900,text:()=>new Promise(r=>{complete=r;})}];
  const pending=file.events.change();clear.events.click();complete(join(receipt));await pending;
  assert.equal(details.textContent,'');
  file.files=[{size:3_000_001,text:async()=>{assert.fail('oversized file was read');}}];
  await file.events.change();
  assert.match(status.textContent,/File rejected/);
 } finally {delete globalThis.document;globalThis.fetch=oldFetch;}
});
