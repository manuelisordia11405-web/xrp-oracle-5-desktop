import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {attachMarketStructure,marketStructureView} from './market-structure.mjs';
const minute=1_800_000_000_000,M=60_000;
const closes=[1.835,1.839,1.844,1.85,1.86,1.855,1.845,1.839,1.835,1.852,1.8595,1.855,1.848,1.843,1.834,1.829,1.818,1.823,1.827,1.837,1.843,1.835,1.827,1.823,1.8188,1.823,1.831,1.837,1.834,1.833,1.834,1.833,1.834,1.833];
const bars=closes.map((c,i)=>({t:minute-(closes.length-i)*M,open:c+(i%2?.00004:-.00004),close:c,low:c-.0002,high:c+.0002}));
test('only Demo can produce a pattern even when non-Demo is handed valid candles',()=>{
 for(const mode of ['off','live','market',null]){
  const view=marketStructureView(mode,bars,minute);
  assert.equal(view.available,false);
  assert.deepEqual([view.developing,view.confirmed],[[],[]]);
 }
});
test('the same closed candles show one developing candidate and a distinct prior confirmation',()=>{
 const view=marketStructureView('demo',bars,minute);
 assert.equal(view.available,true);
 assert.deepEqual(view.developing.map(x=>x.name),['Double bottom']);
 assert.deepEqual(view.confirmed.map(x=>x.name),['Double top']);
 assert.ok(view.confirmed[0].availableMs<view.developing[0].availableMs);
});
test('an open candle cannot confirm the candidate; only the closed edition can',()=>{
 const open={t:minute,open:1.832,close:1.848,low:1.832,high:1.849};
 assert.deepEqual(marketStructureView('demo',[...bars,open],minute+59_999),marketStructureView('demo',bars,minute));
 const result=marketStructureView('demo',[...bars,open],minute+M);
 assert.ok(result.confirmed.some(e=>e.name==='Double bottom'));
 assert.ok(!result.developing.some(e=>e.name==='Double bottom'));
});
test('stale, noncontiguous, malformed and future observations fail closed',()=>{
 for(const [bad,now] of [[bars,minute+M],[bars.filter((_,i)=>i!==3),minute],
   [[{...bars[0],high:0},...bars.slice(1)],minute],
   [[...bars,{...bars[0],t:minute+M}],minute]]){
  const result=marketStructureView('demo',bad,now);
  assert.equal(result.available,false);
  assert.deepEqual([result.developing,result.confirmed],[[],[]]);
 }
});
test('source and lifecycle wording, synthetic content and clearing are distinct in the panel DOM',()=>{
 const el=()=>({textContent:'',children:[],replaceChildren(){this.children=[];},append(x){this.children.push(x);}});
 const elements=Object.fromEntries(['structureStatus','structureSource','structureDeveloping','structureConfirmed'].map(s=>[s,el()]));
 const doc={getElementById:id=>elements[id],createElement:()=>el()};
 const render=attachMarketStructure(doc);
 render('demo',bars,minute);
 assert.equal(elements.structureStatus.textContent,'SYNTHETIC DEMO');
 assert.match(elements.structureDeveloping.children[0].textContent,/Double bottom/);
 assert.match(elements.structureConfirmed.children[0].textContent,/Double top/);
 render('off',bars,minute);
 assert.equal(elements.structureStatus.textContent,'UNAVAILABLE');
 assert.equal(elements.structureDeveloping.children[0].textContent,'—');
 assert.equal(elements.structureConfirmed.children[0].textContent,'—');
});
test('Terminal ships offline by default and connects render hook without using provider content',async()=>{
 const html=await readFile(new URL('./terminal.html',import.meta.url),'utf8');
 const provider=await readFile(new URL('./market-panel.mjs',import.meta.url),'utf8');
 assert.match(html,/id="structureStatus"[^>]+>UNAVAILABLE</);
 assert.match(html,/\.\/market-structure\.mjs/);
 assert.match(html,/renderMarketStructure\?\.\(mode,candles,now\)/);
 assert.match(provider,/getElementById\('off'\)\.click\(\)/);
});
