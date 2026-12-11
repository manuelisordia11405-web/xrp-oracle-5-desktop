// Browser CRC32 for the exchange's ASCII decimal checksum payload.
export function crc32(s){
  let c=0xffffffff;
  for(let i=0;i<s.length;i++){
    c^=s.charCodeAt(i);
    for(let j=0;j<8;j++) c=(c>>>1)^((c&1)?0xedb88320:0);
  }
  return (c^0xffffffff)>>>0;
}
let nativeSource=false;
JSON.parse('1.000',(_key,value,context)=>{nativeSource=context?.source==='1.000';return value;});
export function losslessJSONSupported(){
  try{return parseKrakenBook('{"price":1.000,"qty":0.0200}').qty==='0.0200';}catch{return false;}
}
const numeric = /^\d+(?:\.\d+)?$/;
const digits = (s)=>s.replace('.','').replace(/^0+/,'');
const sortSide = (m,dir)=>[...m.values()].sort((a,b)=>dir*(+a.price- +b.price)).slice(0,10);
export function parseKrakenBook(raw,{forceFallback=false}={}) {
  if(nativeSource&&!forceFallback)return JSON.parse(raw,(key,value,context)=>key==='price'||key==='qty'?context?.source??value:value);
  const token=/("(?:[^"\\]|\\.)*")(\s*:\s*)(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)|"(?:[^"\\]|\\.)*"/g;
  const exact=raw.replace(token,(matched,key,sep,value)=>
    key==='"price"'||key==='"qty"'?key+sep+JSON.stringify(value):matched);
  return JSON.parse(exact);
}
export function bookChecksum(asks,bids) {
  return crc32([...asks,...bids].map(({price,qty})=>digits(price)+digits(qty)).join(''));
}
export class KrakenL2 {
  state=null;
  ingest(message,received){
    const item=Array.isArray(message.data)&&message.data.length===1?message.data[0]:null;
    if(!item||item.symbol!=='XRP/USD'||!Number.isSafeInteger(item.checksum)||!['snapshot','update'].includes(message.type)) {this.state=null;return null;}
    const event=Date.parse(item.timestamp);
    if(!Number.isFinite(event)||event>received||received-event>10_000||(!this.state&&message.type==='update')||
      (message.type==='update'&&event<this.state.event)) {this.state=null;return null;}
    const m=message.type==='snapshot'?{asks:new Map(),bids:new Map()}:{asks:new Map(this.state.asks),bids:new Map(this.state.bids)};
    for(const k of ['asks','bids']){
      if(!Array.isArray(item[k])){this.state=null;return null;}
      for(const r of item[k]){
        if(typeof r.price!=='string'||typeof r.qty!=='string'||!numeric.test(r.price)||!numeric.test(r.qty)||
           !Number.isFinite(+r.price)||!Number.isFinite(+r.qty)||+r.price<=0){this.state=null;return null;}
        if(+r.qty===0)m[k].delete(+r.price);else m[k].set(+r.price,r);
      }
    }
    const asks=sortSide(m.asks,1),bids=sortSide(m.bids,-1);
    if(asks.length!==10||bids.length!==10||!(+bids[0].price<+asks[0].price)||bookChecksum(asks,bids)!==item.checksum){this.state=null;return null;}
    this.state={asks:new Map(asks.map(r=>[+r.price,r])),bids:new Map(bids.map(r=>[+r.price,r])),event};
    const volume=(levels)=>levels.slice(0,5).reduce((a,r)=>a+ +r.qty,0);
    return {event,received,bid:+bids[0].price,ask:+asks[0].price,bids:volume(bids),asks:volume(asks)};
  }
}
