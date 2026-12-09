import fs from 'node:fs/promises';
function normalize(m, now) {
 if(!m || typeof m.ticker!=="string" || !m.ticker.startsWith("KXXRP15M-") || m.market_type!=="binary" || m.status!=="finalized" || !["yes","no"].includes(m.result)) return null;
 const close=Date.parse(m.close_time), settled=Date.parse(m.settlement_ts);
 if(!Number.isFinite(close)||!Number.isFinite(settled)||close>settled||settled>now) return null;
 const strike=typeof m.floor_strike==="number"&&Number.isFinite(m.floor_strike)&&m.floor_strike>0?m.floor_strike:null;
 return {ticker:m.ticker,close_time:new Date(close).toISOString(),settlement_ts:new Date(settled).toISOString(),result:m.result,floor_strike:strike,strike_type:typeof m.strike_type==="string"?m.strike_type:null};
}
function merge(old, rows) {
 const map=new Map(old.map(r=>[r.ticker,r]));
 for(const r of rows){const prev=map.get(r.ticker);if(prev&&(prev.result!==r.result||prev.close_time!==r.close_time||(prev.floor_strike!==null&&r.floor_strike!==null&&prev.floor_strike!==r.floor_strike)))throw new Error("Conflicting settlement: "+r.ticker);map.set(r.ticker,{...r,floor_strike:r.floor_strike??prev?.floor_strike??null});}
 return [...map.values()].sort((a,b)=>a.close_time.localeCompare(b.close_time)||a.ticker.localeCompare(b.ticker)).slice(-10000);
}
function selftest(){
 const now=Date.parse("2026-12-09T14:30:00Z"),base={ticker:"KXXRP15M-TEST",market_type:"binary",status:"finalized",result:"yes",close_time:"2026-12-09T14:15:00Z",settlement_ts:"2026-12-09T14:16:00Z",floor_strike:.8};
 const a=normalize(base,now);let checks=0;function check(x){if(!x)throw new Error("fixture failed "+checks);checks++;}
 check(a?.result==="yes");check(normalize({...base,result:""},now)===null);check(normalize({...base,ticker:"KXBTC15M-TEST"},now)===null);check(normalize({...base,status:"active"},now)===null);check(normalize({...base,settlement_ts:"2026-12-09T14:31:00Z"},now)===null);check(normalize({...base,settlement_ts:"invalid"},now)===null);check(normalize({...base,close_time:"2026-12-09T14:17:00Z"},now)===null);check(normalize({...base,floor_strike:""},now).floor_strike===null);check(merge([a],[a]).length===1);let threw=false;try{merge([a],[{...a,result:"no"}])}catch{threw=true}check(threw);return checks;
}

console.log('Fixture checks passed:',selftest());
if(!process.argv.includes('--test')){
 const path='research-data/settlements.json'; const endpoint='https://external-api.kalshi.com/trade-api/v2/markets'; const rows=[]; const now=Date.now(); let rejected=0; let cursor=''; const seen=new Set();
 for(let page=0;page<5;page++){
  const url=new URL(endpoint);url.searchParams.set('series_ticker','KXXRP15M');url.searchParams.set('status','settled');url.searchParams.set('limit','200');url.searchParams.set('min_settled_ts',String(Math.floor(now/1000)-7*86400));if(cursor)url.searchParams.set('cursor',cursor);
  const response=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw new Error('Kalshi HTTP '+response.status);
  const body=await response.json();if(!Array.isArray(body.markets))throw new Error('Invalid response');
  for(const m of body.markets){const r=normalize(m,now);if(r)rows.push(r);else rejected++;}
  cursor=body.cursor||'';if(!cursor)break;if(seen.has(cursor))throw new Error('Repeated cursor');seen.add(cursor);
 }
 if(!rows.length)throw new Error('No verified settled rows returned; preserve archive');
 let old=[];try{const previous=JSON.parse(await fs.readFile(path,'utf8'));if(previous.schema!==1||!Array.isArray(previous.rows))throw new Error('Invalid archive');old=previous.rows;}catch(e){if(e.code!=='ENOENT')throw e;}
 const all=merge(old,rows); const report={schema:1,source:endpoint,series:'KXXRP15M',collected_at:new Date().toISOString(),sample_count:all.length,latest_close:all.at(-1)?.close_time??null,rejected_in_batch:rejected,pagination_complete:!cursor,scope:'Recent finalized outcomes only; retained maximum 10000; no forecast, accuracy, or profit claims',rows:all};
 await fs.mkdir('research-data',{recursive:true});await fs.writeFile(path+'.tmp',JSON.stringify(report,null,2)+'\n');await fs.rename(path+'.tmp',path);console.log('Saved historical outcomes:',all.length);
}
