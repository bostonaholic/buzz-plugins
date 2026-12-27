// Run from the repository root. Review the outputs before copying into the plugin.
import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const [directory] = process.argv.slice(2);
if (!directory) throw Error("Provide a new output directory.");
const bundle = buildSync({
  entryPoints: ["scripts/ambition-scorecard-demo.js"],
  bundle: true, write: false, define: { "process.env.NODE_ENV": '"production"' },
});
mkdirSync(directory);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC",
  });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/*", route => route.request().url() === "https://example.org/"
    ? route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><body>" })
    : route.abort());
  await page.goto("https://example.org/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => window.ready);
  await page.locator("summary").first().waitFor();
  await page.evaluate(() => {
    const pointer = document.createElement("span");
    pointer.id = "pointer";
    pointer.style.cssText = "position:fixed;pointer-events:none;border:3px solid #176f62;background:#62beaa55;border-radius:50%;width:20px;height:20px";
    document.body.append(pointer);
  });
  let x = 1050, y = 90, frame = 0;
  for (const target of [page.getByRole("button",{name:"Regressions"}),
    page.locator("summary").first(), page.getByText("Copy gaps").first(),
    page.locator("summary").first(), page.getByRole("button",{name:"All",exact:true})]) {
    const box = await target.boundingBox();
    const left = box.x + Math.min(50,box.width/2), top = box.y + box.height/2;
    for (let i=0; i<60; i++) {
      const t = Math.min(i/22,1);
      await page.evaluate(([a,b])=>{
        const p = document.getElementById("pointer");
        p.style.transform = `translate(${a-13}px,${b-13}px)`;
        p.style.top = p.style.left = "0";
      },[x+(left-x)*t,y+(top-y)*t]);
      if (i===23) await page.mouse.click(left,top);
      if (errors.length) throw Error(errors.join("\n"));
      await page.screenshot({path:join(directory,String(frame++).padStart(4,"0")+".png")});
    }
    x=left; y=top;
  }
  if (await page.locator("summary").count() !== 6 || !(await page.evaluate(()=>window.copied)))
    throw Error("Expected copied gaps and restored list");
} finally {
  await browser.close();
}

copyFileSync(join(directory, "0133.png"), join(directory, "demo-poster.png"));
execFileSync("ffmpeg", [
  "-v", "error", "-framerate", "30", "-i", join(directory, "%04d.png"),
  "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "15", "-preset", "medium",
  "-g", "60", "-map_metadata", "-1", "-metadata:s:v", "encoder=",
  "-fflags", "+bitexact", "-flags:v", "+bitexact", "-bsf:v", "filter_units=remove_types=6",
  "-movflags", "+faststart", join(directory, "demo.mp4"),
], { stdio: "inherit" });
