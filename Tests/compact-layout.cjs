// Test all default controls on notched and non-notched phone sizes.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const code=fs.readFileSync("App/Web/remote.js","utf8");
const {compactUnit,compactPoints}=vm.runInNewContext(code.slice(code.indexOf("  function compactUnit"),code.indexOf("  function toggle()"))+";({compactUnit,compactPoints})");
for(const [width,height,safe] of [
  [667,375,[0,0,0,0]],   // SE landscape
  [844,390,[0,47,21,47]], // notch landscape
  [852,393,[0,59,21,59]], // island landscape
  [932,430,[0,59,21,59]],
  [852,300,[0,59,21,59]], // non-fullscreen with navigation bar
  [375,667,[20,0,0,0]],
  [393,852,[59,0,34,0]],
  [568,268,[0,0,0,0]],
  [1024,768,[24,0,20,0]]
]){
  const w=width-Math.max(8,safe[1])-Math.max(8,safe[3]);
  const h=height-Math.max(6,safe[0])-42-Math.max(8,safe[2]);
  const wide=width>height;
  for(const size of [70,100,135]){
    const u=compactUnit(w,h,wide,size);
    const points=compactPoints(w,h,wide,u);
    const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
    const boxes=Object.entries(points).map(([key,[x,y]])=>{
      const i=key.startsWith("Pad")?Number(key.slice(3)):-1;
      const len=i<0?u*2.18:u*.89,minimum=Math.min(22,u*.89);
      const ew=clamp(len*(i>=4&&i<=9?1.4:1),minimum,w),eh=clamp(len,minimum,h);
      return {key,x:clamp(x-ew/2,0,w-ew),y:clamp(y-eh/2,0,h-eh),w:ew,h:eh};
    });
    for(const a of boxes){
      assert(a.x>=0&&a.y>=0&&a.x+a.w<=w+.01&&a.y+a.h<=h+.01,a.key);
      for(const b of boxes){
        if(a===b)continue;
        assert(!(a.x<b.x+b.w-.01&&a.x+a.w>b.x+.01&&a.y<b.y+b.h-.01&&a.y+a.h>b.y+.01),
          width+"×"+height+" "+size+"% "+a.key+" overlaps "+b.key);
      }
    }
    assert(boxes.filter(b=>["Pad12","Pad13","Pad14","Pad15"].includes(b.key)).every(b=>b.x+b.w<w/2));
    assert(boxes.filter(b=>["Pad0","Pad1","Pad2","Pad3"].includes(b.key)).every(b=>b.x>w/2));
  }
}
assert.match(code,/viewport-fit=cover/);
assert.match(code,/env\(safe-area-inset-left,0px\)/);
assert.match(code,/data-fog-fill/);
console.log("Compact pad: 9 safe-area screen configurations × 3 sizes; controls in bounds and non-overlapping");
