// Run from the repository root. Review the outputs before copying into the plugin.
import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const [directory] = process.argv.slice(2);
if (!directory) throw Error("Usage: node scripts/capture-github-thread-finder.mjs frames/");
const bundle = buildSync({
  entryPoints: ["scripts/github-thread-finder-demo.js"],
  bundle: true,
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
});
mkdirSync(directory);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    locale: "en-US",
    timezoneId: "UTC",
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.route("**/*", (route) =>
    route.request().url() === "https://example.org/"
      ? route.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset=utf-8><body>" })
      : route.abort(),
  );
  await page.goto("https://example.org/");
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await page.evaluate(() => document.fonts.ready);
  for (let i = 0; i < 540; i++) {
    if (i === 30) await page.keyboard.press("Meta+k");
    if (i === 80) await page.keyboard.insertText("https://github.com/acme/rocket/pull/123/files");
    if (i === 175) await page.keyboard.press("ArrowDown");
    if (i === 295) await page.keyboard.press("Enter");
    if (i === 455) await page.keyboard.press("Meta+k");
    await page.evaluate((frame) => window.frameAt(frame), i);
    if (errors.length) throw Error(errors.join("\n"));
    await page.screenshot({ path: join(directory, String(i).padStart(4, "0") + ".png") });
    if (i % 90 === 0) console.log("Frame", i);
  }
} finally {
  await browser.close();
}

copyFileSync(join(directory, "0240.png"), join(directory, "demo-poster.png"));
execFileSync(
  "ffmpeg",
  [
    "-v",
    "error",
    "-framerate",
    "30",
    "-i",
    join(directory, "%04d.png"),
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "15",
    "-preset",
    "medium",
    "-g",
    "60",
    "-map_metadata",
    "-1",
    "-metadata:s:v",
    "encoder=",
    "-fflags",
    "+bitexact",
    "-flags:v",
    "+bitexact",
    "-bsf:v",
    "filter_units=remove_types=6",
    "-movflags",
    "+faststart",
    join(directory, "demo.mp4"),
  ],
  { stdio: "inherit" },
);
execFileSync("ffmpeg", [
  "-v",
  "error",
  "-i",
  join(directory, "demo.mp4"),
  "-vf",
  "fps=1/2",
  join(directory, "review-%03d.png"),
]);
