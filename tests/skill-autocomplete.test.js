import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildSync } from "esbuild";
import { chromium } from "playwright";
import { folderError, skillQuery, suggestions } from "../plugins/skill-autocomplete/plugin.js";

const [command] = JSON.parse(readFileSync("plugins/skill-autocomplete/manifest.json")).host.commands;
function scanner(t) {
  const home = mkdtempSync(join(tmpdir(), "skills-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  function create(dir, contents) {
    const path = join(home, dir);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, "SKILL.md"), contents);
  }
  function run(roots, codex = "", invalid = false) {
    const { status, stdout, stderr } = spawnSync(command.program, command.args, {
      input: JSON.stringify(roots), encoding: "utf8", timeout: 5000,
      env: { ...process.env, HOME: home, CODEX_HOME: codex },
    });
    if (invalid) {
      assert.equal(status, 1);
      assert.equal(stdout, "");
      return;
    }
    assert.equal(status, 0, stderr);
    assert.ok(Buffer.byteLength(stdout) <= command.maxOutputBytes);
    return JSON.parse(stdout);
  }
  return { home, create, run };
}

test("manifest scanner reads only bounded frontmatter and follows linked folders in root order", t => {
  assert.deepEqual(command.args.slice(0, 2), ["-I", "-c"]);
  assert.ok(Buffer.byteLength(command.args[2]) <= 1024);
  const { create, home, run } = scanner(t);
  create(".first/a", "---\nname: 'zeta'\ndescription: >-\n  One\n  two\nother: ignored\n---\nname: body");
  create(".second/b", "---\nname: zeta\ndescription: duplicate\n---");
  create(".second/c", '---\r\nname: "beta"\r\ndescription: "Read: notes"\r\n---\r\n');
  create(".linked", "---\nname: alpha\ndescription: |\n  Three\n  four\n---");
  symlinkSync(join(home, ".linked"), join(home, ".first/link"), "dir");
  create(".first/unclosed", "---\nname: skip\n" + "x".repeat(16384) + "\n---");
  create(".first/preface", "preface\n---\nname: skip\n---");
  create(".first/unnamed", "---\ndescription: empty\n---\nname: skip");
  create(".first/deeper/nested", "---\nname: skip\n---");
  const header = "---\nname: boundary\n---\n";
  create(".bytes/edge", header.padEnd(16383, "a") + "é");
  assert.deepEqual(run([join(home, ".bytes") + "/"]).skills,
    [{ name: "boundary", description: "", source: ".bytes" }]);
  const roots = ["~/.missing", "~/.first", join(home, ".second")];
  assert.deepEqual(run(roots).skills, [
    { name: "alpha", description: "Three four", source: "~/.first" },
    { name: "beta", description: "Read: notes", source: ".second" },
    { name: "zeta", description: "One two", source: "~/.first" },
  ]);
  assert.equal(run(roots.reverse()).skills.at(-1).description, "duplicate");
  create(".codex/skills/a", "---\nname: fallback\n---");
  create(".custom/skills/a", "---\nname: custom\n---");
  const codex = ["$CODEX_HOME/skills"];
  assert.equal(run(codex, "relative").skills[0].name, "fallback");
  assert.equal(run(codex, join(home, ".custom")).skills[0].name, "custom");
});

test("scanner and editor validate roots and treat shell punctuation as data", t => {
  const { create, run } = scanner(t);
  for (const roots of [null, {}, "/tmp", [123], ["./relative"], ["~other/.skills"],
    ["$CODEX_HOME_other/skills"], ["/a\u0000b"], ["/a\nb"], ["/a\u007fb"], Array(17).fill("/tmp")]) {
    assert.ok(folderError(roots));
    run(roots, "", true);
  }
  assert.ok(folderError(["/tmp", "/tmp"]));
  assert.ok(folderError(["/" + "é".repeat(4100)]));
  assert.equal(folderError(["~/.local/skills", "/tmp", "$CODEX_HOME/skills"]), undefined);
  create(".test $(day)/one", "---\nname: safe\n---");
  assert.equal(run(["~/.test $(day)"]).skills[0].name, "safe");
});

