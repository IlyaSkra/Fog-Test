// Standard-layout touch or GameController bridge, only on the MTS player
// and local test. Native WebKit controllers always retain their own indices.
(() => {
  const local=location.protocol==="file:" && location.pathname.endsWith("/test.html");
  if(window.top!==window || (!local && (location.origin!=="https://fogplay.mts.ru" ||
      !/^\/comp\/?$/.test(location.pathname))))return;
  const native=navigator.getGamepads?.bind(navigator);
  const own=Object.getOwnPropertyDescriptor(navigator,"getGamepads");
  const poll=()=>{try{return Array.from(native?.()||[]);}catch{return [];}};
  const real=pads=>pads.some(p=>p?.connected);
  const axes=[0,0,0,0];
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  const pad={index:0,id:"Fog Test Touch Controller (STANDARD GAMEPAD)",mapping:"standard",
    connected:false,timestamp:0,axes,buttons,hapticActuators:[],vibrationActuator:null};
  // InputEvent.data crosses the two WebKit content worlds.
  const reply=data=>document.dispatchEvent(new InputEvent("fogpad-status",{data}));
  const hwReply=data=>document.dispatchEvent(new InputEvent("foghardware-status",{data}));
  let queried=false,kind="",hardwareWanted=false,frame=null,frameAt=-Infinity,hwStatus="";
  const freshFrame=()=>frame&&performance.now()-frameAt<1800;
  const validFrame=v=>Array.isArray(v)&&v.length===21&&v.every(Number.isFinite);
  function event(type){
    const e=new Event(type);
    Object.defineProperty(e,"gamepad",{value:pad});
    window.dispatchEvent(e);
  }
  function gamepads(){
    const pads=poll();
    if(!pad.connected)return pads;
    // Do not expose a native bridge alongside a real browser controller.
    if(kind==="hardware"&&(real(pads)||!freshFrame()))return pads;
    if(pads[pad.index]?.connected){
      const next=pads.findIndex(p=>!p?.connected);
      pad.index=next<0?pads.length:next;
    }
    while(pads.length<=pad.index)pads.push(null);
    pads[pad.index]=pad;
    if(!queried){
      queried=true;
      if(kind==="touch")reply("polled");
      else publishHardware();
    }
    return pads;
  }
  function install(){
    try{
      Object.defineProperty(navigator,"getGamepads",{value:gamepads,configurable:true,writable:true});
      return true;
    }catch{return false;}
  }
  function clear(){
    axes.fill(0);
    for(const b of buttons){b.value=0;b.pressed=b.touched=false;}
    pad.timestamp=performance.now();
  }
  function disconnect(){
    clear();
    if(!pad.connected)return;
    pad.connected=false;queried=false;
    if(native && navigator.getGamepads===gamepads){
      if(own)Object.defineProperty(navigator,"getGamepads",own);
      else delete navigator.getGamepads;
    }
    event("gamepaddisconnected");kind="";
  }
  function connect(nextKind){
    if(pad.connected&&kind===nextKind)return true;
    if(pad.connected)disconnect();
    const pads=poll(),first=pads.findIndex(p=>!p?.connected);
    pad.index=first<0?pads.length:first;
    if(!install())return false;
    clear();queried=false;kind=nextKind;pad.connected=true;
    pad.id=kind==="touch"?"Fog Test Touch Controller (STANDARD GAMEPAD)":"Fog Test Hardware Controller (STANDARD GAMEPAD)";
    event("gamepadconnected");
    return true;
  }
  function values(v){
    for(let i=0;i<4;i++)axes[i]=Math.max(-1,Math.min(1,v[i]));
    buttons.forEach((b,i)=>{
      b.value=Math.max(0,Math.min(1,v[i+4]));b.pressed=b.value>.5;b.touched=b.value>0;
    });
    pad.timestamp=performance.now();
  }
  function publishHardware(force=false){
    const status=real(poll())?"native":
      freshFrame()?(hardwareWanted?(kind==="hardware"&&pad.connected?(queried?"bridge-polled":"bridge-active"):"bridge-error"):"bridge"):"none";
    if(force||status!==hwStatus){hwStatus=status;hwReply(status);}
  }
  function reconcile(force=false){
    if(document.hidden){if(kind==="hardware")disconnect();return;}
    if(hardwareWanted&&freshFrame()&&!real(poll())){
      if(connect("hardware"))values(frame);
    }else if(kind==="hardware")disconnect();
    publishHardware(force);
  }
  // Native iOS GameController sends only the 21 standardized numeric values.
  // Hardware fallback is inserted only when the user selected physical mode
  // (or opted into automatic selection) and WebKit exposes no real controller.
  window.fogPhysicalFrame=v=>{
    if(v===null){frame=null;frameAt=-Infinity;}
    else if(validFrame(v)){frame=v.slice();frameAt=performance.now();}
    else return;
    reconcile();
  };
  document.addEventListener("foghardware-control",e=>{
    if(e.data!=="on"&&e.data!=="off")return;
    hardwareWanted=e.data==="on";
    if(hardwareWanted&&kind==="touch")disconnect();
    reconcile(true);
  });
  document.addEventListener("foghardware-query",()=>reconcile(true));
  if(!native)install();
  document.addEventListener("fogpad-input",e=>{
    if(e.data==="off"){if(kind==="touch")disconnect();return;}
    if(e.data==="on"){
      hardwareWanted=false;
      if(!connect("touch")){reply("error");return;}
      reply(queried?"polled":"ready");publishHardware();return;
    }
    if(!pad.connected||kind!=="touch"||typeof e.data!=="string"||e.data.length>600)return;
    let v;try{v=JSON.parse(e.data);}catch{return;}
    if(validFrame(v))values(v);
  });
  window.addEventListener("gamepadconnected",e=>{if(e.gamepad!==pad)reconcile();});
  window.addEventListener("gamepaddisconnected",e=>{if(e.gamepad!==pad)reconcile();});
  window.addEventListener("blur",()=>{clear();frame=null;frameAt=-Infinity;if(kind==="hardware")disconnect();});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden){clear();frame=null;frameAt=-Infinity;if(kind==="hardware")disconnect();}
    else reconcile(true);
  });
  let timer=setInterval(reconcile,700);
  window.addEventListener("pagehide",()=>{clearInterval(timer);frame=null;frameAt=-Infinity;hardwareWanted=false;disconnect();});
  window.addEventListener("pageshow",e=>{if(e.persisted){timer=setInterval(reconcile,700);reconcile(true);}});
})();
