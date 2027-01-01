const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("App/Web/remote.js","utf8");
const ctx={presets:{pad:["Геймпад","LS RS"]},gpCodes:["LS","RS"],valid:new Set(),Object,JSON};
const {hudPosition,hudNormalize,parse}=vm.runInNewContext(code.slice(code.indexOf("  const fresh="),code.indexOf("  const store="))+";({hudPosition,hudNormalize,parse})",ctx);
for(const [w,h,ew,eh] of [[722,372,128,45],[317,755,128,45],[240,180,170,50],[100,60,100,60]]){
  for(const [x,y] of [[0,0],[.5,.5],[1,1],[-1,3]]){
    const [px,py]=hudPosition([x,y],w,h,ew,eh);
    assert(px>=0&&py>=0&&px+ew<=w&&py+eh<=h);
    const [nx,ny]=hudNormalize(px,py,w,h,ew,eh);
    assert(nx>=0&&nx<=1&&ny>=0&&ny<=1);
  }
}
const parsed=parse(JSON.stringify({layoutRevision:2,miniHud:true,hudWide:[2,-2],hudTall:[.2,.7],profiles:{pad:{wide:{LS:[.1,.2,1.1]}}}}));
assert.equal(parsed.miniHud,true);
assert.deepEqual(Array.from(parsed.hudWide),[1,0]);
assert.deepEqual(Array.from(parsed.hudTall),[.2,.7]);
assert.equal(parsed.profiles.pad.wide.LS[2],1.1);
assert.equal(parse("{}").miniHud,false,"Existing installs retain original stats placement");
const elem=()=>({textContent:"",hidden:false,style:{},classList:{toggle(){}}});
const nodes=Object.fromEntries(["#sessionTime","#hudStats","#hudTime","#hudIssue","#hudPlaceholder"].map(k=>[k,elem()]));
const renderCtx={prefs:{miniHud:true,showStats:true,showTimer:true},local:false,panel:{hidden:true},
  status:elem(),miniHUD:elem(),hudDisplay:"65 мс · 60 FPS",hudIssueText:"",moving:false,hudOnly:false,
  $:s=>nodes[s],sessionRemaining:()=>renderCtx.remaining,formatSession:x=>String(x),positionHUD:()=>{},
  remaining:123};
const render=vm.runInNewContext(code.slice(code.indexOf("    function renderHUD()"),code.indexOf("    let hardwareStatus="))+";renderHUD",renderCtx);
render();assert.equal(renderCtx.status.hidden,true);assert.equal(nodes["#sessionTime"].hidden,true);
assert.equal(renderCtx.miniHUD.hidden,false);assert.equal(nodes["#hudTime"].textContent,"МТС 123");
renderCtx.remaining=null;render();
assert.equal(nodes["#hudTime"].hidden,true,"No invented timer");
renderCtx.prefs.showStats=false;render();assert.equal(renderCtx.miniHUD.hidden,true);
renderCtx.moving=renderCtx.hudOnly=true;render();assert.equal(renderCtx.miniHUD.hidden,false);assert.equal(nodes["#hudPlaceholder"].hidden,false);
renderCtx.moving=renderCtx.hudOnly=false;renderCtx.prefs.miniHud=false;renderCtx.prefs.showStats=true;renderCtx.remaining=5;render();
assert.equal(renderCtx.miniHUD.hidden,true);assert.equal(renderCtx.status.hidden,false);assert.equal(nodes["#sessionTime"].hidden,false);
assert.match(code,/#hudBounds\{[^}]*pointer-events:none/s);
assert.match(code,/:host\(\.hud-moving\) #miniHUD\{pointer-events:auto/);
assert.match(code,/if\(hudOnly\|\|!k\|\|drag\)return/);
console.log("HUD: safe-area bounds, orientation persistence, compatibility, timer visibility, non-interactive play mode passed");
