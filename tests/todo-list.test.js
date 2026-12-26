import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const source = readFileSync("plugins/todo-list/plugin.js", "utf8");
const fixture = buildSync({ entryPoints: ["tests/todo-fixture.js"], bundle: true, write: false }).outputFiles[0].text;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

async function pageFor(t, options) {
  const page = await browser.newPage(options);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(3000);
  await page.route("**/*", route => route.fulfill({ contentType: "text/html",
    body: "<!doctype html><meta charset=utf-8><nav data-badge></nav><main></main>" }));
  await page.goto("https://example.org/");
  await page.addScriptTag({ content: fixture });
  await page.evaluate(async code => {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    const plugin = await import(url);
    URL.revokeObjectURL(url);
    window.load = () => plugin.apply(ctx);
    load();
  }, source);
  return page;
}

test("activation and empty page", async t => {
  const p = await pageFor(t);
  assert.deepEqual(await p.evaluate(() => [
    pages.map(({ id, primary }) => [id, primary]), Object.keys(tools).sort(),
    Object.values(tools).every(tool => tool.inputSchema.additionalProperties === false),
    instructions.length, instructions[0].id, new Blob([instructions[0].text]).size <= 700,
  ]), [[["main", true]], ["todo_list_add", "todo_list_list"], true, 1, "todo-list", true]);
  assert.equal(await p.evaluate(() => typeof pages[0].badge), "function");
  assert.equal(await p.locator("nav").innerHTML(), "");
  await p.getByText("No to-dos yet").waitFor();
});

test("add stores only the request and message coordinates", async t => {
  const p = await pageFor(t);
  const result = await p.evaluate(() => add(" Review proof "));
  assert.equal(result.status, "added");
  assert.equal(result.title, "Review proof");
  assert.deepEqual(await p.evaluate(() => Object.keys(store().items[0]).sort()),
    ["channelId", "completed", "createdAt", "id", "messageId", "title"]);
  await p.getByText("Review proof", { exact: true }).waitFor();
  assert.equal(await p.getByRole("link").getAttribute("href"), result.link);
});

test("single line, code points and exact arguments", async t => {
  const p = await pageFor(t);
  for (const title of ["", " ", "x".repeat(61), "a\nb", "a\u0001", 1,
    "\u200b", "a\u200fb", "\u202eproof", "\u2060", "\u2065", "\u206f", "\ufeffProof", "\ufe0f", "\u2800"])
    await assert.rejects(p.evaluate(value => add(value), title), /Title must be one line/);
  await assert.rejects(p.evaluate(() => tools.todo_list_add.call(client, context, { title: "a" })), /Invalid to-do arguments/);
  await assert.rejects(p.evaluate(() => tools.todo_list_add.call(client, context,
    { wrong: "a", message_id: first })), /Invalid to-do arguments/);
  await assert.rejects(p.evaluate(() => tools.todo_list_add.call(client, context,
    { title: "a", message_id: first, channel_id: room })), /Invalid to-do arguments/);
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  await p.evaluate(() => add("x".repeat(60)));
  await p.evaluate(() => add("🌱".repeat(60), second));
});

test("exact target and revision verification", async t => {
  const p = await pageFor(t);
  await assert.rejects(p.evaluate(() => add("Proof", "bad")), /Invalid to-do arguments/);
  for (const patch of [{ target: { channelId: "elsewhere" } }, { targetStatus: "loading" },
    { target: { delivery: "pending" } }, { event: { tags: [["h", "elsewhere"]] } },
    { event: { kind: 40003 } }, { target: { editId: "c".repeat(64) } }, { missing: true }]) {
    await assert.rejects(p.evaluate(value => {
      register(room, first);
      const message = messages.get(first);
      if (value.missing) delete client.effectiveEdit;
      if (value.targetStatus) message.targetStatus = value.targetStatus;
      Object.assign(message.target, value.target);
      Object.assign(message.event, value.event);
      return add();
    }, patch), patch.missing ? /Buzz cannot verify this message/ :
      patch.event || patch.target?.editId ? /Could not verify the current message revision/ : /Message unavailable/);
  }
  assert.deepEqual(await p.evaluate(() => [localStorage.length, views]), [0, 0]);
});

test("context, identity, membership and recheck after refresh", async t => {
  const p = await pageFor(t);
  for (const [patch, error] of [
    [{ context: {} }, /Ask in a Buzz channel or thread/],
    [{ client: { owner: "other" }, channel: { members: ["owner", "agent", "other"] } }, /connected community/],
    [{ client: { communityOrigin: "other" } }, /connected community/],
    [{ client: { pubkey: "owner" } }, /connected community/],
    [{ client: { pubkey: " " } }, /connected community/],
    [{ client: { owner: "" } }, /connected community/],
    [{ client: { communityOrigin: "" } }, /connected community/],
    [{ channel: { cached: true } }, /Channel access is unconfirmed/],
    [{ channel: { members: ["owner"] } }, /need access to the channel/],
    [{ channel: { viewerMembership: { pubkey: "owner", joined: false } } }, /need access to the channel/],
  ]) {
    await assert.rejects(p.evaluate(value => {
      register(room, first);
      Object.assign(channels.get(room), value.channel);
      return tools.todo_list_add.call({ ...client, ...value.client }, value.context ?? context,
        { title: "Proof", message_id: first });
    }, patch), error);
  }
  await assert.rejects(p.evaluate(() => {
    register(room, first);
    const pending = add();
    channels.get(room).pending = true;
    return pending;
  }), /Channel access is unconfirmed/);
  await assert.rejects(p.evaluate(() => {
    register(room, first);
    const pending = add();
    relay.viewer = "other";
    return pending;
  }), /connected community/);
  assert.equal(await p.evaluate(() => localStorage.length), 0);
});

test("background agent tools leave the selected list and badge alone until switching", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => {
    selectCommunity(other);
    showAction({ ...messages.get(first).target, content: "Selected" }, other.session);
  });
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByRole("link", { name: "Selected" }).waitFor();
  const result = await p.evaluate(async () => {
    const key = "bostonaholic.todo-list.store.v1:" + JSON.stringify([other.viewer, other.origin]);
    const original = localStorage.getItem(key);
    let updates = 0;
    const stop = actions[0].subscribe(() => updates++);
    const before = await list();
    const results = await Promise.all([add("Background"), add("Notes", second)]);
    const titles = (await list()).map(item => item.title).sort();
    stop();
    return [before, results.map(item => item.status), titles, updates, localStorage.length, localStorage.getItem(key) === original];
  });
  assert.deepEqual(result, [[], ["added", "added"], ["Background", "Notes"], 0, 2, true]);
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Selected"]);
  assert.equal(await p.locator("nav").textContent(), "1");
  await p.evaluate(() => selectCommunity(relay));
  await p.getByRole("link", { name: "Background" }).waitFor();
  assert.deepEqual((await p.getByRole("link").allTextContents()).sort(), ["Background", "Notes"]);
  assert.equal(await p.locator("nav").textContent(), "2");
});

test("agent tools work from Personal space and show the badge on return", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => selectCommunity(null));
  assert.deepEqual(await p.evaluate(async () => {
    await add();
    return (await list()).map(item => item.title);
  }), ["Review proof"]);
  assert.equal(await p.locator("nav").innerHTML(), "");
  assert.equal(await p.getByRole("link").count(), 0);
  await p.evaluate(() => selectCommunity(relay));
  await p.getByRole("link", { name: "Review proof" }).waitFor();
  assert.equal(await p.locator("nav").textContent(), "1");
});

test("switching between other communities keeps a background message read open", async t => {
  const p = await pageFor(t);
  const result = await p.evaluate(async () => {
    selectCommunity(other);
    window.refreshGate = Promise.withResolvers();
    const pending = add();
    selectCommunity(third);
    const during = views;
    refreshGate.resolve();
    return [during, (await pending).status, views, (await list()).map(item => item.title)];
  });
  assert.deepEqual(result, [1, "added", 0, ["Review proof"]]);
  assert.equal(await p.locator("nav").innerHTML(), "");
  await p.getByText("No to-dos yet").waitFor();
});

test("background adds reject a replaced or disconnected session after refresh", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => selectCommunity(other));
  for (const field of ["session", "scope", "status"]) {
    await assert.rejects(p.evaluate(key => {
      const original = relay[key];
      const pending = add();
      relay[key] = key === "session" ? { ...relay.session } : "disconnected";
      return pending.finally(() => { relay[key] = original; });
    }, field), /connected community/);
    assert.deepEqual(await p.evaluate(() => [views, localStorage.length]), [0, 0]);
  }
});

test("both tools reject missing, denied or mismatched retained sessions even when selected", async t => {
  const p = await pageFor(t);
  for (const patch of [null, "denied", { status: "connecting", cached: true }, { scope: "" },
    { session: null }, { viewer: "other" }, { origin: "https://example.net" }]) {
    await p.evaluate(value => {
      ctx.communityReader.retained = () => {
        if (value === "denied") throw Error("Denied origin");
        return value ? { ...relay, ...value } : undefined;
      };
    }, patch);
    await assert.rejects(p.evaluate(() => list()), /connected community/);
    await assert.rejects(p.evaluate(() => add()), /connected community/);
  }
  assert.deepEqual(await p.evaluate(() => [views, localStorage.length]), [0, 0]);
});

test("background tools check private channel access in the agent community", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => {
    other.session.channels = { get: id => ({ id, visibility: "public" }) };
    selectCommunity(other);
  });
  for (const [patch, error] of [[{ pending: true }, /unconfirmed/], [{ members: ["owner"] }, /need access/]]) {
    await p.evaluate(value => { register(room, first); Object.assign(channels.get(room), value); }, patch);
    await assert.rejects(p.evaluate(() => list()), error);
    await assert.rejects(p.evaluate(() => add()), error);
  }
  assert.deepEqual(await p.evaluate(() => [views, localStorage.length]), [0, 0]);
});

