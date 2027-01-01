// Separate WKContentWorld, main frame. Controls open only on a user gesture.
(() => {
  const local = location.protocol === "file:" && location.pathname.endsWith("/test.html");
  if (!local && (location.protocol !== "https:" ||
      !/(^|\.)(fogplay|remoteplay)\.mts\.ru$/i.test(location.hostname))) return "outside";
  if (window.fogTogglePad) return "ready";
  const comp=location.origin==="https://fogplay.mts.ru" && /^\/comp\/?$/.test(location.pathname);
  // CSS fullscreen stays in the current document. Native UI provides the
  // explicit escape button; this never calls the WebKit Fullscreen API.
  let immersiveStyle=null,viewportState=null;
  function setViewportCover(on){
    if(on && !viewportState){
      const existing=document.querySelector('meta[name="viewport"]');
      const meta=existing||document.createElement("meta");
      const content=existing?.getAttribute("content")||"width=device-width,initial-scale=1";
      viewportState={meta,original:existing?.getAttribute("content"),created:!existing};
      meta.setAttribute("name","viewport");
      meta.setAttribute("content",content.split(",").filter(v=>!/^\s*viewport-fit\s*=/i.test(v)).concat("viewport-fit=cover").join(","));
      if(!existing)document.head.append(meta);
    }else if(!on && viewportState){
      const {meta,original,created}=viewportState;
      if(created)meta.remove();
      else if(original==null)meta.removeAttribute("content");
      else meta.setAttribute("content",original);
      viewportState=null;
    }
  }
  window.fogSetSafeInsets=(top,right,bottom,left)=>{
    const style=document.documentElement.style;
    if(!style)return;
    const values=[top,right,bottom,left];
    let changed=false;
    ["top","right","bottom","left"].forEach((side,i)=>{
      const value=Number.isFinite(values[i])?Math.max(0,values[i])+"px":"0px";
      const key="--fog-native-"+side;
      if(style.getPropertyValue(key)!==value){style.setProperty(key,value);changed=true;}
    });
    if(changed)controller?.layout();
  };
  window.fogSetImmersive=on=>{
    if(!on){
      document.documentElement.removeAttribute("data-fog-immersive");
      immersiveStyle?.remove();immersiveStyle=null;
      if(comp||local)setViewportCover(false);
      window.fogSetSafeInsets(0,0,0,0);
      controller?.layout();
      return "off";
    }
    if(!local && !comp && !/(^|\.)remoteplay\.mts\.ru$/i.test(location.hostname))return "missing";
    if(!immersiveStyle){
      immersiveStyle=document.createElement("style");
      immersiveStyle.textContent=`
        html[data-fog-immersive]{overscroll-behavior:none;--fog-immersive-offset:0px}
        html[data-fog-immersive] body{overscroll-behavior:none}
        html[data-fog-immersive] body[data-fog-web] #stream:not([hidden]),
        html[data-fog-immersive] body[data-fog-web] #canvas-mirror:not([hidden]){
          position:fixed!important;inset:0!important;width:100%!important;
          height:100%!important;max-width:none!important;max-height:none!important;
          margin:0!important;transform:none!important;object-fit:contain!important
        }
        html[data-fog-immersive][data-fog-fill] body[data-fog-web] #stream:not([hidden]),
        html[data-fog-immersive][data-fog-fill] body[data-fog-web] #canvas-mirror:not([hidden]){
          object-fit:cover!important
        }
      `;
      document.head.append(immersiveStyle);
    }
    if(comp||local)setViewportCover(true);
    document.documentElement.setAttribute("data-fog-immersive","");
    controller?.layout();
    return "on";
  };
  window.addEventListener("pagehide",()=>window.fogSetImmersive(false));
  const fullElement=()=>document.fullscreenElement || document.webkitFullscreenElement;
  const container=()=>{
    const full=fullElement();
    return full && !full.matches("video,canvas") ? full : document.body;
  };
  const blockBrowserMouse=el=>{
    // Keep compatibility events from a tap on the pad out of the game's
    // document-level listeners. Only relay the deliberate game events.
    for(const name of ["touchstart","touchmove","touchend","pointerdown","pointerup","click","mousedown","mouseup","mousemove","dblclick","wheel"])
      el.addEventListener(name,e=>e.stopPropagation());
  };
  let refreshLauncher=()=>{};
  let direct=comp,virtual=false,physical=false;
  const gpButtons=["A","B","X","Y","LB","RB","LT","RT","View","Menu","L3","R3","↑","↓","←","→","Home"];
  const gpKeys=gpButtons.map((_,i)=>"Pad"+i);
  const gpGroup=[["Стики",["LS","RS"]],["Кнопки",gpKeys.slice(0,12)],["Крестовина и центр",gpKeys.slice(12)]];
  const gpCodes=gpGroup.flatMap(g=>g[1]);
  // Only short, enumerated actions and geometry are stored. No session data.
  const letters=Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ",c=>"Key"+c);
  const digits=Array.from("1234567890",c=>"Digit"+c);
  const fn=Array.from({length:12},(_,i)=>"F"+(i+1));
  const names={
    LS:"Левый",RS:"Правый",...Object.fromEntries(gpKeys.map((k,i)=>[k,gpButtons[i]])),
    Move:"Ходьба",Look:"Обзор",Steer:"Стрелки",Mouse0:"ЛКМ",Mouse1:"СКМ",Mouse2:"ПКМ",
    Up:"▲",Down:"▼",Space:"Пробел",ControlLeft:"Ctrl",ShiftLeft:"Shift",AltLeft:"Alt",
    ArrowLeft:"←",ArrowRight:"→",ArrowDown:"↓",ArrowUp:"↑",Backspace:"⌫",Escape:"Esc"
  };
  const label=k=>names[k] || k.replace(/^(Key|Digit)/,"");
  const groups=[
    ["Стики и мышь",["Move","Look","Steer","Mouse0","Mouse2","Mouse1","Up","Down"]],
    ["Действия",["Space","Enter","ShiftLeft","ControlLeft","AltLeft","Tab","Backspace","ArrowLeft","ArrowUp","ArrowDown","ArrowRight"]],
    ["Буквы",letters],["Цифры",digits],["Функции",fn]
  ];
  const valid=new Set(groups.flatMap(g=>g[1]));
  const stick=k=>["Move","Look","Steer","LS","RS"].includes(k);
  const presets={
    pad:["Геймпад",gpCodes.slice(0,-1).join(" ")],
    classic:["Клавиши","KeyW KeyA KeyS KeyD Mouse0 Mouse2 Space ShiftLeft KeyE KeyR"],
    twin:["Два стика","Move Look Mouse0 Mouse2 Space KeyE"],
    fps:["Шутер","Move Mouse0 Mouse2 Space ShiftLeft KeyR ControlLeft KeyF KeyE"],
    car:["Гонки","Steer Space KeyC KeyR ShiftLeft"],
    light:["Минимум","Move Mouse0 Space"],
    pointer:["Мышь","Up Down Mouse0 Mouse2 Enter"]
  };
  const fresh=name=>({keys:presets[name][1].split(" "),scale:100,opacity:name==="pad"?58:72,sense:100,dead:17,leftSense:100,leftDead:17,leftCurve:100,rightCurve:100,wide:{},tall:{}});
  const defaults=()=>({layoutRevision:2,current:"classic",showStats:true,showTimer:true,showSaves:true,miniHud:false,hudWide:[0,0],hudTall:[0,0],inputDiag:false,haptic:false,autoPhysical:true,tap:true,fill:false,profiles:Object.fromEntries(Object.keys(presets).map(n=>[n,fresh(n)]))});
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  // HUD coordinates are normalized to the remaining safe-area space after
  // measuring the HUD, so rotation and Dynamic Island cannot clip it.
  function hudPosition(pos,w,h,ew,eh){
    const x=Array.isArray(pos)&&Number.isFinite(pos[0])?clamp(pos[0],0,1):0;
    const y=Array.isArray(pos)&&Number.isFinite(pos[1])?clamp(pos[1],0,1):0;
    return [x*Math.max(0,w-ew),y*Math.max(0,h-eh)];
  }
  function hudNormalize(x,y,w,h,ew,eh){
    const a=Math.max(0,w-ew),b=Math.max(0,h-eh);
    return [a?clamp(x/a,0,1):0,b?clamp(y/b,0,1):0];
  }
  // Radial dead zone preserves diagonal direction; 100% curve is linear.
  function stickOutput(dx,dy,max,dead,sense,curve){
    if(![dx,dy,max,dead,sense,curve].every(Number.isFinite)||max<=0)return [0,0];
    const distance=Math.hypot(dx,dy);
    if(!distance)return [0,0];
    const zone=clamp(dead/100,.05,.4);
    const strength=clamp((Math.min(1,distance/max)-zone)/(1-zone),0,1);
    const value=clamp(Math.pow(strength,clamp(curve/100,.5,2))*clamp(sense/100,.25,2.5),0,1);
    return [dx/distance*value,dy/distance*value];
  }
  function parse(raw){
    const prefs=defaults();
    const obj=JSON.parse(raw||"{}");
    if(Object.hasOwn(presets,obj?.current) && !["pad","pointer"].includes(obj.current))prefs.current=obj.current;
    for(const k of ["tap","showStats","showTimer","showSaves","miniHud","inputDiag","haptic","autoPhysical","fill"])if(typeof obj?.[k]==="boolean")prefs[k]=obj[k];
    for(const key of ["hudWide","hudTall"]){
      const xy=obj?.[key];
      if(Array.isArray(xy)&&xy.length===2&&xy.every(Number.isFinite))
        prefs[key]=xy.map(n=>clamp(n,0,1));
    }
    for(const name of Object.keys(presets)){
      const incoming=obj?.profiles?.[name],p=prefs.profiles[name];
      if(!incoming)continue;
      const allowed=name==="pad"?new Set(gpCodes):valid;
      if(Array.isArray(incoming.keys))p.keys=[...new Set(incoming.keys.filter(k=>allowed.has(k)))].slice(0,20);
      for(const [key,min,max] of [["scale",70,135],["opacity",25,100],["sense",25,250],["dead",5,40]])
        if(Number.isFinite(incoming[key]))p[key]=clamp(incoming[key],min,max);
      // Preserve the old shared dead zone for both sticks when upgrading.
      p.leftDead=p.dead;
      for(const [key,min,max] of [["leftDead",5,40],["leftSense",25,250],["leftCurve",50,200],["rightCurve",50,200]])
        if(Number.isFinite(incoming[key]))p[key]=clamp(incoming[key],min,max);
      // Migrate only the previous untouched default opacity. Custom geometry survives.
      if(obj.layoutRevision!==2 && incoming.opacity===88 && incoming.scale===100 &&
        !Object.keys(incoming.wide||{}).length && !Object.keys(incoming.tall||{}).length)
        p.opacity=fresh(name).opacity;
      for(const ori of ["wide","tall"])for(const k of allowed){
        const r=incoming[ori]?.[k];
        if(Array.isArray(r)&&r.length===3&&r.every(Number.isFinite))
          p[ori][k]=[clamp(r[0],0,1),clamp(r[1],0,1),clamp(r[2],.6,1.8)];
      }
    }
    return prefs;
  }
  const store=window.webkit?.messageHandlers?.fogPad;
  let prefs=defaults(),generation=0,controller=null;
  function readPrefs(){
    const token=++generation;
    const accept=raw=>{
      if(token!==generation || !raw || controller?.editing())return;
      try{prefs=parse(raw);controller?.redraw();}catch{}
    };
    if(store)store.postMessage("read").then(accept).catch(()=>{});
    else try{accept(localStorage.getItem("fog.layouts.v1"));}catch{}
  }
  function persist(){
    generation++;
    const value=JSON.stringify(prefs);
    const failed=()=>controller?.note("Настройки сохранены только до закрытия страницы");
    if(store)store.postMessage(value).catch(failed);
    else try{localStorage.setItem("fog.layouts.v1",value);}catch{failed();}
  }
  readPrefs();
  window.addEventListener("pageshow",e=>{if(e.persisted)readPrefs();});
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)readPrefs();});
  // No network requests: use the player's own displayed RTT and browser
  // playback counters. Dropped video frames are not WebRTC packet loss.
  // Local event timestamp to completed handler, not remote response time.
  // Samples and counts live only in memory. No individual key values stored.
  function createInputMeter(){
    let samples=[],events=0,invalid=0,cancels=0,maxTouches=0,stickEvents=0;
    return {
      reset(){samples=[];events=invalid=cancels=maxTouches=stickEvents=0;},
      record(stamp,now,timeOrigin,touches,kind,isStick){
        if(!Number.isFinite(now))return;
        events++;maxTouches=Math.max(maxTouches,touches);
        if(kind==="cancel")cancels++;
        if(isStick)stickEvents++;
        const t=stamp>1e11?stamp-timeOrigin:stamp;
        const ms=now-t;
        if(!Number.isFinite(stamp)||stamp<=0||!Number.isFinite(ms)||ms<0||ms>5000){invalid++;return;}
        samples.push(ms);if(samples.length>240)samples.shift();
      },
      summary(){
        const sorted=samples.slice().sort((a,b)=>a-b);
        const percentile=p=>sorted.length?sorted[Math.ceil(p*sorted.length)-1]:null;
        return {events,invalid,cancels,maxTouches,stickEvents,samples:sorted.length,p50:percentile(.5),p95:percentile(.95),max:sorted.at(-1)??null};
      }
    };
  }
  function createStreamMeter(){
    let prev=null,seen=false,streak=0,stalls=0,freezeStreak=0,samples=[];
    return {
      reset(){prev=null;seen=false;streak=0;stalls=0;freezeStreak=0;samples=[];},
      breakWindow(){prev=null;streak=0;freezeStreak=0;samples=[];},
      sample(now,total,dropped,ping){
        const valid=Number.isFinite(total)&&total>=0;
        const current={now,total,dropped,ping};
        const delta=valid&&prev&&Number.isFinite(prev.total)?total-prev.total:null;
        const dt=prev?now-prev.now:0;
        const comparable=delta!==null&&delta>=0&&dt>=1400&&dt<=4500;
        let fps=null,dropRate=null, stalled=false;
        if(comparable){
          fps=delta*1000/dt;
          const d=Number.isFinite(dropped)&&Number.isFinite(prev.dropped)?dropped-prev.dropped:null;
          if(delta>0&&d!==null&&d>=0&&d<=delta)dropRate=d/delta;
          stalled=seen&&delta===0;
          if(stalled){stalls++;freezeStreak++;}
          else freezeStreak=0;
          if(seen&&(stalled||(delta>=12&&dropRate!==null&&dropRate>=.15)))streak++;
          else streak=0;
        }else{streak=0;freezeStreak=0;samples=[];if(delta!==null&&delta<0)seen=false;}
        if(valid&&total>0)seen=true;
        if(comparable&&Number.isFinite(ping)){
          samples.push(ping);if(samples.length>6)samples.shift();
        }
        prev=current;
        return {fps,dropRate,stalled,stalls,streak,freezeStreak,seen,
          swing:samples.length>=3?Math.max(...samples)-Math.min(...samples):null,
          bad:seen&&streak>=3};
      }
    };
  }
  // Only transient text from the official service's own notifications.
  // Never persist it in preferences or send it to the native application.
  let lastSaveNotice=null,saveNoticeView=null;
  if(comp){
    document.addEventListener("fog-save-notice",e=>{
      if(typeof e.data!=="string"||e.data.length>5000)return;
      let v;try{v=JSON.parse(e.data);}catch{return;}
      if(v===null){lastSaveNotice=null;saveNoticeView?.();return;}
      if(typeof v?.text!=="string"||!v.text.trim()||v.text.length>700||
         !["alert","message","success","attention"].includes(v.style))return;
      lastSaveNotice={text:v.text,style:v.style,at:performance.now()};
      saveNoticeView?.();
    });
    window.addEventListener("pagehide",()=>{lastSaveNotice=null;saveNoticeView?.();});
  }
  const meter=createStreamMeter();
  const networkWorld=comp||(!local&&/(^|\.)remoteplay\.mts\.ru$/i.test(location.hostname));
  const activityBridge=window.webkit?.messageHandlers?.fogPlayback;
  let monitoredVideo=null,monitoredSource=null,networkTimer=null,networkNow=null;
  let awakeSent=null,lastAwakeMessage=-Infinity,autoGuard=false,autoTried=false,guardNote="";
  const finite=n=>Number.isFinite(n)?n:null;
  const isOffline=()=>typeof navigator!=="undefined"&&navigator.onLine===false;
  const rtcStates=new Set(["new","checking","connecting","connected","completed","disconnected","failed","closed"]);
  let rtc=null,rtcAt=-Infinity,networkView=null,observedVideoBytes=null;
  const history=[];
  function appendHistory(now,values){
    history.push({time:now,...values});
    while(history.length>60||history[0]?.time<now-120000)history.shift();
  }
  function chartPath(values,key,now,max,width=280,height=38){
    let d="",pen=false;
    for(const entry of values){
      const v=entry[key],x=(entry.time-(now-120000))*width/120000;
      if(!Number.isFinite(v)||x<0||x>width){pen=false;continue;}
      const y=height-Math.min(max,Math.max(0,v))*height/max;
      d+=(pen?" L":"M")+x.toFixed(1)+" "+y.toFixed(1);pen=true;
    }
    return d;
  }
  document.addEventListener("fog-network-result",e=>{
    if(!comp||document.hidden||typeof e.data!=="string"||e.data.length>600)return;
    try{
      const data=JSON.parse(e.data);
      const metric=(v,max)=>Number.isFinite(v)&&v>=0&&v<=max?v:null;
      rtc={state:rtcStates.has(data.state)?data.state:null,ice:rtcStates.has(data.ice)?data.ice:null,
        kbps:metric(data.kbps,10000000),loss:metric(data.loss,100),jitter:metric(data.jitter,60000)};
      rtcAt=performance.now();
      if(Number.isSafeInteger(data.videoBytes)&&data.videoBytes>=0)observedVideoBytes=data.videoBytes;
    }catch{}
  });
  const currentRTC=()=>performance.now()-rtcAt<=6500?rtc:null;
  function siteMetric(id,regex){
    if(!comp)return null;
    const match=document.getElementById(id)?.textContent?.match(regex);
    return match?finite(Number(match[1])):null;
  }
  function notifyAwake(active,force=false){
    if(!activityBridge)return;
    const now=performance.now();
    if(force||active!==awakeSent||(active&&now-lastAwakeMessage>9000)){
      awakeSent=active;lastAwakeMessage=now;
      activityBridge.postMessage(active?"active":"inactive").catch(()=>{awakeSent=null;});
    }
  }
  function streamVideo(){
    if(!networkWorld)return null;
    return window.fogSource || (comp?document.querySelector("video#stream"):
      [...document.querySelectorAll("video")].find(v=>v.srcObject?.getVideoTracks?.().some(t=>t.readyState==="live"))) || null;
  }
  function liveTrack(v){
    return v?.srcObject?.getVideoTracks?.().find(t=>t.readyState==="live"&&t.enabled!==false)||null;
  }
  function streamActive(v){
    if(!v||document.hidden||v.paused||v.ended||v.error||!v.isConnected)return false;
    const tracks=v.srcObject?.getVideoTracks?.();
    if(tracks?.length)return tracks.some(t=>t.readyState==="live");
    return !v.srcObject&&!Number.isFinite(v.duration)&&v.readyState>=2&&v.videoWidth>0;
  }
  function requestSpeed(){
    if(!comp||!streamActive(streamVideo())||isOffline())return "Сначала откройте активную трансляцию.";
    const el=document.querySelector("#exampleModal #speed-button.settings_buttons");
    if(!el?.isConnected||el.disabled||el.hasAttribute("href")||
        el.getAttribute("aria-disabled")==="true"||getComputedStyle(el).pointerEvents==="none")
      return "МТС сейчас не предлагает настройку «Скорость».";
    if(el.classList.contains("settings_buttons_active"))return "Режим «Скорость» уже включён.";
    el.click();
    return el.classList.contains("settings_buttons_active")?
      "МТС · Скорость включена. Качество может снизиться.":
      "Запрошен режим «Скорость». Проверьте результат в плеере.";
  }
  function setGuard(on){
    autoGuard=!!on&&comp;autoTried=false;guardNote="";
    meter.breakWindow();
    return autoGuard;
  }
  let resumeEnabled=false,resumeBusy=false,offlineCandidate=null,lastPlaying=null;
  let connectionStatus="waiting",troubleSince=null,lastRecovery=null,recoveries=0,recoveryNote="";
  const statusLabels={waiting:"Ожидаем видеопоток",offline:"Нет доступа к сети по данным iOS",
    connecting:"WebRTC устанавливает связь",disconnected:"WebRTC прерван, ожидаем МТС",
    failed:"WebRTC не подключён",ended:"Видеодорожка завершена",error:"Ошибка видео",
    paused:"Видео на паузе",stall:"Не обнаружены новые кадры",poor:"Повторяются пропуски кадров",
    playing:"Кадры поступают",measuring:"Поток открыт, измеряем кадры"};
  const troubleCodes=new Set(["offline","disconnected","failed","ended","error","stall","poor"]);
  function connectionCode(video,state,peer){
    if(isOffline())return "offline";
    if(peer?.state==="failed"||peer?.ice==="failed"||peer?.state==="closed")return "failed";
    if(peer?.state==="disconnected"||peer?.ice==="disconnected")return "disconnected";
    if(video?.error)return "error";
    if(peer?.state==="connecting"||peer?.ice==="checking")return "connecting";
    const tracks=video?.srcObject?.getVideoTracks?.();
    if(video?.ended||(tracks?.length&&!tracks.some(t=>t.readyState==="live")))return "ended";
    if(!video||(!video.srcObject&&!streamActive(video)))return "waiting";
    if(video.paused)return "paused";
    if(state?.freezeStreak>=2)return "stall";
    if(state?.bad)return "poor";
    if(Number.isFinite(state?.fps)&&state.fps>0)return "playing";
    return "measuring";
  }
  function recordStatus(code){
    const now=performance.now();
    if(troubleCodes.has(code)&&troubleSince===null)troubleSince=now;
    if(code==="playing"&&troubleSince!==null){
      lastRecovery=Math.max(0,now-troubleSince);troubleSince=null;recoveries++;
      controller?.note("Кадры снова поступают");
    }
    connectionStatus=code;
  }
  function setResume(on){resumeEnabled=!!on;offlineCandidate=null;return resumeEnabled;}
  async function tryResumeVideo(candidate=null){
    if(!networkWorld||isOffline()||document.hidden)return "Сеть недоступна или плеер скрыт. Дождитесь возврата связи.";
    if(resumeBusy)return "Попытка воспроизведения уже выполняется.";
    const v=streamVideo(),track=liveTrack(v),peer=currentRTC();
    if(!v?.isConnected||!track||v.ended||v.error||
        ["failed","closed"].includes(peer?.state)||peer?.ice==="failed")
      return "Нет живой видеодорожки. Проверьте текущую сессию в интерфейсе МТС; Fog Test не запускает новую аренду.";
    if(candidate&&(candidate.video!==v||candidate.source!==v.srcObject||performance.now()-candidate.time>60000))
      return "Исходный поток изменился или прошло слишком много времени.";
    if(document.querySelector("dialog[open],.modal.show"))return "Сначала закройте диалог МТС.";
    if(!v.paused)return "Плеер уже воспроизводит. Если связь прервалась, дождитесь восстановления МТС.";
    resumeBusy=true;
    let timer;
    try{
      const result=await Promise.race([Promise.resolve(v.play()).then(()=>"ok",()=>"error"),
        new Promise(resolve=>{timer=setTimeout(()=>resolve("timeout"),5000);})]);
      return result==="ok"?"Возобновление запрошено. Ждём новые кадры.":
        result==="timeout"?"Плеер пока не ответил. Не перезапускаем сеанс автоматически.":
        "WebKit не возобновил видео. Коснитесь видеоплеера на странице МТС.";
    }catch{return "Возобновить видео не удалось. Проверьте текущую сессию МТС.";}
    finally{clearTimeout(timer);resumeBusy=false;}
  }
  async function onNetworkReturn(){
    const candidate=offlineCandidate;offlineCandidate=null;meter.breakWindow();
    if(resumeEnabled&&candidate){
      recoveryNote=await tryResumeVideo(candidate);
      controller?.note(recoveryNote);
    }
    sampleNetwork();
  }
  function onNetworkLoss(){
    if(lastPlaying&&performance.now()-lastPlaying.time<=6000){
      offlineCandidate={...lastPlaying,time:performance.now()};
    }else offlineCandidate=null;
    meter.breakWindow();sampleNetwork();
  }
  function sampleNetwork(){
    const video=streamVideo(),source=video?.srcObject||null;
    if(video!==monitoredVideo||source!==monitoredSource){
      monitoredVideo=video;monitoredSource=source;meter.reset();networkNow=null;rtc=null;rtcAt=-Infinity;
    }
    if(comp&&!document.hidden&&typeof InputEvent==="function")
      document.dispatchEvent(new InputEvent("fog-network-probe",{data:"sample"}));
    const active=streamActive(video);
    notifyAwake(active);
    const now=performance.now(),peer=currentRTC();
    if(!active||isOffline()){
      meter.breakWindow();networkNow=null;
      recordStatus(connectionCode(video,null,peer));
      if(!document.hidden)appendHistory(now,{status:connectionStatus,ping:null,fps:null,drop:null,kbps:null,loss:null,jitter:null});
      networkView?.();
      return;
    }
    if(liveTrack(video))lastPlaying={video,source,time:now};
    let q;try{q=video.getVideoPlaybackQuality?.();}catch{}
    const total=finite(q?.totalVideoFrames??video.webkitDecodedFrameCount);
    const dropped=finite(q?.droppedVideoFrames);
    const ping=siteMetric("stats-row-ping",/ping\s*:\s*(\d{1,5})\s*ms/i);
    const remoteFPS=siteMetric("stats-row-fps",/fps\s*:\s*(\d{1,3})/i);
    const state=meter.sample(now,total,dropped,ping);
    networkNow={...state,ping,remoteFPS,width:video.videoWidth,height:video.videoHeight};
    recordStatus(connectionCode(video,state,peer));
    appendHistory(now,{status:connectionStatus,ping,fps:state.fps,drop:state.dropRate===null?null:state.dropRate*100,
      kbps:peer?.kbps??null,loss:peer?.loss??null,jitter:peer?.jitter??null});
    // Opt-in one-way quality fallback, never restart an active rental.
    if(autoGuard&&!autoTried&&state.bad&&!["offline","disconnected","failed"].includes(connectionStatus)&&!document.querySelector("dialog[open],.modal.show")&&!controller?.editing()){
      autoTried=true;guardNote=requestSpeed();controller?.note(guardNote);
    }
    networkView?.();
  }
  let sessionTiming=null,sessionTimingAt=-Infinity;
  document.addEventListener("fog-session-timing",e=>{
    if(!comp||typeof e.data!=="string"||e.data.length>100)return;
    try{
      const data=JSON.parse(e.data);
      sessionTiming=data&&Number.isInteger(data.remaining)&&Number.isInteger(data.total)&&
        data.remaining>=0&&data.total>0&&data.remaining<=data.total?data:null;
      sessionTimingAt=performance.now();
    }catch{}
  });
  function sessionRemaining(){
    return sessionTiming&&performance.now()-sessionTimingAt<4500?sessionTiming.remaining:null;
  }
  function formatSession(seconds){
    if(seconds===null)return "";
    const hours=Math.floor(seconds/3600),mins=Math.floor(seconds/60)%60,secs=seconds%60;
    return (hours?hours+":"+String(mins).padStart(2,"0"):String(mins))+":"+String(secs).padStart(2,"0");
  }
  function videoUsage(bytes,kbps){
    const fmt=n=>n>=1000?(n/1000).toFixed(2)+" ГБ":n.toFixed(1)+" МБ";
    const measured=Number.isSafeInteger(bytes)&&bytes>=0?fmt(bytes/1e6):"нет данных";
    const hourly=Number.isFinite(kbps)&&kbps>=0?"≈ "+fmt(kbps*3600/8000)+"/ч":"нет данных";
    return ["Видео за время наблюдения: "+measured,"При текущем битрейте: "+hourly,
      "Только входящие видеоданные WebRTC; звук, служебный трафик и пропущенные интервалы не учтены."].join("\n");
  }
  function networkReport(){
    if(!networkWorld)return "Откройте веб-трансляцию МТС.";
    const n=networkNow,peer=currentRTC(),rows=[statusLabels[connectionStatus]];
    const remain=sessionRemaining();
    if(comp)rows.push("Оплаченное время по МТС: "+(remain===null?"нет актуальных данных":formatSession(remain))+" (возможно автопродление).");
    const metric=(x,suffix,digits=0)=>Number.isFinite(x)?x.toFixed(digits)+suffix:"нет данных";
    if(n){
      rows.push(n.width&&n.height?"Видео: "+n.width+" × "+n.height:"Размер кадра пока неизвестен",
        "Пинг МТС: "+metric(n.ping," мс"),"FPS удалённого ПК: "+metric(n.remoteFPS,""),
        "Кадры браузера/с: "+metric(n.fps,""),"Пропуски кадров браузера: "+metric(n.dropRate===null?null:n.dropRate*100,"%"),
        "Разброс пинга: "+metric(n.swing," мс"),"Интервалы без новых кадров (около 2 с): "+n.stalls);
    }
    if(peer?.state||peer?.ice)rows.push("WebRTC: "+[peer.state,peer.ice].filter(Boolean).join(" / "));
    rows.push("Входящий видеобитрейт: "+metric(peer?.kbps==null?null:peer.kbps/1000," Мбит/с",2),
      "Потери видеопакетов: "+metric(peer?.loss,"%",2),"RTP-джиттер: "+metric(peer?.jitter," мс",1));
    if(comp)rows.push(videoUsage(observedVideoBytes,peer?.kbps));
    if(lastRecovery!==null)rows.push("Возврат кадров: "+(lastRecovery/1000).toFixed(1)+" с от обнаружения сбоя. Восстановлений: "+recoveries);
    else if(troubleSince!==null)rows.push("Сбой наблюдается "+Math.round((performance.now()-troubleSince)/1000)+" с.");
    if(recoveryNote)rows.push(recoveryNote);
    rows.push(autoGuard?(autoTried?guardNote:"Автостабилизация ждёт нескольких проблемных замеров."):"Автостабилизация выключена.");
    return rows.join("\n");
  }
  window.fogNetworkReport=networkReport;
  window.fogNetworkSpeed=()=>{setGuard(false);return requestSpeed();};
  window.fogTryResumeVideo=()=>tryResumeVideo();
  if(networkWorld){
    const startNetwork=()=>{if(networkTimer===null){networkTimer=setInterval(sampleNetwork,2000);sampleNetwork();}};
    const stopNetwork=()=>{if(networkTimer!==null){clearInterval(networkTimer);networkTimer=null;}meter.breakWindow();networkNow=null;offlineCandidate=null;lastPlaying=null;rtc=null;rtcAt=-Infinity;notifyAwake(false,true);};
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden){meter.breakWindow();networkNow=null;notifyAwake(false,true);}
      else{meter.breakWindow();sampleNetwork();}
    });
    for(const event of ["playing","pause","ended","emptied"])document.addEventListener(event,e=>{
      if(e.target===streamVideo()){
        if(!streamActive(e.target)){meter.breakWindow();networkNow=null;notifyAwake(false);}
        else notifyAwake(true);
      }
    },true);
    window.addEventListener("offline",onNetworkLoss);
    window.addEventListener("online",onNetworkReturn);
    window.addEventListener("pagehide",()=>{stopNetwork();sessionTiming=null;});
    window.addEventListener("pageshow",e=>{if(e.persisted)startNetwork();});
    startNetwork();
  }
  // Compact original layout: grouped D-pad and face buttons, a clear
  // center, and sizes proportional to the actual usable (safe) rectangle.
  function compactUnit(w,h,wide,scale){
    const base=Math.min(w/(wide?19:11),h/(wide?6.6:12),40);
    return Math.max(12,Math.min(Math.max(25,base*scale/100),w/(wide?15:9),h/(wide?5.4:10),48));
  }
  function compactPoints(w,h,wide,u){
    const bottom=h-1.24*u;
    const cx=w-1.65*u,cy=wide?h-1.65*u:h-4.65*u;
    const dx=wide?4.25*u:1.65*u,dy=cy;
    return {
      LS:[1.25*u,bottom],RS:[wide?w-4.5*u:w-1.25*u,bottom],
      Pad0:[cx,cy+u],Pad1:[cx+u,cy],Pad2:[cx-u,cy],Pad3:[cx,cy-u],
      Pad4:[2.25*u,.5*u],Pad5:[w-2.25*u,.5*u],
      Pad6:[.7*u,.5*u],Pad7:[w-.7*u,.5*u],
      Pad8:[w/2-.85*u,(wide?.5:2)*u],Pad9:[w/2+.85*u,(wide?.5:2)*u],
      Pad10:[(wide?3.6:.8)*u,(wide?.5:2)*u],
      Pad11:[w-(wide?3.6:.8)*u,(wide?.5:2)*u],
      Pad12:[dx,dy-u],Pad13:[dx,dy+u],Pad14:[dx-u,dy],Pad15:[dx+u,dy],
      Pad16:[w/2,wide?1.65*u:3.3*u]
    };
  }
  function toggle() {
    if (window.fogStopPad) {
      window.fogStopPad();
      return "off";
    }
    const candidates = [...document.querySelectorAll("video,canvas")].map(el => {
      const r = el.getBoundingClientRect();
      const area = Math.max(0, Math.min(innerWidth,r.right)-Math.max(0,r.left)) *
        Math.max(0, Math.min(innerHeight,r.bottom)-Math.max(0,r.top));
      return {el,area};
    }).filter(({el,area}) => local ? el.id === "screen" :
      area > innerWidth * innerHeight * .17 && getComputedStyle(el).visibility === "visible" &&
      (el.tagName === "CANVAS" || !!el.srcObject || (el.readyState >= 2 && !Number.isFinite(el.duration))));
    const target = window.fogSource || candidates.sort((a,b) => b.area-a.area)[0]?.el;
    if (!target) return "missing";
    if(store)readPrefs();
    if (local) document.body.classList.add("pad-open");
    const host = document.createElement("div");
    const root = host.attachShadow({mode:"open"});
    const mount = () => {
      if(host.parentNode!==container()) container().append(host);
    };
    mount();
    root.innerHTML = `
    <style>
    :host{all:initial;display:block;position:fixed;inset:0;z-index:2147483647;
      font:600 14px/1.2 -apple-system,system-ui,sans-serif;color:#f5f8ff;
      --mint:#99f2d9;--line:#ffffff22;--dim:#b5c5d9;--safe-top:max(6px,env(safe-area-inset-top,0px),var(--fog-native-top,0px));
      --safe-left:max(8px,env(safe-area-inset-left,0px),var(--fog-native-left,0px));
      --safe-right:max(8px,env(safe-area-inset-right,0px),var(--fog-native-right,0px));
      --safe-bottom:max(8px,env(safe-area-inset-bottom,0px),var(--fog-native-bottom,0px));
      --top:var(--safe-top);
      user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;}
    *,*:before,*:after{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
    [hidden]{display:none!important}
    #track,#surface,.shade{position:absolute;inset:0;touch-action:none}
    #surface{pointer-events:none;inset:calc(var(--top) + 42px) var(--safe-right) var(--safe-bottom) var(--safe-left)}
    #cursor{position:absolute;left:0;top:0;width:18px;height:18px;margin:-9px;filter:drop-shadow(0 1px 2px #000);pointer-events:none}
    #cursor:after,#cursor:before{content:"";position:absolute;background:white;border-radius:4px;left:8px;top:0;width:2px;height:18px}
    #cursor:after{transform:rotate(90deg)}
    button,output{color:inherit;appearance:none;border:1px solid #ffffff42;display:flex;align-items:center;justify-content:center;
      border-radius:14px;background:#0d192dd9;min-width:40px;height:41px;padding:0 12px;font:inherit;
      touch-action:manipulation;cursor:pointer;white-space:nowrap;line-height:1}
    button:active,button.active,button[aria-pressed=true],button[aria-expanded=true]{background:var(--mint);color:#082622;border-color:transparent}
    .bar,.modes,.extra,.edit,#notice{display:flex;gap:5px;align-items:center;justify-content:center}
    .bar,.extra,.edit,#notice{position:absolute;top:var(--top);left:50%;transform:translateX(-50%);font-size:13px}
    .bar{max-width:calc(100% - var(--safe-left) - var(--safe-right));flex-wrap:wrap;width:max-content;z-index:2}
    .bar button,.bar output{height:34px;border-radius:12px;padding:0 9px;font-size:12px}
    .bar #menuToggle{height:40px;min-width:40px;background:#0a1429bd}
    .bar #menuToggle[aria-expanded=true]{background:var(--mint);color:#082622}
    .bar.collapsed>:not(#menuToggle):not(output){display:none}
    #sessionTime{font-size:11px;color:#dcf7dd;font-variant-numeric:tabular-nums}
    #sessionTime.warning{color:#ffd39d}
    .bar #sessionTime:not([hidden]){display:flex}
    #hudBounds{position:absolute;inset:calc(var(--safe-top) + 2px) calc(var(--safe-right) + 2px)
      calc(var(--safe-bottom) + 2px) calc(var(--safe-left) + 2px);pointer-events:none;z-index:3}
    #miniHUD{position:absolute;left:0;top:0;width:max-content;max-width:min(170px,100%);max-height:100%;
      padding:5px 8px;display:grid;gap:3px;border:1px solid #d5e8ff40;border-radius:10px;
      background:#081421ba;color:#d9f8ef;font:600 11px/1.25 -apple-system,system-ui,sans-serif;
      font-variant-numeric:tabular-nums;pointer-events:none;overflow:hidden;text-align:left;overflow-wrap:anywhere}
    #miniHUD .warning{color:#ffd39d}
    #miniHUD #hudIssue{color:#ffd39d}
    :host(.hud-moving) #miniHUD{pointer-events:auto;touch-action:none;cursor:grab;
      border:1px dashed #99f2d9;background:#123435ee;min-width:84px;min-height:44px}
    :host(.hud-moving) .item{pointer-events:none}
    :host(.hud-moving) #hudBounds{z-index:4}
    :host(.hud-moving) .edit{z-index:5}
    :host(.physical){pointer-events:none}
    :host(.physical) :is(.bar,.shade,.edit,.extra){pointer-events:auto}
    :host(.physical) #surface,:host(.physical) #track,:host(.physical) #cursor{display:none}
    .bar.collapsed output{height:27px;background:#06111d8c;border:0;padding:0 8px;font-size:11px}
    :host(.immersive) .bar{max-width:calc(100% - var(--safe-left) - var(--safe-right) - 100px)}
    .modes{background:#0b1528e8;padding:3px;gap:1px;border-radius:16px;border:1px solid #ffffff38}
    .modes button{height:34px;background:transparent;border:0;border-radius:12px}
    .modes [aria-pressed=true]{background:var(--mint);color:#082622}
    output{font-size:12px;font-weight:550;color:#cbf9ef;font-variant-numeric:tabular-nums;cursor:default}
    #setup svg{margin-right:6px}
    .extra{top:calc(var(--top) + 76px);z-index:3;width:min(94vw,512px);max-height:calc(100% - 78px);
      flex-wrap:wrap;justify-content:center;overflow-y:auto;touch-action:pan-y;
      padding:7px;background:#081628f5;border:1px solid var(--line);border-radius:18px}
    .extra button{flex:1;min-width:47px}
    .item{pointer-events:auto;position:absolute;touch-action:none;padding:0 2px;min-width:0;background:#101b2c88;
      border:1px solid #e6efff9c;border-radius:31%;font-weight:680;box-shadow:0 1px 3px #0004;text-shadow:0 1px 3px #000;opacity:var(--opacity)}
    .item.wide{border-radius:20px}.item.active{opacity:1}
    .stick{display:grid;place-items:center;border-radius:50%;background:#10203988;border:1px solid #e3faff60;
      box-shadow:inset 0 0 0 8px #08112030}
    .stick:before{content:"";position:absolute;inset:16%;border-radius:50%;border:1px solid #d1e9fa50;pointer-events:none}
    .stick i{display:grid;place-items:center;position:absolute;inset:28%;border-radius:50%;background:#c9dcf9ae;
      border:1px solid #fff9;color:#122535;font-style:normal;font-size:12px;box-shadow:0 3px 12px #0004}
    .stick.active{background:#123435ae}.stick.active i{background:var(--mint)}
    .stick span{display:none}
    :host(.moving) .stick span{display:block;position:absolute;bottom:9%;font-size:10px;color:white}
    :host(.virtual) .item[data-code="Pad12"],:host(.virtual) .item[data-code="Pad13"],:host(.virtual) .item[data-code="Pad14"],:host(.virtual) .item[data-code="Pad15"]{border-radius:8px;font-size:16px!important}
    #notice{top:auto;bottom:max(15px,env(safe-area-inset-bottom));background:#071224eb;color:white;max-width:40vw;
      box-shadow:0 5px 15px #0002;border-radius:13px;padding:9px 13px;text-align:center;pointer-events:none;line-height:1.35}
    #saveNotice{position:absolute;left:50%;bottom:calc(var(--safe-bottom) + 40px);transform:translateX(-50%);
      max-width:min(360px,calc(100% - var(--safe-left) - var(--safe-right) - 16px));width:max-content;
      padding:7px 11px;background:#0a1726ed;border:1px solid #bbcfdf55;border-radius:12px;z-index:4;
      color:#edf7ff;font-size:12px;line-height:1.35;text-align:center;pointer-events:none;overflow-wrap:anywhere}
    #saveNotice[data-style="success"]{border-color:#85e6aa;color:#dcf7dd}
    #saveNotice[data-style="alert"],#saveNotice[data-style="attention"]{border-color:#ffb48c;color:#ffe4ce}
    #feedback{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);pointer-events:none;
      text-align:center;background:#091628ed;border-radius:17px;border:1px solid #91fce533;padding:12px 8px;
      width:clamp(168px,25vw,240px);font:500 12px/1.6 -apple-system,system-ui,sans-serif;font-variant-numeric:tabular-nums}
    #feedback strong{color:var(--mint);font-size:13px;letter-spacing:.25px}
    #feedback div{display:flex;justify-content:space-evenly;gap:4px;margin:6px 0}
    #feedback span{width:50%;font-weight:550}
    #feedback b{color:#c4d6e8;font-size:12px}
    @media(orientation:portrait){#feedback{top:39%;width:216px}}
    .shade{background:#0309169c;display:grid;grid-template:minmax(0,1fr) / minmax(0,1fr);place-items:center;touch-action:pan-y;padding:var(--top) var(--safe-right) var(--safe-bottom) var(--safe-left)}
    .panel{border:1px solid #ffffff30;color:#f3f8ff;border-radius:23px;background:#101b2c;
      display:flex;flex-direction:column;width:min(680px,100%);height:min(440px,100%);min-height:0;min-width:0;overflow:hidden;
      box-shadow:0 12px 40px #0005;font-size:14px}
    .panel header,.panel nav,.panel footer,.line,.options{display:flex;align-items:center;gap:6px;flex-shrink:0}
    .panel header,.panel footer{padding:9px 15px;justify-content:space-between}
    .panel header{font-size:18px;letter-spacing:-.3px}.panel header small{font-weight:500;letter-spacing:0;font-size:13px;color:var(--mint)}
    .panel header b{flex:1}
    .panel nav{margin:0 14px;border:1px solid #20344c;border-radius:14px;padding:3px;gap:2px;background:#091320}
    .panel nav button{border:0;flex:1;padding:0;height:34px;border-radius:11px;background:transparent;color:var(--dim);font-size:13px}
    .panel nav button[aria-selected=true]{background:#263c52;color:white}
    .body{flex:1;min-height:0;padding:12px 16px 16px;overflow:auto;touch-action:pan-y;overscroll-behavior:contain}
    .panel button{height:38px;border-radius:12px;font-size:13px;touch-action:pan-y;background:#213249;border-color:var(--line)}
    .panel button[aria-pressed=true],button.primary{color:#092820;background:var(--mint)}
    .panel button.soft{border:0;background:none;color:var(--dim);padding:0 6px}
    .panel footer{border-top:1px solid var(--line)}.panel footer #place{margin-left:auto}
    .networkGraphs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:8px 0}
    .networkGraphs section{background:#091729;border:1px solid #ffffff20;border-radius:12px;padding:8px;min-width:0}
    .networkGraphs b,.networkGraphs small{display:block;font-size:11px;line-height:1.35}
    .networkGraphs small{color:#b4c9d9;margin-top:3px}
    .networkGraphs svg{display:block;width:100%;height:38px;margin-top:5px;background:linear-gradient(transparent 48%,#ffffff18 50%,transparent 52%);overflow:visible}
    .body details{margin:8px 0;border:1px solid var(--line);border-radius:11px;padding:8px}
    .body summary{cursor:pointer;color:#d4e8fb;font-size:13px;font-weight:650;touch-action:manipulation}
    .profiles{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
    .profiles button{padding:8px 11px;flex-direction:column;align-items:flex-start;height:57px;gap:6px}
    .profiles small{opacity:.79;font-size:11px;font-weight:520}
    p{margin:9px 0 0;font-size:13px;color:var(--dim);font-weight:440;line-height:1.4}
    h4{color:var(--dim);margin:14px 0 8px;font-size:12px;font-weight:600}
    h4:first-child{margin-top:0}
    .options{flex-wrap:wrap;gap:5px}
    .options button{padding:0 10px;min-width:43px}
    .line{justify-content:space-between;min-height:42px}
    .line+.line{border-top:1px solid #ffffff12}
    .line input{accent-color:var(--mint);width:45%;height:34px;margin:0 0 0 auto;touch-action:pan-x}
    .line strong{color:var(--mint);width:48px;text-align:right;font-size:13px}
    .edit{border-radius:16px;background:#0a1525ed;padding:3px 5px}
    .edit span{white-space:nowrap;min-width:62px;text-align:center;font-size:12px}
    .edit button{height:36px;border-radius:12px}
    :host(.moving) .item{outline:1px dashed #a4ffef;opacity:1}
    :host(.moving) .item.focus{outline:2px solid var(--mint);background:#187369d9}
    :host(.moving) #track{background:radial-gradient(#ffffff44 1px,transparent 1px) 0 0/24px 24px,#07132466}
    @media(max-width:680px){
      .bar output,.bar #sound,.bar #setup svg{display:none}
      .bar button,.edit button{padding:0 8px;min-width:37px}.bar,.edit{gap:3px}
      .profiles{grid-template-columns:repeat(2,1fr)}
      .panel{height:min(600px,100%)}.panel button{padding:0 9px}
      .panel nav{margin:0 8px}.panel nav button{padding:0;font-size:12px}
      .panel footer{padding:8px}.panel header{padding:9px 12px}
      #notice{max-width:80vw;width:max-content;bottom:46%}
    }
    @media(max-height:400px){.profiles button{height:51px}}
    @media(max-width:370px){.bar button{font-size:12px;padding:0 6px;min-width:33px}.panel header small{display:none}}
    :host(.virtual) #cursor,:host(.virtual) [data-key=Escape],:host(.virtual) #more{display:none}
    :host(.virtual) .item:not(.stick){border-radius:15px}
    :host(.virtual) .face{border-radius:50%!important;font-size:17px!important;color:var(--face);border-color:var(--face)}
    :host(.virtual) .face.active{color:#0a1a2a;background:var(--face)}
    :host(.virtual) .stick i{font-weight:780}
    :host(.virtual) [data-code=Pad6],:host(.virtual) [data-code=Pad7]{background:linear-gradient(to top,#408f82 var(--amount,0%),#102137dc var(--amount,0%))}
    :host(.virtual) .item.active{color:#082622;text-shadow:none}
    :host(.virtual) .item.active:is([data-code=Pad6],[data-code=Pad7]){color:white}
    @media(max-width:550px){.bar #setup span{display:none}.bar #setup svg{display:block;margin:auto}.modes button{font-size:12px;padding:0 6px}}
    @media(max-width:355px){.bar{gap:2px}.bar button{padding:0 4px;min-width:30px}}
    </style>
    <div id="track"></div><div id="cursor"></div>
    <div id="feedback" hidden><strong>Gamepad API</strong><div><span></span><span></span></div><b>Нажмите кнопку</b></div>
    <div id="surface"></div>
    <div id="hudBounds"><div id="miniHUD" hidden aria-label="Игровая статистика">
      <span id="hudStats" hidden></span><span id="hudTime" hidden></span><span id="hudIssue" hidden></span><span id="hudPlaceholder" hidden>HUD · перетащите</span>
    </div></div>
    <div class="bar collapsed">
      <button id="menuToggle" aria-expanded="false" aria-label="Меню пульта">Пульт ▾</button>
      <div class="modes"><button id="direct">Мышь</button><button id="game">Игра</button><button id="virtual">Геймпад</button><button id="physical">Внешний</button></div>
      <button data-key="Escape">Esc</button><button id="more" aria-expanded="false">Ещё</button>
      <button id="setup" aria-label="Настроить"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" stroke-width="1.5"><path d="M1 4h3m4 0h7M1 12h7m4 0h3"/><circle cx="6" cy="4" r="2"/><circle cx="10" cy="12" r="2"/></svg><span>Настроить</span></button>
      <button id="sound">Звук</button><output></output><output id="sessionTime" hidden aria-label="Оставшееся время МТС"></output><button aria-label="Свернуть пульт" id="exit">✕</button>
    </div>
    <div class="extra" hidden></div>
    <div class="shade" hidden>
      <section class="panel" role="dialog" aria-label="Настройки пульта">
        <header><b>Пульт</b><small></small><button class="soft" id="cancel">Отмена</button></header>
        <nav></nav><div class="body"></div>
        <footer><button id="reset" class="soft">Сброс схемы</button><button id="place">Расставить</button><button id="save" class="primary">Готово</button></footer>
      </section>
    </div>
    <div class="edit" hidden><button id="back">Назад</button><span>Выберите</span><button id="less">−</button><button id="plus">+</button><button id="done" class="primary">Готово</button></div>
    <div id="notice" hidden></div><div id="saveNotice" hidden role="status" aria-live="polite"></div>`;
    const $=sel=>root.querySelector(sel);
    const surface=$("#surface"),cursor=$("#cursor"),status=$("output"),panel=$(".shade"),body=$(".body");
    const feedback=$("#feedback"),liveAxes=feedback.querySelectorAll("span"),liveButtons=feedback.querySelector("b");
    const pointers=new Map(),held=new Set(),owners=new Map();
    const profileName=()=>virtual||physical?"pad":direct?"pointer":prefs.current;
    const profile=()=>prefs.profiles[profileName()];
    const orientation=()=>innerWidth>innerHeight?"wide":"tall";
    const positions=()=>profile()[orientation()];
    let x,y,buttons=0,stopped=false,noticeTimer,camTimer,prevTime,selected,drag,drawer,draft;
    let moving=false,hudOnly=false,tab=0,rx=0,ry=0,bounds,menuOpen=false;
    const hudBounds=$("#hudBounds"),miniHUD=$("#miniHUD");
    const hudKey=()=>orientation()==="wide"?"hudWide":"hudTall";
    let hudDisplay="",hudIssueText="";
    function positionHUD(){
      if(miniHUD.hidden)return;
      const [x,y]=hudPosition(prefs[hudKey()],hudBounds.clientWidth,hudBounds.clientHeight,miniHUD.offsetWidth,miniHUD.offsetHeight);
      miniHUD.style.left=x+"px";miniHUD.style.top=y+"px";
    }
    function renderHUD(){
      const time=$("#sessionTime"),remaining=sessionRemaining();
      const showStats=prefs.showStats||local;
      const useHUD=prefs.miniHud;
      status.hidden=useHUD||!showStats;
      time.hidden=useHUD||!prefs.showTimer||remaining===null;
      const numbers=$("#hudStats"),clock=$("#hudTime"),issue=$("#hudIssue"),placeholder=$("#hudPlaceholder");
      numbers.hidden=!showStats||!hudDisplay;
      if(numbers.textContent!==hudDisplay)numbers.textContent=hudDisplay;
      clock.hidden=!prefs.showTimer||remaining===null;
      const label=remaining===null?"":"МТС "+formatSession(remaining);
      if(clock.textContent!==label)clock.textContent=label;
      clock.classList.toggle("warning",remaining!==null&&remaining<=120);
      issue.hidden=!showStats||!hudIssueText;
      if(issue.textContent!==hudIssueText)issue.textContent=hudIssueText;
      const empty=numbers.hidden&&clock.hidden&&issue.hidden;
      placeholder.hidden=!(moving&&hudOnly&&empty);
      miniHUD.hidden=!useHUD||!panel.hidden||(moving&&!hudOnly)||(empty&&!hudOnly);
      positionHUD();
    }
    const inputMeter=createInputMeter();
    function recordInput(e,kind,isStick,touches=pointers.size){
      if(!prefs.inputDiag||draft||moving||!e.isTrusted||e.pointerType!=="touch")return;
      inputMeter.record(e.timeStamp,performance.now(),performance.timeOrigin,touches,kind,isStick);
    }
    function inputReport(){
      const m=inputMeter.summary(),fmt=v=>Number.isFinite(v)?v.toFixed(1)+" мс":"нет данных";
      return ["Событий касания: "+m.events+" · на стиках: "+m.stickEvents,
        "Одновременно пальцев: "+m.maxTouches+" · отмен: "+m.cancels,
        "Замеров: "+m.samples+" · нет отметки времени: "+m.invalid,
        "Медиана: "+fmt(m.p50),"95% не дольше: "+fmt(m.p95),"Максимум: "+fmt(m.max)].join("\n");
    }
    function tapHaptic(e,k){
      if(!prefs.haptic||!k||stick(k)||draft||moving||!e.isTrusted||e.pointerType!=="touch")return;
      try{
        const bridge=window.webkit?.messageHandlers?.fogHaptic;
        if(bridge)bridge.postMessage("tap")?.catch?.(()=>{});
        else if(local)document.dispatchEvent(new Event("fog-local-haptic"));
      }catch{}
    }
    let hardwareStatus="none",hardwareLinked=false,autoReturn=false;
    const hardwareAvailable=()=>hardwareStatus!=="none"&&hardwareStatus!=="bridge-error";
    const hardwareMessage=()=>hardwareStatus==="none"?"Подключите контроллер в iOS и нажмите на нём кнопку.":
      hardwareStatus==="bridge-error"?"WebKit не принял аппаратный ввод.":"Контроллер обнаружен. Проверьте реакцию игры.";
    function syncHardware(on){
      if(hardwareLinked===on)return;
      hardwareLinked=on;
      document.dispatchEvent(new InputEvent("foghardware-control",{data:on?"on":"off"}));
    }
    function hardwareReply(e){
      if(!["none","native","bridge","bridge-active","bridge-polled","bridge-error"].includes(e.data))return;
      const before=hardwareStatus;hardwareStatus=e.data;
      if(before==="none"&&hardwareAvailable()&&virtual&&!physical&&!draft&&prefs.autoPhysical){
        autoReturn=true;mode(false,false,true);note("Внешний контроллер обнаружен");
      }else if(physical&&autoReturn&&before!=="none"&&!hardwareAvailable()&&!draft){
        autoReturn=false;mode(false,true,false);note("Контроллер отключён: возвращён сенсорный геймпад");
      }
    }
    document.addEventListener("foghardware-status",hardwareReply);
    $("#physical").hidden=!comp&&!local;
    const menu=on=>{
      menuOpen=on;
      $(".bar").classList.toggle("collapsed",!on);
      $("#menuToggle").setAttribute("aria-expanded",String(on));
      $("#menuToggle").textContent=on?"Пульт ▴":"Пульт ▾";
      if(!on)closeExtra();
    };
    $("#menuToggle").onclick=()=>menu(!menuOpen);
    const applyFill=()=> {
      // Cropping is a gamepad-only display option. Keep direct mouse mapping
      // on the uncropped image and never alter site or rental state.
      if(comp && prefs.fill && (virtual||physical) && !draft)document.documentElement.setAttribute("data-fog-fill","");
      else document.documentElement.removeAttribute("data-fog-fill");
      bounds=null;
    };
    function note(message){
      const el=$("#notice");el.textContent=message;el.hidden=false;
      clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>el.hidden=true,2300);
    }
    let saveToastTimer;
    function renderSaveNotice(){
      const el=$("#saveNotice");
      clearTimeout(saveToastTimer);
      if(!comp||!prefs.showSaves||draft||!lastSaveNotice){
        el.hidden=true;return;
      }
      const left=8000-(performance.now()-lastSaveNotice.at);
      if(left<=0){el.hidden=true;return;}
      el.textContent="МТС: "+lastSaveNotice.text;
      el.dataset.style=lastSaveNotice.style;el.hidden=false;
      saveToastTimer=setTimeout(()=>el.hidden=true,left);
    }
    saveNoticeView=renderSaveNotice;
    function rect(){return local?{left:0,top:0,width:innerWidth,height:innerHeight}:(window.fogPreview||target).getBoundingClientRect();}
    function point(dx=0,dy=0){
      const r=bounds ||= rect();
      x=clamp((x??r.left+r.width/2)+dx,r.left,r.left+r.width-1);
      y=clamp((y??r.top+r.height/2)+dy,r.top,r.top+r.height-1);
      cursor.style.transform="translate3d("+x+"px,"+y+"px,0)";
    }
    const meta=()=>({ctrlKey:held.has("ControlLeft"),altKey:held.has("AltLeft"),shiftKey:held.has("ShiftLeft")});
    const gp=Array(21).fill(0);
    let linked=false,padState="off",lastPadPayload=null;
    const sendPad=data=>document.dispatchEvent(new InputEvent("fogpad-input",{data}));
    function sendValues(){
      if(linked){
        const payload=JSON.stringify(gp);
        if(payload!==lastPadPayload){lastPadPayload=payload;sendPad(payload);}
      }
      if(local && linked){
        const pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.id.startsWith("Fog Test Touch"));
        if(!pad)return;
        liveAxes.forEach((s,i)=>{
          const coords=pad.axes.slice(i*2,i*2+2).map(v=>Math.round(v*100)).join(" / ");
          s.textContent=(i?"RS ":"LS ")+coords;
        });
        liveButtons.textContent=pad.buttons.flatMap((b,i)=>b.touched?
          [gpButtons[i]+([6,7].includes(i)?" "+Math.round(b.value*100)+"%":"")]:[]).join(" · ")||"Нажмите кнопку";
        const key=pad.buttons.findIndex(b=>b.touched);
        if(key>=0||pad.axes.some(Boolean)){
          const sample=key>=0?gpButtons[key]+" "+Math.round(pad.buttons[key].value*100)+"%":
            pad.axes.map(v=>v.toFixed(1)).join(" ");
          target.dataset.key=sample;
          document.getElementById("input").textContent=sample;
        }
      }
    }
    function syncPad(enabled){
      if(enabled===linked)return;
      gp.fill(0);linked=enabled;lastPadPayload=null;
      padState=enabled?"pending":"off";
      sendPad(enabled?"on":"off");
      if(enabled){
        sendValues();
        if(["pending","error"].includes(padState))note("Gamepad API недоступен. Выберите «Игра».");
      }
    }
    const padReply=e=>{if(linked && ["ready","polled","error"].includes(e.data))padState=e.data;};
    document.addEventListener("fogpad-status",padReply);
    function trigger(p,e){
      const amount=clamp(1-Math.max(0,e.clientY-p.y)/95,0,1);
      gp[4+Number(p.k.slice(3))]=amount;
      p.el.style.setProperty("--amount",Math.round(amount*100)+"%");
      sendValues();
    }
    function keyboard(code,down){
      if(down)held.add(code);else held.delete(code);
      const key=({ShiftLeft:"Shift",ControlLeft:"Control",AltLeft:"Alt",Space:" "})[code] ||
        (code.startsWith("Key")||code.startsWith("Digit")?code.slice(-1).toLowerCase():code);
      const n=({ShiftLeft:16,ControlLeft:17,AltLeft:18,Escape:27,Enter:13,Tab:9,Backspace:8,Space:32,
        ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40})[code] || (fn.includes(code)?111+Number(code.slice(1)):code.charCodeAt(code.length-1));
      const event=new KeyboardEvent(down?"keydown":"keyup",{code,key,bubbles:true,cancelable:true,
        view:window,...meta(),keyCode:n,which:n});
      if(!event.keyCode)Object.defineProperties(event,{keyCode:{value:n},which:{value:n}});
      target.dispatchEvent(event);
    }
    function mouse(type,button=0,dx=0,dy=0){
      const mask=[1,4,2][button];
      if(type==="mousedown")buttons|=mask;
      if(type==="mouseup")buttons&=~mask;
      const event=new MouseEvent(type,{bubbles:true,cancelable:true,view:window,clientX:x,clientY:y,
        button,buttons,movementX:dx,movementY:dy,...meta()});
      if(dx!==event.movementX||dy!==event.movementY)
        Object.defineProperties(event,{movementX:{value:dx},movementY:{value:dy}});
      target.dispatchEvent(event);
    }
    function aim(px,py){
      const ox=x,oy=y;
      point(px-ox,py-oy);
      mouse("mousemove",0,x-ox,y-oy);
    }
    function look(dx,dy){
      rx+=dx*profile().sense/100;ry+=dy*profile().sense/100;
      const u=Math.trunc(rx),v=Math.trunc(ry);
      rx-=u;ry-=v;
      if(u||v){point(u,v);mouse("mousemove",0,u,v);}
    }
    // Web players poll. Keep a quick tap visible for at least one poll.
    const shortTaps=new Map();
    function signal(key,down){
      if(key.startsWith("Pad")){
        const idx=4+Number(key.slice(3));
        const pending=shortTaps.get(idx);
        if(pending){clearTimeout(pending);shortTaps.delete(idx);}
        gp[idx]=down?1:0;sendValues();
      }
      else if(key.startsWith("Mouse"))mouse(down?"mousedown":"mouseup",Number(key.at(-1)));
      else if(key==="Up"||key==="Down"){
        if(down)target.dispatchEvent(new WheelEvent("wheel",{view:window,bubbles:true,cancelable:true,
          clientX:x,clientY:y,deltaY:key==="Up"?-120:120}));
      }else keyboard(key,down);
    }
    // Reference-count actions so that a joystick and a second finger can hold
    // the same key without one finger releasing it for the other.
    function setKeys(p,desired){
      for(const k of p.keys){
        if(desired.includes(k))continue;
        const n=owners.get(k)-1;
        if(n)owners.set(k,n);
        else{owners.delete(k);signal(k,false);}
      }
      for(const k of desired){
        if(p.keys.includes(k))continue;
        const n=owners.get(k)||0;
        owners.set(k,n+1);
        if(!n)signal(k,true);
      }
      p.keys=desired;
    }
    function pan(t){
      camTimer=0;
      const p=[...pointers.values()].find(p=>p.k==="Look");
      if(!p||(!p.dx&&!p.dy))return;
      const dt=clamp(t-prevTime,0,34);
      if(dt>=12){look(p.dx*dt*.69,p.dy*dt*.69);prevTime=t;}
      camTimer=requestAnimationFrame(pan);
    }
    function moveStick(p,e){
      const r=p.rect,max=r.width*.34,dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2;
      const distance=Math.hypot(dx,dy),ratio=Math.min(1,distance/max),dead=profile().dead/100;
      const u=dx/(distance||1),v=dy/(distance||1);
      p.el.querySelector("i").style.transform="translate3d("+u*max*ratio+"px,"+v*max*ratio+"px,0)";
      if(p.k==="LS"||p.k==="RS"){
        const i=p.k==="LS"?0:2;
        const cfg=profile(),left=p.k==="LS";
        const [ax,ay]=stickOutput(dx,dy,max,left?cfg.leftDead:cfg.dead,left?cfg.leftSense:cfg.sense,left?cfg.leftCurve:cfg.rightCurve);
        gp[i]=ax;gp[i+1]=ay;sendValues();
        return;
      }
      if(p.k==="Look"){
        const strength=Math.pow(Math.max(0,(ratio-dead)/(1-dead)),1.6);
        p.dx=u*strength;p.dy=v*strength;
        if(!camTimer&&strength){prevTime=performance.now();camTimer=requestAnimationFrame(pan);}
        return;
      }
      const [l,h,a,b]=p.k==="Move"?["KeyA","KeyD","KeyW","KeyS"]:["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"];
      const keys=[];
      if(ratio>dead){
        if(Math.abs(u)>.383)keys.push(u<0?l:h);
        if(Math.abs(v)>.383)keys.push(v<0?a:b);
      }
      setKeys(p,keys);
    }
    function release(id,tap=false){
      const p=pointers.get(id);
      if(!p)return;
      pointers.delete(id);
      const delay=32-(performance.now()-p.start);
      if(tap && delay>0 && p.k?.startsWith("Pad") && owners.get(p.k)===1){
        const idx=4+Number(p.k.slice(3));
        owners.delete(p.k);
        shortTaps.set(idx,setTimeout(()=>signal(p.k,false),delay));
      }else setKeys(p,[]);
      if(stick(p.k))p.el.querySelector("i").style.transform="";
      if(p.k==="LS"||p.k==="RS"){
        const i=p.k==="LS"?0:2;
        gp[i]=gp[i+1]=0;sendValues();
      }
      if(p.k==="Pad6"||p.k==="Pad7")p.el.style.removeProperty("--amount");
      if(p.k==="Look"){cancelAnimationFrame(camTimer);camTimer=0;}
      if(![...pointers.values()].some(q=>q.el===p.el))p.el.classList.remove("active");
      if(!p.k && tap && p.distance<=4 && performance.now()-p.start<300 && !buttons && (direct||prefs.tap)){
        mouse("mousedown");mouse("mouseup");
      }
      try{if(p.el.hasPointerCapture?.(id))p.el.releasePointerCapture(id);}catch{}
    }
    function releaseAll(){
      for(const id of [...pointers.keys()])release(id);
      if(shortTaps.size){
        for(const [idx,timer] of shortTaps){clearTimeout(timer);gp[idx]=0;}
        shortTaps.clear();sendValues();
      }
      // Always neutralize orphaned actions when switching modes, hiding,
      // or cancelling touches, even if WebKit omitted an end event.
      for(const k of owners.keys())signal(k,false);
      owners.clear();
      if(gp.some(Boolean)){gp.fill(0);sendValues();}
      for(const k of [...held])keyboard(k,false);
      for(const b of [0,1,2])if(buttons&[1,4,2][b])mouse("mouseup",b);
      const oldDrag=drag;drag=null;
      try{if(oldDrag?.el.hasPointerCapture?.(oldDrag.id))oldDrag.el.releasePointerCapture(oldDrag.id);}catch{}
      rx=ry=0;
    }
    function makeKey(k){
      const el=document.createElement("button");
      el.dataset.code=k;el.textContent=label(k);
      if(stick(k)){
        el.classList.add("stick");
        el.innerHTML="<i>"+(k==="LS"||k==="RS"?k:k==="Look"?"✛":k==="Move"?"W":"↑")+"</i><span>"+label(k)+"</span>";
      }else if(k.startsWith("Pad")){
        const i=Number(k.slice(3));
        if(i<4){el.classList.add("face");el.style.setProperty("--face",["#99f5ac","#ff968e","#8aceff","#ffdb76"][i]);}
      }else if(k.startsWith("Mouse"))el.dataset.mouse=k.at(-1);
      else if(["Up","Down"].includes(k))el.dataset.scroll=k==="Up"?-120:120;
      else el.dataset.key=k;
      el.setAttribute("aria-label",k==="Up"?"Колесо вверх":k==="Down"?"Колесо вниз":label(k));
      return el;
    }
    function drawGamepad(p,pos,w,h,wide){
      const base=compactUnit(w,h,wide,p.scale);
      const size=base*.89;
      const points=compactPoints(w,h,wide,base);
      surface.style.setProperty("--opacity",p.opacity/100);
      for(const k of p.keys){
        const el=makeKey(k),i=gpKeys.indexOf(k),scale=pos[k]?.[2]||1;
        const len=stick(k)?base*2.18:size;
        const minimum=Math.min(22,size);
        const ew=clamp(len*(i>=4&&i<=9?1.40:1)*scale,minimum,w),eh=clamp(len*scale,minimum,h);
        const [px,py]=points[k];
        const left=pos[k]?pos[k][0]*(w-ew):clamp(px-ew/2,0,w-ew);
        const top=pos[k]?pos[k][1]*(h-eh):clamp(py-eh/2,0,h-eh);
        el.classList.add("item");el.classList.toggle("focus",moving&&selected===k);
        Object.assign(el.style,{left:left+"px",top:top+"px",width:ew+"px",height:eh+"px",fontSize:clamp(eh*.32,11,15)+"px"});
        surface.append(el);
      }
    }
    function drawKeys(){
      surface.replaceChildren();
      const p=profile(),pos=positions(),wide=orientation()==="wide";
      const w=surface.clientWidth,h=surface.clientHeight;
      if(!w||!h)return;
      if(physical&&!moving)return;
      if(virtual||physical){drawGamepad(p,pos,w,h,wide);return;}
      const unit=clamp(Math.min(wide?h/5.6:w/7.9,wide?w/12:h/9)*p.scale/100,36,wide?72:54);
      const step=unit+5,used=[];
      const defaults={
        KeyA:[0,0],KeyS:[1,0],KeyD:[2,0],KeyW:[1,1],
        Mouse0:[-2,1],Mouse2:[-1,1],Space:[-1,0],Enter:[-1,0],Up:[0,1],Down:[0,0],
        ShiftLeft:[0,2],KeyE:[-1,2],KeyR:[-2,2],ControlLeft:[1,2],KeyF:[-3,1],
        Move:[0,0],Steer:[0,0],Look:[-1,0]
      };
      if(p.keys.includes("Look")){
        Object.assign(defaults,{Mouse0:[-4,0],Mouse2:[-4,1],Space:[-1,3],KeyE:[-3,3]});
        if(!wide)Object.assign(defaults,{Mouse0:[-1,3],Mouse2:[-2,3],Space:[-1,4],KeyE:[0,3]});
      }
      if(p.keys.includes("Move"))Object.assign(defaults,{ShiftLeft:[0,3],ControlLeft:[1,3]});
      surface.style.setProperty("--opacity",p.opacity/100);
      const keys=[...p.keys].sort((a,b)=>(!!pos[b]-!!pos[a]) || (stick(b)-stick(a)));
      for(const k of keys){
        const el=makeKey(k);
        el.classList.add("item");
        el.classList.toggle("focus",selected===k&&moving);
        const size=pos[k]?.[2]||1;
        const long=k==="Space"||k==="Enter";
        if(long)el.classList.add("wide");
        const len=stick(k)?Math.min(w*.44,h*.57,unit*2.7):unit;
        const ew=Math.min(w,Math.max(32,(long?step+unit:len)*size));
        const eh=Math.min(h,Math.max(32,len*size));
        const initial=defaults[k]||[-1,0];
        let left=initial[0]<0?w-ew-(-initial[0]-1)*step:initial[0]*step;
        let top=h-eh-initial[1]*step;
        if(pos[k]){
          left=pos[k][0]*(w-ew);top=pos[k][1]*(h-eh);
        }
        const fits=(x,y)=>x>=-.1&&y>=-.1&&x+ew<=w+.1&&y+eh<=h+.1&&
          !used.some(r=>x+ew+3>r.x&&x<r.x+r.w+3&&y+eh+3>r.y&&y<r.y+r.h+3);
        if(!pos[k]&&!fits(left,top)){
          let best=Infinity;
          for(let row=0;row*step+eh<=h+.1;row++){
            for(let col=0;col*step+ew<=w+.1;col++){
              const tx=initial[0]<0?w-ew-col*step:col*step,ty=h-eh-row*step;
              const cost=col*1.35+row;
              if(cost<best&&fits(tx,ty)){left=tx;top=ty;best=cost;}
            }
          }
        }
        left=clamp(left,0,w-ew);top=clamp(top,0,h-eh);
        used.push({x:left,y:top,w:ew,h:eh});
        Object.assign(el.style,{left:left+"px",top:top+"px",width:ew+"px",height:eh+"px",fontSize:clamp(len*size*.29,11,17)+"px"});
        surface.append(el);
      }
    }
    function closeExtra(){
      const extra=$(".extra");
      for(const [id,p] of pointers)if(extra.contains(p.el))release(id);
      extra.hidden=true;extra.replaceChildren();
      $("#more").setAttribute("aria-expanded","false");
    }
    function redraw(){
      releaseAll();closeExtra();
      host.classList.toggle("virtual",virtual);
      host.classList.toggle("physical",physical&&!moving);
      host.classList.toggle("immersive",document.documentElement.hasAttribute("data-fog-immersive"));
      if(!draft){
        if(physical){syncPad(false);syncHardware(true);}
        else{syncHardware(false);syncPad(virtual);}
      }
      applyFill();
      $("#virtual").textContent=virtual&&linked&&padState==="polled"&&!local?"Геймпад ✓":"Геймпад";
      if(local&&virtual)status.textContent="Тест";
      $("#virtual").setAttribute("aria-pressed",String(virtual));
      $("#direct").setAttribute("aria-pressed",String(direct));
      $("#game").setAttribute("aria-pressed",String(!direct&&!virtual&&!physical));
      $("#physical").setAttribute("aria-pressed",String(physical));
      feedback.hidden=!local||moving||!panel.hidden||(!(linked&&padState==="polled")&&!(physical&&hardwareAvailable()));
      if(local)document.body.classList.toggle("pad-feedback",!feedback.hidden);
      $("#cursor").hidden=moving||!panel.hidden;
      $(".bar").hidden=moving||!panel.hidden;
      $(".edit").hidden=!moving;
      renderSaveNotice();
      host.classList.toggle("moving",moving);
      host.classList.toggle("hud-moving",moving&&hudOnly);
      $("#less").hidden=$("#plus").hidden=moving&&hudOnly;
      renderHUD();
      drawKeys();
    }
    function mode(useDirect,usePad=false,usePhysical=false){
      physical=usePhysical;virtual=usePad;
      direct=useDirect;
      menu(false);
      redraw();
      if(physical){note(hardwareMessage());return;}
      if(virtual){
        if(padState!=="pending"&&padState!=="error")note("Геймпад · два аналоговых стика");
        return;
      }
      note(direct?"Коснитесь нужного места для клика":presets[profileName()][0]+" · ведите пальцем для обзора");
    }
    $("#virtual").onclick=()=>{autoReturn=false;mode(false,true);};
    $("#physical").onclick=()=>{autoReturn=true;mode(false,false,true);};
    $("#direct").onclick=()=>mode(true);
    $("#game").onclick=()=>mode(false);
    $("#more").onclick=()=>{
      releaseAll();
      if(!$(".extra").hidden){closeExtra();return;}
      const extra=$(".extra");
      for(const k of [...digits,"Tab","ShiftLeft","ControlLeft","KeyQ","KeyF","KeyE","KeyR","KeyI","KeyT","Backspace","Enter"]){
        if(profile().keys.includes(k))continue;
        extra.append(makeKey(k));
      }
      extra.hidden=false;$("#more").setAttribute("aria-expanded","true");
    };
    function consume(e){e.stopPropagation();e.preventDefault();}
    root.addEventListener("pointerdown",e=>{
      if(moving&&hudOnly&&panel.hidden&&e.target.closest("#miniHUD")){
        consume(e);
        if(drag)return;
        const r=miniHUD.getBoundingClientRect();
        drag={id:e.pointerId,el:miniHUD,hud:true,x:e.clientX-r.left,y:e.clientY-r.top};
        try{miniHUD.setPointerCapture(e.pointerId);}catch{}
        return;
      }
      const el=e.target.closest("[data-code],[data-key],#track");
      if(!el||!panel.hidden)return;
      const k=el.dataset.code||el.dataset.key;
      consume(e);
      if(pointers.has(e.pointerId))release(e.pointerId);
      if(moving){
        if(hudOnly||!k||drag)return;
        selected=k;
        surface.querySelector(".focus")?.classList.remove("focus");el.classList.add("focus");
        $(".edit span").textContent=label(k);
        drag={id:e.pointerId,el,x:e.clientX-el.offsetLeft,y:e.clientY-el.offsetTop};
      }else{
        if(!k&&virtual)return;
        if(!k&&!$(".extra").hidden){closeExtra();return;}
        if(!k||stick(k)||virtual){
          if([...pointers.values()].some(q=>q.el===el))return;
        }
        const p={el,k,x:e.clientX,y:e.clientY,distance:0,keys:[],start:performance.now()};
        pointers.set(e.pointerId,p);
        el.classList.add("active");
        if(stick(k)){p.rect=el.getBoundingClientRect();moveStick(p,e);}
        else if(k){setKeys(p,[k]);if(k==="Pad6"||k==="Pad7")trigger(p,e);}
        else if(direct)aim(p.x,p.y);
      }
      try{el.setPointerCapture(e.pointerId);}catch{}
      if(!moving&&pointers.has(e.pointerId)){
        recordInput(e,"down",stick(k));
        tapHaptic(e,k);
      }
    });
    root.addEventListener("pointermove",e=>{
      if(drag?.id===e.pointerId){
        consume(e);
        const el=drag.el;
        if(drag.hud){
          const r=hudBounds.getBoundingClientRect();
          prefs[hudKey()]=hudNormalize(e.clientX-r.left-drag.x,e.clientY-r.top-drag.y,hudBounds.clientWidth,
            hudBounds.clientHeight,miniHUD.offsetWidth,miniHUD.offsetHeight);
          positionHUD();return;
        }
        const w=Math.max(1,surface.clientWidth-el.offsetWidth),h=Math.max(1,surface.clientHeight-el.offsetHeight);
        const nx=clamp(e.clientX-drag.x,0,w),ny=clamp(e.clientY-drag.y,0,h);
        el.style.left=nx+"px";el.style.top=ny+"px";
        positions()[selected]=[nx/w,ny/h,positions()[selected]?.[2]||1];
        return;
      }
      const p=pointers.get(e.pointerId);
      if(!p)return;
      consume(e);
      if(stick(p.k))moveStick(p,e);
      else if(p.k==="Pad6"||p.k==="Pad7")trigger(p,e);
      else if(!p.k){
        const dx=e.clientX-p.x,dy=e.clientY-p.y;
        p.x=e.clientX;p.y=e.clientY;p.distance+=Math.hypot(dx,dy);
        if(direct)aim(p.x,p.y);else look(dx,dy);
      }
      recordInput(e,"move",stick(p.k));
    });
    function finishPointer(e){
      if(e.pointerId===drag?.id){drag=null;return;}
      const p=pointers.get(e.pointerId);
      if(!p)return;
      const count=pointers.size;
      consume(e);release(e.pointerId,e.type==="pointerup");
      recordInput(e,e.type==="pointerup"?"up":"cancel",stick(p.k),count);
    }
    for(const name of ["pointerup","pointercancel","lostpointercapture"])root.addEventListener(name,finishPointer);
    // Fallback when pointer capture fails or an end event lands outside
    // the shadow root. Never cancel touches that our controls do not own.
    function outsidePointerEnd(e){
      if(e.composedPath().includes(root))return;
      if(drag?.id===e.pointerId){drag=null;return;}
      const p=pointers.get(e.pointerId);
      if(p){const count=pointers.size;consume(e);release(e.pointerId,false);recordInput(e,"cancel",stick(p.k),count);}
    }
    for(const name of ["pointerup","pointercancel"])window.addEventListener(name,outsidePointerEnd,true);
    // Settings are edited in a draft. No game inputs are sent during editing.
    function setTitle(){
      const p=profile();
      $(".panel header small").textContent=presets[profileName()][0]+" · "+p.keys.length+" кноп.";
    }
    function button(parent,text,handler){
      const b=document.createElement("button");b.type="button";b.textContent=text;b.onclick=handler;
      parent.append(b);return b;
    }
    function paragraph(text){
      const p=document.createElement("p");p.textContent=text;body.append(p);return p;
    }
    function slider(text,key,min,max,step){
      const line=document.createElement("label");line.className="line";line.textContent=text;
      const input=document.createElement("input"),value=document.createElement("strong");
      input.type="range";input.min=min;input.max=max;input.step=step;input.value=profile()[key];
      input.dataset.option=key;value.textContent=input.value+"%";
      input.oninput=()=>{profile()[key]=+input.value;value.textContent=input.value+"%";drawKeys();};
      line.append(input,value);body.append(line);
    }
    function switcher(name,key){
      const b=button(body,"",()=>{prefs[key]=!prefs[key];reflect();});
      const reflect=()=>{b.textContent=name+(prefs[key]?" · Вкл":" · Выкл");b.setAttribute("aria-pressed",prefs[key]);};
      reflect();
    }
    function siteStats(){
      if(!comp)return "";
      const ping=document.getElementById("stats-row-ping")?.textContent?.match(/ping\s*:\s*(\d{1,5})\s*ms/i)?.[1];
      const fps=document.getElementById("stats-row-fps")?.textContent?.match(/fps\s*:\s*(\d{1,3})/i)?.[1];
      return [ping?ping+" мс":"",fps?fps+" FPS":""].filter(Boolean).join(" · ");
    }
    function selectTab(index){
      networkView=null;tab=index;
      body.replaceChildren();body.scrollTop=0;setTitle();
      $(".panel nav").querySelectorAll("button").forEach((b,i)=>b.setAttribute("aria-selected",i===tab));
      if(tab===0){
        const desc={classic:"WASD и мышь",twin:"WASD и обзор",pad:"Аналоговые оси",fps:"Стик и огонь",car:"Стрелки и тормоз",light:"Три действия",pointer:"Касание и клик"};
        const grid=document.createElement("div");grid.className="profiles";body.append(grid);
        for(const n of ["pad","classic","twin","fps","car","light","pointer"]){
          const b=button(grid,presets[n][0],()=>{
            physical=false;direct=n==="pointer";virtual=n==="pad";
            if(!direct&&!virtual)prefs.current=n;
            selectTab(0);drawKeys();
          });
          b.dataset.profile=n;
          b.setAttribute("aria-pressed",n===profileName());
          const sub=document.createElement("small");sub.textContent=desc[n];b.append(sub);
        }
        paragraph(virtual?"Gamepad API · левый и правый стики, ABXY и крестовина. Нажмите LT или RT и потяните вниз, чтобы ослабить нажатие.":
          "Для игр с поддержкой контроллера выберите «Геймпад». Остальные схемы используют клавиатуру и мышь.");
      }else if(tab===1){
        const p=profile();
        for(const [title,keys] of (virtual?gpGroup:groups)){
          const h=document.createElement("h4");h.textContent=title;body.append(h);
          const box=document.createElement("div");box.className="options";body.append(box);
          for(const k of keys){
            const b=button(box,label(k),()=>{
              if(p.keys.includes(k))p.keys=p.keys.filter(v=>v!==k);
              else if(p.keys.length<20)p.keys.push(k);
              else{$(".panel header small").textContent="Максимум 20 кнопок";return;}
              b.setAttribute("aria-pressed",p.keys.includes(k));setTitle();drawKeys();
            });
            b.dataset.option=k;b.setAttribute("aria-pressed",p.keys.includes(k));
          }
        }
        paragraph("Подсвеченные кнопки видны во время игры. Нажмите «Расставить», чтобы переместить их.");
      }else if(tab===2){
        slider("Размер","scale",70,135,5);
        slider("Видимость","opacity",25,100,1);
        if(virtual){
          slider("Левый стик · чувствительность","leftSense",25,250,5);
          slider("Левый стик · мёртвая зона","leftDead",5,40,1);
          slider("Левый стик · кривая","leftCurve",50,200,5);
          slider("Правый стик · чувствительность","sense",25,250,5);
          slider("Правый стик · мёртвая зона","dead",5,40,1);
          slider("Правый стик · кривая","rightCurve",50,200,5);
          paragraph("Кривая: 100% — линейная, больше 100% — точнее около центра, меньше 100% — резче. Настройки относятся только к сенсорному геймпаду.");
        }else if(!physical){
          if(!direct)slider("Обзор","sense",25,250,5);
          slider("Мёртвая зона","dead",5,40,1);
        }
        if(comp||local)switcher("Автоскрытие при подключении геймпада","autoPhysical");
        if(!direct&&!virtual)switcher("Касание для ЛКМ","tap");
        if(comp||local)switcher("Тактильный отклик кнопок","haptic");
        const diagTitle=document.createElement("h4");diagTitle.textContent="Диагностика ввода";body.append(diagTitle);
        switcher("Измерять сенсорный отклик","inputDiag");
        const diag=paragraph(inputReport());diag.style.whiteSpace="pre-line";
        button(body,"Очистить измерения",()=>{inputMeter.reset();diag.textContent=inputReport();});
        paragraph("Включите замеры, нажмите «Готово», поиграйте и снова откройте «Отклик». Измеряется время от события касания до завершения локального обработчика (последние 240 замеров). Не включает сеть, обработку на ПК и вывод кадра. Работает и в локальном тесте.");
        paragraph("В «Расставить» выберите отдельную кнопку и меняйте её размер с помощью − и +. Положение для каждой ориентации своё.");
      }else{
        const s=siteStats();
        const header=document.createElement("h4");header.textContent=s||"Статистика МТС появится при трансляции";body.append(header);
        let saveDetail=null;
        if(comp){
          switcher("Уведомления о сейвах МТС","showSaves");
          const detail=document.createElement("details"),title=document.createElement("summary");
          title.textContent="Последнее уведомление о сохранении";
          saveDetail=document.createElement("p");detail.append(title,saveDetail);body.append(detail);
          paragraph("Показывается сообщение сервера, а не проверка файлов игры. Если уведомления выключены на сайте или сервер не поддерживает сейвы, статус может отсутствовать.");
        }
        if(networkWorld){
          const actions=document.createElement("div");actions.className="options";body.append(actions);
          const recover=button(actions,"Возобновить видео",async()=>{
            recover.disabled=true;recoveryNote=await tryResumeVideo();recover.disabled=false;
            note(recoveryNote);networkView?.();
          });
          const autoResume=button(actions,"",()=>{
            setResume(!resumeEnabled);reflectResume();
          });
          const reflectResume=()=>{
            autoResume.textContent="Автовозврат видео · "+(resumeEnabled?"Вкл":"Выкл");
            autoResume.setAttribute("aria-pressed",String(resumeEnabled));
          };
          reflectResume();
          paragraph("Возобновляет лишь существующую видеодорожку после возврата сети. Не открывает новую аренду.");
          let usage=null;
          if(comp){
            const traffic=document.createElement("details"),trafficTitle=document.createElement("summary");
            trafficTitle.textContent="Расход видеоданных";
            usage=document.createElement("p");usage.style.whiteSpace="pre-line";
            traffic.append(trafficTitle,usage);body.append(traffic);
          }
          const details=document.createElement("details"),summary=document.createElement("summary"),diagnostic=document.createElement("p");
          summary.textContent="Подробные показатели";diagnostic.style.whiteSpace="pre-line";
          details.append(summary,diagnostic);body.append(details);
          const charts=document.createElement("details"),chartTitle=document.createElement("summary"),grid=document.createElement("div");
          chartTitle.textContent="Графики · последние 2 минуты";
          grid.className="networkGraphs";charts.append(chartTitle,grid);body.append(charts);
          const specs=[["ping","Пинг МТС","мс",100,"#7dded3"],["fps","Кадры браузера/с","",60,"#9fcbff"],
            ["kbps","Входящий битрейт","кбит/с",1000,"#a5e8a9"],["loss","Потери видеопакетов","%",1,"#ffb48c"],
            ["drop","Пропуски кадров","%",5,"#f8cb78"],["jitter","RTP-джиттер","мс",10,"#bca9ff"]];
          const graphs=specs.map(([key,title,unit,min,color])=>{
            const card=document.createElement("section"),label=document.createElement("b"),value=document.createElement("small");
            label.textContent=title;
            const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
            svg.setAttribute("viewBox","0 0 280 38");svg.setAttribute("role","img");svg.setAttribute("aria-label",title+" за две минуты");
            const path=document.createElementNS(svg.namespaceURI,"path");
            path.setAttribute("fill","none");path.setAttribute("stroke",color);path.setAttribute("stroke-width","1.8");
            path.setAttribute("vector-effect","non-scaling-stroke");svg.append(path);
            card.append(label,value,svg);grid.append(card);
            return {key,unit,min,value,path};
          });
          networkView=()=>{
            if(panel.hidden||tab!==3)return;
            header.textContent=statusLabels[connectionStatus]+" · "+(siteStats()||"");
            if(saveDetail)saveDetail.textContent=lastSaveNotice?.text||"Подтверждённое уведомление МТС пока не получено.";
            if(usage)usage.textContent=videoUsage(observedVideoBytes,currentRTC()?.kbps);
            if(details.open)diagnostic.textContent=networkReport();
            if(charts.open){
              const now=performance.now(),recent=history.filter(e=>now-e.time<=120000);
              for(const g of graphs){
                const values=recent.map(e=>e[g.key]).filter(Number.isFinite);
                const max=Math.max(g.min,...values),last=recent.at(-1)?.[g.key];
                g.path.setAttribute("d",chartPath(recent,g.key,now,max));
                g.value.textContent=Number.isFinite(last)?last.toFixed(g.key==="loss"?2:0)+" "+g.unit+" · пик "+Math.max(...values).toFixed(g.key==="loss"?2:0):"Нет данных";
              }
            }
          };
          details.addEventListener("toggle",()=>networkView?.());
          charts.addEventListener("toggle",()=>networkView?.());
          networkView();
        }
        if(comp){
          const protection=button(body,"",()=>{
            setGuard(!autoGuard);reflectGuard();
          });
          const reflectGuard=()=>{
            protection.textContent="Автостабилизация · "+(autoGuard?"Вкл":"Выкл");
            protection.setAttribute("aria-pressed",String(autoGuard));
          };
          reflectGuard();
          paragraph("При нескольких последовательных проблемных замерах включит «Скорость» один раз, если настройка доступна. Без обновления страницы. Действует до закрытия страницы.");
        }
        switcher("Пинг и FPS","showStats");
        if(comp){switcher("Таймер МТС","showTimer");paragraph("Время берётся из обновлений МТС. Возможна автоматическая оплата следующего периода.");}
        const hudTitle=document.createElement("h4");hudTitle.textContent="Игровой HUD";body.append(hudTitle);
        switcher("Отдельная компактная панель","miniHud");
        button(body,"Расположение HUD",()=>{
          prefs.miniHud=true;hudOnly=true;moving=true;panel.hidden=true;selected=null;
          $(".edit span").textContent="HUD";redraw();note("Перетащите HUD и нажмите «Готово»");
        });
        button(body,"Сбросить положение HUD",()=>{
          prefs.hudWide=[0,0];prefs.hudTall=[0,0];note("Положение HUD сброшено");
        });
        paragraph("HUD не перехватывает игровые касания. Расположение запоминается отдельно для портретной и альбомной ориентации. «Пинг и FPS» и «Таймер МТС» управляют показателями.");
        if(comp){
          switcher("Заполнить экран (геймпад)","fill");
          paragraph("В полноэкранном режиме заполнение убирает боковые полосы ценой обрезки краёв кадра. Для мыши используется полный кадр.");
        }
        paragraph("«Скорость» снижает качество, «Качество» повышает. Оба режима отключают автовыбор. Настройки МТС применяются сразу.");
        const actions=document.createElement("div");actions.className="options";actions.style.marginTop="12px";body.append(actions);
        const info=paragraph(local?"Настройки МТС доступны в активной трансляции.":"60 FPS требует более стабильного соединения. Пинг зависит от сети и выбранного ПК.");
        if(!comp)return;
        for(const [id,title] of [["speed","Скорость"],["quality","Качество"]]){
          const el=document.querySelector("#exampleModal #"+id+"-button.settings_buttons");
          if(!el)continue;
          const btn=button(actions,title,()=>{
            if(!el.isConnected||getComputedStyle(el).pointerEvents==="none"||el.getAttribute("aria-disabled")==="true"){
              info.textContent="Настройка временно недоступна на сайте.";return;
            }
            setGuard(false);
            el.click();
            actions.querySelectorAll("button[data-video]").forEach(v=>v.setAttribute("aria-pressed",
              document.getElementById(v.dataset.video+"-button")?.classList.contains("settings_buttons_active")===true));
            info.textContent=el.classList.contains("settings_buttons_active")?"МТС · "+title:"Проверьте настройку в меню МТС.";
          });
          btn.dataset.video=id;btn.setAttribute("aria-pressed",el.classList.contains("settings_buttons_active"));
        }
        // Only offer the exact FPS choices exposed for this PC by the player.
        const row=document.querySelector("#exampleModal #settings-row-fps");
        const picker=row?.querySelector(".btn-fps");
        const current=row?.querySelector("#dropdown_text_fps")?.textContent.trim();
        if(picker && !picker.disabled && /^(30|60)$/.test(current)){
          for(const el of row.querySelectorAll("#dropdown-menu-fps .dropdown-item")){
            const fps=el.textContent.trim();
            if(!/^(30|60)$/.test(fps)||fps===current)continue;
            const b=button(actions,fps+" FPS",()=>{
              if(!el.isConnected||picker.disabled||picker.getAttribute("aria-disabled")==="true"||
                  el.textContent.trim()!==fps||el.hasAttribute("href")){
                info.textContent="Настройка изменилась. Откройте «Видео» снова.";return;
              }
              el.click();b.disabled=true;
              info.textContent="Запрошено "+fps+" FPS. Проверьте частоту кадров в пульте.";
            });
            b.dataset.fps=fps;
          }
        }
      }
    }
    ["Схема","Кнопки","Отклик","Видео"].forEach((t,i)=>button($(".panel nav"),t,()=>selectTab(i)));
    function settings(){
      if(!draft)draft={prefs:JSON.stringify(prefs),direct,virtual,physical};
      if(physical)syncHardware(false);
      $("#notice").hidden=true;
      moving=false;hudOnly=false;panel.hidden=false;selected=null;redraw();selectTab(tab);
    }
    function endEdit(save){
      if(!draft)return;
      networkView=null;
      if(save)persist();
      else{prefs=parse(draft.prefs);direct=draft.direct;virtual=draft.virtual;physical=draft.physical;}
      menu(false);
      draft=null;selected=null;moving=false;hudOnly=false;panel.hidden=true;redraw();
      if(save && (!virtual || !["pending","error"].includes(padState)))note(presets[profileName()][0]+" · сохранено");
    }
    $("#setup").onclick=settings;
    $("#back").onclick=settings;
    $("#save").onclick=$("#done").onclick=()=>endEdit(true);
    $("#cancel").onclick=()=>endEdit(false);
    $("#place").onclick=()=>{
      moving=true;hudOnly=false;panel.hidden=true;
      $(".edit span").textContent="Выберите";
      redraw();note("Перетащите кнопку. Размер меняется − и +");
    };
    $("#reset").onclick=()=>{
      prefs.profiles[profileName()]=fresh(profileName());
      drawKeys();selectTab(tab);
    };
    function resizeSelected(delta){
      if(!selected)return note("Сначала коснитесь кнопки");
      const b=surface.querySelector(".focus");if(!b)return;
      const w=surface.clientWidth,h=surface.clientHeight;
      const a=positions()[selected]?.[2]||1;
      const nx=(b.offsetLeft+b.offsetWidth/2),ny=(b.offsetTop+b.offsetHeight/2);
      positions()[selected]=[.5,.5,clamp(a+delta,.6,1.8)];
      drawKeys();
      const f=surface.querySelector(".focus");
      positions()[selected][0]=clamp((nx-f.offsetWidth/2)/Math.max(1,w-f.offsetWidth),0,1);
      positions()[selected][1]=clamp((ny-f.offsetHeight/2)/Math.max(1,h-f.offsetHeight),0,1);
      drawKeys();
    }
    $("#plus").onclick=()=>resizeSelected(.1);$("#less").onclick=()=>resizeSelected(-.1);
    host.oncontextmenu=consume;
    blockBrowserMouse(host);
    $("#sound").onclick=async()=>{
      const media=[target,...document.querySelectorAll("audio")].filter(el=>el instanceof HTMLMediaElement && (el===target || el.srcObject));
      if(!media.length){note("Нет аудио");return;}
      try {await Promise.all(media.map(el=>{el.muted=false;return el.play();}));note("Звук включён");}
      catch {note("Нет доступа");}
    };
    function stats(){
      if(!target.isConnected){stop();return;}
      const text=local?(virtual?"Тест":(target.dataset.key || "Тест")):(siteStats()||
        (target.tagName==="VIDEO"?(target.paused?"Пауза":target.videoWidth+"×"+target.videoHeight):"Canvas"));
      const shortStatus={offline:"Нет сети",disconnected:"Связь прервана",failed:"Обрыв RTC",stall:"Нет кадров",poor:"Пропуски",paused:"Пауза"};
      const issue=!local&&networkWorld?shortStatus[connectionStatus]:null;
      const display=(issue?text+" · "+issue:text)+(physical?(hardwareAvailable()?" · Внешний":" · Нет геймпада"):"");
      if(status.textContent!==display)status.textContent=display;
      const time=$("#sessionTime"),remaining=sessionRemaining();
      if(remaining!==null){
        const label="МТС "+formatSession(remaining);
        if(time.textContent!==label)time.textContent=label;
        time.classList.toggle("warning",remaining<=120);
      }
      hudDisplay=text;
      hudIssueText=[issue,physical&&!hardwareAvailable()?"Нет геймпада":""].filter(Boolean).join(" · ");
      renderHUD();
      if(local&&physical&&!draft&&!moving){
        const actual=Array.from(navigator.getGamepads?.()||[]).find(p=>p?.connected&&!p.id.startsWith("Fog Test Touch"));
        feedback.hidden=!actual;
        document.body.classList.toggle("pad-feedback",!feedback.hidden);
        if(actual){
          liveAxes.forEach((v,i)=>{v.textContent=(i?"RS ":"LS ")+Array.from(actual.axes).slice(i*2,i*2+2).map(x=>Math.round(x*100)).join(" / ");});
          liveButtons.textContent=Array.from(actual.buttons).flatMap((b,i)=>b.pressed||b.value>.05?[gpButtons[i]||"Кн. "+i]:[]).join(" · ")||"Нажмите кнопку";
          const out=document.getElementById("input");
          if(out)out.textContent=liveButtons.textContent;
        }
      }
      if(virtual && linked && !local){
        const title=padState==="polled"?"Геймпад ✓":"Геймпад";
        if($("#virtual").textContent!==title)$("#virtual").textContent=title;
      }
    }
    const timer=setInterval(stats,1000);
    function center(){bounds=null;x=y=undefined;point();redraw();}
    function stop(){
      if(stopped)return;
      stopped=true;networkView=null;saveNoticeView=null;clearTimeout(saveToastTimer);
      releaseAll();syncPad(false);syncHardware(false);document.removeEventListener("foghardware-status",hardwareReply);document.documentElement.removeAttribute("data-fog-fill");clearInterval(timer);clearTimeout(noticeTimer);
      if(draft){prefs=parse(draft.prefs);direct=draft.direct;virtual=draft.virtual;physical=draft.physical;}
      controller=null;
      window.removeEventListener("blur",releaseAll);
      for(const name of ["pointerup","pointercancel"])window.removeEventListener(name,outsidePointerEnd,true);
      window.removeEventListener("resize",center);
      window.removeEventListener("pagehide",stop);
      document.removeEventListener("visibilitychange",releaseAll);
      document.removeEventListener("fullscreenchange",mount);
      document.removeEventListener("webkitfullscreenchange",mount);
      document.removeEventListener("fogpad-status",padReply);
      if(local)document.body.classList.remove("pad-open","pad-feedback");
      host.remove();
      delete window.fogStopPad;
      refreshLauncher();
    }
    $("#exit").onclick=stop;
    window.addEventListener("blur",releaseAll);
    window.addEventListener("resize",center);
    window.addEventListener("pagehide",stop);
    document.addEventListener("visibilitychange",releaseAll);
    document.addEventListener("fullscreenchange",mount);
    document.addEventListener("webkitfullscreenchange",mount);
    window.fogStopPad=stop;
    controller={editing:()=>!!draft,redraw,note,layout:center};
    point();mode(direct,virtual,physical);
    if(comp||local)document.dispatchEvent(new InputEvent("foghardware-query",{data:"status"}));
    refreshLauncher();stats();
    return "on";
  }
  window.fogTogglePad=toggle;
  if(comp){
    const button=document.createElement("button");
    button.type="button";
    button.textContent="Пульт";
    button.setAttribute("aria-label","Пульт");
    button.style.cssText="all:initial;position:fixed;z-index:2147483646;top:44%;right:max(10px,env(safe-area-inset-right));height:44px;min-width:64px;padding:0 8px;border:1px solid #b1ffed88;border-radius:22px;background:#0b2533d9;color:#b1ffed;box-shadow:0 3px 16px #0004;text-align:center;font:650 15px -apple-system,system-ui;touch-action:manipulation;user-select:none;-webkit-user-select:none;cursor:pointer";
    blockBrowserMouse(button);
    button.onclick=()=>toggle();
    refreshLauncher=()=>{
      const v=document.querySelector("video#stream");
      const mirror=document.querySelector("#canvas-mirror:not([hidden])");
      const surface=window.fogPreview || mirror || v;
      const r=surface?.getBoundingClientRect();
      const available=!!(v && (v.srcObject || v.readyState>=2) && r && r.width>80 && r.height>60 && !surface.hidden);
      const dialog=document.querySelector("dialog[open],.modal.show");
      if((!available || dialog) && window.fogStopPad){window.fogStopPad();return;}
      if(!available || dialog || window.fogStopPad){button.remove();return;}
      if(button.parentNode!==container())container().append(button);
    };
    for(const name of ["fullscreenchange","webkitfullscreenchange","playing","loadedmetadata","emptied","visibilitychange"])
      document.addEventListener(name,refreshLauncher,true);
    let watch=setInterval(refreshLauncher,500);
    window.addEventListener("pagehide",()=>{clearInterval(watch);button.remove();});
    window.addEventListener("pageshow",e=>{if(e.persisted){watch=setInterval(refreshLauncher,500);refreshLauncher();}});
    refreshLauncher();
  }
  return "ready";
})();