test("scanner caps skills, entries per root, and encoded output", t => {
  const { create, home, run } = scanner(t);
  for (let i = 0; i < 513; i++) create(".many/" + i, "---\nname: item" + i + "\n---");
  const capped = run(["~/.many", "~/.many"]);
  assert.equal(capped.skills.length, 512);
  assert.equal(capped.truncated, true);
  for (let i = 0; i < 10; i++) create(".long/" + i, "---\nname: item" + i + "\ndescription: " + "é".repeat(8000) + "\n---");
  const large = run(["~/.long"]);
  assert.ok(large.truncated && large.skills.length > 0 && large.skills.length < 10);
  const root = join(home, ".entries");
  mkdirSync(root);
  for (let i = 0; i < 4097; i++) mkdirSync(join(root, String(i)));
  const order = spawnSync("python3", ["-I", "-c",
    "import os,sys,json;print(json.dumps([e.name for e in os.scandir(sys.argv[1])]))", root], { encoding: "utf8" });
  const entries = JSON.parse(order.stdout);
  for (const index of [4095, 4096]) create(".entries/" + entries[index], "---\nname: item" + index + "\n---");
  assert.deepEqual(run(["~/.entries"]).skills.map(skill => skill.name), ["item4095"]);
});

test("slash requires a boundary even at the look-back limit", () => {
  for (const before of ["", "say ", "\n", "(", "[", "{"]) {
    const text = before + "/A_b-1";
    assert.deepEqual(skillQuery({ text, start: text.length }), { start: before.length, end: text.length, query: "A_b-1" });
  }
  for (const text of ["https://example.org/abc", "word/abc", "/usr/local", "//", "x/" + "a".repeat(159), "/" + "a".repeat(160)])
    assert.equal(skillQuery({ text, start: text.length }), null);
  for (const start of [-1, 0.5, 2]) assert.equal(skillQuery({ text: "/", start }), null);
  assert.equal(skillQuery({ text: "/ more", start: 1 }).query, "");
});

test("ranking and text edits distinguish five match levels before limiting results", () => {
  const skills = ["notes", "credit", "copy-edit", "editor", "Edit"].map(name => ({
    name, description: "edit " + "a".repeat(120), source: "~/.local/skills",
  }));
  const rows = suggestions(skills, "EDIT", "$");
  assert.deepEqual(rows.map(item => item.label), ["Edit", "editor", "copy-edit", "credit", "notes"]);
  assert.deepEqual(rows[0].edit, { text: "$Edit" });
  assert.match(rows[0].detail, /… · ~\/\.local\/skills$/);
  assert.equal(suggestions(Array(60).fill(skills[0]), "", "/").length, 50);
});

const bundle = buildSync({ entryPoints: ["scripts/skill-autocomplete-demo.js"], bundle: true, write: false });
const key = "bostonaholic.skill-autocomplete.settings.v1";
async function setup(t, raw) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  t.after(async () => { await browser.close(); assert.deepEqual(errors, []); });
  await page.route("**/*", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><body>" }));
  await page.goto("https://example.org/");
  if (raw) await page.evaluate(([k, value]) => localStorage.setItem(k, value), [key, raw]);
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  return page;
}

test("composer opens, filters, inserts on click/Enter/Tab, then withdraws on unload", async t => {
  const p = await setup(t), editor = p.locator("textarea"), buttons = p.locator("#popup button");
  await editor.fill("Review /");
  await buttons.first().waitFor();
  assert.equal(await buttons.count(), 5);
  await editor.pressSequentially("ed");
  await p.waitForFunction(() => document.querySelectorAll("#popup button").length === 2);
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), "Review /copy-edit ");
  await editor.fill("/photo");
  await buttons.first().waitFor();
  await editor.press("Tab");
  assert.equal(await editor.inputValue(), "/photo-edit ");
  await editor.fill("/usr/local");
  await p.locator("#popup").waitFor({ state: "hidden" });
  await editor.fill("/brief");
  await buttons.first().click();
  assert.equal(await editor.inputValue(), "/brief ");
  await editor.fill("/unknown");
  await p.locator("#popup").waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => fixture.calls.length), 1);
  await editor.fill("/");
  await buttons.first().waitFor();
  assert.equal(await p.evaluate(() => { fixture.unload(); return fixture.reloads.size; }), 0);
  assert.equal(await buttons.count(), 0);
  await p.evaluate(() => { fixture.activate(true); fixture.render(); });
  await buttons.first().waitFor();
  assert.equal(await p.evaluate(() => fixture.calls.length), 2);
});

