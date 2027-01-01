// Local-only test of CSS mode on a mocked player; no MTS access or rentals.
const { chromium, webkit } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const script = fs.readFileSync("App/Web/remote.js", "utf8");
(async () => {
  const engine=process.env.CHROMIUM_PATH ? chromium : webkit;
  const browser=await engine.launch(process.env.CHROMIUM_PATH ? {
    executablePath:process.env.CHROMIUM_PATH,args:["--no-sandbox"]
  } : {});
  try {
    const page=await browser.newPage({viewport:{width:844,height:390},hasTouch:true});
    await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body data-fog-web><video id="stream" style="width:200px;height:100px" playsinline></video></body>'}));
    await page.goto("https://fogplay.mts.ru/comp/");
    assert.equal(await page.evaluate(script),"ready");
    await page.evaluate(()=>{window.originalStream=document.querySelector("#stream");});
    assert.equal(await page.evaluate(()=>fogSetImmersive(true)),"on");
    assert.equal(await page.evaluate(()=>fogSetImmersive(true)),"on");
    assert.equal(await page.evaluate(()=>document.querySelectorAll("style").length),1);
    assert.deepEqual(await page.evaluate(()=>{
      const v=document.querySelector("#stream");
      return [v===window.originalStream,document.fullscreenElement,v.getBoundingClientRect().width,v.getBoundingClientRect().height];
    }),[true,null,844,390]);
    await page.evaluate(()=>document.dispatchEvent(new Event("touchmove",{bubbles:true,cancelable:true})));
    assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute("data-fog-immersive")),true);
    assert.equal(await page.evaluate(()=>fogSetImmersive(false)),"off");
    assert.equal(await page.evaluate(()=>document.querySelectorAll("style").length),0);
    assert.equal(await page.evaluate(()=>document.querySelector("#stream")===window.originalStream),true);
    assert.equal(await page.evaluate(()=>document.querySelector("#stream").getBoundingClientRect().width),200);
    await page.goto("https://fogplay.mts.ru/");
    assert.equal(await page.evaluate(script),"ready");
    assert.equal(await page.evaluate(()=>fogSetImmersive(true)),"missing");
    assert.equal(await page.evaluate(()=>document.documentElement.hasAttribute("data-fog-immersive")),false);
    console.log("App-owned CSS fullscreen: toggle, repeat, swipe, unchanged video, restore and page guard passed");
  } finally { await browser.close(); }
})().catch(err=>{console.error(err);process.exitCode=1;});