test("Global combines joined lists in Personal space and preserves each store on toggle", async t => {
  const p = await pageFor(t);
  assert.deepEqual(await p.evaluate(async () => {
    await add("Studio task");
    selectCommunity(other);
    showSettings();
    return settings.map(({ id, title, group }) => [id, title, group]);
  }), [["todo-list", "To-Do List", "App"]]);
  const local = p.getByRole("radio", { name: "Per-community" });
  assert.equal(await local.isChecked(), true);
  await p.getByRole("radio", { name: "Global" }).check();
  await p.getByText("Studio task").waitFor();
  await p.evaluate(() => showAction({ ...messages.get(first).target, content: "Field task" }, other.session));
  await p.getByRole("button", { name: "Add", exact: true }).click();
  assert.equal(await p.evaluate(() => actions[0].matches(messages.get(first).target, other.session)), false);
  await p.evaluate(() => selectCommunity(null));
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Field task", "Studio task"]);
  assert.deepEqual(await p.locator("li small").allTextContents(), ["Field", "Studio"]);
  assert.equal(await p.locator("nav").textContent(), "2");
  assert.deepEqual(await p.evaluate(async () => (await list()).map(i => [i.community, i.title, i.completed])),
    [["Field", "Field task", false], ["Studio", "Studio task", false]]);
  await p.getByRole("link", { name: "Field task" }).click();
  assert.deepEqual(await p.evaluate(() => opened[0].scope), { viewer: "owner", communityOrigin: "https://example.net" });
  await p.getByRole("checkbox", { name: "Done: Field task" }).check();
  assert.equal(await p.locator("nav").textContent(), "1");
  const original = await p.evaluate(() => {
    window.buckets = () => [relay, other].map(c =>
      localStorage.getItem("bostonaholic.todo-list.store.v1:" + JSON.stringify([c.viewer, c.origin])));
    return buckets();
  });
  assert.deepEqual(original.map(raw => JSON.parse(raw).items[0].completed), [false, true]);
  await local.check();
  assert.equal(await p.locator("nav").textContent(), "");
  assert.deepEqual(await p.evaluate(async () => (await list()).map(i => i.title)), ["Studio task"]);
  await p.evaluate(() => selectCommunity(other));
  await expandDone(p);
  await p.getByRole("link", { name: "Field task" }).waitFor();
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Field task"]);
  assert.deepEqual(await p.evaluate(() => buckets()), original);
  await p.getByRole("radio", { name: "Global" }).check();
  await expandDone(p);
  assert.equal(await p.locator(".btl-done small").textContent(), "Field");
  await p.evaluate(() => selectCommunity(null));
  await expandDone(p);
  await p.getByRole("checkbox", { name: "Done: Field task" }).uncheck();
  assert.equal(await p.locator("nav").textContent(), "2");
  await p.getByRole("button", { name: "Remove: Studio task" }).click();
  assert.deepEqual(await p.evaluate(() => buckets().map(raw => JSON.parse(raw).items.map(i => i.title))),
    [[], ["Field task"]]);
  assert.deepEqual(await p.evaluate(() => {
    selectCommunity(null);
    memberships.splice(1, 1);
    return list();
  }), []);
});

test("Global updates on background adds, storage events, membership and account changes", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => {
    selectCommunity(other);
    memberships[0].id = "wss://" + location.hostname.toUpperCase() + "./";
    memberships.push({ id: relay.origin, name: "Studio" });
    showSettings();
  });
  await p.getByRole("radio", { name: "Global" }).check();
  const added = await p.evaluate(() => add());
  await p.getByRole("link", { name: added.title }).waitFor();
  assert.equal(await p.locator("nav").textContent(), "1");
  await p.evaluate(() => {
    selectCommunity(null);
    memberships.pop();
    communityListeners.forEach(fn => fn());
    return add("Second", second);
  });
  await p.getByRole("link", { name: "Second" }).waitFor();
  assert.equal(await p.locator("nav").textContent(), "2");
  assert.equal(await p.evaluate(async () => (await list())[1].link), added.link);
  await p.evaluate(() => {
    const key = "bostonaholic.todo-list.store.v1:" + JSON.stringify([relay.viewer, relay.origin]);
    const data = JSON.parse(localStorage.getItem(key));
    data.items[0].title = "Other window";
    localStorage.setItem(key, JSON.stringify(data));
    dispatchEvent(new StorageEvent("storage", { key }));
  });
  await p.getByRole("link", { name: "Other window" }).waitFor();
  await p.evaluate(() => {
    memberships.shift();
    communityListeners.forEach(fn => fn());
  });
  await p.getByText("No to-dos yet").waitFor();
  await assert.rejects(p.evaluate(() => list()), /connected community/);
  await assert.rejects(p.evaluate(() => add()), /connected community/);
  await p.evaluate(() => { relay.viewer = "another"; communityListeners.forEach(fn => fn()); });
  assert.equal(await p.getByRole("radio", { name: "Per-community" }).isChecked(), true);
  assert.equal(await p.evaluate(() => { unload(); return communityListeners.size; }), 0);
});

test("Global survives reload with host controls and rechecks membership before editing", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    unload();
    ctx.reflect.get = name => name === "ui" ? hostUI : undefined;
    load();
    showSettings();
  });
  const scope = p.getByRole("radiogroup", { name: "To-do list scope" });
  assert.match(await scope.innerText(), /private channels/);
  await scope.getByRole("radio", { name: /Global/ }).check();
  await p.evaluate(() => {
    unload();
    selectCommunity(null);
    memberships[0].id = "studio";
    load();
    showSettings();
  });
  assert.equal(await scope.getByRole("radio", { name: /Global/ }).isChecked(), true);
  await p.getByText("Review proof").waitFor();
  assert.equal(await p.evaluate(() => {
    const key = "bostonaholic.todo-list.store.v1:" + JSON.stringify([relay.viewer, relay.origin]);
    memberships.shift();
    document.querySelector('li button[aria-label^="Remove:"]').click();
    document.querySelector("li a").click();
    return !opened.length && JSON.parse(localStorage.getItem(key)).items.length === 1;
  }), true);
});

test("Global drops a removed community even while its selected relay is ready", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => {
    selectCommunity(other);
    showSettings();
    showAction({ ...messages.get(first).target, content: "Field task" }, other.session);
  });
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByRole("radio", { name: "Global" }).check();
  await p.locator("li small").waitFor();
  assert.deepEqual(await p.evaluate(async () => {
    const key = "bostonaholic.todo-list.store.v1:" + JSON.stringify([other.viewer, other.origin]);
    const original = localStorage.getItem(key);
    memberships.splice(1, 1);
    const items = await list();
    document.querySelector("li a").click();
    document.querySelector('li button[aria-label^="Remove:"]').click();
    communityListeners.forEach(fn => fn());
    return [ctx.relay.snapshot().status, items, opened.length, localStorage.getItem(key) === original,
      actions[0].matches(messages.get(second).target, other.session)];
  }), ["ready", [], 0, true, false]);
  await p.getByText("No to-dos yet").waitFor();
  assert.equal(await p.locator("nav").textContent(), "");
  assert.deepEqual(await p.evaluate(() => {
    other.origin = "relay-author";
    notifyRelay();
    return list();
  }), []);
  await p.getByRole("radio", { name: "Per-community" }).check();
  assert.equal(await p.getByRole("link").count(), 0);
});

test("a loading community reader blocks the page, setting and tools even with a viewer", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => { await add(); showSettings(); });
  await p.getByRole("radio", { name: "Global" }).check();
  await p.getByRole("link").waitFor();
  await p.evaluate(() => {
    const snapshot = ctx.communityReader.snapshot();
    ctx.communityReader.snapshot = () => ({ ...snapshot, status: "loading" });
    communityListeners.forEach(fn => fn());
  });
  await p.getByRole("status").waitFor();
  assert.equal(await p.getByRole("radio").count(), 0);
  assert.equal(await p.getByRole("link").count(), 0);
  assert.equal(await p.locator("nav").textContent(), "");
  await assert.rejects(p.evaluate(() => list()), /connected community/);
  await assert.rejects(p.evaluate(() => add("Blocked", second)), /connected community/);
});

test("stale settings cannot opt the previous viewer into Global before notification", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => { showSettings(); relay.viewer = "another"; });
  const global = p.getByRole("radio", { name: "Global" });
  assert.match(await global.evaluate(el => document.getElementById(el.getAttribute("aria-describedby")).textContent),
    /private channels/);
  await global.click();
  assert.equal(await p.evaluate(() => localStorage.length), 0);
});

test("stale Global rows cannot open or change items after opt-out before the storage event", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => { await add(); selectCommunity(other); showSettings(); });
  await p.getByRole("radio", { name: "Global" }).check();
  await p.getByRole("link").waitFor();
  assert.deepEqual(await p.evaluate(() => {
    const key = "bostonaholic.todo-list.store.v1:" + JSON.stringify([relay.viewer, relay.origin]);
    const original = localStorage.getItem(key);
    localStorage.setItem("bostonaholic.todo-list.settings.v1:" + JSON.stringify(relay.viewer),
      JSON.stringify({ scope: "community" }));
    document.querySelector("li a").click();
    document.querySelector('li button[aria-label^="Remove:"]').click();
    return [opened.length, localStorage.getItem(key) === original];
  }), [0, true]);
});

