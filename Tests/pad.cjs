// WebKit input and layout tests, with no external requests or account.
// Optionally set PLAYER_GAMEPAD_JS to a local copy of the player's public gamepad
// polling script. Its output goes only to an in-memory array.
const {webkit,selectors}=require("playwright");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const read=name=>fs.readFileSync("App/Web/"+name+".js","utf8");
const poller=process.env.PLAYER_GAMEPAD_JS;
const wide={width:874,height:352};
(async()=>{
  // A contentScript selector runs in Playwright's isolated WebKit world.
  // This lets us verify the same DOM message transport across two JS globals.
  await selectors.register("fogclient",`(()=>{
    const open=()=>{
      if(!window.fogTogglePad){${read("remote")}}
      if(!window.fogStopPad)window.fogTogglePad();
      return document.body;
    };
    return {query:open,queryAll:()=>[open()]};
  })()`,{contentScript:true});
  const browser=await webkit.launch({executablePath:webkit.executablePath()});
  try{
    const w=await browser.newPage({viewport:wide,hasTouch:true,isMobile:true});
    const errors=[];
    w.on("pageerror",err=>{errors.push(err.message);console.error(err.message);});
    w.setDefaultTimeout(4000);
    const tap=async selector=>{
      if(["#virtual","#direct","#game","#setup","#exit"].includes(selector)
        && !await w.locator(selector).isVisible())await w.locator("#menuToggle").tap();
      await w.locator(selector).tap();
    };
    const tab=i=>tap(".panel nav button:nth-child("+i+")");
    const gp=k=>'[data-code="'+k+'"]';
    await w.route("**/*",route=>route.fulfill({contentType:"text/html",body:`
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <body style="margin:0"><video id="stream" style="width:100vw;height:100vh" playsinline muted></video>
      <div id="exampleModal" hidden><button id="speed-button" class="settings_buttons">Speed</button>
      <button id="quality-button" class="settings_buttons">Quality</button>
      <div id="settings-row-fps"><button class="btn-fps"></button><span id="dropdown_text_fps">30</span>
      <div id="dropdown-menu-fps"><a class="dropdown-item">60</a></div></div></div>
      <div id="stats-row-ping">Ping: 34ms | </div><div id="stats-row-fps">Your PC FPS: 59 | </div></body>`}));
    await w.goto("https://fogplay.mts.ru/comp/?example=test");
    await w.evaluate(()=>{
      window.pads=[null,null,null,null];
      window.nativePoll=()=>pads;
      Object.defineProperty(navigator,"getGamepads",{value:nativePoll,configurable:true});
      window.samples=[];window.mouseKeys=[];window.settings="";window.speed=0;window.fps=30;
      document.querySelector(".dropdown-item").onclick=function(){window.fps=Number(this.textContent);};
      window.webkit={messageHandlers:{fogPad:{postMessage:async v=>v==="read"?settings:(window.settings=v,"ok")}}};
      document.getElementById("speed-button").onclick=function(){window.speed++;this.classList.add("settings_buttons_active");};
      const canvas=document.createElement("canvas");
      canvas.width=320;canvas.height=180;
      const ctx=canvas.getContext("2d");
      setInterval(()=>ctx.fillRect(0,0,320,180),50);
      const v=document.getElementById("stream");v.srcObject=canvas.captureStream(20);
      for(const type of ["keydown","keyup","mousedown","mouseup","mousemove"])
        v.addEventListener(type,e=>mouseKeys.push([e.type,e.code||e.button]));
      window.pad=()=>Array.from(navigator.getGamepads()).find(p=>p?.id.startsWith("Fog Test"));
      window.root=()=>[...document.querySelectorAll("div")].find(d=>d.shadowRoot).shadowRoot;
      window.input=(type,code,id,dx=0,dy=0)=>{
        const el=root().querySelector('[data-code="'+code+'"]');
        const r=el.getBoundingClientRect();
        el.dispatchEvent(new PointerEvent("pointer"+type,{bubbles:true,cancelable:true,pointerId:id,
          pointerType:"touch",clientX:r.left+r.width/2+dx,clientY:r.top+r.height/2+dy}));
      };
      return v.play();
    });
    await w.evaluate(read("gamepad"));
    if(poller)await w.evaluate("(()=>{const event={sub:()=>{}},CONNECTION_READY='ready',rtcp={isInputReady:()=>true,input:text=>{samples.push(JSON.parse(text));return true;}};\n"+
      fs.readFileSync(poller,"utf8")+"\nrds_gamepad.init();})()");
    assert.equal(await w.evaluate(read("remote")),"ready");
    assert.equal(await w.evaluate(()=>window.fogTogglePad()),"on");
    assert(await w.evaluate(()=>navigator.getGamepads===nativePoll));
    await tap("#virtual");
    assert.deepEqual(await w.evaluate(()=>[pad().mapping,pad().connected,pad().index,pad().axes.length,pad().buttons.length]),
        ["standard",true,0,4,17]);
    const overlap=()=>w.evaluate(()=>{
      const keys=[...root().querySelectorAll(".item")];
      return keys.flatMap((k,i)=>keys.slice(i+1).filter(t=>{
        const a=k.getBoundingClientRect(),b=t.getBoundingClientRect();
        return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
      }).map(t=>[k.dataset.code,t.dataset.code]));
    });
    assert.deepEqual(await overlap(),[]);
    const state=()=>w.evaluate(()=>({axes:pad().axes.slice(),values:pad().buttons.map(b=>b.value)}));
    const neutral={axes:Array(4).fill(0),values:Array(17).fill(0)};
    await w.evaluate(()=>input("down","LS",1,1,1));
    assert.deepEqual(await state(),neutral);
    await w.evaluate(()=>{
      input("move","LS",1,0,-80);
      const r=root().querySelector('[data-code="RS"]').getBoundingClientRect();
      input("down","RS",2,r.width*.17,0);
      input("down","Pad0",3);input("down","Pad7",4);input("move","Pad7",4,0,57);
      input("down","Pad12",5);
    });
    const data=await state();
    assert.equal(data.axes[1],-1);assert(data.axes[2]>.2&&data.axes[2]<.6);
    assert.equal(data.values[0],1);assert.equal(data.values[12],1);
    assert(Math.abs(data.values[7]-.4)<.01);
    if(poller){
      await w.waitForFunction(()=>samples.some(({state:s})=>s.axes[1]===-1&&s.axes[2]>.2&&s.buttons[0]&&s.buttons[12]&&Math.abs(s.rightTrigger-.4)<.01));
      const sample=await w.evaluate(()=>samples.at(-1));
      assert.equal(sample.id,"gamepad");assert.equal(sample.index,0);assert.equal(sample.isPS,false);
      console.log("Web player emitted",sample);
    }
    await w.evaluate(()=>{input("up","LS",1);input("cancel","RS",2);input("up","Pad0",3);input("up","Pad7",4);input("cancel","Pad12",5);});
    await w.waitForFunction(()=>pad().buttons.every(b=>b.value===0));
    assert.deepEqual(await state(),neutral);
    if(poller){
      await w.waitForFunction(()=>{const s=samples.at(-1).state;return !s.rightTrigger&&s.buttons.every(x=>!x)&&s.axes.every(x=>!x);});
      await w.evaluate(()=>{input("down","Pad1",6);input("up","Pad1",6);});
      await w.waitForFunction(()=>samples.some(m=>m.state.buttons[1]));
      await w.waitForFunction(()=>!samples.at(-1).state.buttons[1]);
    }
    await w.evaluate(()=>{input("down","Pad6",7);input("down","RS",8,80,0);window.dispatchEvent(new Event("blur"));});
    assert.deepEqual(await state(),neutral);
    assert.deepEqual(await w.evaluate(()=>mouseKeys),[]);
    assert.match(await w.locator("output").innerText(),/34 мс · 59 FPS/);
    await tap("#setup");await tab(3);
    await w.locator('[data-option="scale"]').evaluate(e=>{e.value="135";e.dispatchEvent(new Event("input"));});
    assert.deepEqual(await overlap(),[]);
    await w.setViewportSize({width:402,height:746});
    await w.waitForFunction(()=>root().querySelector('[data-code="Pad0"]').getBoundingClientRect().y>360);
    assert.deepEqual(await overlap(),[]);
    await tap("#cancel");await w.setViewportSize(wide);
    await tap("#setup");await tab(2);
    await tap('[data-option="Pad3"]');await tap("#place");
    assert.equal(await w.locator(gp("Pad3")).count(),0);
    const before=await w.locator(gp("Pad0")).boundingBox();
    await w.evaluate(()=>{input("down","Pad0",9);input("move","Pad0",9,-122,-45);input("up","Pad0",9);});
    await tap("#plus");await tap("#done");
    const after=await w.locator(gp("Pad0")).boundingBox();
    assert(after.x<before.x-100&&after.width>before.width);
    assert.deepEqual(await state(),neutral);
    assert(await w.evaluate(()=>JSON.parse(settings).profiles.pad.wide.Pad0[2]>1));
    await w.setViewportSize({width:402,height:746});
    await w.waitForFunction(()=>root().querySelector('[data-code="Pad0"]').getBoundingClientRect().y>360);
    assert.deepEqual(await overlap(),[]);
    await w.setViewportSize(wide);
    await w.waitForFunction(()=>root().querySelector('[data-code="Pad0"]').getBoundingClientRect().x>500);
    assert.deepEqual(await w.locator(gp("Pad0")).boundingBox(),after);
    await tap("#setup");await tap("#reset");await tap("#cancel");
    assert.equal(await w.locator(gp("Pad3")).count(),0);
    await tap("#setup");await tab(4);
    assert.equal(await w.evaluate(()=>speed),0);
    await tap('[data-video="speed"]');
    assert.equal(await w.evaluate(()=>speed),1);
    assert.equal(await w.evaluate(()=>fps),30);
    await tap('[data-fps="60"]');assert.equal(await w.evaluate(()=>fps),60);
    await tap("#save");await tap("#game");
    assert(await w.evaluate(()=>navigator.getGamepads===nativePoll));
    await tap("#setup");await tab(1);await tap('[data-profile="twin"]');await tap("#save");
    await w.evaluate(()=>{input("down","Move",12,-40,-40);input("up","Move",12);});
    assert.deepEqual(await w.evaluate(()=>mouseKeys),[["keydown","KeyA"],["keydown","KeyW"],["keyup","KeyA"],["keyup","KeyW"]]);
    await tap("#exit");
    await w.evaluate(()=>{pads[0]={connected:true,index:0,id:"USB",buttons:[],axes:[]};fogTogglePad();});
    await tap("#virtual");
    assert(await w.evaluate(()=>navigator.getGamepads()[0]===pads[0]&&pad().index===1));
    assert.equal(await w.locator(gp("Pad3")).count(),0);
    await tap("#exit");
    assert(await w.evaluate(()=>navigator.getGamepads===nativePoll));
    await w.goto("https://fogplay.mts.ru/comp/");
    await w.evaluate(read("gamepad"));
    await w.evaluate(()=>{
      document.body.insertAdjacentHTML("afterbegin",'<canvas style="position:fixed;inset:0;width:100%;height:100%"></canvas>');
      document.getElementById("stream").srcObject=document.querySelector("canvas").captureStream(5);
    });
    await w.locator("fogclient=init").count();
    assert(await w.evaluate(()=>!window.fogTogglePad),"Controls should use an isolated global");
    await tap("#virtual");
    assert(await w.evaluate(()=>Array.from(navigator.getGamepads()).some(p=>p?.id.startsWith("Fog Test"))));
    await w.evaluate(()=>{
      const el=[...document.querySelectorAll("div")].find(d=>d.shadowRoot).shadowRoot.querySelector('[data-code="Pad2"]');
      el.dispatchEvent(new PointerEvent("pointerdown",{pointerId:45,bubbles:true}));
    });
    assert(await w.evaluate(()=>Array.from(navigator.getGamepads()).some(p=>p?.buttons[2].pressed)));
    await w.waitForFunction(()=>[...document.querySelectorAll("div")].find(d=>d.shadowRoot).shadowRoot.querySelector("#virtual").textContent.includes("✓"));
    await tap("#exit");
    assert.deepEqual(errors,[]);
    console.log("Pad, input isolation, layout, settings, video controls and native controller coexistence passed");
  }finally{await browser.close();}
})().catch(err=>{console.error(err.message?.slice(0,650),err.stack?.split("\n").slice(-3));process.exitCode=1;});
