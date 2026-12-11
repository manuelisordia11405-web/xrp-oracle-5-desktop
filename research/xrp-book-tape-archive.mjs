// Lossless, bounded staging tape. Not an always-on collector and not a market signal.
const encoder=new TextEncoder(), decoder=new TextDecoder();
const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",b)),x=>x.toString(16).padStart(2,"0")).join("");
export async function packBookTape(rows,{venue,stream,previousDigest=null,upstreamVerified=false,maxBytes=262144}={}){
 if(!Array.isArray(rows)||!rows.length||!venue||!stream||!Number.isSafeInteger(maxBytes)||maxBytes<1)
   throw new TypeError("invalid capture chunk");
 // Freeze the boundary before any compression/digest await; the socket may still be appending.
 rows=rows.map(r=>({...r}));
 let reason=null;
 if(rows.some((r,i)=>!Number.isSafeInteger(r.seq)||!Number.isSafeInteger(r.receivedMs)||
   typeof r.raw!=="string"||i&&(r.seq!==rows[i-1].seq+1||r.receivedMs<rows[i-1].receivedMs)))
   return {status:"GAP_OR_INVALID_FRAME",reason:"capture sequence or receipt order"};
 if(rows[0].kind!=="snapshot"&&!previousDigest)return {status:"MISSING_BOOK_ANCHOR"};
 if(!upstreamVerified)reason="UPSTREAM_SEQUENCE_NOT_VERIFIED";
 const json=encoder.encode(JSON.stringify({venue,stream,previousDigest,rows}));
 // Extra guard before compressing; keep parsing/headroom bounded.
 if(json.length>4_000_000)return {status:"RAW_SIZE_CAP",rows:rows.length};
 const body=await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
 if(body.byteLength>maxBytes)return {status:"COMPRESSED_SIZE_CAP",rows:rows.length,bytes:body.byteLength};
 return {status:reason??"VERIFIED_CAPTURE",venue,stream,rows:rows.length,
   firstSeq:rows[0].seq,lastSeq:rows.at(-1).seq,firstReceiptMs:rows[0].receivedMs,
   lastReceiptMs:rows.at(-1).receivedMs,bytes:body.byteLength,rawBytes:json.length,sha256:await digest(body),body};
}
export async function unpackBookTape(body,expectedDigest){
 if(await digest(body)!==expectedDigest)throw new Error("archive digest mismatch");
 const v=await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
 return JSON.parse(decoder.decode(v));
}