test("Global checks the invoking channel and malformed or failed settings stay private", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    selectCommunity(other);
    showSettings();
    window.pref = "bostonaholic.todo-list.settings.v1:" + JSON.stringify(client.owner);
    window.setPref = value => {
      localStorage.setItem(pref, value);
      dispatchEvent(new StorageEvent("storage", { key: pref }));
    };
    setPref(JSON.stringify({ scope: "global" }));
    channels.get(room).members = ["owner"];
  });
  await p.getByText("Review proof").waitFor();
  await assert.rejects(p.evaluate(() => list()), /need access/);
  await assert.rejects(p.evaluate(() => add("Denied", second)), /need access/);
  for (const raw of ["{", "null", '{"scope":"invalid"}', '{"scope":"global","unknown":true}']) {
    await p.evaluate(value => setPref(value), raw);
    await p.getByText("No to-dos yet").waitFor();
    assert.equal(await p.getByRole("radio", { name: "Per-community" }).isChecked(), true);
  }
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw Error("full"); }; });
  await p.getByRole("radio", { name: "Global" }).click();
  await p.getByRole("alert").waitFor();
  assert.equal(await p.getByRole("radio", { name: "Per-community" }).isChecked(), true);
});

test("dedupe open items only", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  const duplicate = await p.evaluate(() => add("New title"));
  assert.equal(duplicate.status, "existing");
  assert.equal(duplicate.title, "Review proof");
  assert.equal(await p.evaluate(() => store().items.length), 1);
  await p.getByRole("checkbox").check();
  assert.equal((await p.evaluate(() => add())).status, "added");
});

test("thread comes from verified reply only", async t => {
  const p = await pageFor(t);
  const result = await p.evaluate(async () => {
    messages.get(first).target.threadRootId = second;
    messages.get(second).target.threadRootId = second;
    const reply = await add();
    await add("Root", second);
    return [new URL(reply.link).searchParams.get("thread"), store().items.map(i => Object.hasOwn(i, "threadRootId"))];
  });
  assert.deepEqual(result, ["b".repeat(64), [false, true]]);
});

test("the title and row padding open the message while controls stay independent", async t => {
  const p = await pageFor(t);
  const item = await p.evaluate(() => add());
  const row = p.getByRole("listitem");
  assert.doesNotMatch(await row.innerText(), /Open message/);
  const title = row.getByRole("link", { name: item.title, exact: true });
  assert.equal(await title.getAttribute("href"), item.link);
  await title.click({ position: { x: 12, y: 10 } });
  assert.equal(await p.evaluate(() => opened.length), 1);
  await row.click({ position: { x: 4, y: 4 } });
  assert.deepEqual(await p.evaluate(() => opened.map(target => target.messageId)), ["a".repeat(64), "a".repeat(64)]);
  await row.getByRole("checkbox").check();
  assert.equal(await title.evaluate(el => getComputedStyle(el).textDecorationLine), "line-through");
  await row.getByRole("button", { name: /^Remove:/ }).click();
  assert.deepEqual(await p.evaluate(() => [opened.length, store().items.length]), [2, 0]);
});

test("row supports keyboard navigation and separate touch targets", async t => {
  const p = await pageFor(t, { hasTouch: true, viewport: { width: 320, height: 568 } });
  await p.evaluate(() => add());
  for (const target of ["label", "a", 'button[aria-label^="Edit:"]', 'button[aria-label^="Remove:"]']) {
    const box = await p.locator("li " + target).boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, target);
    await p.keyboard.press("Tab");
    assert.equal(await p.locator("li " + target).evaluate(el => el.contains(document.activeElement)), true);
    assert.equal(await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "solid");
    if (target === "a") await p.keyboard.press("Enter");
  }
  assert.equal(await p.evaluate(() => opened.length), 1);
  await p.locator("li label").tap({ position: { x: 4, y: 4 } });
  assert.equal(await p.getByRole("checkbox").isChecked(), true);
  await p.getByRole("button", { name: /^Remove:/ }).tap();
  assert.deepEqual(await p.evaluate(() => [opened.length, store().items.length]), [1, 0]);
});

test("owner check, uncheck, navigation, failure and removal focus", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  for (const value of [true, false]) {
    await p.getByRole("checkbox").setChecked(value);
    assert.equal(await p.evaluate(() => store().items[0].completed), value);
  }
  await p.getByRole("link").click();
  assert.deepEqual(await p.evaluate(() => opened[0]), { version: 1, kind: "conversation",
    scope: { viewer: "owner", communityOrigin: "https://example.org" }, channelId: "studio", messageId: "a".repeat(64) });
  await p.evaluate(() => { ctx.navigation.open = async () => ({ status: "failed" }); });
  await p.getByRole("link").click();
  await p.locator("li [role=alert]").waitFor();
  await p.evaluate(() => add("Notes", second));
  await p.getByRole("button", { name: /^Remove:/ }).first().click();
  assert.equal(await p.evaluate(() => document.activeElement.type), "checkbox");
  await p.getByRole("button", { name: /^Remove:/ }).click();
  assert.deepEqual(await p.evaluate(() => [store().items, document.activeElement.tagName]), [[], "H1"]);
});

test("list reflects completion, newest first, and drops inaccessible channels", async t => {
  const p = await pageFor(t);
  const proof = await p.evaluate(() => add());
  await p.getByRole("checkbox").check();
  const notes = await p.evaluate(() => {
    context.channel = "private";
    register(context.channel, second);
    return add("Notes", second);
  });
  assert.deepEqual(await p.evaluate(() => list()), [
    { title: "Notes", completed: false, link: notes.link }, { title: "Review proof", completed: true, link: proof.link },
  ]);
  assert.deepEqual(await p.evaluate(() => {
    context.channel = room;
    channels.get("private").members = ["owner"];
    return list();
  }), [{ title: "Review proof", completed: true, link: proof.link }]);
});

test("viewer and origin isolation", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  for (const field of ["viewer", "origin"]) {
    await p.evaluate(key => { relay[key] = "other"; notifyRelay(); }, field);
    await p.getByText("No to-dos yet").waitFor();
    assert.equal(await p.locator("nav").innerHTML(), "");
    await p.evaluate(key => { relay[key] = key === "origin" ? location.origin : "owner"; notifyRelay(); }, field);
    await p.getByRole("checkbox").waitFor();
    assert.equal(await p.locator("nav").textContent(), "1");
  }
});

test("unload closes active views and invalidates retained tools, reload restores items", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    selectCommunity(other);
    window.old = tools.todo_list_list;
    window.refreshGate = Promise.withResolvers();
    window.pending = add("Notes", second);
  });
  assert.equal(await p.evaluate(() => views), 1);
  assert.equal(await p.evaluate(() => { unload(); return views; }), 0);
  await assert.rejects(p.evaluate(() => {
    refreshGate.resolve();
    return pending;
  }), /connected community/);
  assert.deepEqual(await p.evaluate(() => store().items.map(i => i.title)), ["Review proof"]);
  assert.deepEqual(await p.evaluate(() => [views, listeners.size, Object.keys(tools).length,
    instructions.length, document.querySelectorAll("style").length]), [0, 0, 0, 0, 0]);
  await p.evaluate(() => { selectCommunity(relay); load(); });
  await assert.rejects(p.evaluate(() => old.call(client, context, {})), /connected community/);
  await p.getByText("Review proof").waitFor();
});

test("unreadable store, quota and capacity do not destroy records", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    window.key = localStorage.key(0);
    window.original = localStorage.getItem(key);
    localStorage.setItem(key, "{");
    notifyRelay();
  });
  await p.getByRole("alert").waitFor();
  await assert.rejects(p.evaluate(() => add()));
  assert.equal(await p.evaluate(() => localStorage.getItem(key)), "{");
  await p.evaluate(() => { localStorage.setItem(key, original); });
  await p.getByText("Retry").click();
  await p.getByRole("checkbox").waitFor();
  await assert.rejects(p.evaluate(() => {
    window.write = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    return add("Notes", second);
  }), /full/);
  assert.equal(await p.evaluate(() => localStorage.getItem(key) === original), true);
  await assert.rejects(p.evaluate(() => {
    Storage.prototype.setItem = write;
    const data = store();
    data.items = Array.from({ length: 500 }, () => ({ ...data.items[0], id: crypto.randomUUID(), completed: true }));
    localStorage.setItem(key, JSON.stringify(data));
    return add("Notes", second);
  }), /list is full/);
  assert.equal(await p.evaluate(() => store().items.length), 500);
});

test("markup stays text at compact and desktop widths", async t => {
  const p = await pageFor(t);
  const title = "<img src=x>" + "a".repeat(49);
  await p.evaluate(value => add(value), title);
  await p.getByText(title, { exact: true }).waitFor();
  assert.equal(await p.locator("img").count(), 0);
  for (const width of [320, 1280]) {
    await p.setViewportSize({ width, height: 568 });
    for (const colorScheme of ["light", "dark"]) {
      await p.emulateMedia({ colorScheme });
      assert.equal(await p.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth), true);
    }
  }
});

test("other window events update the page and tools read before event delivery", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    window.replaceTitle = title => {
      const data = store();
      data.items[0].title = title;
      localStorage.setItem(localStorage.key(0), JSON.stringify(data));
    };
    replaceTitle("Other window");
    dispatchEvent(new StorageEvent("storage", { key: localStorage.key(0) }));
  });
  await p.getByText("Other window").waitFor();
  await p.evaluate(() => { replaceTitle("Latest"); return add("Notes", second); });
  assert.deepEqual(await p.evaluate(() => store().items.map(i => i.title)), ["Notes", "Latest"]);
});

test("abort releases the exact view immediately and prevents writes", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => {
    window.refreshGate = Promise.withResolvers();
    selectCommunity(other);
    window.controller = new AbortController();
    client.signal = controller.signal;
    window.pending = add();
  });
  assert.equal(await p.evaluate(() => views), 1);
  assert.equal(await p.evaluate(() => { controller.abort(); return views; }), 0);
  await assert.rejects(p.evaluate(() => {
    refreshGate.resolve();
    return pending;
  }), /abort/i);
  assert.deepEqual(await p.evaluate(() => [views, localStorage.length]), [0, 0]);
});

test("stale owner actions cannot modify the previous account before relay notification", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  await p.getByRole("checkbox").waitFor();
  assert.equal(await p.evaluate(() => {
    const raw = localStorage.getItem(localStorage.key(0));
    relay.viewer = "other";
    document.querySelector("input").click();
    document.querySelector('li button[aria-label^="Remove:"]').click();
    return localStorage.getItem(localStorage.key(0)) === raw;
  }), true);
});

