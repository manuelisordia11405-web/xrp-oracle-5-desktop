import { paperDiagnostics } from './xrp-paper-study-score.mjs';
import { paperPriceAction } from './xrp-paper-horizons-rule.mjs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {KrakenL2,parseKrakenBook} from './xrp-kraken-l2.mjs';
const runFile=promisify(execFile);
const PAIR='XRP/USD', WS='wss://ws.kraken.com/v2', DEPTH='https://api.kraken.com/0/public/Depth?pair=XRPUSD&count=5';
export function validTrade(t, received) {
  const event=Date.parse(t.timestamp);
  if(t.symbol!==PAIR || !['buy','sell'].includes(t.side) ||
     !Number.isFinite(t.price)||t.price<=0||!Number.isFinite(t.qty)||t.qty<=0||
     !Number.isSafeInteger(t.trade_id)||!Number.isFinite(event)||event>received) return null;
  return [String(t.trade_id),event,received,t.price,t.qty,t.side];
}
export function openLedger(path) {
  const db=new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;
  CREATE TABLE IF NOT EXISTS xrp_trades (id TEXT PRIMARY KEY, event_ms INTEGER NOT NULL, received_ms INTEGER NOT NULL, price REAL NOT NULL, qty REAL NOT NULL, side TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS xrp_trade_window ON xrp_trades(event_ms,received_ms);
  CREATE TABLE IF NOT EXISTS xrp_books (received_ms INTEGER PRIMARY KEY, requested_ms INTEGER NOT NULL, server_ms INTEGER NOT NULL, bid REAL NOT NULL, ask REAL NOT NULL, bids REAL NOT NULL, asks REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS xrp_feed_events (id INTEGER PRIMARY KEY, observed_ms INTEGER NOT NULL, code TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS xrp_checkpoints (due_ms INTEGER PRIMARY KEY, close_ms INTEGER NOT NULL, evaluated_ms INTEGER NOT NULL, payload TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS xrp_checkpoint_receipts (due_ms INTEGER PRIMARY KEY, observed_ms INTEGER NOT NULL);
  CREATE TRIGGER IF NOT EXISTS checkpoint_no_update BEFORE UPDATE ON xrp_checkpoints BEGIN SELECT RAISE(ABORT,'immutable checkpoint'); END;
  CREATE TRIGGER IF NOT EXISTS checkpoint_no_delete BEFORE DELETE ON xrp_checkpoints BEGIN SELECT RAISE(ABORT,'immutable checkpoint'); END;
  `);
  return db;
}
export function summarize(db,due,evaluated) {
  const rows=db.prepare('SELECT * FROM xrp_trades WHERE event_ms>=? AND event_ms<? AND received_ms<? ORDER BY event_ms,CAST(id AS INTEGER)').all(due-300_000,due,due);
  const latest=rows.at(-1), minute=60_000, first=due-300_000;
  const candles=Array.from({length:5},(_,i)=>{
    const from=first+i*minute, x=rows.filter(r=>r.event_ms>=from&&r.event_ms<from+minute);
    if(!x.length) return null;
    const ps=x.map(r=>r.price);return {from,open:ps[0],high:Math.max(...ps),low:Math.min(...ps),close:ps.at(-1),count:x.length};
  });
  function flow(from,to){const x=rows.filter(r=>r.event_ms>=from&&r.event_ms<to);if(!x.length)return null;
    const buy=x.filter(r=>r.side==='buy').reduce((a,r)=>a+r.qty,0);
    const sell=x.filter(r=>r.side==='sell').reduce((a,r)=>a+r.qty,0);
    return {buy,sell,count:x.length,imbalance:(buy-sell)/(buy+sell)};
  }
  const thisFlow=flow(due-minute,due), priorFlow=flow(due-2*minute,due-minute);
  let book=db.prepare('SELECT * FROM xrp_books WHERE received_ms<? AND received_ms>=? AND server_ms>=? ORDER BY received_ms DESC LIMIT 1').get(due,due-20_000,due-20_000);
  if(book&&db.prepare("SELECT 1 FROM xrp_feed_events WHERE observed_ms>=? AND observed_ms<? AND code IN ('book_integrity','closed','book_denied') LIMIT 1").get(book.received_ms,due)) book=null;
  const gaps=db.prepare("SELECT * FROM xrp_feed_events WHERE observed_ms>=? AND observed_ms<? AND code IN ('closed','trade_error','trade_denied','trade_schema') ORDER BY observed_ms").all(first,due);
  const reconnect=db.prepare("SELECT * FROM xrp_feed_events WHERE code='trade_ready' AND observed_ms<? ORDER BY observed_ms DESC LIMIT 1").get(due);
  const ready=Boolean(reconnect);
  const continuity=ready&&reconnect.observed_ms<=first&&!gaps.length;
  const timely=evaluated>=due&&evaluated-due<=250;
  const reason=!timely?'MISSED_CUTOFF':!ready?'TRADE_FEED_NOT_READY':!latest||due-latest.event_ms>15_000?'NO_FRESH_TRADE':null;
  return {at:due,evaluated,reason,coverage:{count:rows.length,knownContinuousSince:reconnect?.observed_ms??null,fullFiveMinutes:continuity,gaps},freshTrade:reason?null:latest,
    candles,executedFlow:thisFlow,priorFlow,pressureAcceleration:thisFlow&&priorFlow?thisFlow.imbalance-priorFlow.imbalance:null,
    orderBook:book?{...book,imbalance:(book.bids-book.asks)/(book.bids+book.asks)}:null,
    momentum:latest&&candles[0]?(latest.price/candles[0].open-1):null};
}
export function freeze(db, due, now=Date.now, close=due+600_000) {
  const evaluated=now(), summary=summarize(db,due,evaluated);
  const existing=db.prepare('SELECT 1 FROM xrp_checkpoints WHERE due_ms=?').get(due);
  if(existing) return null;
  db.prepare('INSERT INTO xrp_checkpoints VALUES (?,?,?,?)').run(due,close,evaluated,JSON.stringify(summary));
  const committed=now();
  db.prepare('INSERT INTO xrp_checkpoint_receipts VALUES (?,?)').run(due,committed);
  return {source:'Kraken XRP/USD',due,committed,...summary};
}
async function main(path,until,bookMode='rest',registryPath) {
  if(!path||!Number.isSafeInteger(until)||until<=Date.now()||until-Date.now()>25*3600_000)throw Error('usage: node SCRIPT SQLITE_PATH STOP_UTC_MS [rest|ws] (within 25h)');
  if(!['rest','ws'].includes(bookMode))throw Error('book mode must be rest or ws');
  const db=openLedger(path);
  const registry=new DatabaseSync(registryPath,{readOnly:true});
  db.exec(`CREATE TABLE IF NOT EXISTS paper_live (due_ms INTEGER PRIMARY KEY, close_ms INTEGER NOT NULL, written_start_ms INTEGER NOT NULL, result TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS paper_ack (due_ms INTEGER PRIMARY KEY, ack_ms INTEGER NOT NULL);
  CREATE TRIGGER IF NOT EXISTS paper_ack_no_update BEFORE UPDATE ON paper_ack BEGIN SELECT RAISE(ABORT,'append only'); END;
  CREATE TRIGGER IF NOT EXISTS paper_ack_no_delete BEFORE DELETE ON paper_ack BEGIN SELECT RAISE(ABORT,'append only'); END;
  CREATE TRIGGER IF NOT EXISTS paper_no_update BEFORE UPDATE ON paper_live BEGIN SELECT RAISE(ABORT,'append only'); END;
  CREATE TRIGGER IF NOT EXISTS paper_no_delete BEFORE DELETE ON paper_live BEGIN SELECT RAISE(ABORT,'append only'); END;`);
  const save=db.prepare('INSERT OR IGNORE INTO xrp_trades VALUES (?,?,?,?,?,?)'), log=db.prepare('INSERT INTO xrp_feed_events(observed_ms,code) VALUES (?,?)');
  const stamp=(code)=>log.run(Date.now(),code);
  const recordBook=db.prepare('INSERT OR IGNORE INTO xrp_books VALUES (?,?,?,?,?,?,?)');
  let ws,timer,bookTimer,stopped=false,bookDelay=10_000,bookDenied=false,backoff=2000;
  const bookState=new KrakenL2(); let bookLastSaved=0,bookHadValid=false;
  function connect() {
    if(stopped)return;
    ws=new WebSocket(WS);
    ws.onopen=()=>{
      ws.send(JSON.stringify({method:'subscribe',req_id:1,params:{channel:'trade',symbol:[PAIR],snapshot:false}}));
      if(bookMode==='ws'&&!bookDenied)ws.send(JSON.stringify({method:'subscribe',req_id:2,params:{channel:'book',symbol:[PAIR],depth:10,snapshot:true}}));
    };
    ws.onerror=()=>stamp('trade_error');
    ws.onclose=(e)=>{if(stopped)return;bookState.state=null;stamp('closed');if(e.code===1008){stamp('trade_denied');return;}timer=setTimeout(connect,backoff);backoff=Math.min(60_000,backoff*2);};
    ws.onmessage=(e)=>{
      if(stopped)return;
      const received=Date.now();let x;
      try{x=JSON.parse(e.data);}catch{stamp('trade_schema');return;}
      if(x.method==='subscribe'&&x.req_id===2){
        if(x.success&&x.result?.symbol===PAIR&&x.result?.channel==='book')stamp('book_ready');
        else{bookDenied=true;stamp('book_denied');}
        return;
      }
      if(x.method==='subscribe'){
        if(x.success&&x.result?.channel==='trade'&&x.result?.symbol===PAIR&&x.result?.snapshot===false){stamp('trade_ready');backoff=2000;}
        else{stamp('trade_denied');ws.onclose=null;ws.close();}
        return;
      }
      if(x.channel==='book'&&bookMode==='ws'&&!bookDenied){
        const b=bookState.ingest(parseKrakenBook(e.data),received);
        if(!b){
          if(bookHadValid||x.type==='snapshot'){stamp('book_integrity');bookHadValid=false;}
          return;
        }
        if(!bookHadValid){bookHadValid=true;stamp('book_verified');}
        if(received-bookLastSaved>=800){recordBook.run(received,received,b.event,b.bid,b.ask,b.bids,b.asks);bookLastSaved=received;}
        return;
      }
      if(x.channel!=='trade'||x.type!=='update'||!Array.isArray(x.data))return;
      for(const t of x.data){const p=validTrade(t,received);if(p)save.run(...p);else stamp('trade_schema');}
    };
  }
  async function fetchBook() {
    if(stopped||bookDenied)return;
    const start=Date.now();
    try {
      const {stdout}=await runFile('curl',['--no-progress-meter','--max-time','4','--include',DEPTH],
        {timeout:4500,maxBuffer:32768});
      const end=Date.now();
      const boundary=stdout.lastIndexOf('\r\n\r\n');
      const bare=stdout.slice(0,boundary).split('\r\n\r\n').at(-1);
      const lines=bare.split('\r\n'), code=Number(lines[0]?.split(' ')[1]);
      const header=(name)=>lines.find(l=>l.toLowerCase().startsWith(name+':'))?.split(/: (.*)/s)[1];
      if(code===403){stamp('book_denied');bookDenied=true;return;}
      if(code!==200){if(code===429){const retry=header('retry-after'), seconds=Number(retry);
          bookDelay=Math.max(60_000,Number.isFinite(seconds)?seconds*1000:Date.parse(retry)-end||0);stamp('book_rate_limit');}
          else stamp('book_http_error');return;}
      const x=JSON.parse(stdout.slice(boundary+4)), server=Date.parse(header('date'));
      if(stopped)return;
      const b=Object.values(x.result??{})[0];
      const valid=(v)=>Array.isArray(v)&&v.length===5&&v.every(r=>+r[0]>0&&+r[1]>0&&Number.isFinite(+r[0])&&Number.isFinite(+r[1]));
      if(x.error?.length||b===undefined||Object.keys(x.result).length!==1||!valid(b.bids)||!valid(b.asks)||
         !(+b.bids[0][0]<+b.asks[0][0])||!Number.isFinite(server)||server>end||end-server>5000) {stamp('book_schema_or_stale');return;}
      const sum=(levels)=>levels.reduce((a,r)=>a+ +r[1],0);
      recordBook.run(end,start,server,+b.bids[0][0],+b.asks[0][0],sum(b.bids),sum(b.asks));
      bookDelay=10_000;
    }catch {if(!stopped)stamp('book_error');}
    finally{if(!stopped&&!bookDenied)bookTimer=setTimeout(fetchBook,bookDelay).unref();}
  }
  // The schedule is aligned to UTC quarter-hour contracts. It is not an exchange contract label.
  const schedule=(due,close)=>{
    if(due>=until)return;
    setTimeout(()=>{
      const current=Date.now();
      if(current<due){schedule(due,close);return;}
      const result=freeze(db,due,Date.now,close);
      if(result){
        let target=registry.prepare('SELECT * FROM registered_targets WHERE close_utc=?').get(new Date(close).toISOString().replace('.000Z','+00:00'));
        const info=paperPriceAction({target:+target?.target,registeredMs:Date.parse(target?.registered_utc),cutoffMs:due,closeMs:close,receiptMs:result.committed,checkpoint:result});
        const diagnostics=paperDiagnostics({input:result,info,cutoffMs:due,target:target?.target});
        const challenger={challengerVersion:"pressure-flip-v1",frozenReversalCall:diagnostics.reversalChallenge};
        const started=Date.now();
        db.prepare('INSERT INTO paper_live VALUES (?,?,?,?)').run(due,close,started,JSON.stringify({info,input:result,target:target?.target??null,targetRegistrationMs:target?Date.parse(target.registered_utc):null,diagnostics,...challenger}));
        const ack=Date.now();
        db.prepare('INSERT INTO paper_ack VALUES (?,?)').run(due,ack);
        console.log(JSON.stringify({due,close,ack,info}));
      }
    },Math.max(0,due-Date.now())).unref();
  };
  const start=Date.now(), shift=300_000, interval=900_000;
  for(let close=Math.ceil(start/interval)*interval;close<=until+600_000;close+=interval)
    for(const lead of [600_000,300_000,180_000,60_000])if(close-lead>start) schedule(close-lead,close);
  stamp('process_start');
  connect();
  if(bookMode==='rest') fetchBook();
  await new Promise(resolve=>setTimeout(resolve,until-Date.now()));
  stopped=true;clearTimeout(timer);clearTimeout(bookTimer);ws?.close();stamp('process_stop');db.close();
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv[2],Number(process.argv[3]),process.argv[4],process.argv[5]);
