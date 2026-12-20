import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";

export async function setup(page, errors, demo = false, legacy = false) {
  page.setDefaultTimeout(3000);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/*", route => {
    if (route.request().url() === "https://example.org/") {
      return route.fulfill({ contentType:"text/html", body:"<!doctype html><meta charset=utf-8><body>" });
    }
    errors.push("Unexpected request");
    return route.abort();
  });
  await page.goto("https://example.org/");
  const bundle = buildSync({ entryPoints:[demo ? "scripts/community-switcher-demo.js" : "tests/community-fixture.js"],
    bundle:true, write:false, define:{ "process.env.NODE_ENV": '"production"' } });
  await page.addScriptTag({ content:bundle.outputFiles[0].text });
  await page.evaluate(args => window.load(...args), [readFileSync("plugins/community-switcher/plugin.js","utf8"), legacy]);
}