// Fixed synthetic snapshots of ca367e5 and e8f6904/93c087a. Never generate these with the current writer.
const studioKey = 'bostonaholic.todo-list.store.v1:["owner","https://example.org"]';
const fieldKey = 'bostonaholic.todo-list.store.v1:["owner","https://example.net"]';
const scopeKey = 'bostonaholic.todo-list.settings.v1:"owner"';
const studioV1 = '{"version":1,"items":[{"id":"11111111-1111-4111-8111-111111111111","title":"Check proof","channelId":"studio","messageId":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","completed":false,"createdAt":1700000000000,"threadRootId":"cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}]}';
const fieldV1 = '{"version":1,"items":[{"id":"22222222-2222-4222-8222-222222222222","title":"Check layout","channelId":"studio","messageId":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","completed":true,"createdAt":1700000001000}]}';

async function upgrade(p, entries) {
  await p.evaluate(values => {
    unload();
    for (const [key, raw] of Object.entries(values)) localStorage.setItem(key, raw);
    load();
  }, entries);
}

test("frozen v1 stores and Global settings survive disposal and reactivation without writes", async t => {
  const p = await pageFor(t);
  for (const global of [false, true]) {
    const entries = { [studioKey]: studioV1 };
    if (global) {
      entries[fieldKey] = fieldV1;
      entries[scopeKey] = '{"scope":"global"}';
    }
    await upgrade(p, entries);
    assert.deepEqual(await p.evaluate(() => {
      const methods = ["setItem", "removeItem", "clear"];
      const writes = [];
      const saved = methods.map(name => Storage.prototype[name]);
      methods.forEach(name => { Storage.prototype[name] = () => writes.push(name); });
      unload();
      load();
      methods.forEach((name, i) => { Storage.prototype[name] = saved[i]; });
      return [writes, { ...localStorage }];
    }), [[], entries]);
    if (global) await expandDone(p);
    assert.deepEqual(await p.getByRole("link").allTextContents(), global ? ["Check proof", "Check layout"] : ["Check proof"]);
    assert.deepEqual(await p.evaluate(() => list()), [
      ...(global ? [{ title: "Check layout", completed: true, community: "Field",
        link: "buzz://message?" + new URLSearchParams({ channel: "studio" }) + "&id=" + "b".repeat(64) }] : []),
      { title: "Check proof", completed: false, ...(global && { community: "Studio" }),
        link: "buzz://message?" + new URLSearchParams({ channel: "studio" }) + "&id=" + "a".repeat(64) + "&thread=" + "c".repeat(64) },
    ]);
  }
});

test("v1 extras survive add, edit, toggle and remove but cannot supply host identity", async t => {
  const p = await pageFor(t);
  const data = JSON.parse(studioV1);
  data.layout = { order: [1, null, "next"] };
  const item = data.items[0];
  Object.assign(item, { extra: true, flags: { review: false }, origin: "https://example.net", community: "Spoof" });
  await upgrade(p, { [studioKey]: JSON.stringify(data), [fieldKey]: fieldV1 });
  assert.equal(await p.locator("li small").count(), 0);
  await p.getByRole("link", { name: "Check proof" }).click();
  assert.equal(await p.evaluate(() => opened[0].scope.communityOrigin), "https://example.org");
  assert.deepEqual(await p.evaluate(async () => Object.keys((await list())[0]).sort()), ["completed", "link", "title"]);
  assert.equal(await p.evaluate(async () => (await add()).status), "existing");
  const read = () => p.evaluate(key => JSON.parse(localStorage.getItem(key)), studioKey);
  await p.evaluate(() => add("Notes", second));
  data.items.unshift((await read()).items[0]);
  assert.deepEqual(await read(), data);
  await p.getByRole("button", { name: "Edit: Check proof" }).click();
  await p.getByRole("textbox").fill("Edited");
  await p.keyboard.press("Enter");
  item.title = "Edited";
  assert.deepEqual(await read(), data);
  await p.evaluate(() => showSettings());
  await p.getByRole("radio", { name: "Global" }).check();
  assert.equal(await p.evaluate(async () => (await list()).find(i => i.title === "Edited").community), "Studio");
  await p.getByRole("checkbox", { name: "Done: Edited" }).check();
  item.completed = true;
  assert.deepEqual(await read(), data);
  await p.getByRole("button", { name: "Remove: Notes" }).click();
  data.items.shift();
  assert.deepEqual(await read(), data);
  assert.equal(await p.evaluate(key => localStorage.getItem(key), fieldKey), fieldV1);
});

