// Mock native WebKit gamepads, the iOS hardware bridge and MTS timing events.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("App/Web/gamepad.js","utf8");
const nativePads=[null,null,null,null],navigator={getGamepads:()=>nativePads};
const native=navigator.getGamepads,handlers={},wh={},statuses=[];let now=0,tick;
class Ev{constructor(type,options={}){this.type=type;Object.assign(this,options);}}
const document={hidden:false,addEventListener(k,f){(handlers[k]??=[]).push(f);},
  dispatchEvent(e){for(const f of handlers[e.type]||[])f(e);}};
const window={addEventListener(k,f){(wh[k]??=[]).push(f);},dispatchEvent(e){for(const f of wh[e.type]||[])f(e);}};
window.top=window;
document.addEventListener("foghardware-status",e=>statuses.push(e.data));
vm.runInNewContext(code,{document,window,navigator,location:{origin:"https://fogplay.mts.ru",pathname:"/comp/",protocol:"https:"},
  InputEvent:Ev,Event:Ev,performance:{now:()=>now},setInterval:f=>{tick=f;return 1;},clearInterval(){}});
const send=(name,data)=>document.dispatchEvent(new Ev(name,{data}));
const frame=Array(21).fill(0);frame[0]=-.5;frame[4]=1;frame[10]=.7;
const pads=()=>Array.from(navigator.getGamepads()).filter(p=>p?.connected);
window.fogPhysicalFrame(frame);
assert.equal(pads().length,0,"Hardware detection must not inject without selection");
assert.equal(statuses.at(-1),"bridge");
send("foghardware-control","on");
assert.equal(pads().length,1);assert.match(pads()[0].id,/Hardware/);
assert.equal(pads()[0].axes[0],-.5);assert.equal(pads()[0].buttons[0].value,1);assert.equal(pads()[0].buttons[6].value,.7);
assert.equal(statuses.at(-1),"bridge-polled");
nativePads[0]={connected:true,index:0,id:"USB",buttons:[],axes:[]};tick();
assert.equal(pads().length,1,"Do not duplicate a native WebKit pad");assert.equal(pads()[0].id,"USB");
nativePads[0]=null;window.fogPhysicalFrame(frame);assert.match(pads()[0].id,/Hardware/);
window.fogPhysicalFrame(null);assert.equal(pads().length,0);
window.fogPhysicalFrame(frame);now+=2000;tick();assert.equal(pads().length,0,"Stale controller removed");
send("foghardware-control","off");send("fogpad-input","on");assert.match(pads()[0].id,/Touch/);
window.fogPhysicalFrame(frame);assert.equal(pads().length,1);assert.match(pads()[0].id,/Touch/);
send("fogpad-input","off");assert.equal(navigator.getGamepads,native);
const network=fs.readFileSync("App/Web/network.js","utf8");
const bus={},timing=[];
const evt={sub:(k,f)=>{bus[k]=f;return {unsub(){delete bus[k];}}}};
const context={event:evt,TIMING_VALUE:"time",CONNECTION_READY:"ready",CONNECTION_CLOSE:"close",CONNECTION_CLOSED:"closed",
  document:{hidden:false,addEventListener(){},dispatchEvent:e=>timing.push(JSON.parse(e.data))},window:{addEventListener(){}},InputEvent:Ev};
const timingAPI=vm.runInNewContext(network.slice(network.indexOf("  // Subscribe to the player's own timing updates."),network.indexOf("  let previous="))+";({timingValue})",context);
bus.time({total:"3600",remaining:1234,card:"sensitive"});
assert.deepEqual(timing.at(-1),{total:3600,remaining:1234});
const l=timing.length;bus.time({total:3600,remaining:1234});assert.equal(timing.length,l,"No duplicate per-second messages");
bus.time({total:3600,remaining:3601});assert.equal(timing.at(-1),null);
bus.close();bus.time({total:3600,remaining:30});assert.equal(timing.at(-1),null);
bus.ready();bus.time({total:3600,remaining:29});assert.deepEqual(timing.at(-1),{total:3600,remaining:29});
assert.equal(timingAPI.timingValue({total:0,remaining:0}),null);
const nativeSource=fs.readFileSync("App/main.m","utf8");
assert.match(nativeSource,/GameController\/GameController.h/);
assert.match(nativeSource,/leftThumbstick\.yAxis\.value/);
assert.match(nativeSource,/stopHardwareTimer/);
console.log("Physical bridge: native preference, explicit selection, stale/disconnect release, standard mapping and timing event validation passed");
