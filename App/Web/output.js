// Display already decoded frames using a canvas instead of the video compositor.
// No pixel readback, storage, new connection, capture, or second audio track.
if (location.protocol !== "https:" || !/(^|\.)(fogplay|remoteplay)\.mts\.ru$/i.test(location.hostname))
  return "Откройте веб-трансляцию МТС.";
if (window.fogCloseOutput) {window.fogCloseOutput(); return "";}
const source = [...document.querySelectorAll("video")].find(el=>
  el.srcObject?.getVideoTracks?.().some(track=>track.readyState==="live"));
if (!source) return "Не найдена активная видеодорожка WebRTC. Этот режим работает только внутри веб-плеера.";
const stream = source.srcObject;
const track = stream.getVideoTracks().find(t=>t.readyState==="live");
source.playsInline=true;
if(source.paused)source.play().catch(()=>{});
if(source.readyState<2 || !source.videoWidth)
  return "Пока нет декодированного кадра. Подождите несколько секунд и проверьте кадры через меню «Видео».";
window.fogStopPad?.();
const wrap=document.createElement("div");
wrap.style.cssText="position:fixed;inset:0;display:block;background:black;z-index:2147483645";
const preview=document.createElement("canvas");
preview.style.cssText="width:100%;height:100%;object-fit:contain;display:block;position:static";
const ctx=preview.getContext("2d",{alpha:false});
if(!ctx)return "Вывод на холст недоступен.";
const close=document.createElement("button");
close.type="button";
close.style.cssText="position:absolute;top:max(10px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));background:#182538db;color:white;font:600 14px system-ui;border:1px solid #fff4;border-radius:20px;padding:12px 16px";
close.textContent="Вернуться";
wrap.append(preview,close);
document.body.appendChild(wrap);
let timer, last=-100;
const useVideoFrames=typeof source.requestVideoFrameCallback==="function";
const schedule=()=>useVideoFrames?source.requestVideoFrameCallback(draw):requestAnimationFrame(draw);
function remove(){
  if(useVideoFrames && timer!=null)source.cancelVideoFrameCallback(timer);else cancelAnimationFrame(timer);
  window.fogStopPad?.();
  track.removeEventListener("ended",remove);
  window.removeEventListener("pagehide",remove);
  wrap.remove();
  delete window.fogPreview;
  delete window.fogSource;
  delete window.fogCloseOutput;
}
function draw(now){
  if (source.srcObject!==stream || !source.isConnected || track.readyState==="ended"){remove();return;}
  if((useVideoFrames || now-last>=15) && source.readyState>=2 && source.videoWidth){
    const scale=Math.min(1,1280/source.videoWidth,720/source.videoHeight);
    const w=Math.round(scale*source.videoWidth),h=Math.round(scale*source.videoHeight);
    if(preview.width!==w || preview.height!==h){preview.width=w;preview.height=h;}
    try {ctx.drawImage(source,0,0,w,h);}catch{remove();return;}
    last=now;
  }
  timer=schedule();
}
close.onclick=remove;
window.fogPreview=preview;
window.fogSource=source;
window.fogCloseOutput=remove;
window.addEventListener("pagehide",remove);
track.addEventListener("ended",remove);
draw(performance.now());
return window.fogPreview ? "" : "Браузер не смог вывести текущий кадр.";