test("prototype keys at any level, corrupt JSON and future versions block writes", async t => {
  const p = await pageFor(t);
  const cases = ["{", studioV1.replace('"version":1', '"version":2')];
  for (const key of ["__proto__", "constructor", "prototype"]) {
    const dangerous = { [key]: { polluted: true } };
    const data = JSON.parse(studioV1);
    cases.push(JSON.stringify({ ...data, ...dangerous }), JSON.stringify({ ...data, items: [{ ...data.items[0], ...dangerous }] }),
      JSON.stringify({ ...data, tags: [dangerous] }));
  }
  for (const raw of cases) {
    await upgrade(p, { [studioKey]: raw });
    await p.getByRole("alert").waitFor();
    await assert.rejects(p.evaluate(() => add("Notes", second)), /Can't read/);
    assert.deepEqual(await p.evaluate(() => [{ ...localStorage }, ({}).polluted]), [{ [studioKey]: raw }, undefined]);
  }
});

test("malformed records leave valid rows visible and block destructive rewrites", async t => {
  const p = await pageFor(t);
  const data = JSON.parse(studioV1);
  data.items.unshift(null, { ...JSON.parse(fieldV1).items[0], title: "\n" });
  const raw = JSON.stringify(data);
  await upgrade(p, { [studioKey]: raw });
  await p.getByRole("alert").waitFor();
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof"]);
  await p.getByRole("button", { name: "Remove: Check proof" }).click();
  await assert.rejects(p.evaluate(() => add("Notes", second)), /Can't read/);
  assert.equal(await p.evaluate(key => localStorage.getItem(key), studioKey), raw);
});

test("partial damage during Edit keeps the draft until the store is readable again", async t => {
  const p = await pageFor(t);
  const data = JSON.parse(studioV1);
  data.items.push({ ...JSON.parse(fieldV1).items[0], completed: false });
  const original = JSON.stringify(data);
  await upgrade(p, { [studioKey]: original });
  await p.getByRole("button", { name: "Edit: Check proof" }).click();
  await p.getByRole("textbox").fill("Draft");
  data.items[0].title = "";
  const damaged = JSON.stringify(data);
  await p.evaluate(({ key, raw }) => {
    localStorage.setItem(key, raw);
    dispatchEvent(new StorageEvent("storage", { key }));
  }, { key: studioKey, raw: damaged });
  await p.getByText("Can't read the full to-do list", { exact: false }).waitFor({ state: "attached" });
  assert.equal(await p.getByText("This to-do was removed.").count(), 0);
  assert.equal(await p.getByRole("textbox").inputValue(), "Draft");
  await p.getByRole("button", { name: "Save" }).click();
  assert.match(await p.getByRole("dialog").getByRole("alert").innerText(), /Can't read/);
  assert.equal(await p.evaluate(key => localStorage.getItem(key), studioKey), damaged);
  await p.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: studioKey, raw: original });
  await p.getByRole("button", { name: "Save" }).click();
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check layout", "Draft"]);
});

test("the 500-item limit spans legacy and canonical keys through the final write", async t => {
  const p = await pageFor(t);
  const alias = studioKey.replace("example.org", "Example.ORG./");
  const item = JSON.parse(fieldV1).items[0];
  const rows = () => Array.from({ length: 250 }, () => ({ ...item, id: crypto.randomUUID() }));
  const legacy = rows();
  const full = { [studioKey]: JSON.stringify({ version: 1, items: rows() }),
    [alias]: JSON.stringify({ version: 1, items: legacy }) };
  await upgrade(p, full);
  await assert.rejects(p.evaluate(() => add()), /list is full/);
  await p.evaluate(() => showAction({ ...messages.get(first).target, content: "One more" }));
  await p.getByRole("button", { name: "Add", exact: true }).click();
  assert.match(await p.getByRole("dialog").getByRole("alert").innerText(), /list is full/);
  assert.deepEqual(await p.evaluate(() => ({ ...localStorage })), full);

  // Another window fills the last slot after the initial capacity check.
  await upgrade(p, { [alias]: JSON.stringify({ version: 1, items: legacy.slice(1) }) });
  await assert.rejects(p.evaluate(({ key, raw }) => {
    const generate = crypto.randomUUID.bind(crypto);
    crypto.randomUUID = () => {
      localStorage.setItem(key, raw);
      return generate();
    };
    return add();
  }, { key: alias, raw: full[alias] }), /list is full/);
  assert.deepEqual(await p.evaluate(() => ({ ...localStorage })), full);
});

test("canonical and legacy v1 keys share a list without copying rows or crossing accounts", async t => {
  const p = await pageFor(t);
  const socket = new URL("https://example.org");
  socket.protocol = "wss:";
  const alias = studioKey.replace("https://example.org", socket.protocol + "//EXAMPLE.org./");
  const unrelated = { [alias.replace("owner", "another")]: "{", [alias.replace("org.", "org:9443")]: "{" };
  await upgrade(p, { [studioKey]: studioV1, ...unrelated });
  for (const url of [socket.origin, "https://EXAMPLE.ORG/", "https://example.org.", "https://example.org"]) {
    await p.evaluate(value => { client.communityOrigin = relay.origin = value; notifyRelay(); }, url);
    assert.deepEqual(await p.evaluate(async () => (await list()).map(i => i.title)), ["Check proof"]);
    assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof"]);
  }
  await p.evaluate(({ key, raw }) => {
    localStorage.setItem(key, raw);
    dispatchEvent(new StorageEvent("storage", { key }));
  }, { key: alias, raw: fieldV1 });
  await expandDone(p);
  await p.getByRole("link", { name: "Check layout" }).waitFor();
  assert.deepEqual(await p.evaluate(() => ({ ...localStorage })), { [studioKey]: studioV1, [alias]: fieldV1, ...unrelated });
  await p.evaluate(() => showSettings());
  await p.getByRole("radio", { name: "Global" }).check();
  assert.deepEqual(await p.evaluate(url => {
    relay.origin = url;
    notifyRelay();
    return [first, second].map(id => actions[0].matches(messages.get(id).target, relay.session));
  }, socket.protocol + "//EXAMPLE.org./"), [false, true]);
  await p.evaluate(() => selectCommunity(null));
  await expandDone(p);
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof", "Check layout"]);
  await p.getByRole("checkbox", { name: "Done: Check layout" }).uncheck();
  assert.equal(await p.evaluate(key => JSON.parse(localStorage.getItem(key)).items[0].completed, alias), false);
  await p.getByRole("button", { name: "Remove: Check layout" }).click();
  await p.evaluate(() => { unload(); load(); });
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof"]);
  assert.equal(await p.evaluate(key => localStorage.getItem(key), studioKey), studioV1);
});

test("a legacy-only list accepts new rows under the canonical key and refuses conflicting IDs", async t => {
  const p = await pageFor(t);
  const alias = studioKey.replace("example.org", "Example.ORG./");
  await upgrade(p, { [alias]: studioV1 });
  await p.evaluate(() => { client.communityOrigin = relay.origin = "https://Example.org/"; notifyRelay(); });
  assert.equal(await p.evaluate(async () => (await add()).status), "existing");
  await p.evaluate(() => add("New", second));
  const values = await p.evaluate(() => ({ ...localStorage }));
  assert.deepEqual(Object.keys(values).sort(), [alias, studioKey].sort());
  assert.equal(values[alias], studioV1);
  assert.deepEqual(JSON.parse(values[studioKey]).items.map(i => i.title), ["New"]);
  await upgrade(p, { [studioKey]: studioV1 });
  await p.getByRole("alert").waitFor();
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof"]);
  await assert.rejects(p.evaluate(() => add("Another", second)), /Can't read/);
  assert.deepEqual(await p.evaluate(() => ({ ...localStorage })), { [alias]: studioV1, [studioKey]: studioV1 });
});

test("Global shows healthy communities alongside a future store without overwriting it", async t => {
  const p = await pageFor(t);
  const future = fieldV1.replace('"version":1', '"version":2');
  await upgrade(p, { [studioKey]: studioV1, [fieldKey]: future, [scopeKey]: '{"scope":"global"}' });
  await p.getByRole("alert").waitFor();
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Check proof"]);
  await assert.rejects(p.evaluate(() => list()), /Can't read/);
  await p.getByRole("checkbox").check();
  assert.equal(await p.evaluate(key => JSON.parse(localStorage.getItem(key)).items[0].completed, studioKey), true);
  assert.equal(await p.evaluate(key => localStorage.getItem(key), fieldKey), future);
});

test("Personal space explains Per-community mode until a community is selected", async t => {
  const p = await pageFor(t);
  await upgrade(p, { [studioKey]: studioV1 });
  await p.evaluate(() => selectCommunity(null));
  assert.match(await p.getByRole("status").innerText(), /Choose a community or switch to Global in Settings → To-Do List/);
  await p.evaluate(() => selectCommunity(relay));
  await p.getByRole("link", { name: "Check proof" }).waitFor();
});

test("invalid stored records block reads and writes without changing raw data", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  const item = await p.evaluate(() => store().items[0]);
  const cases = [
    { version: 2, items: [item] },
    { items: [{ ...item, title: " untrimmed" }] },
    { items: [{ ...item, messageId: "bad" }] },
    { items: [item, { ...item, messageId: "c".repeat(64) }] },
    { items: Array.from({ length: 501 }, () => ({ ...item, completed: true, id: crypto.randomUUID() })) },
  ];
  for (const data of cases) {
    const raw = JSON.stringify({ version: 1, ...data });
    await p.evaluate(value => {
      localStorage.setItem(localStorage.key(0), value);
      notifyRelay();
    }, raw);
    await p.getByRole("alert").waitFor();
    await assert.rejects(p.evaluate(() => add("Notes", second)), /Can't read the to-do list/);
    assert.equal(await p.evaluate(() => localStorage.getItem(localStorage.key(0))), raw);
    await p.evaluate(record => {
      localStorage.setItem(localStorage.key(0), JSON.stringify({ version: 1, items: [record] }));
    }, item);
    await p.getByText("Retry").click();
    await p.getByRole("checkbox").waitFor();
  }
});

test("fallback styles leave host button styling intact", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  assert.equal(await p.getByRole("button", { name: /^Remove:/ }).getAttribute("class"), "btl-button");
  await p.addStyleTag({ content: ".host { padding: 12px; font-size: 18px }" });
  await p.evaluate(() => {
    unload();
    ctx.reflect.get = () => ({
      Button: props => ctx.react.createElement("button", { className: "host", onClick: props.onClick,
        "aria-label": props["aria-label"] }, props.children),
    });
    load();
  });
  const remove = p.getByRole("button", { name: "Remove: Review proof" });
  assert.deepEqual(await remove.evaluate(el => [getComputedStyle(el).padding, getComputedStyle(el).fontSize]),
    ["12px", "18px"]);
  await remove.click();
  await p.getByText("No to-dos yet").waitFor();
});

test("badge tracks open items through add, check, uncheck and remove", async t => {
  const p = await pageFor(t);
  const nav = p.locator("nav");
  async function expectCount(count) {
    if (!count) return assert.equal(await nav.innerHTML(), "");
    const label = count === 1 ? "1 undone to-do" : "2 undone to-dos";
    const badge = nav.getByRole("img", { name: label, exact: true });
    assert.equal(await badge.textContent(), String(count));
    assert.equal(await badge.getAttribute("class"), "btl-badge");
    assert.equal(await nav.locator("[data-navigation-unread]").count(), 0);
  }
  await p.evaluate(() => add());
  await expectCount(1);
  await p.evaluate(() => add("Notes", second));
  await expectCount(2);
  const proof = p.getByRole("checkbox", { name: "Done: Review proof" });
  await proof.check();
  await expectCount(1);
  await p.getByRole("checkbox", { name: "Done: Notes" }).check();
  await expectCount(0);
  await proof.uncheck();
  await expectCount(1);
  await p.getByRole("button", { name: "Remove: Review proof" }).click();
  await expectCount(0);
});

test("badge clears during loading and on storage errors", async t => {
  const p = await pageFor(t);
  const nav = p.locator("nav");
  await p.evaluate(() => add());
  assert.equal(await nav.textContent(), "1");
  await p.evaluate(() => { relay.status = "loading"; notifyRelay(); });
  assert.equal(await nav.innerHTML(), "");
  await p.evaluate(() => { relay.status = "ready"; notifyRelay(); });
  assert.equal(await nav.textContent(), "1");
  await p.evaluate(() => {
    const key = localStorage.key(0);
    localStorage.setItem(key, "{");
    dispatchEvent(new StorageEvent("storage", { key }));
  });
  await p.getByRole("alert").waitFor();
  assert.equal(await nav.innerHTML(), "");
});

test("storage events update badge and only fallback display caps at 99", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    await add();
    window.resizeList = n => {
      const key = localStorage.key(0), data = store();
      data.items = Array.from({ length: n }, (_, i) => ({
        ...data.items[0], id: crypto.randomUUID(), messageId: i.toString(16).padStart(64, "0"),
      }));
      localStorage.setItem(key, JSON.stringify(data));
      dispatchEvent(new StorageEvent("storage", { key }));
    };
    resizeList(99);
  });
  assert.equal(await p.getByRole("img", { name: "99 undone to-dos" }).textContent(), "99");
  await p.evaluate(() => resizeList(101));
  assert.equal(await p.getByRole("img", { name: "101 undone to-dos" }).textContent(), "99+");
  await p.evaluate(() => {
    unload();
    ctx.reflect.get = () => ({
      CountBadge: props => ctx.react.createElement("output", null, JSON.stringify(props)),
    });
    load();
  });
  const output = p.locator("nav output");
  assert.deepEqual(JSON.parse(await output.textContent()), { count: 101, label: "101 undone to-dos" });
  await p.evaluate(() => resizeList(1));
  assert.deepEqual(JSON.parse(await output.textContent()), { count: 1, label: "1 undone to-do" });
  await p.evaluate(() => resizeList(0));
  assert.equal(await p.locator("nav").innerHTML(), "");
});

async function timedPage(t) {
  const p = await pageFor(t);
  await p.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
  await p.clock.pauseAt(new Date("2026-01-01T00:01:00Z"));
  await p.evaluate(() => add());
  return p;
}

async function expandDone(p, count = 1) {
  const toggle = p.getByRole("button", { name: "Done (" + count + ")", exact: true });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await p.locator(".btl-done").count(), 0);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
}

