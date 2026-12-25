import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { setup } from "../scripts/community-browser.mjs";
import { destinations, inject, preference, transition } from "../plugins/community-switcher/plugin.js";

const joined = ["one","two","three"].map(name => ({id:"https://" + name + ".example.org", name}));
test("slot order, canonical origin, real names, cascading collisions and icon precedence", () => {
  const rows = destinations([
    { ...joined[0], name:"Alpha Beta", publishedName:"ONE.EXAMPLE.ORG" },
    { ...joined[1], publishedName:" alpha   beta ", publishedIcon:"fresh", icon:"old" },
    { ...joined[2], name:"one.example.org" },
    { id:"https://FOUR.example.org.:443/", name:"four.example.org" },
    { id:"https://five.example.org/path" },
  ], false);
  assert.deepEqual(rows.map(r => r.label), ["Personal space","one.example.org","two.example.org","three.example.org","four","https://five.example.org/path"]);
  assert.equal(rows[2].icon, "fresh");
  assert.equal(rows[4].url, "https://four.example.org");
  assert.equal(rows[4].keycap, "Ctrl+4");
  assert.equal(rows[5].url, undefined);
  assert.equal(destinations(joined,true)[1].keycap, "⌘1");
});
test("history baseline and reset, previous Personal, removed previous and reorder", () => {
  const snapshot = { status:"ready", viewer:"a", memberships:joined, selected:null };
  const a = transition(undefined,snapshot);
  assert.equal(a.previous,undefined);
  const b = transition(a,{...snapshot,selected:joined[1].id});
  assert.equal(b.previous,null);
  const c = transition(b,{...snapshot,selected:joined[1].id,memberships:[...joined].reverse()},b.previous);
  assert.equal(c.previous,null);
  assert.equal(transition(c,{...snapshot,memberships:[]}).previous,undefined);
  assert.equal(transition(c,{...snapshot,viewer:"b"}).previous,undefined);
});
test("rail preference accepts legacy values and warns on corrupt data", () => {
  for (const raw of [null,"true","false",'{"checked":false,"rail":true}']) {
    assert.deepEqual(preference(raw),{rail:true});
  }
  for (const raw of ['{"rail":false}','{"checked":true,"rail":false}']) {
    assert.deepEqual(preference(raw),{rail:false});
  }
  for (const raw of ["{","null","1",'"false"','{}','{"rail":"false"}','{"checked":1,"rail":false}']) {
    assert.deepEqual(preference(raw),{rail:true,feedback:"Preference not saved"});
  }
});

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });
async function open(t, legacy = false, rail = false) {
  const page = await browser.newPage();
  const errors = [];
  t.after(async () => { await page.close(); assert.deepEqual(errors,[]); });
  await setup(page, errors, false, legacy);
  if (!legacy && !rail) await page.getByRole("button", {name:"Use sidebar card"}).click();
  return page;
}
test("sidebar and palette share slots, current no-op, keyboard focus, wrap and outside dismissal", async t => {
  const p = await open(t);
  assert.deepEqual(inject,["react","communityReader","navigation","pages","shortcuts","settingsCards"]);
  assert.deepEqual(await p.evaluate(() => [Object.keys(registry).sort(),"collapsible" in registry.side,
    registry.switch.binding,registry.previous.allowInEditable]),[["palette","personal","previous","settings","side","switch"],false,
    {mod:true,shift:true,key:"d"},false]);
  const rows = p.locator("aside button");
  const shape = loc => loc.evaluateAll(nodes => nodes.map(n => [n.title,n.getAttribute("aria-current"),n.querySelector("kbd")?.textContent]));
  const expected = await shape(rows);
  assert.equal(expected.length,12);
  assert.equal(await p.locator("aside kbd").count(),10);
  await rows.nth(1).click();
  await p.keyboard.press("Control+Shift+d");
  assert.deepEqual(await shape(p.getByRole("option")),expected);
  await p.locator('[role=option][aria-current]').click();
  await p.keyboard.press("Control+Shift+d");
  for (const key of ["Home","ArrowUp","End","ArrowDown","ArrowDown","Enter"]) await p.keyboard.press(key);
  assert.equal(await p.locator("aside [aria-current]:focus").count(),1);
  assert.deepEqual(await p.evaluate(() => [calls,notices,registry.previous.when()]),[[],[],false]);
  await p.keyboard.press("Control+Shift+d");
  await p.mouse.click(5,5);
  assert.equal(await p.getByRole("dialog").count(),0);
});
test("palette focus, filter, stable height, digit and IME handling, wrap, Enter and Escape", async t => {
  const p = await open(t);
  const key = k => p.keyboard.press(k);
  await key("Control+Shift+d");
  const input = p.getByRole("combobox");
  assert.equal(await input.evaluate(n => n === document.activeElement),true);
  await input.dispatchEvent("keydown",{key:"3",isComposing:true});
  await key("ArrowUp");
  assert.equal(await p.locator('[aria-selected=true] .csw-name').innerText(),"Team 11");
  assert.ok(await p.getByRole("listbox").evaluate(n => n.scrollTop > 0));
  const height = async () => (await p.getByRole("dialog").boundingBox()).height;
  const initial = await height();
  await input.fill("zzz");
  await key("Enter");
  assert.equal(await p.getByRole("status").innerText(),"No matches");
  await input.fill("team");
  await key("1");
  assert.equal(await input.inputValue(),"team1");
  await input.fill("fieldwork.example");
  assert.match(await p.locator("dialog kbd,[role=dialog] kbd").innerText(),/2$/);
  assert.equal(await height(),initial);
  await key("Enter");
  assert.deepEqual(await p.evaluate(() => calls),[{version:1,kind:"page",pluginId:"buzz.channels",pageId:"channels",
    scope:{viewer:"first",communityOrigin:"https://fieldwork.example.org"}}]);
  await key("Control+Shift+d");
  assert.match(await p.locator("[aria-selected=true]").innerText(),/Northstar/);
  await key("3");
  await key("Control+Shift+d");
  await key("Escape");
  assert.deepEqual(await p.evaluate(() => [calls.length,notices.length,data.selected]),[2,0,"https://loomhouse.example.org"]);
});
test("native, previous and sidebar switches update history silently", async t => {
  const p = await open(t);
  await p.evaluate(() => { data.memberships[1].publishedName="Hydrated"; update({memberships:data.memberships.reverse()}); });
  await p.keyboard.press("Control+Shift+d");
  await p.keyboard.press("Control+2");
  assert.equal(await p.getByRole("dialog").count(),0);
  await p.keyboard.press("Control+Shift+d");
  await p.keyboard.press("Control+3");
  assert.equal(await p.getByRole("dialog").count(),0);
  assert.deepEqual(await p.evaluate(() => [calls.length,notices.length]),[0,0]);
  assert.match(await p.evaluate(() => registry.side.state.snapshot().metadata),/Team 9 · .*3$/);
  await p.evaluate(() => { run("previous"); run("previous"); });
  assert.equal(await p.evaluate(() => data.selected), "https://team9.example.org");
  await p.locator("aside button").first().click();
  assert.equal(await p.evaluate(() => calls.at(-1).scope),null);
  await p.evaluate(() => { run("previous"); run("previous"); update({memberships:[]}); run("previous"); });
  assert.deepEqual(await p.evaluate(() => [calls.length,data.selected,registry.previous.when()]),[5,null,false]);
  assert.deepEqual(await p.evaluate(() => notices),[]);
});
test("legacy services, loading, unavailable, empty and one membership", async t => {
  const p = await open(t,true);
  assert.equal(await p.locator(".csw-rail").count(),0);
  assert.deepEqual(await p.evaluate(() => ["toolbar" in registry,"collapsible" in registry.side,"state" in registry.side]),[false,false,false]);
  for (const status of ["loading","unavailable"]) {
    await p.evaluate(status => update({status}), status);
    assert.equal(await p.locator("aside button").count(),0);
    assert.match(await p.locator("aside").innerText(),/Loading|unavailable/);
  }
  await p.evaluate(() => update({status:"ready",memberships:data.memberships.slice(0,1)}));
  assert.equal(await p.locator("aside button").count(),2);
  await p.evaluate(() => update({memberships:[],selected:null}));
  assert.equal(await p.locator("aside button").count(),1);
});
test("a successful retry clears the switch error without another toast", async t => {
  const p = await open(t);
  const fieldwork = p.locator("aside button").nth(2);
  await p.evaluate(() => { window.hold = true; });
  await fieldwork.click();
  await p.evaluate(() => { deferred.shift().resolve({status:"failed"}); window.hold = false; });
  assert.equal(await p.locator("output").innerText(),"Couldn’t switch to Fieldwork");
  await fieldwork.click();
  assert.equal(await fieldwork.getAttribute("aria-current"),"true");
  assert.equal(await p.locator("output").count(),0);
  assert.deepEqual(await p.evaluate(() => notices),["Couldn’t switch to Fieldwork"]);
});
test("failures, cancellation, supersession, removal, viewer change, unload and reactivation", async t => {
  const p = await open(t);
  await p.evaluate(async () => {
    window.hold = true;
    const click = () => document.querySelectorAll("aside button, .csw-tiles button")[2].click();
    for (const status of ["cancelled","superseded","failed","reject"]) {
      click();
      const task = deferred.shift();
      if (status === "reject") task.reject(Error("offline"));
      else task.resolve({status});
      await new Promise(resolve => setTimeout(resolve,0));
    }
    click(); click();
    deferred.pop().resolve({status:"opened"});
    deferred.pop().reject();
    click(); update({memberships:data.memberships.filter((_,i) => i !== 1)});
    deferred.pop().reject();
    click(); update({viewer:"other"}); deferred.pop().reject();
    click(); unload(); deferred.pop().reject();
  });
  assert.deepEqual(await p.evaluate(() => [notices,listeners.size,Object.keys(registry),document.querySelectorAll("output").length]),
    [["Couldn’t switch to Fieldwork","Couldn’t switch to Fieldwork"],0,[],0]);
  await p.evaluate(async () => { await load(); update({selected:null}); });
  assert.deepEqual(await p.evaluate(() => [listeners.size,notices.length]),[1,2]);
});
test("viewer isolation, preference reload, corrupt and denied writes", async t => {
  const p = await open(t);
  await p.evaluate(() => show("settings"));
  assert.equal(await p.getByRole("checkbox").count(),1);
  const box = p.getByRole("checkbox", {name:/far-left/});
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem(localStorage.key(0)))),{rail:false});
  await p.evaluate(async () => { update({selected:null}); unload(); await load(); show("settings"); });
  assert.equal(await box.isChecked(),false);
  assert.deepEqual(await p.evaluate(() => notices),[]);
  await p.evaluate(() => update({viewer:"second"}));
  assert.equal(await box.isChecked(),true);
  assert.equal(await p.evaluate(() => registry.previous.when()),false);
  await p.evaluate(() => {
    localStorage.setItem(localStorage.key(0),"{");
    update({viewer:"first"});
    Storage.prototype.setItem = () => { throw Error("quota"); };
  });
  assert.match(await p.getByRole("alert").innerText(),/not saved/);
  await box.click();
  assert.match(await p.getByRole("alert").innerText(),/not saved/);
});
test("220px card, compact viewport, long accessible names and unclipped keys in both themes", async t => {
  const p = await open(t);
  await p.evaluate(() => { data.memberships[0].name="A".repeat(95); update({}); });
  for (const width of [320,390]) for (const theme of ["light","dark"]) {
    await p.setViewportSize({width,height:568});
    await p.evaluate(theme => document.documentElement.className=theme,theme);
    await p.keyboard.press("Control+Shift+d");
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth && document.querySelector("aside").offsetWidth === 220 &&
      [...document.querySelectorAll("kbd")].every(k => k.getBoundingClientRect().right <= k.parentElement.getBoundingClientRect().right)));
    assert.match(await p.locator("aside [aria-current]").getAttribute("aria-label"),/A{95}/);
    await p.keyboard.press("Escape");
  }
});

