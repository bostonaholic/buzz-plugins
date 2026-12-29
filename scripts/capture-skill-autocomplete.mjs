import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const directory = process.argv[2];
if (!directory) throw Error("Provide a new output directory.");
mkdirSync(directory);
const bundle = buildSync({
  entryPoints: ["scripts/skill-autocomplete-demo.js"], bundle: true, write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1120, height: 760 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/*", route => route.request().url() === "https://example.org/"
    ? route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><body>" })
    : route.abort());
  await page.goto("https://example.org/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => {
    const pointer = document.createElement("span");
    pointer.id = "pointer";
    pointer.style.cssText = "position:fixed;left:808px;top:616px;pointer-events:none;border:3px solid #176f62;background:#62beaa55;border-radius:50%;width:24px;height:24px";
    document.body.append(pointer);
  });
  let frame = 0;
  function path() { return join(directory, String(frame++).padStart(4, "0") + ".png"); }
  async function hold(count) {
    const source = path();
    await page.screenshot({ path: source });
    for (let i = 1; i < count; i++) copyFileSync(source, path());
    return source;
  }
  const editor = page.locator("textarea");
  await editor.focus();
  await hold(24);
  await editor.press("/");
  await page.waitForFunction(() => document.querySelectorAll("#popup button").length === 5);
  await hold(48);
  await editor.press("e");
  await hold(9);
  await editor.press("d");
  await page.waitForFunction(() => document.querySelectorAll("#popup button").length === 2);
  copyFileSync(await hold(36), join(directory, "demo-poster.png"));
  const box = await page.locator("#popup button").first().boundingBox();
  const x = box.x + 135, y = box.y + box.height / 2;
  for (let i = 0; i <= 24; i++) {
    const t = (1 - Math.cos(Math.PI * i / 24)) / 2;
    await page.evaluate(([left, top]) => {
      const pointer = document.querySelector("#pointer");
      pointer.style.left = left - 12 + "px";
      pointer.style.top = top - 12 + "px";
    }, [820 + (x - 820) * t, 628 + (y - 628) * t]);
    await hold(1);
  }
  await page.mouse.click(x, y);
  await page.locator("#popup").waitFor({ state: "hidden" });
  assert.equal(await editor.inputValue(), "/copy-edit ");
  await hold(26);
  for (const letter of "the sunflower story") {
    await page.keyboard.insertText(letter);
    await hold(3);
  }
  await hold(45);
  assert.equal(await editor.inputValue(), "/copy-edit the sunflower story");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
execFileSync("ffmpeg", [
  "-v", "error", "-framerate", "30", "-i", join(directory, "%04d.png"),
  "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "15",
  "-g", "60", "-map_metadata", "-1", "-metadata:s:v", "encoder=",
  "-fflags", "+bitexact", "-flags:v", "+bitexact", "-bsf:v", "filter_units=remove_types=6",
  "-movflags", "+faststart", join(directory, "demo.mp4"),
], { stdio: "inherit" });