test("Done waits 800ms while completion persists and the badge updates immediately", async t => {
  const p = await timedPage(t);
  // A second subscriber can flush the page before save returns.
  await p.evaluate(() => { actions[0].subscribe(() => flushSync(() => {})); });
  const open = p.getByRole("list", { name: "To-do" });
  const done = p.getByRole("list", { name: "Done" });
  await p.getByRole("checkbox").check();
  assert.equal(await p.evaluate(() => store().items[0].completed), true);
  assert.equal(await p.evaluate(async () => (await list())[0].completed), true);
  assert.equal(await p.locator("nav").innerHTML(), "");
  await p.clock.runFor(799);
  assert.equal(await open.locator("input:checked").count(), 1);
  assert.equal(await p.locator(".btl-toggle").count(), 0);
  assert.equal(await done.count(), 0);
  await p.clock.runFor(1);
  await p.getByRole("heading", { name: "Done (1)" }).waitFor();
  await p.getByText("No open to-dos", { exact: true }).waitFor();
  assert.equal(await p.locator(".btl-toggle:focus").count(), 1);
  assert.equal(await p.getByRole("checkbox").count(), 0);
  assert.equal(await done.count(), 0);
  await expandDone(p);
  await p.keyboard.press("Tab");
  assert.equal(await open.count(), 0);
  assert.equal(await done.locator("input:checked:focus").count(), 1);
  await done.getByRole("checkbox").click();
  assert.equal(await done.count(), 0);
  assert.equal(await open.locator("input:focus").count(), 1);
  assert.equal(await p.locator(".btl-toggle").count(), 0);
  assert.equal(await p.getByText("No open to-dos").count(), 0);
  assert.equal(await open.getByRole("checkbox").isChecked(), false);
  assert.equal(await p.locator("nav").textContent(), "1");
});

test("Done delay cancels on uncheck and starts fresh per item", async t => {
  const p = await timedPage(t);
  const proof = p.getByRole("checkbox", { name: "Done: Review proof" });
  await proof.check();
  await p.clock.runFor(799);
  await proof.uncheck();
  await p.clock.runFor(500);
  assert.equal(await p.getByRole("list", { name: "To-do" }).locator("input:not(:checked)").count(), 1);
  await p.evaluate(() => add("Notes", second));
  await proof.check();
  await p.clock.runFor(400);
  await p.getByRole("checkbox", { name: "Done: Notes" }).check();
  await p.clock.runFor(400);
  await p.getByRole("button", { name: "Done (1)" }).waitFor();
  assert.equal(await p.getByRole("list", { name: "To-do" }).locator("input:focus").count(), 1);
  await expandDone(p);
  await p.getByRole("checkbox", { name: "Done: Notes" }).focus();
  await p.clock.runFor(400);
  await p.locator(".btl-done input:focus").waitFor();
  await p.locator(".btl-done li").nth(1).waitFor();
  assert.deepEqual(await p.locator(".btl-done a").allTextContents(), ["Notes", "Review proof"]);
});

test("Done renders immediately on reload and storage events, with navigation and removal focus", async t => {
  const p = await timedPage(t);
  await p.getByRole("checkbox").check();
  await p.evaluate(() => { unload(); load(); });
  const done = p.getByRole("list", { name: "Done" });
  await expandDone(p);
  await done.getByRole("link").click();
  assert.equal(await p.evaluate(() => opened[0].messageId), "a".repeat(64));
  await p.evaluate(async () => {
    await add("Notes", second);
    const data = store(), key = localStorage.key(0);
    data.items[0].completed = true;
    localStorage.setItem(key, JSON.stringify(data));
    dispatchEvent(new StorageEvent("storage", { key }));
  });
  assert.equal(await done.getByRole("checkbox").count(), 2);
  await done.getByRole("button", { name: /^Remove:/ }).first().click();
  assert.equal(await done.locator("input:focus").count(), 1);
  await done.getByRole("button", { name: /^Remove:/ }).click();
  assert.equal(await p.locator("h1:focus").count(), 1);
  await p.getByText("No to-dos yet").waitFor();
});

test("Done disclosure supports keyboard and touch without writing storage", async t => {
  const p = await pageFor(t, { hasTouch: true, viewport: { width: 320, height: 568 } });
  await p.evaluate(() => add());
  await p.getByRole("checkbox").check();
  const data = await p.evaluate(() => { unload(); load(); return JSON.stringify(localStorage); });
  const toggle = p.getByRole("button", { name: "Done (1)" });
  await p.keyboard.press("Tab");
  assert.equal(await p.locator(".btl-toggle:focus").count(), 1);
  await p.keyboard.press("Enter");
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await p.keyboard.press("Space");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.equal(await p.getByRole("link").count(), 0);
  await toggle.tap();
  for (const selector of [".btl-toggle", "li label", "li a", "li button:first-of-type", "li button:last-child"]) {
    if (selector !== ".btl-toggle") await p.keyboard.press("Tab");
    const target = p.locator(selector);
    const box = await target.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, selector);
    assert.equal(await target.evaluate(el => el.contains(document.activeElement)), true);
  }
  assert.equal(await p.evaluate(() => JSON.stringify(localStorage)), data);
});

test("collapsed Done follows remaining open rows and resets after last removal", async t => {
  const p = await timedPage(t);
  await p.evaluate(() => add("Notes", second));
  await p.getByRole("checkbox").first().check();
  await p.clock.runFor(800);
  await p.locator('input[aria-label="Done: Review proof"]:focus').waitFor();
  await expandDone(p);
  await p.getByRole("button", { name: "Remove: Notes" }).click();
  assert.equal(await p.locator("input:focus").count(), 1);
  await p.evaluate(() => add("Notes", second));
  await p.getByRole("checkbox").last().check();
  await p.clock.runFor(800);
  await p.locator('input[aria-label="Done: Notes"]:focus').waitFor();
  await p.getByRole("button", { name: "Remove: Notes" }).click();
  assert.equal(await p.locator(".btl-toggle:focus").count(), 1);
  await expandDone(p);
});

test("closing Done mid-delay keeps simultaneous completions collapsed", async t => {
  const p = await timedPage(t);
  await p.getByRole("checkbox").check();
  await p.clock.runFor(800);
  await expandDone(p);
  await p.evaluate(async () => { await add("Notes", second); await add("Again"); });
  const open = p.getByRole("list", { name: "To-do" });
  await open.getByRole("checkbox").first().check();
  await open.getByRole("checkbox").last().check();
  await p.locator(".btl-toggle").click();
  await open.getByRole("link").last().focus();
  await p.clock.runFor(800);
  await p.getByRole("button", { name: "Done (3)", expanded: false }).waitFor();
  assert.equal(await p.locator(".btl-toggle:focus").count(), 1);
  assert.equal(await p.getByRole("list").count(), 0);
  await expandDone(p, 3);
  await p.getByRole("button", { name: "Remove: Review proof" }).click();
  await p.locator('input[aria-label="Done: Notes"]:focus').waitFor();
});

test("edit across settlement returns to collapsed Done after cancel or save", async t => {
  const p = await timedPage(t);
  for (const key of ["Escape", "Enter"]) {
    await p.getByRole("checkbox").check();
    await p.getByRole("button", { name: /^Edit:/ }).click();
    await p.getByRole("textbox").fill("Changed");
    await p.clock.runFor(800);
    await p.locator(".btl-toggle").waitFor();
    assert.equal(await p.locator("form input:focus").inputValue(), "Changed");
    await p.keyboard.press(key);
    assert.equal(await p.locator(".btl-toggle:focus").count(), 1);
    await expandDone(p);
    assert.equal(await p.getByRole("link").textContent(), key === "Escape" ? "Review proof" : "Changed");
    await p.getByRole("checkbox").uncheck();
  }
});

test("Done timers clear on cancellation, removal, account changes and unload", async t => {
  const p = await timedPage(t);
  await p.evaluate(() => {
    const schedule = window.setTimeout, cancel = window.clearTimeout;
    window.pendingMoves = new Set();
    window.setTimeout = (fn, ms, ...args) => {
      const timer = schedule(fn, ms, ...args);
      if (ms === 800) pendingMoves.add(timer);
      return timer;
    };
    window.clearTimeout = timer => { pendingMoves.delete(timer); cancel(timer); };
  });
  await p.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      Storage.prototype.setItem = write;
      throw new DOMException("full", "QuotaExceededError");
    };
    const stop = actions[0].subscribe(() => { window.pendingAtError = pendingMoves.size; stop(); });
  });
  await p.getByRole("checkbox").click();
  assert.match(await p.getByRole("alert").innerText(), /Couldn’t save/);
  assert.deepEqual(await p.evaluate(() => [pendingAtError, store().items[0].completed]), [0, false]);
  await p.getByText("Retry").click();
  for (const action of ["uncheck", "remove", "viewer", "origin", "unload"]) {
    await p.getByRole("checkbox").check();
    assert.equal(await p.evaluate(() => pendingMoves.size), 1);
    if (action === "uncheck") await p.getByRole("checkbox").uncheck();
    else if (action === "remove") {
      await p.getByRole("button", { name: /^Remove:/ }).click();
      await p.evaluate(() => add());
    } else if (action === "unload") await p.evaluate(() => unload());
    else {
      await p.evaluate(field => { relay[field] = "other"; notifyRelay(); }, action);
      await p.getByText("No to-dos yet").waitFor();
      assert.equal(await p.evaluate(() => pendingMoves.size), 0);
      await p.evaluate(() => { Object.assign(relay, { viewer: "owner", origin: location.origin }); notifyRelay(); });
      await expandDone(p);
      await p.getByRole("list", { name: "Done" }).getByRole("checkbox").click();
    }
    assert.equal(await p.evaluate(() => pendingMoves.size), 0, action);
  }
  await p.clock.runFor(1000);
  assert.equal(await p.locator("main").innerHTML(), "");
});

test("message action checks session, delivery and open duplicates", async t => {
  const p = await pageFor(t);
  assert.deepEqual(await p.evaluate(() => actions.map(a =>
    [a.id, a.title, a.group, a.placement, typeof a.icon, typeof a.subscribe])),
    [["add-to-do", "Add to To-Do List", "primary", undefined, "function", "function"]]);
  assert.deepEqual(await p.evaluate(() => {
    window.message = { ...messages.get(first).target, content: "Proof" };
    const matches = actions[0].matches;
    return [matches(message, relay.session), matches(message, {}),
      ...[{ delivery: undefined }, { delivery: "seen" }, { deleted: true }, { delivery: "sending" },
        { delivery: "failed" }, { delivery: "unknown" }, { id: "bad" }, { channelId: " " }, { channelId: 1 }]
        .map(patch => matches({ ...message, ...patch }, relay.session))];
  }), [true, false, true, true, false, false, false, false, false, false, false]);
  await p.evaluate(() => {
    window.availability = [];
    window.stop = actions[0].subscribe(() => availability.push(actions[0].matches(message, relay.session)));
    return add();
  });
  await p.getByRole("checkbox").check();
  await p.getByRole("checkbox").uncheck();
  await p.getByRole("button", { name: /^Remove:/ }).click();
  assert.deepEqual(await p.evaluate(() => { stop(); return availability; }), [false, true, false, true]);
});

