// Exercise the complete remote script against a tiny DOM double with no network.
const vm=require("node:vm"),assert=require("node:assert/strict"),fs=require("node:fs");
const code=fs.readFileSync("App/Web/remote.js","utf8");
function page(url){
  const attributes=new Set(),styles=new Set(),meta=new Set(),location=new URL(url);
  const el=tag=>({tag,style:{},setAttribute(){},addEventListener(){},remove(){styles.delete(this);meta.delete(this);}});
  const document={
    documentElement:{setAttribute(k){attributes.add(k)},removeAttribute(k){attributes.delete(k)}},
    createElement:el,head:{append(e){(e.tag==="meta"?meta:styles).add(e)}},querySelector(){return null},querySelectorAll(){return []},addEventListener(){}
  };
  const window={addEventListener(){}};
  const context={window,document,location,performance:{now:()=>0},localStorage:{getItem(){return null}},setInterval(){return 1},clearInterval(){},console};
  const status=vm.runInNewContext(code,context);
  return {status,styles,attributes,window};
}
for(const url of ["https://fogplay.mts.ru/comp/","https://remoteplay.mts.ru/session","file:///test.html"]){
  const p=page(url);assert.equal(p.status,"ready");
  assert.equal(p.window.fogSetImmersive(true),"on");
  assert.equal(p.window.fogSetImmersive(true),"on");
  assert.equal(p.styles.size,1);assert(p.attributes.has("data-fog-immersive"));
  assert.match([...p.styles][0].textContent,/overscroll-behavior:none/);
  assert.equal(p.window.fogSetImmersive(false),"off");
  assert.equal(p.window.fogSetImmersive(false),"off");
  assert.equal(p.styles.size,0);assert.equal(p.attributes.size,0);
}
const home=page("https://fogplay.mts.ru/");assert.equal(home.window.fogSetImmersive(true),"missing");
const other=page("https://example.com/comp/");assert.equal(other.status,"outside");assert.equal(other.window.fogSetImmersive,undefined);
console.log("Fullscreen state, CSS insertion/removal, repeated toggle and URL scope passed");
