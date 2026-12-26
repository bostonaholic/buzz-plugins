// Run from the repository root. Review the outputs before copying into the plugin.
import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const [directory, mode] = process.argv.slice(2);
if (!directory || (mode && mode !== "--title-agent"))
  throw Error("Usage: node scripts/capture-todo-list.mjs frames/ [--title-agent]");
const titleAgent = mode === "--title-agent";
const bundle = buildSync({
  entryPoints: ["scripts/todo-list-demo.js"],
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
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await page.evaluate(enabled => { window.titleAgent = enabled; }, titleAgent);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => document.fonts.ready);
  for (let i = 0; i < (titleAgent ? 780 : 600); i++) {
    if (i) await page.clock.runFor(Math.round(i * 1000 / 30) - Math.round((i - 1) * 1000 / 30));
    await page.evaluate(t => window.frameAt(t), i);
    if (i === 655) await page.keyboard.press("ArrowRight");
    if (i >= 660 && i < 684 && i % 3 === 0) await page.keyboard.type(" by noon"[(i - 660) / 3]);
    if (errors.length) throw Error(errors.join("\n"));
    await page.screenshot({ path: join(directory, String(i).padStart(4, "0") + ".png") });
    if (i % 90 === 0) console.log("Frame", i);
  }
} finally {
  await browser.close();
}

copyFileSync(join(directory, "0410.png"), join(directory, "demo-poster.png"));
execFileSync("ffmpeg", [
  "-v", "error", "-framerate", "30", "-i", join(directory, "%04d.png"),
  "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "15", "-preset", "medium",
  "-g", "60", "-map_metadata", "-1", "-metadata:s:v", "encoder=",
  "-fflags", "+bitexact", "-flags:v", "+bitexact", "-bsf:v", "filter_units=remove_types=6",
  "-movflags", "+faststart", join(directory, "demo.mp4"),
], { stdio: "inherit" });
