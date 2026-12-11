import {detectChartPatterns} from './market-structure-detector.mjs';

const MINUTE=60_000, RECENT_MINUTES=20;
const names={
  DOUBLE_TOP:'Double top', DOUBLE_BOTTOM:'Double bottom',
  TRIPLE_TOP:'Triple top', TRIPLE_BOTTOM:'Triple bottom',
  HEAD_AND_SHOULDERS:'Head and shoulders', INVERSE_HEAD_AND_SHOULDERS:'Inverse head and shoulders'
};
const empty=(reason)=>({available:false,reason,developing:[],confirmed:[]});

export function marketStructureView(mode,candles,now){
  if(mode!=='demo')return empty('Needs an independently verified candle feed. The market chart is display-only.');
  if(!Array.isArray(candles)||!Number.isSafeInteger(now))return empty('Invalid synthetic candle view.');
  const minute=Math.floor(now/MINUTE)*MINUTE;
  const closed=candles.filter(b=>Number.isSafeInteger(b?.t)&&b.t+MINUTE<=now);
  if(closed.length<12||closed.at(-1)?.t!==minute-MINUTE)
    return empty('Waiting for fresh, closed synthetic candles.');
  if(candles.some(b=>!Number.isSafeInteger(b?.t)||b.t>minute)||
     closed.some((b,i)=>b.t%MINUTE!==0||(i>0&&b.t!==closed[i-1].t+MINUTE)||
     ![b.open,b.high,b.low,b.close].every(v=>Number.isFinite(v)&&v>0)||
     b.low>Math.min(b.open,b.close)||b.high<Math.max(b.open,b.close)))
    return empty('Synthetic candle continuity or price checks failed.');
  const bars=closed.map(b=>({open:b.open,high:b.high,low:b.low,close:b.close,
    startMs:b.t,endMs:b.t+MINUTE,receivedMs:b.t+MINUTE,complete:true}));
  const active=new Map(), history=[];
  for(const event of detectChartPatterns(bars,{extendedShapes:true})){
    if(event.type==='COVERAGE_RESET')return empty('Synthetic candle continuity checks failed.');
    const match=/^(.*)_(DEVELOPING|CONFIRMED|INVALIDATED)$/.exec(event.type);
    if(!match||!Object.hasOwn(names,match[1]))continue;
    const item={name:names[match[1]],availableMs:event.availableMs,neckline:event.neckline};
    if(match[2]==='DEVELOPING')active.set(event.candidateId,item);
    else {
      active.delete(event.candidateId);
      if(match[2]==='CONFIRMED'&&event.availableMs>=minute-RECENT_MINUTES*MINUTE)history.push(item);
    }
  }
  return {available:true,reason:'Synthetic 1-minute candles · not market data.',
    developing:[...active.values()].reverse().slice(0,3),confirmed:history.reverse().slice(0,3)};
}
export function attachMarketStructure(doc=document){
  let last='';
  const write=(id,t)=>{doc.getElementById(id).textContent=t;};
  function draw(mode,candles,now){
    const view=marketStructureView(mode,candles,now);
    const key=JSON.stringify(view);if(key===last)return;last=key;
    write('structureStatus',view.available?'SYNTHETIC DEMO':'UNAVAILABLE');
    write('structureSource',view.reason);
    for(const [id,items] of [['structureDeveloping',view.developing],['structureConfirmed',view.confirmed]]){
      const ul=doc.getElementById(id);
      const fallback=id==='structureDeveloping'?'No active candidates in this synthetic window.':'No recent confirmations in this synthetic window.';
      ul.replaceChildren();
      for(const item of items.length?items:[null]){
        const li=doc.createElement('li');
        const ts=item?new Date(item.availableMs).toISOString().slice(11,16):'';
        li.textContent=item?item.name+' · $'+item.neckline.toFixed(4)+' neckline · '+ts+' UTC':
          (view.available?fallback:'—');
        ul.append(li);
      }
    }
  }
  return draw;
}
if(typeof document!=='undefined'&&document.getElementById('structureStatus')){
  const draw=attachMarketStructure(document);
  globalThis.renderMarketStructure=draw;
  // Module may initialize after a user's mode click; the inline state remains the single source.
  globalThis.refreshMarketStructure?.();
}
