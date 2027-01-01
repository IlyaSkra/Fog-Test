// Read-only WebRTC metrics on the known MTS player. No candidate addresses,
// IDs, SDP, cookies, or session data leave the page world. No connection edits.
(() => {
  if(window.top!==window||location.origin!=="https://fogplay.mts.ru"||!/^\/comp\/?$/.test(location.pathname))return;
  const states=new Set(["new","checking","connecting","connected","completed","disconnected","failed","closed"]);
  const n=x=>Number.isFinite(x)?x:null;
  function videoStatsDelta(previous,reports){
    const inbound=[...reports.values()].filter(r=>r.type==="inbound-rtp"&&(r.kind==="video"||r.mediaType==="video"));
    const next=new Map();
    for(const r of inbound)next.set(r.id,{time:n(r.timestamp),bytes:n(r.bytesReceived),received:n(r.packetsReceived),lost:n(r.packetsLost),jitter:n(r.jitter)});
    // Count only nonnegative deltas of already observed inbound video
    // counters. A new stream/counter reset establishes a new baseline.
    let bytesDelta=null,matched=0;
    for(const [id,p] of next){
      const q=previous.get(id);
      if(!q||!Number.isSafeInteger(q.bytes)||!Number.isSafeInteger(p.bytes)||
         q.bytes<0||p.bytes<q.bytes||p.time===null||q.time===null||p.time<=q.time)continue;
      bytesDelta=(bytesDelta??0)+(p.bytes-q.bytes);matched++;
    }
    if(!matched||!Number.isSafeInteger(bytesDelta))bytesDelta=null;
    let kbps=null,loss=null;
    if(next.size&&previous.size===next.size&&[...next.keys()].every(id=>previous.has(id))){
      let rates=0,received=0,lost=0,rateOK=true,lossOK=true;
      for(const [id,p] of next){
        const q=previous.get(id),dt=p.time!==null&&q.time!==null?p.time-q.time:0;
        if(dt<1000||dt>9000){rateOK=false;lossOK=false;continue;}
        if(p.bytes===null||q.bytes===null||p.bytes<q.bytes)rateOK=false;
        else rates+=(p.bytes-q.bytes)*8/dt;
        if([p.received,q.received,p.lost,q.lost].some(v=>v===null)||p.received<q.received||p.lost<q.lost)lossOK=false;
        else{received+=p.received-q.received;lost+=p.lost-q.lost;}
      }
      if(rateOK)kbps=rates;
      if(lossOK&&received+lost>0)loss=100*lost/(received+lost);
    }
    const jitter=[...next.values()].filter(v=>v.jitter!==null&&v.jitter>=0).map(v=>v.jitter*1000);
    return {next,kbps,loss,bytesDelta,jitter:jitter.length?Math.max(...jitter):null};
  }
  // Subscribe to the player's own timing updates. No extra API calls, no
  // billing or session action, no payment or session identifiers.
  let timingSubs=[],timingLast="",timingClosed=false;
  function timingValue(data){
    const parse=v=>typeof v==="number"?v:typeof v==="string"&&/^\d+$/.test(v)?Number(v):NaN;
    const total=parse(data?.total),remaining=parse(data?.remaining);
    if(!Number.isInteger(total)||total<=0||total>31536000||!Number.isInteger(remaining)||remaining>total)return null;
    return {total,remaining:Math.max(0,remaining)};
  }
  function timingReport(payload,force=false){
    const text=JSON.stringify(payload);
    if(force||text!==timingLast){
      timingLast=text;
      document.dispatchEvent(new InputEvent("fog-session-timing",{data:text}));
    }
  }
  function subscribeTiming(){
    if(timingSubs.length||typeof event==="undefined"||typeof event.sub!=="function"||typeof TIMING_VALUE==="undefined")return;
    timingSubs.push(event.sub(TIMING_VALUE,data=>{
      if(!timingClosed&&!document.hidden)timingReport(timingValue(data));
    }));
    if(typeof CONNECTION_READY!=="undefined")timingSubs.push(event.sub(CONNECTION_READY,()=>{
      timingClosed=false;timingLast="";
    }));
    const closed=()=>{timingClosed=true;timingReport(null,true);};
    if(typeof CONNECTION_CLOSE!=="undefined")timingSubs.push(event.sub(CONNECTION_CLOSE,closed));
    if(typeof CONNECTION_CLOSED!=="undefined")timingSubs.push(event.sub(CONNECTION_CLOSED,closed));
  }
  subscribeTiming();
  window.addEventListener("load",subscribeTiming);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden){timingLast="";subscribeTiming();}});
  window.addEventListener("pageshow",e=>{if(e.persisted){timingClosed=false;timingLast="";subscribeTiming();}});
  window.addEventListener("pagehide",()=>{
    for(const sub of timingSubs)try{sub?.unsub?.();}catch{}
    timingSubs=[];timingReport(null,true);
  });
  // Mirror the same save-related notification the ordinary MTS player
  // receives. The server chooses all wording; never infer a successful save
  // from a timer, a session ending, or a connection state.
  let saveSubs=[],saveLast="",saveLastAt=-Infinity;
  function saveText(value){
    if(typeof value==="string")return value.slice(0,512).replace(/\s+/g," ").trim();
    if(!Array.isArray(value)||value.length>512||!value.every(v=>Number.isInteger(v)&&v>=0&&v<=65535))return "";
    return String.fromCharCode(...value).replace(/\s+/g," ").trim();
  }
  function saveNotification(data){
    if(data?.visibility!=="show")return null;
    const header=saveText(data.message_header),body=saveText(data.message_body);
    const message=[header,body].filter(Boolean).join(" · ");
    if(!/(?:сейв|сохран(?:ен|ён|я|ить|ил|им)|\bsav(?:e|es|ed|ing)\b)/i.test(message))return null;
    const style=["alert","message","success","attention"].includes(data.style)?data.style:"message";
    return {text:message.slice(0,700),style};
  }
  function saveReport(data){
    const payload=saveNotification(data);
    if(!payload)return;
    const text=JSON.stringify(payload),now=performance.now();
    // Suppress repeated copies only within a short window; later server
    // notifications with the same wording are distinct observations.
    if(text===saveLast&&now-saveLastAt<1500)return;
    saveLast=text;saveLastAt=now;
    document.dispatchEvent(new InputEvent("fog-save-notice",{data:text}));
  }
  function clearSaveNotice(){
    saveLast="";saveLastAt=-Infinity;
    document.dispatchEvent(new InputEvent("fog-save-notice",{data:"null"}));
  }
  function subscribeSaves(){
    if(saveSubs.length||typeof event==="undefined"||typeof event.sub!=="function"||typeof SERVICE_MESSAGE==="undefined")return;
    saveSubs.push(event.sub(SERVICE_MESSAGE,saveReport));
    if(typeof CONNECTION_READY!=="undefined")saveSubs.push(event.sub(CONNECTION_READY,clearSaveNotice));
  }
  subscribeSaves();
  window.addEventListener("load",subscribeSaves);
  window.addEventListener("pageshow",e=>{if(e.persisted){clearSaveNotice();subscribeSaves();}});
  window.addEventListener("pagehide",()=>{
    for(const sub of saveSubs)try{sub?.unsub?.();}catch{}
    saveSubs=[];clearSaveNotice();
  });
  let previous=new Map(),connection=null,busy=false,observedVideoBytes=null;
  const report=payload=>document.dispatchEvent(new InputEvent("fog-network-result",{
    data:JSON.stringify({...payload,videoBytes:observedVideoBytes})
  }));
  document.addEventListener("fog-network-probe",async e=>{
    if(e.data!=="sample"||busy||document.hidden)return;
    subscribeTiming();subscribeSaves();
    busy=true;
    const payload={state:null,ice:null,kbps:null,loss:null,jitter:null};
    try{
      // The public MTS player exposes these two read-only getters.
      const api=typeof rtcp==="undefined"?null:rtcp;
      const pc=api?.getConnection?.()||null;
      if(pc!==connection){connection=pc;previous=new Map();}
      if(!pc){report(payload);return;}
      payload.state=states.has(pc.connectionState)?pc.connectionState:null;
      payload.ice=states.has(pc.iceConnectionState)?pc.iceConnectionState:null;
      if(["failed","closed","disconnected"].includes(payload.state)||["failed","disconnected"].includes(payload.ice)){
        previous=new Map();report(payload);return;
      }
      if(typeof api.getVideoStats==="function"){
        const stats=await api.getVideoStats();
        if(api.getConnection()!==pc||connection!==pc||document.hidden){previous=new Map();return;}
        const d=videoStatsDelta(previous,stats);
        previous=d.next;payload.kbps=d.kbps;payload.loss=d.loss;payload.jitter=d.jitter;
        if(d.bytesDelta!==null){
          const next=(observedVideoBytes??0)+d.bytesDelta;
          if(Number.isSafeInteger(next))observedVideoBytes=next;
        }
      }
      report(payload);
    }catch{report(payload);}
    finally{busy=false;}
  });
  window.addEventListener("pagehide",()=>{previous=new Map();connection=null;});
})();