test("search placeholder meets 4.5:1 contrast in both themes", async t => {
  const p = await open(t);
  await p.setViewportSize({width:390,height:760});
  await p.keyboard.press("Control+Shift+d");
  for (const theme of ["dark","light"]) {
    const ratio = await p.getByRole("combobox").evaluate((input, theme) => {
      document.documentElement.className = theme;
      function luminance(rgb) {
        const [r,g,b] = rgb.match(/\d+/g).map(value => {
          const c = Number(value) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126*r + 0.7152*g + 0.0722*b;
      }
      const placeholder = getComputedStyle(input, "::placeholder");
      if (placeholder.opacity !== "1" || !placeholder.color.startsWith("rgb(")) return 0;
      const a = luminance(placeholder.color);
      const b = luminance(getComputedStyle(input.closest('[role="dialog"]')).backgroundColor);
      return (Math.max(a,b) + 0.05) / (Math.min(a,b) + 0.05);
    }, theme);
    t.diagnostic(theme + " contrast " + ratio.toFixed(2));
    assert.ok(ratio >= 4.5);
  }
});

test("collapsed header follows selection and order until unsubscribe or unload", async t => {
  const p = await open(t);
  const initial = await p.evaluate(() => {
    window.collapsed = true;
    const source = registry.side.state;
    const first = source.snapshot();
    window.changes = [];
    window.stopHeader = source.subscribe(() => changes.push(source.snapshot().metadata));
    update({});
    return [first === source.snapshot(), first.metadata, changes.length];
  });
  const mod = await p.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "⌘" : "Ctrl+");
  assert.deepEqual(initial,[true,"Northstar · " + mod + "1",0]);
  assert.equal(await p.locator("aside button:visible").count(),0);
  await p.keyboard.press("Control+2");
  assert.equal(await p.locator("[data-card-metadata]").innerText(),"Fieldwork · " + mod + "2");
  const observed = await p.evaluate(() => {
    const [first, second, ...rest] = data.memberships;
    update({memberships:[second, first, ...rest]});
    update({selected:null});
    update({selected:data.memberships[9].id});
    update({status:"loading"});
    update({status:"ready"});
    update({status:"unavailable"});
    update({status:"ready"});
    update({viewer:undefined});
    stopHeader();
    update({viewer:"first"});
    registry.side.state.subscribe(() => changes.push("late"));
    unload();
    update({selected:null});
    return changes;
  });
  assert.deepEqual(observed,["Fieldwork · " + mod + "2","Fieldwork · " + mod + "1",
    "Personal space · " + (mod === "⌘" ? "⌘⇧0" : "Ctrl+Shift+0"),"Team 10",undefined,"Team 10",undefined,"Team 10",undefined]);
});

test("rail precedes shell, guards images, switches from fresh rows and docks", async t => {
  const p = await open(t,false,true);
  const buttons = p.locator(".csw-tiles button");
  assert.equal(await p.locator(".shell-body > div > nav.csw-rail + .shell-content").count(),1);
  assert.equal(await p.locator("aside button").count(),0);
  assert.equal(await buttons.count(),12);
  assert.deepEqual(await buttons.evaluateAll(nodes => nodes.map(n => n.querySelector("small")?.textContent ?? "")),
    ["⇧0","1","2","3","4","5","6","7","8","9","",""]);
  await buttons.nth(1).locator("img").waitFor();
  await p.evaluate(() => {
    data.memberships[4].icon="javascript:void(0)";
    data.memberships[5].icon="data:image/png;base64,AA==";
    data.memberships[6].name="<b> No";
    data.memberships[6].icon="data:text/html,invalid";
    update({});
    update({});
  });
  await p.waitForFunction(() => document.querySelectorAll(".csw-art img").length === 8);
  assert.equal(await buttons.nth(5).locator("img").count(),0);
  assert.equal(await buttons.nth(6).locator(".csw-art").innerText(),"T6");
  assert.equal(await buttons.nth(7).locator("b,img").count(),0);
  await buttons.nth(1).click();
  await buttons.nth(2).click();
  assert.equal(await buttons.nth(2).getAttribute("aria-current"),"true");
  assert.match(await buttons.nth(2).getAttribute("title"),/Fieldwork .*2$/);
  assert.deepEqual(await p.evaluate(() => [calls.length,notices.length,registry.side.state.snapshot().hidden]),[1,0,true]);
  await p.getByRole("button",{name:/Find a community/}).click();
  assert.equal(await p.getByRole("combobox").count(),1);
  await p.keyboard.press("Escape");
  await p.getByRole("button",{name:"Use sidebar card"}).click();
  await p.locator("aside [aria-current]:focus").waitFor();
  assert.equal(await p.evaluate(() => registry.side.state.snapshot().hidden),false);
  assert.equal(await p.locator(".csw-rail").count(),0);
});

test("rail follows viewport, missing and replaced shell, loading and viewer settings", async t => {
  const p = await open(t,false,true);
  async function check(on) {
    await p.locator(".csw-rail").waitFor({state:on ? "visible" : "detached"});
    await p.locator(".csw-side").waitFor({state:on ? "detached" : "visible"});
    assert.equal(await p.evaluate(() => registry.side.state.snapshot().hidden),on);
  }
  await p.setViewportSize({width:639,height:568});
  await check(false);
  await p.setViewportSize({width:640,height:568});
  await check(true);
  await p.evaluate(() => { window.shellKey = "new"; update({}); });
  await check(true);
  assert.equal(await p.locator(".csw-rail + .shell-content").count(),1);
  await p.evaluate(() => {
    window.wrapper = document.querySelector(".shell-content");
    window.parentNodeForTest = wrapper.parentNode;
    wrapper.remove();
  });
  await p.locator(".csw-rail").waitFor({state:"detached"});
  assert.equal(await p.evaluate(() => registry.side.state.snapshot().hidden),false);
  await p.evaluate(async () => { unload(); await load(); });
  assert.equal(await p.evaluate(() => registry.side.state.snapshot().hidden),false);
  await p.evaluate(() => parentNodeForTest.append(wrapper));
  await check(true);
  await p.evaluate(() => update({status:"loading"}));
  await check(false);
  await p.evaluate(() => { update({status:"ready"}); show("settings"); });
  const toggle = p.getByRole("checkbox",{name:/far-left/});
  await toggle.click();
  await check(false);
  await p.evaluate(async () => { unload(); await load(); show("settings"); });
  await check(false);
  await p.evaluate(() => update({viewer:"second"}));
  await check(true);
  await p.evaluate(() => update({viewer:"first"}));
  await check(false);
  await toggle.click();
  await check(true);
});

test("unload disconnects shell observer, media query, reader and styles", async t => {
  const p = await open(t,false,true);
  const result = await p.evaluate(async () => {
    unload();
    const observed = new Set(), media = new Set();
    const Original = MutationObserver;
    window.MutationObserver = class extends Original {
      observe(...args) { observed.add(this); super.observe(...args); }
      disconnect() { observed.delete(this); super.disconnect(); }
    };
    const match = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const m = match(query);
      const add = m.addEventListener.bind(m), remove = m.removeEventListener.bind(m);
      m.addEventListener = (type, fn) => { media.add(fn); add(type,fn); };
      m.removeEventListener = (type, fn) => { media.delete(fn); remove(type,fn); };
      return m;
    };
    const styles = document.querySelectorAll("style").length;
    await load();
    const card = registry.side.state;
    const before = [observed.size,media.size,listeners.size,card.snapshot().hidden];
    unload();
    return [before,observed.size,media.size,listeners.size,card.snapshot().hidden,
      document.querySelectorAll(".csw-rail").length,document.querySelectorAll("style").length-styles];
  });
  assert.deepEqual(result,[[1,1,1,true],0,0,0,false,0,0]);
});

