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
    return {next,kbps,loss,jitter:jitter.length?Math.max(...jitter):null};
  }
  let previous=new Map(),connection=null,busy=false;
  const report=payload=>document.dispatchEvent(new InputEvent("fog-network-result",{data:JSON.stringify(payload)}));
  document.addEventListener("fog-network-probe",async e=>{
    if(e.data!=="sample"||busy||document.hidden)return;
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
      }
      report(payload);
    }catch{report(payload);}
    finally{busy=false;}
  });
  window.addEventListener("pagehide",()=>{previous=new Map();connection=null;});
})();
