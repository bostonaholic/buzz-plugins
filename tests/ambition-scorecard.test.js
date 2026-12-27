import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
import { chromium } from "playwright";
import { invalidReports } from "../evals/scorecard.js";

const bundle = buildSync({entryPoints:["scripts/ambition-scorecard-demo.js"],bundle:true,write:false});
async function setup(t) {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("console",m=>{ if (m.type()==="error") errors.push(m.text()); });
  t.after(async ()=>{ await browser.close(); assert.deepEqual(errors,[]); });
  await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><body>"}));
  await page.goto("https://example.org/");
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.evaluate(()=>window.ready);
  await page.locator("summary").first().waitFor();
  return page;
}

test("scorecard validates untrusted data and exposes only viewer snapshots",async t=>{
  const p = await setup(t);
  assert.equal(await p.evaluate(invalidReports),15);
  assert.equal(await p.locator("aside [data-navigation-unread]").textContent(),"3");
  assert.equal(await p.evaluate(()=>Object.keys(window.tools).length),3);
  assert.match(await p.evaluate(()=>window.instructions.text),/untrusted/);
  assert.deepEqual(await p.evaluate(()=>window.tools.ambition_scorecard_record.inputSchema.required),["kind","payload_json"]);
  for (const args of [{limit:0},{limit:51},{only_regressions:1},{extra:true}])
    await assert.rejects(p.evaluate(a=>window.call("summary",a),args));
  await assert.rejects(p.evaluate(()=>window.call("record",{kind:"latest",payload_json:"{"})));
  await assert.rejects(p.evaluate(()=>window.call("summary",{},"other")));
  const summary = await p.evaluate(()=>window.call("summary",{only_regressions:true,limit:1}));
  assert.equal(summary.above_target,4);
  assert.equal(summary.portfolio_avg,82.3);
  assert.deepEqual(summary.lowest_repos,[{name:"cedar-lantern",score:64,baseline_delta:-14}]);
  const repo = await p.evaluate(async ()=>{
    const data = window.report(false);
    data.repos[0].path="local-only";
    await window.record(data);
    return window.call("repo",{name:data.repos[0].name});
  });
  assert.equal(Object.hasOwn(repo,"path"),false);
  assert.equal(Object.keys(repo.dimensions).length,10);
  await p.evaluate(()=>window.switchViewer("another"));
  await assert.rejects(p.evaluate(()=>window.call("summary")));
  await p.getByText(/Open Settings/).waitFor();
  assert.equal(await p.locator("aside").textContent(),"");
  await p.evaluate(()=>window.switchViewer("viewer"));
  assert.equal(await p.evaluate(()=>window.call("summary").then(s=>s.repo_count)),6);
  assert.equal(await p.evaluate(()=>window.unloadPlugin()),0);
});

