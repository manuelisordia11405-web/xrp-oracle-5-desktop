const open=document.getElementById('marketOpen');
const close=document.getElementById('marketClose');
const host=document.getElementById('marketEmbed');
const status=document.getElementById('marketStatus');
let frame=null, timer=null;
const quoteLabel=document.getElementById('marketQuoteLabel');
const stamp=document.getElementById('marketCountdown');
const targetForm=document.getElementById('marketTargetForm');
const targetInput=document.getElementById('marketTarget');
const targetLabel=document.getElementById('marketTargetLabel');
const targetNote=document.getElementById('marketTargetNote');
function renderClock(){
 if(!frame){stamp.textContent='—';return;}
 const remaining=Math.ceil((900000-Date.now()%900000)/1000);
 stamp.textContent=Math.floor(remaining/60)+':'+String(remaining%60).padStart(2,'0');
}
targetForm.addEventListener('submit',e=>{
 e.preventDefault();
 const n=Number(targetInput.value);
 if(!Number.isFinite(n)||n<=0){targetNote.textContent='Enter a positive target price.';return;}
 targetLabel.textContent='$'+n.toLocaleString('en-US',{minimumFractionDigits:4,maximumFractionDigits:8});
 targetNote.textContent='Manual target only. Never used for predictions.';
});
document.getElementById('marketTargetClear').addEventListener('click',()=>{
 targetInput.value='';targetLabel.textContent='—';targetNote.textContent='Manual target cleared.';
});
setInterval(renderClock,1000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)renderClock();});
window.addEventListener('pageshow',renderClock);

function reset(){
 if(timer!==null){clearTimeout(timer);timer=null;}
 frame=null;host.replaceChildren();host.hidden=true;
 quoteLabel.textContent='Unavailable';renderClock();
 close.hidden=true;open.hidden=false;
 status.textContent='Not loaded · provider chart is separate from Demo.';
}
open.addEventListener('click',()=>{
 if(frame)return;
 document.getElementById('off').click();
 const child=document.createElement('iframe');frame=child;
 child.title='Coinbase XRP/USD one-minute chart by TradingView';
 child.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
 child.setAttribute('referrerpolicy','no-referrer');
 // Direct cross-origin frame; provider scripts never execute with access to the terminal document.
 child.src="https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#%7B%22autosize%22%3Atrue%2C%22symbol%22%3A%22COINBASE%3AXRPUSD%22%2C%22interval%22%3A%221%22%2C%22timezone%22%3A%22Etc%2FUTC%22%2C%22theme%22%3A%22dark%22%2C%22style%22%3A%221%22%2C%22locale%22%3A%22en%22%2C%22allow_symbol_change%22%3Afalse%2C%22hide_top_toolbar%22%3Atrue%2C%22hide_side_toolbar%22%3Atrue%2C%22hide_volume%22%3Atrue%2C%22hide_legend%22%3Afalse%2C%22save_image%22%3Afalse%2C%22withdateranges%22%3Afalse%2C%22support_host%22%3A%22https%3A%2F%2Fwww.tradingview.com%22%2C%22width%22%3A%22100%25%22%2C%22height%22%3A%22100%25%22%7D";
 open.hidden=true;close.hidden=false;host.hidden=false;
 status.textContent='Opening provider chart…';
 quoteLabel.textContent='Opening chart';renderClock();
 timer=setTimeout(()=>{if(frame===child){status.textContent='Unavailable here · use the direct chart link.';child.remove();frame=null;host.hidden=true;open.hidden=false;close.hidden=true;quoteLabel.textContent='Unavailable';renderClock();}},12000);
 child.addEventListener('load',()=>{if(frame===child){
  clearTimeout(timer);timer=null;
  quoteLabel.textContent='See chart';
  status.textContent='Provider display only · the Oracle cannot verify quote age. If blank or delayed, open the direct chart.';
 }},{once:true});
 host.replaceChildren(child);
});
close.addEventListener('click',reset);
document.getElementById('demo').addEventListener('click',reset);
document.getElementById('off').addEventListener('click',reset);
