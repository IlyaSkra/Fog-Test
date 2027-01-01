"use strict";
const $=id=>document.getElementById(id);
const clip=$("clip");
const video=$("screen"), canvas=document.querySelector("canvas");
const ctx=canvas.getContext("2d",{alpha:false});
let active=null, lastKey="";

// Only the locally drawn pattern is captured. No camera, microphone, STUN or TURN.
function draw(s, time=performance.now(), label="WEBRTC") {
  const phase=time/900;
  const gradient=ctx.createLinearGradient(0,0,640,360);
  gradient.addColorStop(0,"#112940");
  gradient.addColorStop(1,"#122137");
  ctx.fillStyle=gradient;
  ctx.fillRect(0,0,640,360);
  ctx.strokeStyle="#2a4057";
  ctx.lineWidth=1;
  for(let x=0;x<640;x+=40)ctx.strokeRect(x,0,40,360);
  for(let y=0;y<360;y+=40)ctx.strokeRect(0,y,640,40);
  for(let i=0;i<4;i++){
    ctx.beginPath();
    for(let x=0;x<=640;x+=4){
      const y=180+Math.sin(x/72+phase*2+i*.45)*Math.sin(x*Math.PI/640)*90;
      ctx.lineTo(x,y);
    }
    ctx.lineWidth=6;
    ctx.strokeStyle=["#408bcd","#6bcaff","#8ce9e7","#aff9d4"][i];ctx.stroke();
  }
  ctx.beginPath();ctx.arc((phase*140)%640,180,9,0,2*Math.PI);ctx.fillStyle="#fff";ctx.fill();
  ctx.font="bold 22px system-ui";ctx.fillText(label+"   /   360p",25,42);
  ctx.fillStyle="#94f9da";ctx.fillText(s.command || "FOG TEST",25,330);
  ctx.font="22px monospace";ctx.fillText(String(++s.tick).padStart(5,"0"),532,330);
}
function report(title,detail,status=""){
  $("state").textContent=title;
  $("state").dataset.status=status;
  $("info").textContent=detail;
}
function stop(){
  const s=active;
  if(!s)return;
  active=null;
  clearInterval(s.animation);clearInterval(s.poll);clearTimeout(s.timeout);
  if(s.id!=null)video.cancelVideoFrameCallback(s.id);
  s.channel?.close();s.a?.close();s.b?.close();
  s.stream?.getTracks().forEach(t=>t.stop());
  if(s.clipID!=null)clip.cancelVideoFrameCallback(s.clipID);
  clearTimeout(s.switchTimer);
  clip.pause();
  document.body.classList.remove("checking");
  video.srcObject=null;
  document.body.classList.remove("playing");
  $("run").textContent="Повторить";
}
function connected(s){
  return [s.a,s.b].every(p=>p && ["connected","completed"].includes(p.iceConnectionState));
}
function update(s) {
  if(s!==active)return;
  const ice=[s.a,s.b].map(p=>p?.iceConnectionState || "—");
  $("connection").textContent=connected(s)?"Установлена":
    ice.includes("failed")?"Ошибка ICE":s.a?"Подключение":"—";
  $("frames").textContent=String(s.frames);
  $("diagnostic").textContent=[
    "ICE A / B — "+ice.join(" / "),
    "Локальных адресов принято — "+s.accepted+" из "+s.offered,
    "Канал команд — "+(s.channel?.readyState || "—"),
    "Пакетов видео — "+(s.packets??"—"),
    "Кадров декодировано — "+(s.decoded??"—"),
    "Кадров показано — "+s.frames,
    s.error || ""
  ].filter(Boolean).join("\n");
}
function finish(s,interrupted=false){
  if(active!==s)return;
  update(s);
  if(!s.h264)$("h264").textContent="Не подтверждено";
  if(!s.echo)$("data").textContent=interrupted?"—":"Нет ответа";
  if(!connected(s))$("connection").textContent=interrupted?"—":"Не установлена";
  if($("codec").textContent==="…")$("codec").textContent="—";
  if(interrupted){
    report("Тест остановлен","Для полного результата повторите тест и оставьте окно открытым на 12 секунд.");
  }else if(s.frames>=3 && s.echo){
    report("WebRTC работает","Кадры и команды получены на этом устройстве. Серверы МТС и Remote Play в проверке не участвовали.","good");
  }else if(!connected(s) && !s.echo && !s.frames){
    report("Нет локальной связи",s.error || (!s.accepted ?
      "WebKit не принял локальный адрес. Эта проверка не определяет доступность серверов МТС." :
      "Плееры на устройстве не установили соединение. Это не проверка сети до МТС."),"warn");
  }else if(s.frames<3){
    report("Нет стабильного видео",s.error || (s.decoded>0?"Кадры декодируются, но вывод не подтверждён.":
      s.packets>0?"Видеопакеты приходят, декодирование не подтверждено.":"Проверка не получила достаточно видеокадров."),"warn");
  }else{
    report("Нет ответа от канала","Видео отображается. Передача тестовой команды не подтверждена.","warn");
  }
  stop();
}
async function start(){
  if(active){finish(active,true);return;}
  const s=active={tick:0,frames:0,echo:false,accepted:0,offered:0};
  $("more").hidden=true;
  $("more").open=false;
  for(const id of ["frames","data","codec","h264","connection"])$(id).textContent="…";
  $("run").textContent="Остановить";
  report("Воспроизведение H.264","На экране должна двигаться цветная волна. Если виден только чёрный фон, отметьте это при проверке.");
  document.body.classList.add("checking");
  clip.currentTime=0;
  let seen=0;
  const confirmClip=()=>{
    if(s!==active)return;
    s.h264=true;
    $("h264").textContent="Кадры есть";
  };
  if(clip.requestVideoFrameCallback) {
    const count=()=>{
      if(s!==active)return;
      if(++seen>=3)confirmClip();
      else s.clipID=clip.requestVideoFrameCallback(count);
    };
    s.clipID=clip.requestVideoFrameCallback(count);
  }
  clip.play().catch(()=>{if(s===active)$("h264").textContent="Не запущен";});
  s.switchTimer=setTimeout(()=>{
    if(active!==s)return;
    if(!clip.requestVideoFrameCallback && clip.currentTime>0 && clip.videoWidth)confirmClip();
    if(!s.h264)$("h264").textContent="Не подтверждено";
    clip.pause();document.body.classList.remove("checking");
    report("Проверка WebRTC","Проверяем видеокадры и ответ по каналу команд между двумя локальными соединениями.");
    startRTC(s);
  },3400);
  s.timeout=setTimeout(()=>finish(s),12000);
}
async function startRTC(s){
  try{
    if(!canvas.captureStream || !window.RTCPeerConnection)throw Error("unsupported");
    // Two local peers only. The WebKit mDNS name of a peer may not resolve
    // on the same device. Route this test's own host UDP ports to loopback.
    // Do not change any candidate belonging to the MTS website.
    const options={iceServers:[],bundlePolicy:"max-bundle"};
    const a=s.a=new RTCPeerConnection(options);
    const b=s.b=new RTCPeerConnection(options);
    $("more").hidden=false;
    function pipe(src,dst){
      const queue=[];
      const send=async init=>{
        if(s!==active)return;
        try{
          await dst.addIceCandidate(init);
          s.accepted++;
        }catch(e){s.error="WebKit отклонил локальный адрес ("+e.name+").";}
        update(s);
      };
      src.oniceconnectionstatechange=()=>update(s);
      src.onicecandidate=({candidate:c})=>{
        if(!c?.candidate || s!==active)return;
        const parts=c.candidate.trim().split(/\s+/);
        if(parts[2]?.toLowerCase()!=="udp" || parts[7]!=="host")return;
        const port=Number(parts[5]);
        if(!Number.isInteger(port) || port<1 || port>65535)return;
        const addresses=parts[4].includes(":")?["::1"]:["127.0.0.1"];
        if(parts[4].toLowerCase().endsWith(".local"))addresses.push("::1");
        for(const address of addresses){
          parts[4]=address;
          const init={candidate:parts.join(" "),sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex};
          s.offered++;
          if(dst.remoteDescription)void send(init);
          else queue.push(init);
        }
      };
      return async()=>{for(const init of queue.splice(0))await send(init);};
    }
    const toB=pipe(a,b),toA=pipe(b,a);
    s.channel=a.createDataChannel("controls");
    b.ondatachannel=e=>{
      s.receiver=e.channel;
      e.channel.onmessage=({data})=>{
        if(s===active && e.channel.readyState==="open")e.channel.send(data);
      };
    };
    s.channel.onopen=()=>{if(s===active)s.channel.send("ping");};
    s.channel.onmessage=({data})=>{
      if(s!==active)return;
      s.echo=true;$("data").textContent="Есть ответ";
      if(data!=="ping")s.command=data;
    };
    b.ontrack=e=>{
      if(s!==active)return;
      document.body.classList.add("playing");
      video.srcObject=e.streams[0] || new MediaStream([e.track]);
      video.play().catch(e=>{s.error="Плеер не запустился ("+e.name+").";});
    };
    function frame(){
      if(active!==s)return;
      s.frames++;
      s.id=video.requestVideoFrameCallback(frame);
    }
    if(video.requestVideoFrameCallback)s.id=video.requestVideoFrameCallback(frame);
    draw(s);
    s.stream=canvas.captureStream(30);
    a.addTrack(s.stream.getVideoTracks()[0],s.stream);
    s.animation=setInterval(()=>draw(s),1000/30);
    const offer=await a.createOffer();
    await a.setLocalDescription(offer);
    if(active!==s)return;
    await b.setRemoteDescription(offer);
    await toB();
    const answer=await b.createAnswer();
    await b.setLocalDescription(answer);
    await a.setRemoteDescription(answer);
    await toA();
    if(active!==s)return;
    s.poll=setInterval(async()=>{
      if(s!==active)return;
      if(!video.requestVideoFrameCallback)s.frames=video.getVideoPlaybackQuality?.().totalVideoFrames || 0;
      update(s);
      if(s.frames>0)document.body.classList.add("playing");
      if(s.frames>=3 && s.echo && !s.passed){
        s.passed=true;
        report("Видео и команды работают","В пульте нажмите W или ЛКМ. Передача идёт только внутри iPhone. Через несколько секунд проверка завершится.","good");
      }
      try{
        const stats=await b.getStats();
        if(s!==active)return;
        stats.forEach(r=>{
          if(r.type==="inbound-rtp" && (r.kind || r.mediaType || "video")==="video"){
            s.packets=r.packetsReceived;
            s.decoded=r.framesDecoded;
            const codec=stats.get(r.codecId)?.mimeType;
            if(codec)$("codec").textContent=codec.split("/").pop();
          }
        });
      }catch{}
    },350);
  }catch(e){
    if(s!==active)return;
    finish(s);
    report("WebRTC недоступен",e.message==="unsupported"?"WebKit не поддерживает локальный захват видео.":"WebKit не смог создать тестовый поток. "+e.name,"warn");
  }
}
function command(key){
  lastKey=key;
  $("input").textContent=key;
  video.dataset.key=lastKey;
  if(active?.channel?.readyState==="open")active.channel.send(key);
}
video.addEventListener("keydown",e=>command(e.code.replace(/^Key/,"")));
video.addEventListener("mousedown",e=>command(e.button===2?"ПКМ":"ЛКМ"));
video.addEventListener("mousemove",()=>{if(lastKey!=="Мышь")command("Мышь");});
$("run").onclick=start;
$("pad").onclick=()=>window.fogTogglePad();
window.addEventListener("pagehide",stop);
document.addEventListener("visibilitychange",()=>{if(document.hidden && active)finish(active,true);});