async function dialogPage(t, host = false) {
  const p = await pageFor(t);
  await p.evaluate(useHost => {
    if (useHost) {
      unload();
      ctx.reflect.get = name => name === "ui" ? hostUI : undefined;
      load();
    }
    window.show = patch => showAction({ ...messages.get(first).target, content: "Review proof", ...patch });
  }, host);
  return p;
}

for (const host of [true, false]) {
  test("owner add via " + (host ? "host controls" : "HTML fallbacks"), async t => {
    const p = await dialogPage(t, host);
    await p.evaluate(() => show({ content: "  \r\n  R\u200beview\t proof  \nPrivate details", threadRootId: second }));
    const dialog = p.getByRole("dialog", { name: "Add to To-Do List" });
    const input = dialog.getByRole("textbox", { name: "Title" });
    const submit = dialog.getByRole("button", { name: "Add", exact: true });
    assert.equal(await input.inputValue(), "Review proof");
    assert.equal(await input.getAttribute("maxlength"), "60");
    assert.equal(await input.getAttribute("placeholder"), "Short title");
    if (host) {
      assert.equal(await dialog.getAttribute("data-size"), "compact");
      assert.equal(await submit.getAttribute("data-variant"), "prominent");
      assert.equal(await dialog.locator(".host-field").count(), 1);
    } else assert.equal(await dialog.getAttribute("aria-modal"), "true");
    await input.fill("  ");
    await submit.click();
    assert.match(await dialog.getByRole("alert").innerText(), /Title must be one line/);
    assert.equal(await p.evaluate(() => localStorage.length), 0);
    await input.fill("  Check proof  ");
    await input.press("Enter");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await p.getByRole("link").innerText(), "Check proof");
    assert.equal(await p.locator("nav").textContent(), "1");
    assert.deepEqual(await p.evaluate(() => {
      const { title, messageId, threadRootId, channelId, completed } = store().items[0];
      return [title, messageId, threadRootId, channelId, completed];
    }), ["Check proof", "a".repeat(64), "b".repeat(64), "studio", false]);
    await p.getByRole("link").click();
    assert.equal(await p.evaluate(() => opened[0].threadRootId), "b".repeat(64));
    await p.evaluate(() => show({ id: second, content: "Approve notes" }));
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => Object.hasOwn(store().items[0], "threadRootId")), false);
    assert.equal(await p.locator("nav").textContent(), "2");
  });
}

test("owner title suggestions use code points and dismiss without writes", async t => {
  const p = await dialogPage(t);
  const dialog = p.getByRole("dialog");
  for (const [content, expected, dismiss] of [
    ["📝".repeat(61), "📝".repeat(60), "Escape"], [" \n\t\u0001\u202e", "", "Cancel"], ["   ", "", "outside"],
  ]) {
    await p.evaluate(content => show({ content }), content);
    assert.equal(await dialog.getByRole("textbox").inputValue(), expected);
    if (dismiss === "Escape") await p.keyboard.press("Escape");
    if (dismiss === "Cancel") await dialog.getByRole("button", { name: "Cancel" }).click();
    if (dismiss === "outside") await p.mouse.click(5, 5);
    await dialog.waitFor({ state: "detached" });
    assert.equal(await p.evaluate(() => localStorage.length), 0);
  }
});

test("owner submit rejects stale accounts and reads fresh duplicates", async t => {
  const p = await dialogPage(t);
  const submit = p.getByRole("button", { name: "Add", exact: true });
  await p.evaluate(() => { show(); relay.viewer = "other"; notifyRelay(); });
  await submit.click();
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  await p.evaluate(() => {
    relay.viewer = "owner"; notifyRelay(); show();
    relay.session = { ...relay.session };
  });
  await submit.click();
  assert.equal(await p.evaluate(() => localStorage.length), 0);
  await p.evaluate(async () => {
    notifyRelay();
    show();
    await add("Earlier request");
  });
  await submit.click();
  await p.getByRole("dialog").waitFor({ state: "detached" });
  assert.deepEqual(await p.evaluate(() => store().items.map(item => item.title)), ["Earlier request"]);
});

test("owner submit preserves corrupt, full and quota-blocked stores", async t => {
  const p = await dialogPage(t, true);
  await p.evaluate(async () => { await add("Notes", second); show(); });
  const submit = p.getByRole("button", { name: "Add", exact: true });
  const original = await p.evaluate(() => localStorage.getItem(localStorage.key(0)));
  const full = await p.evaluate(() => {
    const data = store();
    data.items = Array.from({ length: 500 }, () => ({ ...data.items[0], id: crypto.randomUUID(), completed: true }));
    return JSON.stringify(data);
  });
  for (const [raw, expected] of [["{", /Can't read/], [full, /To-do list is full. Remove items first/], [original, /Couldn’t save/]]) {
    await p.evaluate(({ raw, quota }) => {
      localStorage.setItem(localStorage.key(0), raw);
      if (quota) Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };
    }, { raw, quota: raw === original });
    await submit.click();
    assert.match(await p.getByRole("dialog").getByRole("alert").innerText(), expected);
    assert.equal(await p.evaluate(() => localStorage.getItem(localStorage.key(0))), raw);
  }
});

test("forced colors use the same system colors on Add and Cancel", async t => {
  const p = await dialogPage(t);
  await p.setViewportSize({ width: 320, height: 568 });
  await p.evaluate(() => show());
  for (const colorScheme of ["dark", "light"]) {
    await p.emulateMedia({ forcedColors: "active", colorScheme });
    const [cancel, add] = await p.getByRole("dialog").getByRole("button").evaluateAll(buttons =>
      buttons.map(button => {
        const style = getComputedStyle(button);
        return [style.color, style.backgroundColor];
      }));
    assert.deepEqual(add, cancel);
    assert.notEqual(add[0], add[1]);
  }
});

for (const host of [true, false]) {
  test("edit title via " + (host ? "host controls" : "HTML fallbacks"), async t => {
    const p = await dialogPage(t, host);
    const original = await p.evaluate(async () => { await add(); return store(); });
    const edit = p.getByRole("button", { name: /^Edit:/ });
    const dialog = p.getByRole("dialog", { name: "Edit title" });
    const input = dialog.getByRole("textbox", { name: "Title" });
    const save = dialog.getByRole("button", { name: "Save" });
    await edit.press("Enter");
    assert.equal(await p.locator("section.btl").evaluate(el => el.inert), !host);
    assert.equal(await input.evaluate(el => el === document.activeElement &&
      el.value.slice(el.selectionStart, el.selectionEnd)), "Review proof");
    if (host) {
      assert.equal(await dialog.getAttribute("data-size"), "compact");
      assert.equal(await save.getAttribute("data-variant"), "prominent");
      assert.equal(await dialog.locator(".host-field").count(), 1);
    } else {
      await p.keyboard.press("Shift+Tab");
      assert.equal(await save.evaluate(el => el === document.activeElement), true);
      await p.keyboard.press("Tab");
      assert.equal(await input.evaluate(el => el === document.activeElement), true);
    }
    for (const invalid of ["  ", "a\u2028b", "\u200b", "😀".repeat(61)]) {
      await input.fill(invalid);
      await save.click();
      assert.match(await dialog.getByRole("alert").innerText(), /one line of 1 to 60/);
      assert.equal(await input.evaluate(el => el === document.activeElement), true);
      assert.deepEqual(await p.evaluate(() => store()), original);
    }
    const title = "😀".repeat(60);
    await input.fill("  " + title + " ");
    await input.press("Enter");
    await dialog.waitFor({ state: "detached" });
    assert.equal(await p.locator("section.btl").evaluate(el => el.inert), false);
    assert.equal(await edit.evaluate(el => el === document.activeElement && el.getAttribute("aria-label")), "Edit: " + title);
    assert.equal(await p.getByRole("link").textContent(), title);
    original.items[0].title = title;
    assert.deepEqual(await p.evaluate(() => store()), original);
    assert.deepEqual(await p.evaluate(async () => [opened.length, (await list())[0].title]), [0, title]);
  });

  test("cancel, dismiss and unchanged edit never write, host=" + host, async t => {
    const p = await dialogPage(t, host);
    await p.evaluate(async () => {
      await add();
      window.writes = 0;
      Storage.prototype.setItem = () => { writes++; };
    });
    const edit = p.getByRole("button", { name: "Edit: Review proof" });
    for (const action of ["Escape", "Cancel", "Dismiss", "Save"]) {
      await edit.click();
      await p.getByRole("textbox").fill(action === "Save" ? " Review proof " : "Discard");
      if (action === "Escape") await p.keyboard.press("Escape");
      else if (action === "Dismiss") await p.locator(host ? '[role="dialog"]' : ".btl-backdrop").evaluate(el => el.click());
      else await p.getByRole("button", { name: action, exact: true }).click();
      await p.getByRole("dialog").waitFor({ state: "detached" });
      assert.equal(await edit.evaluate(el => el === document.activeElement), true);
      assert.equal(await p.evaluate(() => writes), 0);
    }
  });
}

test("edit title in Global preserves the original community, latest fields and order", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => {
    messages.get(first).target.threadRootId = second;
    await add();
    selectCommunity(other);
    showSettings();
    showAction({ ...messages.get(first).target, content: "Field" }, other.session);
  });
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await p.getByRole("radio", { name: "Global" }).check();
  await p.getByRole("button", { name: "Edit: Review proof" }).click();
  await p.getByRole("textbox").fill("New title");
  const expected = await p.evaluate(async () => {
    await add("Another", second);
    window.bucket = c => "bostonaholic.todo-list.store.v1:" + JSON.stringify([c.viewer, c.origin]);
    window.buckets = () => [relay, other].map(c => JSON.parse(localStorage.getItem(bucket(c))));
    const [data] = buckets();
    data.items[1].completed = true;
    data.items.reverse();
    localStorage.setItem(bucket(relay), JSON.stringify(data));
    return buckets();
  });
  expected[0].items[0].title = "New title";
  await p.getByRole("button", { name: "Save" }).click();
  assert.deepEqual(await p.evaluate(() => buckets()), expected);
  await p.evaluate(() => selectCommunity(null));
  const done = p.getByRole("list", { name: "Done" });
  await expandDone(p);
  await done.getByRole("button", { name: "Edit: New title" }).click();
  await p.getByRole("textbox").fill("From Personal");
  await p.keyboard.press("Enter");
  expected[0].items[0].title = "From Personal";
  assert.deepEqual(await p.evaluate(() => buckets()), expected);
  assert.equal(await done.getByRole("link").textContent(), "From Personal");
  assert.equal(await done.locator("button:focus").textContent(), "Edit");
  await p.evaluate(() => { unload(); load(); });
  await expandDone(p);
  assert.deepEqual(await p.getByRole("link").allTextContents(), ["Another", "Field", "From Personal"]);
});

