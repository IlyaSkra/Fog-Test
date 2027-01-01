// Mock WebRTC reports and actual isolated-world recovery logic. No live service.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const probe=fs.readFileSync("App/Web/network.js","utf8");
const delta=vm.runInNewContext(probe.slice(probe.indexOf("  const n="),probe.indexOf("  // Subscribe to the player's own timing updates."))+";videoStatsDelta");
const make=(ts,bytes,received,lost,jitter=.005,id="video")=>new Map([[id,{id,type:"inbound-rtp",kind:"video",timestamp:ts,bytesReceived:bytes,packetsReceived:received,packetsLost:lost,jitter,ip:"never share"}]]);
let a=delta(new Map(),make(1000,100000,100,2));assert.equal(a.kbps,null);
let b=delta(a.next,make(3000,350000,198,4));assert.equal(b.kbps,1000);assert.equal(b.loss,2);assert.equal(b.jitter,5);
assert.equal(delta(b.next,make(5000,100,2,0)).kbps,null);
assert.equal(delta(b.next,make(5000,500000,300,3)).loss,null);
assert.equal(delta(b.next,make(5000,500000,300,6,.01,"new")).kbps,null);
assert(!probe.includes("restartIce")&&!probe.includes("setRemoteDescription")&&!probe.includes("getCandidates"));
const code=fs.readFileSync("App/Web/remote.js","utf8");
const section=code.slice(code.indexOf("  function createStreamMeter()"),code.indexOf("  // Compact original layout:"));
function mock(){
  let now=0,total=0,calls=0;const messages=[],events={},dEvents={};
  const track={readyState:"live",enabled:true};
  const video={isConnected:true,paused:false,ended:false,error:null,readyState:2,videoWidth:1920,videoHeight:1080,duration:Infinity,
    srcObject:{getVideoTracks:()=>[track]},getVideoPlaybackQuality:()=>({totalVideoFrames:total,droppedVideoFrames:0}),
    play(){calls++;this.paused=false;return Promise.resolve();}};
  const document={hidden:false,
    querySelector(q){return q==="video#stream"?video:null;},
    getElementById(id){return {textContent:id.includes("ping")?"Ping: 52 ms":"Your PC FPS: 60"};},
    addEventListener(name,fn){dEvents[name]=fn;}
  };
  const window={webkit:{messageHandlers:{fogPlayback:{postMessage(v){messages.push(v);return Promise.resolve();}}}},
    addEventListener(name,fn){events[name]=fn;}};
  const navigator={onLine:true};
  const api=vm.runInNewContext(section+";({sampleNetwork,setResume,tryResumeVideo,networkReport,chartPath,appendHistory,history})",
    {window,document,navigator,local:false,comp:true,location:{hostname:"fogplay.mts.ru"},controller:null,
    performance:{now:()=>now},setInterval:()=>1,clearInterval(){},setTimeout,clearTimeout});
  return {...api,video,track,document,navigator,events,dEvents,
    tick(frames=0,ms=2000){now+=ms;total+=frames;api.sampleNetwork();},
    time:()=>now,get calls(){return calls;}};
}
(async()=>{
  let m=mock();m.tick(60);m.navigator.onLine=false;m.events.offline();
  assert.match(m.networkReport(),/Нет доступа к сети/);
  m.video.paused=true;m.navigator.onLine=true;await m.events.online();
  assert.equal(m.calls,0,"Auto recovery is opt-in");
  assert.match(await m.tryResumeVideo(),/Возобновление запрошено/);assert.equal(m.calls,1);
  m.tick(60);m.tick(60);assert.match(m.networkReport(),/Возврат кадров/);
  m=mock();m.setResume(true);m.tick(60);m.navigator.onLine=false;m.events.offline();
  m.video.paused=true;m.navigator.onLine=true;await m.events.online();assert.equal(m.calls,1);
  await m.events.online();assert.equal(m.calls,1,"Do not repeat resume");
  m=mock();m.setResume(true);m.tick(60);m.navigator.onLine=false;m.events.offline();
  m.video.paused=true;m.video.srcObject={getVideoTracks:()=>[m.track]};
  m.navigator.onLine=true;await m.events.online();assert.equal(m.calls,0,"Source changed");
  m=mock();m.video.paused=true;m.track.readyState="ended";
  assert.match(await m.tryResumeVideo(),/Нет живой видеодорожки/);assert.equal(m.calls,0);
  m=mock();m.video.paused=true;m.document.hidden=true;assert.match(await m.tryResumeVideo(),/скрыт/);assert.equal(m.calls,0);
  m=mock();m.tick(60);m.dEvents["fog-network-result"]({data:JSON.stringify({state:"disconnected",ice:"disconnected",kbps:1200,loss:3,jitter:5,ip:"ignore"})});
  m.tick(0);assert.match(m.networkReport(),/WebRTC прерван/);assert.match(m.networkReport(),/1.20 Мбит\/с/);
  assert.match(m.networkReport(),/3.00%/);assert(!m.networkReport().includes("ignore"));
  for(let i=0;i<80;i++)m.tick(60);
  assert(m.history.length<=60);assert(m.history[0].time>=m.time()-120000);
  const d=m.chartPath([{time:0,ping:50},{time:30000,ping:null},{time:60000,ping:100},{time:90000,ping:50}],"ping",120000,100);
  assert.equal((d.match(/M/g)||[]).length,2,"Missing samples must produce gaps");
  assert.match(fs.readFileSync("App/main.m","utf8"),/script\(@"network"\)/);
  assert(!section.includes("location.reload")&&!section.includes("restartIce")&&!section.includes("rtcp.start"));
  console.log("WebRTC stats, unavailable data, bounded history/gaps, safe local resume and recovery guards passed");
})().catch(err=>{console.error(err);process.exitCode=1;});
