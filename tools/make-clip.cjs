// Regenerate the bundled offline H.264 signal from our own canvas.
const {webkit} = require("playwright");
const {spawnSync}=require("node:child_process");
const path=require("node:path");
const {pathToFileURL}=require("node:url");
(async()=>{
  const browser=await webkit.launch({executablePath:webkit.executablePath()});
  try {
    const page=await browser.newPage();
    const dir=path.join(__dirname,"../App/Web");
    await page.goto(pathToFileURL(path.join(dir,"test.html")).href);
    const images=[];
    for(let i=0;i<96;i++){
      const png=await page.evaluate(n=>{
        draw({tick:n},n*1000/30,"H.264");
        return canvas.toDataURL().split(",")[1];
      },i);
      images.push(Buffer.from(png,"base64"));
    }
    const result=spawnSync("ffmpeg",["-y","-loglevel","error","-f","image2pipe","-framerate","30","-i","pipe:0","-c:v","libx264","-profile:v","baseline","-pix_fmt","yuv420p","-crf","21","-movflags","+faststart",path.join(dir,"signal.mp4")],{input:Buffer.concat(images)});
    if(result.status!==0)throw Error(result.stderr?.toString());
  } finally {await browser.close();}
})();
