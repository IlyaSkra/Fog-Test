// Expose a standard-layout virtual controller only in the Fog Play player
// and local test, only when selected. The website handles the connection.
(() => {
  const local=location.protocol==="file:" && location.pathname.endsWith("/test.html");
  if(window.top!==window || (!local && (location.origin!=="https://fogplay.mts.ru" ||
      !/^\/comp\/?$/.test(location.pathname))))return;
  const native=navigator.getGamepads?.bind(navigator);
  const own=Object.getOwnPropertyDescriptor(navigator,"getGamepads");
  const poll=()=>{try{return Array.from(native?.()||[]);}catch{return [];}};
  const axes=[0,0,0,0];
  const buttons=Array.from({length:17},()=>({pressed:false,touched:false,value:0}));
  const pad={index:0,id:"Fog Test Touch Controller (STANDARD GAMEPAD)",mapping:"standard",
    connected:false,timestamp:0,axes,buttons,hapticActuators:[],vibrationActuator:null};
  // InputEvent.data is a DOMString shared by WebKit's two content worlds.
  const reply=data=>document.dispatchEvent(new InputEvent("fogpad-status",{data}));
  let queried=false;
  function event(type){
    const e=new Event(type);
    Object.defineProperty(e,"gamepad",{value:pad});
    window.dispatchEvent(e);
  }
  function gamepads(){
    const pads=poll();
    if(!pad.connected)return pads;
    if(pads[pad.index]?.connected){
      // A physical controller always retains its native index.
      const next=pads.findIndex(p=>!p?.connected);
      pad.index=next<0?pads.length:next;
    }
    while(pads.length<=pad.index)pads.push(null);
    pads[pad.index]=pad;
    if(!queried){queried=true;reply("polled");}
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
    pad.connected=false;
    if(native && navigator.getGamepads===gamepads){
      if(own)Object.defineProperty(navigator,"getGamepads",own);
      else delete navigator.getGamepads;
    }
    event("gamepaddisconnected");
  }
  // Some WebKit builds have no Gamepad API before the site registers its poller.
  if(!native)install();
  document.addEventListener("fogpad-input",e=>{
    if(e.data==="off"){disconnect();return;}
    if(e.data==="on"){
      if(!pad.connected){
        const pads=poll();
        const first=pads.findIndex(p=>!p?.connected);
        pad.index=first<0?pads.length:first;
        if(!install()){reply("error");return;}
        clear();queried=false;pad.connected=true;
        reply("ready");event("gamepadconnected");
      }else reply(queried?"polled":"ready");
      return;
    }
    if(!pad.connected || typeof e.data!=="string" || e.data.length>600)return;
    let values;
    try{values=JSON.parse(e.data);}catch{return;}
    if(!Array.isArray(values)||values.length!==21||!values.every(Number.isFinite))return;
    for(let i=0;i<4;i++)axes[i]=Math.max(-1,Math.min(1,values[i]));
    buttons.forEach((b,i)=>{
      b.value=Math.max(0,Math.min(1,values[i+4]));
      b.pressed=b.value>.5;b.touched=b.value>0;
    });
    pad.timestamp=performance.now();
  });
  window.addEventListener("blur",clear);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)clear();});
  window.addEventListener("pagehide",disconnect);
})();