test("rail captions and active card shortcut contrast in both themes", async t => {
  const p = await open(t,false,true);
  for (const theme of ["light","dark"]) {
    await p.evaluate(theme => document.documentElement.className = theme,theme);
    const ratios = await p.evaluate(() => {
      function luminance(rgb) {
        const [r,g,b] = rgb.match(/\d+/g).map(value => {
          const c = Number(value) / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126*r + 0.7152*g + 0.0722*b;
      }
      return [...document.querySelectorAll(".csw-rail small")].map(n => {
        const a = luminance(getComputedStyle(n).color);
        const b = luminance(getComputedStyle(n.closest("[aria-current]") || n.closest("nav")).backgroundColor);
        return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
      });
    });
    assert.equal(ratios.length,10);
    assert.ok(Math.min(...ratios) >= 4.5);
    const selected = await p.locator(".csw-rail [aria-current]").evaluate(n =>
      [getComputedStyle(n).color,getComputedStyle(n).backgroundColor]);
    await p.getByRole("button",{name:"Use sidebar card"}).click();
    assert.deepEqual(await p.locator("aside [aria-current] kbd").evaluate(k => [getComputedStyle(k).color,
      getComputedStyle(k.parentNode).backgroundColor,getComputedStyle(k).backgroundColor,getComputedStyle(k).boxShadow]),
      [...selected,"rgba(0, 0, 0, 0)","none"]);
    await p.evaluate(() => show("settings"));
    await p.getByRole("checkbox",{name:/far-left/}).click();
  }
});

test("docking into a collapsed card focuses its visible heading", async t => {
  const p = await open(t,false,true);
  await p.evaluate(() => { window.collapsed = true; });
  await p.getByRole("button",{name:"Use sidebar card"}).click();
  assert.equal(await p.locator("#community-body[hidden][inert] [aria-current]").count(),1);
  await p.locator('summary[aria-controls="community-body"]:focus').waitFor({state:"visible"});
});

test("Personal shortcut aliases, readiness, scope and active no-op", async t => {
  const p = await open(t,false,true);
  const result = await p.evaluate(() => {
    const { title, binding, allowInEditable, when } = registry.personal;
    const ready = [when()];
    for (const patch of [{status:"loading"}, {status:"unavailable"}, {status:"ready",viewer:undefined}, {viewer:"first"}]) {
      update(patch);
      ready.push(when());
      run("personal");
    }
    run("personal");
    return { title, binding, allowInEditable, ready, calls, count:notices.length };
  });
  assert.deepEqual(result, {
    title:"Switch to Personal space", allowInEditable:true, ready:[true,false,false,false,true],
    binding:[{mod:true,shift:true,key:"0"},{mod:true,shift:true,key:")"}],
    calls:[{version:1,kind:"page",pluginId:"buzz.channels",pageId:"channels",scope:null}], count:0,
  });
});

for (const [platform, chord, spoken] of [["MacIntel","⌘⇧0","Command"],["Linux","Ctrl+Shift+0","Control"]]) {
  test(platform + " Personal badge and zero jump across surfaces", async t => {
    const p = await open(t,false,true);
    await p.evaluate(async platform => {
      unload();
      Object.defineProperty(navigator,"platform",{value:platform});
      await load();
    }, platform);
    const tile = p.locator(".csw-tiles button").first();
    const title = "Personal space · " + chord;
    const name = "Switch to Personal space, " + spoken + " Shift 0";
    assert.equal(await tile.getAttribute("title"),title);
    assert.equal(await tile.getAttribute("aria-label"),name);
    assert.deepEqual(await tile.evaluate(n => {
      const caption = n.querySelector("small");
      return [n.offsetWidth,n.offsetHeight,caption.innerText,caption.offsetHeight,caption.scrollWidth <= n.clientWidth];
    }),[48,58,"⇧0",14,true]);
    await p.getByRole("button",{name:"Use sidebar card"}).click();
    assert.equal(await p.locator("aside kbd").first().innerText(),chord);
    await p.evaluate(() => run("switch"));
    const input = p.getByRole("combobox");
    assert.equal(await p.getByRole("option",{name}).locator("kbd").innerText(),chord);
    assert.match(await p.locator(".csw-foot").innerText(),/0–9 Jump/);
    await input.dispatchEvent("keydown",{key:"0",isComposing:true});
    await input.dispatchEvent("keydown",{key:"0",ctrlKey:true});
    await input.fill("Team 1");
    await input.press("0");
    assert.equal(await input.inputValue(),"Team 10");
    assert.equal(await p.getByRole("option").count(),1);
    assert.equal(await p.evaluate(() => calls.length),0);
    await input.fill("");
    await input.press("0");
    assert.equal(await p.getByRole("dialog").count(),0);
    assert.deepEqual(await p.evaluate(() => notices),[]);
    assert.equal(await p.evaluate(() => registry.side.state.snapshot().metadata),title);
    assert.deepEqual(await p.evaluate(() => calls.map(c => c.scope)),[null]);
  });
}

const read = { dm:0, solo:0, thread:0, mention:0, channel:0 };
test("never registers a navigation toolbar control on load, unread updates, switches or reload", async t => {
  const p = await open(t,false,true);
  await p.evaluate(read => {
    retain(1,{ ...read, dm:1 });
    update({});
  },read);
  assert.equal(await p.locator(".csw-tiles .csw-dot").count(),1);
  await p.locator(".csw-tiles button").nth(2).click();
  assert.equal(await p.locator(".csw-tiles .csw-dot").count(),0);
  await p.evaluate(async () => { unload(); await load(); });
  assert.equal(await p.evaluate(() => toolbarRegistrations),0);
});

test("retained totals drive rail and both lists without replacing tiles", async t => {
  const p = await open(t,false,true);
  await p.evaluate(read => {
    window.tile = document.querySelectorAll(".csw-tiles button")[2];
    tile.focus();
    retain(0,{ ...read, dm:4 });
    retain(1,{ ...read, channel:3 });
    retain(2,{ ...read, dm:1 });
    update({});
  },read);
  assert.equal(await p.locator(".csw-tiles .csw-dot").count(),2);
  assert.equal(await p.evaluate(() => tile === document.activeElement),true);
  assert.match(await p.locator(".csw-tiles button").nth(2).getAttribute("aria-label"),/, unread$/);
  assert.match(await p.locator(".csw-tiles button").nth(3).getAttribute("aria-label"),/, 1 item needs you$/);
  assert.equal(await p.locator(".csw-tiles [aria-current] .csw-dot").count(),0);
  await p.keyboard.press("Control+Shift+d");
  for (const selector of ["[role=listbox]",".csw-side"]) {
    const list = p.locator(selector);
    assert.equal(await list.locator(".csw-dot").count(),1);
    assert.equal(await list.getByRole("img",{name:"1 item needs you"}).textContent(),"1");
    assert.match(await list.locator("button").nth(2).getAttribute("aria-label"),/, unread$/);
    await p.keyboard.press("Escape");
    if (selector === "[role=listbox]") await p.getByRole("button",{name:"Use sidebar card"}).click();
  }
  await p.evaluate(read => retained.get(data.memberships[2].id).session.relayActivity.set({
    status:"ready", totals:{ ...read, dm:1, solo:2, thread:3, mention:100 },
  }),read);
  assert.equal(await p.getByRole("img",{name:"106 items need you"}).textContent(),"99+");
  await p.locator("aside button").nth(3).click();
  assert.equal(await p.locator("aside [aria-current] .buzz-count-badge").count(),0);
  assert.equal(await p.locator("aside .buzz-count-badge").textContent(),"4");
  await p.evaluate(() => update({viewer:"second"}));
  assert.equal(await p.locator(".csw-dot,.buzz-count-badge").count(),0);
  assert.equal(await p.evaluate(() => [...retained.values()].every(r => !r.subscribers.size)),true);
});

test("channel evidence respects membership, mutes, freshness, roster and live changes", async t => {
  const p = await open(t);
  await p.evaluate(() => {
    window.relay = retain(1);
    const joined = { members:[data.viewer] };
    relay.roster.set({ channels:[
      { ...joined,id:"general" }, { ...joined,id:"chat",channelType:"dm",hidden:true },
      { ...joined,id:"left",viewerMembership:{pubkey:data.viewer,joined:false} },
      { ...joined,id:"hidden",hidden:true }, { ...joined,id:"old",archived:true },
      { ...joined,id:"call",huddle:true }, { ...joined,id:"pending",metadataPending:true },
      { id:"foreign",members:["other"] },
    ] });
    window.observed = { coverage:"observed", manual:"none", observedCount:2 };
    for (const {id} of relay.session.channels.list().channels) relay.row(id).set(observed);
    relay.session.sidebarPreferences.set({status:"ready",data:{muted:["general","chat"]}});
    update({});
  });
  const dots = () => p.locator("aside .csw-dot").count();
  assert.equal(await dots(),1);
  await p.evaluate(() => relay.row("chat").set({ ...observed,coverage:"unknown" }));
  assert.equal(await dots(),0);
  await p.evaluate(() => relay.row("general").set({ ...observed,row:{observedCount:2,attentionCount:2} }));
  assert.equal(await p.locator("aside .buzz-count-badge").textContent(),"2");
  await p.evaluate(() => relay.row("chat").set({ ...observed,freshness:"stale" }));
  assert.equal(await p.locator("aside .buzz-count-badge").count(),0);
  await p.evaluate(() => {
    relay.roster.set({channels:[{id:"general",viewerMembership:{pubkey:data.viewer,joined:true}}]});
    relay.row("general").set({ ...observed,manual:"unread" });
  });
  assert.equal(await dots(),1);
  await p.evaluate(() => relay.session.live.set({status:"disconnected"}));
  assert.equal(await dots(),0);
  await p.evaluate(() => relay.session.live.set({status:"connected"}));
  assert.equal(await dots(),1);
  await p.evaluate(() => relay.roster.set({channels:[]}));
  assert.equal(await dots(),0);
  await p.evaluate(() => unload());
  assert.equal(await p.evaluate(() => relay.subscribers.size),0);
});

test("late retained sessions, stale totals, replacement, eviction and disposal", async t => {
  const p = await open(t,false,true);
  await p.clock.install();
  await p.evaluate(read => {
    window.late = retain(1,{ ...read, dm:1 });
    late.session.sidebarPreferences.set({status:"loading"});
    window.dispatchEvent(new Event("focus"));
  },read);
  const dots = () => p.locator(".csw-tiles .csw-dot").count();
  assert.equal(await dots(),0);
  await p.evaluate(() => late.session.sidebarPreferences.set({status:"unsupported"}));
  assert.equal(await dots(),1);
  await p.evaluate(read => late.session.relayActivity.set({status:"stale",totals:{ ...read,dm:1 }}),read);
  assert.equal(await dots(),0);
  await p.evaluate(read => {
    window.replacement = retain(1,{ ...read,channel:1 });
    document.dispatchEvent(new Event("visibilitychange"));
  },read);
  assert.equal(await dots(),1);
  assert.equal(await p.evaluate(() => late.subscribers.size),0);
  await p.evaluate(() => { retained.clear(); update({}); });
  assert.equal(await dots(),0);
  assert.equal(await p.evaluate(() => replacement.subscribers.size),0);
  await p.evaluate(read => { window.last = retain(1,{ ...read, dm:1 }); },read);
  await p.clock.runFor(4000);
  assert.equal(await dots(),1);
  await p.evaluate(() => { unload(); window.dispatchEvent(new Event("focus")); });
  await p.clock.runFor(10000);
  assert.equal(await p.evaluate(() => last.subscribers.size),0);
});

test("Focus filters channels, fallback count caps and a live clear preserves palette focus", async t => {
  const p = await open(t);
  await p.evaluate(read => {
    delete ui.CountBadge;
    window.relay = retain(1,{...read,dm:3});
    relay.session.relayActivity.carried = false;
    relay.roster.set({ channels:["solo","stream"].map(channelType => ({
      id:channelType,channelType,members:[data.viewer],
    })) });
    relay.row("stream").set({ manual:"none",coverage:"observed",observedCount:120,attentionCount:120 });
    relay.row("solo").set({ manual:"none",coverage:"observed",row:{markedCount:1} });
    update({});
  },read);
  assert.equal(await p.getByRole("img",{name:"120 items need you"}).textContent(),"99+");
  await p.evaluate(() => focusMode(true));
  assert.equal(await p.locator("aside .csw-dot").count(),1);
  await p.locator("aside button").nth(2).focus();
  await p.keyboard.press("Control+Shift+d");
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("ArrowDown");
  await p.evaluate(() => relay.row("solo").set({manual:"none",coverage:"observed",observedCount:0}));
  assert.equal(await p.locator(".csw-dot,.csw-count").count(),0);
  assert.equal(await p.locator(".csw-search:focus").count(),1);
  const selected = p.locator('[role=option][aria-selected=true]');
  assert.match(await selected.getAttribute("aria-label"),/Fieldwork/);
  assert.doesNotMatch(await selected.getAttribute("aria-label"),/unread/);
  await p.keyboard.press("Escape");
  assert.equal(await p.locator("aside button").nth(2).evaluate(n => n === document.activeElement),true);
  await p.evaluate(() => focusMode(false));
  assert.equal(await p.locator("aside .csw-count").textContent(),"99+");
});

test("wrong origin, incomplete and rejected sessions do not break switching", async t => {
  const p = await open(t,false,true);
  await p.evaluate(read => {
    retain(1,{...read,dm:1}).origin = data.memberships[0].id;
    delete retain(2,{...read,dm:1}).session.live;
    window.broken = retain(3,{...read,dm:1});
    broken.session.relayActivity.subscribe = () => { throw Error("session closed"); };
    update({});
  },read);
  assert.equal(await p.locator(".csw-dot").count(),0);
  assert.equal(await p.evaluate(() => broken.subscribers.size),0);
  await p.locator(".csw-tiles button").nth(2).click();
  assert.equal(await p.evaluate(() => data.selected), "https://fieldwork.example.org");
});
