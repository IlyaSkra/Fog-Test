// Run from the repository root with Node and Playwright WebKit.
// No MTS traffic. The synthetic browser fixture is served entirely by page.route.
const {webkit}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const {pathToFileURL}=require("node:url");
const asset=f=>path.resolve("App/Web",f);
const read=f=>fs.readFileSync(asset(f),"utf8");
const command=(page,name)=>page.evaluate("(async()=>{"+read(name+".js")+"})()");
(async()=>{
 const browser=await webkit.launch({executablePath:webkit.executablePath()});
 const errors=[];
 try{
  const p=await browser.newPage({viewport:{width:402,height:746},hasTouch:true,isMobile:true});
  p.setDefaultTimeout(5000);
  p.on("pageerror",err=>errors.push(err.message));
  p.on("request",r=>{if(!r.url().startsWith("file:"))errors.push("Network access in local test");});
  await p.goto(pathToFileURL(asset("test.html")).href);
  await p.locator("#run").tap();
  await p.waitForFunction(()=>document.getElementById("h264").textContent==="Кадры есть");
  await p.locator("#pad").tap();await p.locator('[data-key="KeyW"]').tap();
  assert.equal(await p.locator("#input").textContent(),"W");
  await p.locator('#exit').tap();
  await p.setViewportSize({width:874,height:359});
  await p.locator("#pad").tap();
  await p.locator('[data-mouse="2"]').tap();
  assert.equal(await p.locator("#input").textContent(),"ПКМ");
  await p.locator("#exit").tap();
  await p.waitForFunction(()=>document.getElementById('run').textContent==="Повторить",null,{timeout:17000});
  console.log("Bundled WebKit test",await p.locator(".report").innerText());
  assert.equal(await p.locator("#data").textContent(),"Есть ответ");
  assert.equal(await p.locator("#connection").textContent(),"Установлена");
  assert(Number(await p.locator("#frames").textContent())>=3);
  assert(!/127\.0\.0\.1|::1|\.local/.test(await p.locator("#diagnostic").textContent()));
  assert.equal(await p.evaluate(()=>document.querySelector("#screen").srcObject),null);
  const w=await browser.newPage({viewport:{width:874,height:360},hasTouch:true});
  w.setDefaultTimeout(5000);
  w.on("pageerror",err=>errors.push(err.message));
  await w.route("**/*",route=>route.fulfill({contentType:"text/html",body:`<body style="margin:0"><video style="width:100vw;height:100vh" playsinline muted></video></body>`}));
  await w.goto("https://fogplay.mts.ru/");
  await w.evaluate(read("iphone.js"));
  await w.evaluate(()=>{
    let d=document.createElement("dialog");d.id="desktop-app-modal";d.dataset.name="mac-app";
    d.innerHTML='<button class="dialog__close-button--third">Продолжить в браузере</button>';
    window.clicks=0;d.onclick=()=>window.clicks++;document.body.appendChild(d);d.showModal();
  });
  assert.equal(await w.locator('[data-fog-iphone]').count(),1);
  assert.equal(await w.evaluate(()=>window.clicks),0);
  await w.evaluate(()=>document.querySelector("dialog").remove());
  assert.match(await command(w,"frames"),/не найден/);
  assert.match(await command(w,"output"),/Не найдена/);
  assert.equal(await w.evaluate(read("remote.js")),"ready");
  assert.equal(await w.evaluate(()=>window.fogTogglePad()),"missing");
  // Exercise an actual moving MediaStream separately from ICE/network negotiation.
  await w.evaluate(()=>{
    const c=document.createElement("canvas");c.width=640;c.height=360;
    const g=c.getContext("2d");setInterval(()=>{g.fillStyle="hsl("+performance.now()/10+" 70% 50%)";g.fillRect(0,0,640,360);},40);
    const v=document.querySelector("video");v.srcObject=c.captureStream(25);
    window.ev=[];
    for(const n of ["keydown","keyup","mousedown","mouseup","mousemove"])
      v.addEventListener(n,e=>window.ev.push([n,e.code||e.button]));
    return v.play();
  });
  const result=await command(w,"frames");console.log(result);assert.match(result,/Новых кадров.*[1-9]/);
  assert.equal(await command(w,"output"),"");
  assert.equal(await w.evaluate(()=>window.fogPreview.width===640 && !window.fogSource.paused),true);
  // Pixel checks only on our generated fixture, never in the app.
  const pixel=()=>w.evaluate(()=>Array.from(window.fogPreview.getContext("2d").getImageData(10,10,1,1).data));
  const first=await pixel();
  await w.waitForTimeout(360);
  assert.notDeepEqual(await pixel(),first);
  assert.equal(await w.evaluate(()=>window.fogTogglePad()),"on");
  await w.locator('[data-key="KeyW"]').tap();await w.locator('[data-mouse="0"]').tap();
  assert.deepEqual(await w.evaluate(()=>window.ev),[["keydown","KeyW"],["keyup","KeyW"],["mousedown",0],["mouseup",0]]);
  await w.evaluate(()=>{
    const pad=[...document.querySelectorAll("div")].find(d=>d.shadowRoot).shadowRoot;
    const hold=(key,id)=>pad.querySelector('[data-key="'+key+'"]').dispatchEvent(new PointerEvent("pointerdown",{pointerId:id,bubbles:true}));
    hold("KeyW",20);hold("Space",21);
    window.dispatchEvent(new Event('blur'));
  });
  assert.deepEqual(await w.evaluate(()=>window.ev.slice(-4)),[["keydown","KeyW"],["keydown","Space"],["keyup","KeyW"],["keyup","Space"]]);
  await w.locator("#exit").tap();await w.getByText("Вернуться").tap();
  assert.equal(await w.evaluate(()=>document.querySelector('video').srcObject.getVideoTracks()[0].readyState),"live");
  // Static test layout only. No account, order or private session values.
  await w.goto("https://fogplay.mts.ru/comp/?example=test");
  await w.evaluate(()=>{
    document.body.innerHTML=`<style>
      .mobile_ui {display:none}
      @media(max-width:1023px) {
        body:not(.desktop-client) .mobile_ui {display:block}
        body:not(.desktop-client) .main_action_btn, body:not(.desktop-client) .game-screen {display:none!important}
      }
    </style>
    <video id="stream" class="game-screen" hidden muted></video>
    <div class="desktop_ui"><div class="main_action_btn"><button data="start_btn">Подключиться</button></div></div>
    <div class="play__mobile mobile_ui">Mobile</div>`;
    window.count=0;
    document.querySelector("[data=start_btn]").onclick=()=>window.count++;
  });
  const button=w.locator("[data=start_btn]");
  assert.equal(await button.isVisible(),false);
  await w.evaluate(read("iphone.js"));
  for (const [width,height] of [[402,746],[874,350]]){
    await w.setViewportSize({width,height});
    assert.equal(await button.isVisible(),true);
    assert.equal(await w.locator(".mobile_ui").isVisible(),false);
    assert.equal(await w.locator("#stream").isVisible(),false);
    assert.equal(await w.evaluate(()=>document.querySelector("#stream").playsInline),true);
  }
  assert.match(await command(w,"layout"),/мобильный/);
  assert.equal(await button.isVisible(),false);
  assert.match(await command(w,"layout"),/веб-плеер/);
  assert.equal(await w.evaluate(()=>window.count),0);
  assert.equal(w.url(),"https://fogplay.mts.ru/comp/?example=test");
  await w.evaluate(()=>document.querySelector("#stream").hidden=false);
  assert.equal(await w.locator("#stream").isVisible(),true);
  assert.match(await command(w,"layout"),/только до подключения/);
  assert.equal(await w.evaluate(read("remote.js")),"ready");
  const opener=w.getByRole("button",{name:"Пульт",exact:true});
  assert.equal(await opener.count(),0);
  await w.evaluate(()=>{
    const c=document.createElement("canvas");c.width=640;c.height=360;
    const g=c.getContext("2d");setInterval(()=>{g.fillStyle="#3d4767";g.fillRect(0,0,640,360);},40);
    const v=document.getElementById("stream");v.srcObject=c.captureStream(25);
    v.style.cssText="position:fixed;inset:0;width:100%;height:100%;object-fit:contain";
    window.ev=[];
    for(const n of ["keydown","keyup","mousedown","mouseup","mousemove","wheel"])
      document.addEventListener(n,e=>window.ev.push([n,e.keyCode||e.button,e.clientX,e.clientY,e.deltaY]));
    return v.play();
  });
  // The MTS web player requests fullscreen on the body. Keep the launcher in it.
  await w.evaluate(()=>{
    const fs=document.createElement("button");
    fs.id="enter-full";fs.textContent="Fullscreen";
    fs.style.cssText="position:fixed;left:2px;top:3px;z-index:3000";
    fs.onclick=()=>{document.body.requestFullscreen();fs.remove()};
    document.body.appendChild(fs);
  });
  await w.locator('#enter-full').tap();
  await w.waitForFunction(()=>document.fullscreenElement===document.body);
  await opener.tap();
  assert.equal(await w.locator('#direct').getAttribute("aria-pressed"),"true");
  await w.touchscreen.tap(288,133);
  assert.deepEqual(await w.evaluate(()=>window.ev.slice(-3).map(e=>e.slice(0,4))),[
    ["mousemove",0,288,133],["mousedown",0,288,133],["mouseup",0,288,133]]);
  await w.locator('[data-scroll="120"]').tap();
  assert.equal(await w.evaluate(()=>window.ev.at(-1)[4]),120);
  await w.locator('#game').tap();
  await w.locator('[data-key="KeyW"]').tap();
  await w.locator('#more').tap();
  await w.locator('[data-key="Digit2"]').tap();
  assert.deepEqual(await w.evaluate(()=>window.ev.slice(-4).map(e=>e.slice(0,2))),[
    ["keydown",87],["keyup",87],["keydown",50],["keyup",50]]);
  await w.locator('#exit').tap();
  await opener.waitFor({state:"visible"});
  await w.evaluate(()=>{const d=document.createElement('dialog');document.body.appendChild(d);d.showModal();});
  await opener.waitFor({state:"detached"});
  await w.evaluate(()=>document.querySelector("dialog").close());
  await opener.waitFor({state:"visible"});
  await w.goto("https://unrelated.example/");
  assert.equal(await w.evaluate(read("remote.js")),"outside");
  assert.match(await command(w,"frames"),/Для проверки/);
  assert.deepEqual(errors,[]);
  console.log("Passed local media, modal, diagnostic, alternate video, touch and release tests.");
 } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
