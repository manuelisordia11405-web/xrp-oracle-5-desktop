import {decodePrivateLedgerImport} from './terminal-ledger.mjs';

const fileInput=document.getElementById('ledgerFile');
const clearButton=document.getElementById('ledgerClear');
const status=document.getElementById('ledgerImportStatus');
const details=document.getElementById('ledgerImportDetails');
const maxBytes=3_000_000;
let loadGeneration=0;
const text=(tag,value,className)=>{
 const el=document.createElement(tag);el.textContent=value;
 if(className)el.className=className;
 return el;
};
const utc=ms=>new Date(ms).toISOString().replace('T',' ').replace('Z',' UTC');

function reset(message='No file loaded. Nothing is uploaded or scored.'){
 loadGeneration++;
 fileInput.value='';
 status.textContent=message;
 details.replaceChildren();
 clearButton.disabled=true;
}

clearButton.addEventListener('click',()=>reset());
fileInput.addEventListener('change',async()=>{
 const file=fileInput.files?.[0];const request=++loadGeneration;
 details.replaceChildren();
 clearButton.disabled=!file;
 if(!file){reset();return;}
 if(!file.size||file.size>maxBytes){reset('File rejected: choose a nonempty JSON export under 3 MB.');return;}
 status.textContent='Reading locally…';
 try {
  const view=decodePrivateLedgerImport(await file.text(),{confirmedPrivateLocalFile:true});
  if(request!==loadGeneration)return;
  status.textContent='OFFLINE / UNVERIFIED · Metadata only. Never scored.';
  const groups=[['exchange_proxy','Exchange proxy'],['kalshi_official','Kalshi contract metadata']];
  for(const [key,title] of groups){
   const lane=[...view.lanes[key]].sort((a,b)=>b.closeMs-a.closeMs||b.horizon-a.horizon);
   const panel=text('div','','mini');
   panel.append(text('div',title+' · '+lane.length+' checkpoint record(s)','label'));
   for(const row of lane.slice(0,5)){
    const item=text('div','','row');const line=text('div','');
    line.append(text('div',row.horizon+' min · '+row.id),text('div','Observed '+utc(row.observedMs)+' · reported save '+utc(row.reportedCommitMs),'sub'));
    item.append(line,text('span',row.state,'sub'));panel.append(item);
   }
   if(lane.length>5)panel.append(text('div','Showing 5 latest in this lane.','sub'));
   details.append(panel);
  }
  const count=Object.values(view.exclusions).reduce((n,x)=>n+(Number.isSafeInteger(x)?x:0),0);
  details.append(text('div',count+' excluded · '+view.attempts.length+' attempt annotation(s) · no official result verified','sub'));
 }catch{
  if(request===loadGeneration)reset('File rejected: expected a private ledger export with valid metadata.');
 }
});
