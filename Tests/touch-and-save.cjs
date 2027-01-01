const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const remote=fs.readFileSync("App/Web/remote.js","utf8");
const ctx={presets:{pad:["Геймпад","LS RS"]},gpCodes:["LS","RS"],valid:new Set(),Object,JSON};
const {clamp,stickOutput,parse}=vm.runInNewContext(remote.slice(remote.indexOf("  const fresh="),remote.indexOf("  const store="))+";({clamp,stickOutput,parse})",ctx);
const out=(...v)=>Array.from(stickOutput(...v));
assert.deepEqual(out(0,0,100,17,100,100),[0,0]);
assert.deepEqual(out(10,0,100,17,100,100),[0,0]);
assert.equal(out(100,0,100,17,100,100)[0],1);
const base=out(50,0,100,17,100,100)[0];
assert(out(50,0,100,17,100,200)[0]<base);
assert(out(50,0,100,17,100,50)[0]>base);
const diagonal=out(100,100,100,5,250,100);
assert(Math.abs(Math.hypot(...diagonal)-1)<1e-10);
const old=parse(JSON.stringify({layoutRevision:2,profiles:{pad:{dead:25,sense:130,wide:{LS:[.1,.2,1.1]}}}})).profiles.pad;
assert.equal(old.leftDead,25);assert.equal(old.dead,25);assert.equal(old.sense,130);
assert.equal(old.leftSense,100);assert.equal(old.leftCurve,100);assert.equal(old.rightCurve,100);
assert.equal(old.wide.LS[2],1.1);
const revised=parse(JSON.stringify({profiles:{pad:{dead:35,leftDead:7,leftSense:80,rightCurve:140}}})).profiles.pad;
assert.equal(revised.leftDead,7);assert.equal(revised.dead,35);assert.equal(revised.leftSense,80);assert.equal(revised.rightCurve,140);
const released=[],signals=[],events=[];
const touchCtx={pointers:new Map([[2,{}]]),drag:{id:5,el:{hasPointerCapture:()=>true,releasePointerCapture:id=>released.push(id)}},
  shortTaps:new Map([[4,123]]),gp:[0,0,0,0,1,1],owners:new Map([["KeyW",1]]),held:new Set(["KeyA"]),buttons:1,rx:4,ry:7,
  clearTimeout:id=>events.push(id),sendValues:()=>{},release:id=>{released.push(id);touchCtx.pointers.delete(id);},
  signal:(k,d)=>signals.push([k,d]),keyboard:(k,d)=>{signals.push([k,d]);touchCtx.held.delete(k);},
  mouse:(t,b)=>signals.push([t,b])};
const releaseAll=vm.runInNewContext(remote.slice(remote.indexOf("    function releaseAll()"),remote.indexOf("    function makeKey"))+";releaseAll",touchCtx);
releaseAll();
assert.deepEqual(released,[2,5]);assert.deepEqual(signals,[["KeyW",false],["KeyA",false],["mouseup",0]]);
assert(touchCtx.gp.every(v=>v===0));assert.equal(touchCtx.owners.size,0);assert.equal(touchCtx.shortTaps.size,0);
assert.match(remote,/window.addEventListener\(name,outsidePointerEnd,true\)/);
assert.match(remote,/window.removeEventListener\(name,outsidePointerEnd,true\)/);
const code=fs.readFileSync("App/Web/network.js","utf8"),handlers={},reports=[];let now=0;
class Ev{constructor(type,options){this.type=type;Object.assign(this,options);}}
const c={event:{sub(k,f){handlers[k]=f;return {unsub(){delete handlers[k]}}}},SERVICE_MESSAGE:"service",CONNECTION_READY:"ready",
  performance:{now:()=>now},document:{dispatchEvent:e=>reports.push(JSON.parse(e.data))},window:{addEventListener(){}},InputEvent:Ev};
vm.runInNewContext(code.slice(code.indexOf("  // Mirror the same save-related notification"),code.indexOf("  let previous=")),c);
const encode=s=>s.split("").map(c=>c.charCodeAt(0));
handlers.service({visibility:"show",message_header:encode("Сейвы МТС"),message_body:encode("Сохранение отправлено в облако"),style:"success",message_id:123});
assert.deepEqual(reports.at(-1),{text:"Сейвы МТС · Сохранение отправлено в облако",style:"success"});
const count=reports.length;
handlers.service({visibility:"hide",message_header:"Сейвы",style:"success"});
handlers.service({visibility:"show",message_header:"Соединение установлено",style:"success"});
assert.equal(reports.length,count);
handlers.service({visibility:"show",message_header:"Сохранение не удалось",style:"alert"});
assert.equal(reports.at(-1).style,"alert");assert.equal(reports.at(-1).text,"Сохранение не удалось");
handlers.service({visibility:"show",message_header:"Сохранение в процессе",style:"message"});
assert.equal(reports.at(-1).text,"Сохранение в процессе");
handlers.ready();assert.equal(reports.at(-1),null);
assert.match(remote,/el.textContent="МТС: "\+lastSaveNotice.text/);
console.log("Touch tuning, migration, forced release, and actual service save notification mirror passed");