test("edit title retries read and write failures with the same draft", async t => {
  const p = await dialogPage(t, true);
  await p.evaluate(() => add());
  await p.getByRole("button", { name: /^Edit:/ }).click();
  await p.getByRole("textbox").fill("Keep me");
  const save = p.getByRole("button", { name: "Save" });
  await p.evaluate(() => {
    window.key = localStorage.key(0);
    window.original = localStorage.getItem(key);
    localStorage.setItem(key, "{");
    dispatchEvent(new StorageEvent("storage", { key }));
  });
  await save.click();
  const error = p.getByRole("dialog").getByRole("alert");
  assert.match(await error.innerText(), /read the to-do list/);
  assert.equal(await p.evaluate(() => localStorage.getItem(key)), "{");
  await p.evaluate(() => {
    localStorage.setItem(key, original);
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { Storage.prototype.setItem = write; throw Error("full"); };
  });
  await save.click();
  assert.match(await error.innerText(), /save the to-do list/);
  assert.equal(await p.getByRole("textbox").inputValue(), "Keep me");
  assert.equal(await p.evaluate(() => store().items[0].title), "Review proof");
  await save.click();
  assert.equal(await p.getByRole("link").textContent(), "Keep me");
  assert.equal(await p.locator("li button:focus").textContent(), "Edit");
});

test("edit title closes on external deletion with or without a storage event", async t => {
  const p = await pageFor(t);
  for (const notify of [true, false]) {
    await p.evaluate(() => add());
    await p.getByRole("button", { name: /^Edit:/ }).click();
    await p.getByRole("textbox").fill("Deleted");
    await p.evaluate(notify => {
      const key = localStorage.key(0);
      localStorage.removeItem(key);
      if (notify) dispatchEvent(new StorageEvent("storage", { key }));
    }, notify);
    if (!notify) await p.keyboard.press("Enter");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(await p.getByRole("alert").innerText(), "This to-do was removed.");
    assert.equal(await p.locator("h1:focus").count(), 1);
    assert.equal(await p.evaluate(() => localStorage.length), 0);
  }
});

test("stale Edit click cannot open the previous account’s title before notification", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => { await add(); relay.viewer = "another"; });
  await p.getByRole("button", { name: "Edit: Review proof" }).click();
  assert.equal(await p.getByRole("dialog").count(), 0);
  assert.equal(await p.getByRole("link").count(), 0);
});

for (const change of ["account", "relay"]) {
  test("Global edit in Personal space rechecks the " + change + " before notification", async t => {
    const p = await pageFor(t);
    await p.evaluate(async () => { await add(); selectCommunity(null); showSettings(); });
    await p.getByRole("radio", { name: "Global" }).check();
    await p.getByRole("button", { name: /^Edit:/ }).click();
    await p.getByRole("textbox").fill("Wrong context");
    const original = await p.evaluate(change => {
      if (change === "account") relay.viewer = "another";
      else ctx.relay.snapshot = () => relay;
      return { ...localStorage };
    }, change);
    await p.keyboard.press("Enter");
    await p.getByRole("dialog").waitFor({ state: "detached" });
    assert.deepEqual(await p.evaluate(() => ({ ...localStorage })), original);
    assert.equal(await p.locator("h1:focus").count(), 1);
    assert.equal(await p.getByRole("alert").count(), 0);
  });
}

test("Global edit keeps the draft when reading the scope fails", async t => {
  const p = await pageFor(t);
  await p.evaluate(async () => { await add(); showSettings(); });
  await p.getByRole("radio", { name: "Global" }).check();
  await p.getByRole("button", { name: /^Edit:/ }).click();
  await p.getByRole("textbox").fill("Try again");
  await p.evaluate(() => {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key) {
      if (key.startsWith("bostonaholic.todo-list.settings.v1:")) {
        Storage.prototype.getItem = get;
        throw Error("Unavailable");
      }
      return get.call(this, key);
    };
  });
  await p.keyboard.press("Enter");
  assert.equal(await p.getByRole("dialog").count(), 1);
  assert.match(await p.getByRole("alert").innerText(), /read the to-do list/);
  assert.equal(await p.getByRole("textbox").inputValue(), "Try again");
  assert.equal(await p.evaluate(async () => (await list())[0].title), "Review proof");
  await p.getByRole("button", { name: "Save" }).click();
  assert.equal(await p.evaluate(async () => (await list())[0].title), "Try again");
});

test("unchanged edit preserves another window’s newer title", async t => {
  const p = await pageFor(t);
  await p.evaluate(() => add());
  await p.getByRole("button", { name: /^Edit:/ }).click();
  await p.evaluate(() => {
    const data = store();
    data.items[0].title = "Other window";
    localStorage.setItem(localStorage.key(0), JSON.stringify(data));
  });
  await p.getByRole("textbox").fill(" Review proof ");
  await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(() => store().items[0].title), "Other window");
  assert.equal(await p.getByRole("link").textContent(), "Other window");
});

test("edit title discards on context changes and rechecks before notification", async t => {
  const p = await pageFor(t);
  for (const change of ["account", "community", "session", "scope", "membership"]) {
    for (const notify of [true, false]) {
      await p.evaluate(async change => {
        await add();
        window.key = localStorage.key(0);
        window.before = localStorage.getItem(key);
        if (change === "membership" || change === "community") {
          localStorage.setItem("bostonaholic.todo-list.settings.v1:" + JSON.stringify(relay.viewer), '{"scope":"global"}');
          selectCommunity(other);
        }
      }, change);
      await p.getByRole("button", { name: /^Edit:/ }).click();
      await p.getByRole("textbox").fill("Wrong context");
      await p.evaluate(({ change, notify }) => {
        if (change === "account") relay.viewer = "another";
        if (change === "session") relay.session = { ...relay.session };
        if (change === "scope")
          localStorage.setItem("bostonaholic.todo-list.settings.v1:" + JSON.stringify(relay.viewer), '{"scope":"global"}');
        if (change === "membership") window.left = memberships.shift();
        if (change === "community") {
          const snapshot = ctx.communityReader.snapshot;
          window.restore = () => { ctx.communityReader.snapshot = snapshot; };
          ctx.communityReader.snapshot = () => ({ ...snapshot(), selected: third.origin });
        }
        if (notify) notifyRelay();
      }, { change, notify });
      if (!notify) await p.keyboard.press("Enter");
      await p.getByRole("dialog").waitFor({ state: "detached" });
      assert.equal(await p.locator("h1:focus").count(), 1, change);
      assert.equal(await p.getByRole("alert").count(), 0, change);
      assert.equal(await p.evaluate(() => localStorage.getItem(key) === before), true, change);
      await p.evaluate(change => {
        unload();
        localStorage.clear();
        relay.viewer = "owner";
        if (change === "membership") memberships.unshift(left);
        if (change === "community") restore();
        selectCommunity(relay);
        load();
      }, change);
    }
  }
});

test("edit title survives the Done delay and follows the correct button", async t => {
  const p = await timedPage(t);
  const done = p.getByRole("list", { name: "Done" });
  await p.getByRole("checkbox").check();
  await p.clock.runFor(800);
  await expandDone(p);
  await p.evaluate(() => add("Notes", second));
  const open = p.getByRole("list", { name: "To-do" });
  for (const action of ["Cancel", "Save", "Remove"]) {
    await open.getByRole("checkbox").check();
    if (action === "Remove") await open.getByRole("button", { name: /^Remove:/ }).focus();
    else {
      await open.getByRole("button", { name: /^Edit:/ }).click();
      await p.getByRole("textbox").fill("Settled");
      if (action === "Save") await p.keyboard.press("Enter");
    }
    await p.clock.runFor(799);
    assert.equal(await done.getByRole("link").count(), 1);
    await p.clock.runFor(1);
    await p.locator(".btl-done li").nth(1).waitFor();
    if (action === "Cancel") {
      assert.equal(await p.locator("form input:focus").inputValue(), "Settled");
      await p.keyboard.press("Escape");
    }
    assert.equal(await done.locator("button:focus").textContent(), action === "Remove" ? "Remove" : "Edit");
    assert.equal(await done.getByRole("link").first().textContent(), action === "Cancel" ? "Notes" : "Settled");
    await done.getByRole("checkbox").first().click();
    assert.equal(await p.getByRole("list", { name: "To-do" }).getByRole("checkbox").isChecked(), false);
  }
});
