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
  const active = page.locator(".csw-tiles [aria-current]");
  for (let i = 0; i < 390; i++) {
    await page.evaluate(frame => frameAt(frame), i);
    if (i === 0) assert.equal(await page.locator(".csw-tiles .csw-dot").count(), 2);
    if (i === 60) await page.locator(".csw-tiles button").nth(2).click();
    if (i === 75) {
      assert.equal(await active.getAttribute("title").then(text => text.split(" — ")[0]), "Fieldwork");
      assert.deepEqual(await page.evaluate(() => notices), []);
    }
    if (i === 120) await page.keyboard.press("Meta+3");
    if (i === 180) await page.keyboard.press("Meta+Shift+d");
    if (i === 195) {
      assert.equal(await page.locator("[role=listbox] .csw-dot").count(), 1);
      assert.equal(await page.getByRole("img", { name:"1 item needs you" }).textContent(), "1");
    }
    if ([204,214,224].includes(i)) await page.keyboard.type("san"[(i-204)/10]);
    if (i === 270) await page.keyboard.press("Enter");
    if (i === 280) assert.equal(await active.getAttribute("title").then(text => text.split(" — ")[0]), "Sandbox");
    if (i === 330) await page.evaluate(() => run("previous"));
    if (i === 350) assert.equal(await active.getAttribute("title").then(text => text.split(" — ")[0]), "Loomhouse");
    assert.deepEqual(errors, []);
    await page.screenshot({ path:join(directory, String(i).padStart(4,"0") + ".png") });
  }
  await page.evaluate(() => {
    retained.get(data.memberships[3].id).session.relayActivity.set({
      status:"ready", totals:{ dm:1, solo:0, thread:0, mention:0, channel:0 },
    });
  });
  assert.deepEqual(await page.evaluate(() => notices), []);
  await page.evaluate(() => document.querySelector("#hint").remove());
  for (const theme of ["light","dark"]) {
    await page.evaluate(t => document.documentElement.className = t, theme);
    for (const view of ["rail","palette"]) {
      if (view === "palette") await page.keyboard.press("Meta+Shift+d");
      await page.screenshot({ path:join(directory, theme + "-" + view + ".png") });
      await page.keyboard.press("Escape");
    }
  }
  await page.getByRole("button", {name:"Use sidebar card"}).click();
  for (const theme of ["light","dark"]) {
    await page.evaluate(t => document.documentElement.className = t, theme);
    await page.screenshot({ path:join(directory, theme + "-sidebar.png") });
  }
  assert.equal(await page.evaluate(() => toolbarRegistrations), 0);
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
