import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createTape} from './terminal-live-features.mjs';
import {absorptionText} from './terminal-absorption.mjs';
const n = 1_797_032_400_000, boundary = Math.floor((n-15000)/60000)*60000;
const ack = JSON.stringify({method:'subscribe',success:true,result:{symbol:'XRP/USD',channel:'trade'}});
function fixture({side='sell',mode='stall'}={}) {
  const t = createTape();
  t.ingest(ack,boundary-300001);
  let id=0;
  const trade = (event,price,flow,qty=100) => t.ingest(JSON.stringify({
    channel:'trade',type:'update',data:[{symbol:'XRP/USD',timestamp:new Date(event).toISOString(),
      trade_id:++id,price,side:flow,qty}]
  }),event+1);
  for (let i=0;i<5;i++) for (let j=0;j<5;j++)
    trade(boundary-300000+i*60000+j*500,mode==='narrow'?.77:.77+j*.0025,'buy');
  const level=side==='sell'?.77:.78, sign=side==='sell'?1:-1;
  for(let i=0;i<(mode==='thin'?5:8);i++){
    const flow=(mode==='balanced'&&i%2===0)||(mode==='one-burst'&&i>=4)?(side==='sell'?'buy':'sell'):side;
    const epsilon=mode==='break'&&i===3?-.00025:mode==='away'?.0005:.00003+(i%2)*.00002;
    trade(n-14300+i*1800,level+sign*epsilon,flow,mode==='weak'?1:100);
  }
  return {t,trade};
}
for(const [aggressor,watch,level] of [['sell','UP',.77],['buy','DOWN',.78]])
  test(`detects ${aggressor} absorption without changing the target-side display`,()=>{
    const {t}=fixture({side:aggressor});
    const {absorption,bias,agreement}=t.snapshot(n,.775);
    assert.equal(absorption.state,'WATCH');
    assert.deepEqual(absorption.signal,{level,aggressor,watch,trades:8,aggressiveShare:1});
    assert.match(absorptionText(absorption),new RegExp(`Watch ${watch}:`));
    assert.notEqual(bias,watch);
    assert.equal(agreement,'PRICE ONLY');
  });
for (const mode of ['break','away','balanced','weak','one-burst','thin','narrow'])
  test(`rejects ${mode} as absorption`,()=>assert.equal(fixture({mode}).t.snapshot(n,.775).absorption.signal,null));
test('no stale or post-snapshot trade can produce a warning; disconnect resets state',()=>{
  const {t,trade}=fixture();
  trade(n, .769, 'sell');
  assert.equal(t.snapshot(n,.775).absorption.state,'WATCH');
  assert.equal(t.snapshot(n+2,.775).absorption.signal,null);
  assert.equal(t.snapshot(n+5500,.775).absorption.state,'STALE');
  t.reset();
  assert.equal(t.snapshot(n,.775).absorption.state,'WARMING_UP');
});
test('malformed and late data reset the complete-history gate',()=>{
  const {t,trade}=fixture();
  trade(n-1,.77,'sell',-5);
  assert.equal(t.snapshot(n,.775).absorption.state,'WARMING_UP');
});

test('GitHub research preview renders the absorption flag separately and clears it on stop',async()=>{
  const [{readFile},{runInNewContext},warningModule,{proximityText},feeds,comparison]=await Promise.all([
    import('node:fs/promises'),import('node:vm'),import('./terminal-live-warnings.mjs'),import('./terminal-settlement-boundary.mjs'),import('./terminal-rolling-feeds.mjs'),import('./terminal-rolling-settlement.mjs')]);
  const html=await readFile(new URL('./terminal-live-kraken-preview.html',import.meta.url),'utf8');
  const fields=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>[id,{
    textContent:'',dataset:{},valueAsNumber:id==='target'?.775:NaN,
    replaceChildren(...rows){this.textContent=rows.map(r=>r.textContent).join('');}
  }]));
  const script=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^import .+;$/gm,'');
  const document={getElementById:id=>fields.get(id),createElement:()=>({textContent:''}),addEventListener(){}};
  const {t}=fixture();
  let refresh;
  runInNewContext(script,{...warningModule,...feeds,...comparison,clearTimeout,absorptionText,proximityText,createTape:()=>t,document,Date:{now:()=>n},
    setInterval(fn){refresh=fn;}});
  refresh();
  assert.match(fields.get('absorption').textContent,/Watch UP:.*selling/);
  assert.match(fields.get('warnings').textContent,/Watch UP:.*selling/);
  assert.match(fields.get('bias').textContent,/DOWN/);
  fields.get('target').valueAsNumber=t.snapshot(n,.775).spot;
  fields.get('target').oninput();
  assert.match(fields.get('targetRisk').textContent,/TOO CLOSE TO CALL/);
  assert.equal(fields.get('targetRisk').hidden,false);
  assert.equal(fields.get('agreement').textContent,'Warning active · no settlement call');
  fields.get('target').valueAsNumber=.7900;
  fields.get('target').oninput();
  assert.doesNotMatch(fields.get('targetRisk').textContent,/TOO CLOSE TO CALL/);
  fields.get('stop').onclick();
  assert.equal(fields.get('targetRisk').hidden,true);
  assert.match(fields.get('absorption').textContent,/Waiting for five complete/);
  assert.doesNotMatch(fields.get('warnings').textContent,/Watch UP/);
});
