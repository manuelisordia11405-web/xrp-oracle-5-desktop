const open=document.getElementById('marketOpen');
const close=document.getElementById('marketClose');
const host=document.getElementById('marketEmbed');
const status=document.getElementById('marketStatus');
let frame=null, timer=null;
function reset(){
 if(timer!==null){clearTimeout(timer);timer=null;}
 frame=null;host.replaceChildren();host.hidden=true;
 close.hidden=true;open.hidden=false;
 status.textContent='Not loaded · provider chart is separate from Demo.';
}
open.addEventListener('click',()=>{
 if(frame)return;
 document.getElementById('off').click();
 const child=document.createElement('iframe');frame=child;
 child.title='Coinbase XRP/USD one-minute chart by TradingView';
 child.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox');
 child.setAttribute('referrerpolicy','no-referrer');
 child.src='./market-view.html';
 open.hidden=true;close.hidden=false;host.hidden=false;
 status.textContent='Opening provider chart…';
 timer=setTimeout(()=>{if(frame===child){status.textContent='Unavailable here · use the direct chart link.';child.remove();frame=null;host.hidden=true;open.hidden=false;close.hidden=true;}},12000);
 child.addEventListener('load',()=>{if(frame===child){
  clearTimeout(timer);timer=null;
  status.textContent='Provider display only · the Oracle cannot verify quote age. If blank or delayed, open the direct chart.';
 }},{once:true});
 host.replaceChildren(child);
});
close.addEventListener('click',reset);
document.getElementById('demo').addEventListener('click',reset);
document.getElementById('off').addEventListener('click',reset);