test("settings persist ordered roots, prefix and toggle, and refresh a cached scan", async t => {
  const p = await setup(t);
  const saved = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  await p.locator("#settings").click();
  await p.getByText(/5 skills/).waitFor();
  await p.getByText("Preview skills").click();
  await p.getByText("/brief", { exact: true }).waitFor();
  const folder = p.getByLabel("New skill folder");
  await folder.fill("relative");
  assert.ok(await p.getByRole("button", { name: "Add" }).isDisabled());
  await p.getByRole("alert").waitFor();
  await folder.fill("~/.studio/skills");
  await p.getByRole("button", { name: "Add" }).click();
  await p.getByLabel("Move up ~/.studio/skills").click();
  assert.equal((await saved()).folders.at(-2), "~/.studio/skills");
  await p.getByLabel("Remove ~/.studio/skills").click();
  assert.equal((await saved()).folders.length, 6);
  await p.getByLabel("Remove ~/.agents/skills").click();
  await p.getByText("Reset folders").click();
  assert.equal((await saved()).folders[0], "~/.agents/skills");
  await p.getByLabel("Insert as").selectOption("$");
  await p.getByText("Refresh now").click();
  await p.getByText(/5 skills/).waitFor();
  assert.deepEqual(await p.evaluate(() => fixture.calls.at(-1)), ["scan-skills", (await saved()).folders]);
  await p.getByRole("checkbox").uncheck();
  assert.equal((await saved()).enabled, false);
  await p.locator("#settings").click();
  await p.locator("textarea").fill("/");
  await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await p.locator("#popup button").count(), 0);
  await p.locator("#settings").click();
  await p.getByRole("checkbox").check();
  await p.locator("#settings").click();
  await p.evaluate(() => { fixture.unload(); fixture.activate(); });
  await p.locator("textarea").fill("/draft");
  await p.locator("#popup button").click();
  assert.equal(await p.locator("textarea").inputValue(), "$draft ");
});

test("retry recovers, reload drops stale scans and overlapping queries share a scan", async t => {
  const p = await setup(t), editor = p.locator("textarea");
  await p.evaluate(() => { fixture.fail = true; });
  await editor.fill("/");
  await p.getByText(/Could not scan/).waitFor();
  await p.evaluate(() => { fixture.fail = false; });
  await p.getByRole("button", { name: "Retry" }).click();
  await p.locator("#popup button").first().waitFor();
  await p.evaluate(() => {
    fixture.scan = () => new Promise(resolve => { fixture.finish = resolve; });
    fixture.reload();
  });
  await p.waitForFunction(() => fixture.finish);
  await editor.fill("/dr");
  await p.locator("#settings").click();
  await p.getByText("Scanning skills…").waitFor();
  assert.equal(await p.evaluate(() => fixture.calls.length), 3);
  await p.evaluate(() => {
    fixture.scan = async () => JSON.stringify({ skills: [fixture.skills[2], { ...fixture.skills[0], name: "extra words" }] });
    fixture.reload();
  });
  await p.getByText(/1 skill ·/).waitFor();
  await p.evaluate(() => fixture.finish(JSON.stringify({ skills: [] })));
  await p.locator("#settings").click();
  await p.locator("#popup button").click();
  assert.equal(await editor.inputValue(), "/draft ");
  assert.equal(await p.evaluate(() => fixture.calls.length), 4);
});

test("unreadable or unsupported settings never trigger a scan or overwrite", async t => {
  const p = await setup(t, "{");
  await p.locator("#settings").click();
  await p.getByRole("alert").waitFor();
  for (const raw of ['{"enabled":true,"prefix":"/","folders":[],"future":1}', '{"enabled":1,"prefix":"/","folders":[]}']) {
    await p.evaluate(([k, value]) => {
      localStorage.setItem(k, value);
      window.dispatchEvent(new StorageEvent("storage", { key: k }));
    }, [key, raw]);
    await p.getByRole("alert").waitFor();
    assert.equal(await p.evaluate(k => localStorage.getItem(k), key), raw);
  }
  assert.equal(await p.evaluate(() => fixture.calls.length), 0);
});

test("cached listings expire after a minute and a pending scan cannot publish after disposal", async t => {
  const p = await setup(t), editor = p.locator("textarea");
  const now = Date.now();
  await p.clock.setFixedTime(now);
  await editor.fill("/");
  await p.locator("#popup button").first().waitFor();
  await p.clock.setFixedTime(now + 59999);
  await editor.fill("/brief");
  await p.waitForFunction(() => document.querySelectorAll("#popup button").length === 1);
  assert.equal(await p.evaluate(() => fixture.calls.length), 1);
  await p.evaluate(() => { fixture.scan = () => new Promise(resolve => { fixture.finish = resolve; }); });
  await p.clock.setFixedTime(now + 60000);
  await editor.fill("/draft");
  await p.waitForFunction(() => fixture.finish);
  assert.equal(await p.evaluate(() => fixture.calls.length), 2);
  await p.evaluate(() => { fixture.unload(); fixture.finish(JSON.stringify({ skills: fixture.skills })); });
  assert.equal(await p.locator("#popup button").count(), 0);
  assert.equal(await p.evaluate(() => fixture.reloads.size), 0);
});