test("rank, search gaps, keyboard expand, copy and reflow",async t=>{
  const p = await setup(t);
  const rows = p.locator("summary");
  await p.getByLabel("Sort").selectOption({label:"Highest score"});
  assert.match(await rows.first().textContent(),/harbor-loom/);
  await p.getByRole("button",{name:"Regressions"}).click();
  assert.equal(await rows.count(),2);
  await p.getByRole("searchbox").fill("pin checkout");
  assert.equal(await rows.count(),1);
  await rows.first().press("Enter");
  await p.getByText("Copy gaps").first().click();
  assert.match(await p.evaluate(()=>window.copied),/Pin checkout/);
  for (const width of [1280,390,320]) {
    await p.setViewportSize({width,height:800});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.getByLabel("Stack").selectOption({label:"rust"});
  await p.getByText("No repositories match.").waitFor();
});

test("file refresh is atomic and stale reads cannot repopulate cleared data",async t=>{
  const p = await setup(t);
  await p.evaluate(()=>{
    window.show(true);
    const healthy = window.report(true);
    healthy.repos[0].unpinned_actions=[];
    window.files={now:JSON.stringify(healthy)};
  });
  await p.getByLabel("Report path").fill("now");
  await p.getByLabel("Baseline path").fill("old");
  await p.getByLabel("Target score").fill("85");
  await p.getByText("Save settings").click();
  await p.getByRole("alert").waitFor();
  assert.equal(await p.evaluate(()=>window.call("summary").then(s=>s.portfolio_avg)),82.3);
  await p.evaluate(async ()=>{
    window.files.old=window.files.now;
    await window.hooks.get("global")();
    window.show();
  });
  assert.equal(await p.evaluate(()=>window.hooks.get("page")()),true);
  assert.equal(await p.evaluate(()=>window.call("summary").then(s=>s.target_score)),85);
  assert.equal(await p.locator("aside").textContent(),"");
  await p.evaluate(()=>{
    window.show(true);
    window.block=new Promise(resolve=>window.release=resolve);
    window.pending=window.hooks.get("global")();
  });
  await p.getByText("Clear snapshots").click();
  await p.evaluate(async ()=>{ window.release(); await window.pending; });
  await assert.rejects(p.evaluate(()=>window.call("summary")));
  await p.evaluate(()=>{ delete window.host.readFile; });
  await p.getByText("Load sample data").click();
  assert.equal(await p.evaluate(()=>window.call("summary").then(s=>s.repo_count)),3);
  const json = await p.evaluate(()=>JSON.stringify(window.report(false)));
  await p.getByLabel("Import JSON file").setInputFiles({name:"demo.json",mimeType:"application/json",buffer:Buffer.from(json)});
  await p.getByText(/Latest · 2026-01-09/).waitFor();
  await p.getByLabel("Scorecard JSON").fill(json);
  await p.getByText("Import JSON",{exact:true}).click();
  assert.equal(await p.evaluate(()=>window.call("summary").then(s=>s.repo_count)),6);
});

test("one Reload Buzz dispatch reads each configured path once",async t=>{
  const p = await setup(t);
  const result = await p.evaluate(async ()=>{
    const key = "bostonaholic.ambition-scorecard.config.v1:viewer";
    localStorage.setItem(key,JSON.stringify({reportPath:"current",baselinePath:"prior",targetScore:80}));
    window.dispatchEvent(new StorageEvent("storage",{key}));
    const reads = [];
    window.host.readFile = async path=>{
      reads.push(path);
      return new TextEncoder().encode(JSON.stringify(window.report(path==="prior")));
    };
    const pending = window.hooks.get("global")();
    const handled = window.hooks.get("page")();
    await pending;
    return {reads,handled};
  });
  assert.deepEqual(result,{reads:["current","prior"],handled:true});
});

test("settings reflect paths and target saved in another window",async t=>{
  const p = await setup(t);
  await p.evaluate(()=>window.show(true));
  await p.evaluate(()=>{
    const key = "bostonaholic.ambition-scorecard.config.v1:viewer";
    localStorage.setItem(key,JSON.stringify({reportPath:"new",baselinePath:"old",targetScore:93}));
    window.dispatchEvent(new StorageEvent("storage",{key}));
  });
  assert.equal(await p.getByLabel("Target score").inputValue(),"93");
  assert.equal(await p.getByLabel("Report path").inputValue(),"new");
  assert.equal(await p.getByLabel("Baseline path").inputValue(),"old");
});

test("summary accepts omitted and null-prototype arguments without relaxing required fields",async t=>{
  const p = await setup(t);
  const counts = await p.evaluate(async ()=>{
    const tool = window.tools.ambition_scorecard_summary;
    return Promise.all([undefined,Object.create(null)].map(async args=>
      JSON.parse(await tool.call({owner:"viewer"},{},args)).repo_count));
  });
  assert.deepEqual(counts,[6,6]);
  await assert.rejects(p.evaluate(()=>window.tools.ambition_scorecard_repo.call({owner:"viewer"},{})));
  await assert.rejects(p.evaluate(()=>window.call("summary",null)));
});
