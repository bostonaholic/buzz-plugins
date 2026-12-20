import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup } from "./community-browser.mjs";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const directory = process.argv[2];
mkdirSync(directory);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport:{ width:1280, height:800 } });
  const errors = [];
  await setup(page, errors, true);
  const active = page.locator("aside [aria-current] .csw-name");
  for (let i = 0; i < 390; i++) {
    await page.evaluate(frame => frameAt(frame), i);
    if (i === 48) await page.locator("aside button").nth(2).click();
    if (i === 75) assert.equal(await page.locator("output").innerText(), "Switched to Fieldwork · ⌘2");
    if (i === 110) await page.keyboard.press("Meta+3");
    if (i === 170) await page.keyboard.press("Meta+Shift+d");
    if ([204,214,224].includes(i)) await page.keyboard.type("san"[(i-204)/10]);
    if (i === 260) await page.keyboard.press("Enter");
    if (i === 280) assert.equal(await active.innerText(), "Sandbox");
    if (i === 320) await page.evaluate(() => run("previous"));
    if (i === 350) assert.equal(await active.innerText(), "Loomhouse");
    assert.deepEqual(errors, []);
    await page.screenshot({ path:join(directory, String(i).padStart(4,"0") + ".png") });
  }
  await page.evaluate(() => { document.querySelector("output")?.remove(); document.querySelector("#hint").remove(); });
  for (const theme of ["light","dark"]) {
    await page.evaluate(t => document.documentElement.className = t, theme);
    for (const view of ["sidebar","palette","popup"]) {
      if (view === "palette") await page.keyboard.press("Meta+Shift+d");
      if (view === "popup") { await page.locator("#trigger").focus(); await page.keyboard.press("Enter"); }
      await page.screenshot({ path:join(directory, theme + "-" + view + ".png") });
      await page.keyboard.press("Escape");
    }
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
copyFileSync(join(directory, "0075.png"), join(directory, "demo-poster.png"));
execFileSync("ffmpeg", [
  "-v", "error", "-framerate", "30", "-i", join(directory, "%04d.png"),
  "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "15", "-preset", "medium",
  "-g", "60", "-map_metadata", "-1", "-metadata:s:v", "encoder=",
  "-fflags", "+bitexact", "-flags:v", "+bitexact", "-bsf:v", "filter_units=remove_types=6",
  "-movflags", "+faststart", join(directory, "demo.mp4"),
], { stdio: "inherit" });