test("a conflicting write between rendering and saving leaves the new store untouched", async t => {
  const p = await setup(t);
  await p.locator("#settings").click();
  await p.getByText(/5 skills/).waitFor();
  await p.evaluate(k => localStorage.setItem(k, "{"), key);
  await p.getByRole("checkbox").click();
  await p.getByRole("alert").waitFor();
  assert.equal(await p.evaluate(k => localStorage.getItem(k), key), "{");
});

test("scanner skips denied and non-directory roots without losing readable skills", t => {
  const { home, create, run } = scanner(t);
  mkdirSync(join(home, ".locked"), { mode: 0 });
  create(".good/one", "---\nname: found\n---");
  const roots = ["~/.locked", "~/.good/one/SKILL.md", "~/.good"];
  assert.deepEqual(run(roots).skills.map(skill => skill.name), ["found"]);
});

test("scanner removes only outer quotes or the block header", t => {
  const { create, run } = scanner(t);
  const values = [
    [`'Say "hello"'`, 'Say "hello"'],
    [`"Here's 'one'"`, "Here's 'one'"],
    ["- run tests", "- run tests"],
    ["+1 helper", "+1 helper"],
    ["|2\n  Two spaces", "Two spaces"],
    [">+\n  A\n  B", "A B"],
    ['">plain"', ">plain"],
  ];
  values.forEach(([value], i) => create(".quotes/" + i, "---\nname: 'item" + i + "'\ndescription: " + value + "\n---"));
  assert.deepEqual(run(["~/.quotes"]).skills.map(s => s.description), values.map(pair => pair[1]));
});

test("failed scans stay paused across query remounts until Retry", async t => {
  const p = await setup(t), editor = p.locator("textarea");
  await p.evaluate(() => { fixture.fail = true; });
  await editor.fill("/");
  const retry = p.getByRole("button", { name: "Retry" });
  await retry.waitFor();
  for (const key of "abcd") {
    await editor.press(key);
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await retry.waitFor();
  }
  assert.equal(await p.evaluate(() => fixture.calls.length), 1);
  await p.evaluate(() => { fixture.fail = false; });
  await retry.click();
  await p.locator("#popup").waitFor({ state: "hidden" });
  assert.equal(await p.evaluate(() => fixture.calls.length), 2);
});

test("supplement holds auto-selection from mount and retains rows during refresh", async t => {
  const p = await setup(t), editor = p.locator("textarea");
  const now = Date.now();
  await p.clock.setFixedTime(now);
  await p.evaluate(() => { fixture.scan = () => new Promise(resolve => { fixture.finish = resolve; }); });
  await editor.fill("/");
  await p.waitForFunction(() => fixture.finish);
  assert.deepEqual(await p.evaluate(() => fixture.publications[0]), { items: [], holdAutoSelect: true });
  assert.equal(await p.locator("#popup").isVisible(), false);
  await p.evaluate(() => {
    fixture.finish(JSON.stringify({ skills: fixture.skills }));
    fixture.finish = null;
  });
  await p.locator("#popup button").first().waitFor();
  await p.clock.setFixedTime(now + 60000);
  await editor.fill("/dr");
  await p.waitForFunction(() => fixture.finish);
  assert.equal(await p.evaluate(() => fixture.publications.at(-1).holdAutoSelect), true);
  assert.match(await p.locator("#popup button").textContent(), /^draft/);
  await p.evaluate(() => fixture.finish(JSON.stringify({ skills: [] })));
  await p.locator("#popup").waitFor({ state: "hidden" });
});

test("fallback styles leave nested Buzz controls alone", async t => {
  const p = await setup(t);
  await p.locator("#settings").click();
  const card = p.locator(".skill-autocomplete");
  await card.waitFor();
  const styles = await card.evaluate(section => {
    const control = document.createElement("div");
    control.setAttribute("data-buzz-ui", "");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.disabled = true;
    control.append(input);
    const measure = () => {
      const { padding, borderRadius, opacity } = getComputedStyle(input);
      return { padding, borderRadius, opacity };
    };
    document.body.append(control);
    const outside = measure();
    section.append(control);
    return [outside, measure()];
  });
  assert.deepEqual(styles[0], styles[1]);
});
