// Exercise the actual network monitor with an isolated fake MTS video and
// settings button. No network access, no session cookies, no game server.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("App/Web/remote.js","utf8");
const start=code.indexOf("  function createStreamMeter()");
const end=code.indexOf("  // Compact original layout:",start);
assert(start>=0&&end>start);
const section=code.slice(start,end);
function mock({comp=true,remote=false}={}){
  let now=0,total=0,dropped=0,clicks=0,on=false,disabled=false,modal=false;
  const messages=[],events={};
  const track={readyState:"live"};
  const video={isConnected:true,paused:false,ended:false,error:null,readyState:2,videoWidth:1920,videoHeight:1080,duration:Infinity,
    srcObject:{getVideoTracks:()=>[track]},getVideoPlaybackQuality:()=>({totalVideoFrames:total,droppedVideoFrames:dropped})};
  const speed={isConnected:true,get disabled(){return disabled;},hasAttribute:()=>false,getAttribute:()=>null,
    classList:{contains:()=>on},click(){clicks++;on=true;}};
  const document={hidden:false,
    querySelector(q){if(q==="video#stream")return video;if(q.includes("speed-button"))return speed;if(q.includes("dialog"))return modal?{}:null;return null;},
    querySelectorAll(){return [video];},
    getElementById(id){return {textContent:id.includes("ping")?"Ping: 63 ms":"Your PC FPS: 59"};},
    addEventListener(name,fn){events[name]=fn;}
  };
  const window={webkit:{messageHandlers:{fogPlayback:{postMessage(v){messages.push(v);return Promise.resolve();}}}},
    addEventListener(name,fn){events[name]=fn;}};
  const ctx={window,document,local:false,comp,location:{hostname:remote?"remoteplay.mts.ru":"fogplay.mts.ru"},
    controller:null,performance:{now:()=>now},setInterval:()=>1,clearInterval(){},
    getComputedStyle:()=>({pointerEvents:"auto"})};
  const api=vm.runInNewContext(section+";({sampleNetwork,setGuard,requestSpeed,networkReport,meter})",ctx);
  return {...api,video,track,document,messages,events,window,
    tick(frames=0,loss=0,elapsed=2000){now+=elapsed;total+=frames;dropped+=loss;api.sampleNetwork();},
    get clicks(){return clicks;},setDisabled(v){disabled=v;},setModal(v){modal=v;},resetSpeed(){on=false;}};
}
let m=mock();
assert.deepEqual(m.messages,["active"]);
m.tick(60);m.tick();m.tick();m.tick();
assert.equal(m.clicks,0,"Auto guard must be opt-in");
assert.match(m.networkReport(),/Пинг МТС: 63 мс/);
assert.match(m.networkReport(),/Кадры браузера\/с: 0/);
m.setGuard(true);
m.tick(60);m.tick();m.tick();m.tick();
assert.equal(m.clicks,1);
m.resetSpeed();m.tick();m.tick();m.tick();assert.equal(m.clicks,1,"Only one attempt");
m.events.pagehide();
assert.equal(m.messages.at(-1),"inactive");
let h=mock();h.setGuard(true);h.tick(60);h.document.hidden=true;
h.tick();h.tick();h.tick();assert.equal(h.clicks,0);
assert.equal(h.messages.at(-1),"inactive");
h.document.hidden=false;h.tick(60);h.tick(60,12);h.tick(60,12);h.tick(60,12);
assert.equal(h.clicks,1,"Sustained playback drops trigger only opted-in quality fallback");
let p=mock();p.setGuard(true);p.tick(60);p.video.paused=true;p.tick();p.tick();p.tick();assert.equal(p.clicks,0);
p.video.paused=false;p.track.readyState="ended";p.tick();assert.equal(p.messages.at(-1),"inactive");
let b=mock();b.setGuard(true);b.setDisabled(true);b.tick(60);b.tick();b.tick();b.tick();assert.equal(b.clicks,0);
let t=mock();t.setGuard(true);t.tick(60);t.tick();t.tick(0,0,10000);t.tick();assert.equal(t.clicks,0,"Do not count app suspension as network freezes");
let r=mock({comp:false,remote:true});assert.equal(r.setGuard(true),false);r.tick(60);r.tick();r.tick();r.tick();assert.equal(r.clicks,0);
assert.match(r.networkReport(),/Пинг МТС: нет данных/);
let n=mock();n.setGuard(true);n.tick(60);n.setModal(true);n.tick();n.tick();n.tick();assert.equal(n.clicks,0);
assert(!section.includes("fetch(")&&!section.includes("location.reload")&&!section.includes("RTCPeerConnection"));
const native=fs.readFileSync("App/main.m","utf8");
assert.match(native,/self\.viewIfLoaded\.window && app\.applicationState == UIApplicationStateActive/);
assert.match(native,/viewWillDisappear:\(BOOL\)animated \{\s*\[self updateStreamAwake:NO\]/);
assert.match(native,/sceneWillResignActive:[\s\S]*?idleTimerDisabled = NO/);
assert.match(native,/Обновить игровой плеер\?/);
console.log("Network monitor: opt-in, one attempt, inactive/hidden/ended/disabled and remote guards, missed-frame counters, foreground idle timer checks passed");
