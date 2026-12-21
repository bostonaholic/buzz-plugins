import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium, webkit } from "playwright";

const source = readFileSync("plugins/message-highlights/plugin.js", "utf8");
const fixture = buildSync({ entryPoints: ["tests/fixture.js"], bundle: true, write: false }).outputFiles[0].text;
let browser;
before(async () => { browser = await (process.env.BMH_BROWSER === "webkit" ? webkit : chromium).launch(); });
after(async () => { await browser.close(); });

async function pageFor(t) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(3000);
  await page.route("https://example.org/", route => route.fulfill({ contentType: "text/html", body: `
    <!doctype html><meta charset=utf-8>
    <style>body{font:16px system-ui;color:CanvasText;background:Canvas;color-scheme:light dark}</style>
    <section data-message-scroller data-channel-timeline="room&1">
      <div data-message-id="example"><strong data-row-author>Sam</strong>
        <div data-message-action-anchor><p>Read <b>🌱 garden</b> <a href="#">notes</a></p><p>Then<br>plant.</p></div>
        <button data-message-actions>More</button>
      </div>
    </section><aside></aside><main></main>` }));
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

test("focus transfer, formatted text, keyboard, toolbar and exact removal", async t => {
  const page = await pageFor(t);
  for (const via of ["contextmenu", "keyboard", "pointerdown"]) {
    const matches = await page.evaluate(via => {
      select(bodyText.querySelector("b").firstChild, 0, bodyText.querySelector("a").firstChild, 5, via);
      return window.matches();
    }, via);
    assert.deepEqual(matches, [via === "keyboard" ? "Remove highlight" : "Highlight selection"]);
    await page.evaluate(() => activate());
  }
  await page.waitForFunction(() => CSS.highlights.has(registry));
  assert.deepEqual(await page.evaluate(() => {
    const mark = CSS.highlights.get(registry);
    const items = JSON.parse(localStorage.getItem(localStorage.key(0))).items;
    return [items.length, items[0].quote, items[0].start, [...mark][0].toString(), mark.priority];
  }), [1, "🌱 garden notes", 5, "🌱 garden notes", -1]);
});

async function saveGarden(page) {
  await page.evaluate(() => {
    const node = bodyText.querySelector("b").firstChild;
    select(node, 3, node, 9);
    activate();
  });
  await page.waitForFunction(() => CSS.highlights.has(registry));
}

test("canonical block, break, emoji and code offsets round trip", async t => {
  const page = await pageFor(t);
  assert.deepEqual(await page.evaluate(() => {
    bodyText.innerHTML = "<p>🌱 alpha</p><pre><code> x  y</code></pre><p>two<br>lines</p>";
    select(bodyText, 0, bodyText, 3);
    activate();
    const [r] = JSON.parse(localStorage.getItem(localStorage.key(0))).items;
    return [r.quote, r.start, r.end, r.textVersion];
  }), ["🌱 alpha\n x  y\ntwo\nlines", 0, 24, "buzz-1.0.19-dom-text-v1"]);
  await page.waitForFunction(() => CSS.highlights.has(registry));
});

test("reject cross-row, controls, stale content, session, revision, identity and Escape", async t => {
  const page = await pageFor(t);
  assert.deepEqual(await page.evaluate(() => {
    const results = [];
    const other = bodyText.parentNode.cloneNode(true);
    other.dataset.messageId = "other";
    bodyText.parentNode.after(other);
    const from = bodyText.querySelector("b").firstChild;
    select(from, 0, other.querySelector("b").firstChild, 2);
    results.push(matches());
    bodyText.append(document.createElement("button"), "end");
    select(from, 0, bodyText.lastChild, 3);
    results.push(matches());
    select(from, 3, from, 9);
    results.push(matches(), actions.filter(a => a.matches(message, {})).length);
    message.editId = "changed";
    results.push(matches());
    delete message.editId;
    message.channelId = "elsewhere";
    results.push(matches());
    message.channelId = "room&1";
    from.data = "new text";
    results.push(matches());
    select(from, 0, from, 3);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    results.push(matches());
    return results;
  }), [[], [], ["Highlight selection"], 0, [], [], [], []]);
});

test("unique relocation, duplicate ambiguity, missing quote and signed deletion evidence", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    show();
    window.beforeEdit = bodyText.innerHTML;
    bodyText.prepend("Edited. ");
  });
  await page.waitForFunction(() => [...CSS.highlights.get(registry)][0].toString() === "garden");
  await page.evaluate(() => { bodyText.innerHTML = "Shifted. " + beforeEdit + beforeEdit; });
  await page.getByText("Multiple matches").waitFor();
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
  await page.evaluate(() => { bodyText.textContent = "Replaced"; });
  await page.getByText("Quote not found").waitFor();
  await page.evaluate(() => {
    bodyText.innerHTML = beforeEdit;
    events.push({ kind: 5, pubkey: "other", sig: "signed", tags: [["e", "example"]] });
    emit();
  });
  await page.waitForFunction(() => CSS.highlights.has(registry));
  await page.evaluate(() => { events[0].pubkey = "author"; emit(); });
  await page.getByText("Message deleted").waitFor();
  assert.equal(await page.locator("blockquote").textContent(), "garden");
  assert.equal(await page.getByText("Open message").count(), 0);
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
});

test("replacement and unmount do not delete, reload preserves only one range", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    CSS.highlights.set("buzz-message-highlight", new Highlight());
    window.row = bodyText.parentElement;
    row.remove();
    show();
  });
  await page.waitForFunction(() => !CSS.highlights.has(registry));
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry + "-underline")), false);
  assert.equal(await page.getByText("Message deleted").count(), 0);
  await page.evaluate(() => document.querySelector("section").append(row.cloneNode(true)));
  await page.waitForFunction(() => CSS.highlights.has(registry));
  assert.deepEqual(await page.evaluate(() => {
    unload();
    return [CSS.highlights.has(registry), CSS.highlights.has("buzz-message-highlight"),
      document.querySelectorAll("style").length, views];
  }), [false, true, 1, 0]);
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry + "-underline")), false);
  await page.evaluate(() => load());
  await page.waitForFunction(() => CSS.highlights.get(registry)?.size === 1);
  assert.deepEqual(await page.evaluate(() => [actions.length, views, document.querySelectorAll("style").length]), [2, 1, 2]);
});

test("two viewers, two origins and a stale panel never share excerpts", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.evaluate(() => { show(); switchTo({ viewer: "second", scope: "other" }); });
  await page.locator("main [aria-busy=true]").waitFor({ state: "attached" });
  await page.clock.runFor(999);
  assert.equal(await page.locator("main").textContent(), "");
  await page.clock.runFor(1);
  await page.getByText("Loading highlights…").waitFor();
  await page.clock.resume();
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
  await page.evaluate(() => switchTo({ viewer: "reader", origin: "https://example.net", scope: "second" }));
  await page.evaluate(() => { channelContext.scope = "second"; show(); });
  await page.getByText("No highlights yet").waitFor();
  await page.evaluate(() => {
    switchTo({ origin: "https://example.org", scope: "first" });
    channelContext.scope = "first";
    show();
  });
  await page.waitForFunction(() => CSS.highlights.has(registry));
  assert.equal(await page.locator("blockquote").textContent(), "garden");
});

test("quota errors retain confirmed data, corruption is never overwritten", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    show();
    window.put = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
  });
  await page.getByText("Remove", { exact: true }).click();
  assert.equal(await page.locator("main [role=alert]").textContent(), "Highlight wasn’t saved. Device storage is full.");
  assert.equal(await page.locator("blockquote").count(), 1);
  assert.equal(await page.getByText("Undo").count(), 0);
  await page.evaluate(() => {
    Storage.prototype.setItem = put;
    localStorage.setItem(localStorage.key(0), "{");
    unload();
    load();
    show();
    const node = bodyText.querySelector("b").firstChild;
    select(node, 3, node, 9);
    activate();
  });
  await page.locator("main").getByText(/Can’t read highlights/).waitFor();
  assert.equal(await page.locator("main h2 span").count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem(localStorage.key(0))), "{");
  await page.evaluate(() => localStorage.removeItem(localStorage.key(0)));
  await page.getByText("Retry").click();
  await page.getByText("No highlights yet").waitFor();
});

test("Solo launcher, channel eligibility, thread navigation, link, remove and undo", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => show(true));
  await page.getByRole("button", { name: "View highlights" }).click();
  assert.deepEqual(await page.evaluate(() => [
    toggled, panel.channelMenu.eligible({ channelType: "dm" }), panel.channelMenu.eligible({ cached: true }),
  ]), ["room&1", true, false]);
  await saveGarden(page);
  await page.evaluate(() => {
    const thread = document.createElement("div");
    thread.dataset.threadHistoryFrame = "";
    thread.innerHTML = '<section data-message-scroller><div data-message-id="reply"><div data-message-action-anchor>Check the soil moisture before watering.</div></div></section>';
    document.querySelector("aside").after(thread);
    Object.assign(message, { id: "reply", threadRootId: "root" });
    const node = thread.querySelector("[data-message-action-anchor]").firstChild;
    select(node, 0, node, node.length);
    activate();
    Object.defineProperty(navigator, "clipboard", { value: { writeText(url) { window.link = url; } } });
    show();
  });
  assert.equal(await page.locator("blockquote").count(), 2);
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 760 });
    assert.equal(await page.locator(".bmh").evaluate(e => e.scrollWidth <= e.clientWidth), true);
    if (process.env.PREVIEW_DIR) await page.screenshot({ path: process.env.PREVIEW_DIR + "/" + width + ".png" });
  }
  await page.getByText("Current thread").click();
  assert.equal(await page.locator("blockquote").count(), 1);
  await page.getByText("Copy link").click();
  assert.equal(await page.evaluate(() => link), "buzz://message?" + "channel=room%261&id=reply&thread=root");
  await page.getByText("Open message").click();
  assert.deepEqual(await page.evaluate(() => jump), {
    version: 1, kind: "conversation", scope: { viewer: "reader", communityOrigin: "https://example.org" },
    channelId: "room&1", messageId: "reply", threadRootId: "root",
  });
  await page.getByText("Remove", { exact: true }).click();
  await page.getByText("No highlights in this thread").waitFor();
  await page.getByText("Undo").click();
  assert.equal(await page.locator("blockquote").count(), 1);
  await page.getByText("All", { exact: true }).click();
  assert.equal(await page.locator("blockquote").count(), 2);
});

test("host toast undo, duplicate suppression and overlap boundaries", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => {
    unload();
    window.ui = { toast(options) { window.notice = options; return () => { window.notice = null; }; } };
    load();
  });
  await saveGarden(page);
  const stored = await page.evaluate(() => {
    const node = bodyText.querySelector("b").firstChild;
    select(node, 0, node, 6);
    activate();
    select(node, 3, node, 9);
    activate();
    const undo = notice.action.onClick;
    undo();
    undo();
    return JSON.parse(localStorage.getItem(localStorage.key(0))).items.map(item => item.quote);
  });
  assert.deepEqual(stored, ["garden", "🌱 gar"]);
  await page.waitForFunction(() => CSS.highlights.get(registry)?.size === 2);
  await page.evaluate(() => unload());
  assert.equal(await page.evaluate(() => notice), null);
});

test("menu dismissal clears pending anchor, late activation cannot change it", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => {
    const node = bodyText.querySelector("b").firstChild;
    select(node, 3, node, 9);
    document.querySelector("aside").innerHTML = '<div role="menu">Actions</div>';
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => document.querySelector("[role=menu]").remove());
  await page.waitForFunction(() => matches().length === 0);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test("exact offset and context win when the rest of the text changes", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    const copy = bodyText.innerHTML;
    bodyText.innerHTML = copy + copy;
  });
  await page.waitForFunction(() => CSS.highlights.get(registry)?.values().next().value?.toString() === "garden");
  assert.equal(await page.evaluate(() => [...CSS.highlights.get(registry)][0].startContainer ===
    bodyText.querySelector("b").firstChild), true);
});

test("live revision distinguishes edit, missing quote and unique unchanged-source relocation", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => { message.editId = "original-edit"; });
  await saveGarden(page);
  await page.evaluate(() => {
    show();
    // Buzz reads marker matchers on each message render, even with no menu.
    window.renderRow = editId => {
      message.editId = editId;
      for (const action of actions) if (action.marker) action.matches(message, session);
    };
    bodyText.textContent = "Changed both sides of garden after reformatting";
    renderRow("original-edit");
  });
  await page.waitForFunction(() => CSS.highlights.get(registry)?.values().next().value?.toString() === "garden");
  await page.evaluate(() => renderRow("new-edit"));
  await page.getByText("Message edited").waitFor();
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
  await page.evaluate(() => { bodyText.textContent = "No passage"; renderRow("original-edit"); });
  await page.getByText("Quote not found").waitFor();
  await page.evaluate(() => renderRow(undefined));
  await page.getByText("Message edited").waitFor();
  await page.evaluate(() => { bodyText.textContent = "Read 🌱 garden in spring"; });
  await page.waitForFunction(() => CSS.highlights.has(registry));
  assert.equal(await page.getByText("Message edited").count(), 0);
});

test("omitted controls block paint without claiming the quote disappeared", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    show();
    bodyText.querySelector("b").innerHTML = "🌱 gar<button>control</button>den";
  });
  await page.getByText("Unsupported content").waitFor();
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
  await page.getByText("Remove", { exact: true }).click();
  await page.evaluate(() => { bodyText.parentElement.remove(); });
  await page.getByText("Undo").click();
  assert.equal(await page.getByText("Unsupported content").count(), 0);
});

test("host LoadingRegion owns the delay when available", async t => {
  const page = await pageFor(t);
  assert.deepEqual(await page.evaluate(() => {
    unload();
    window.ui = { LoadingRegion({pending, label}) { window.loading = [pending, label]; return null; } };
    load();
    switchTo({ status: "connecting" });
    show();
    return window.loading;
  }), [true, "Loading highlights…"]);
});

async function toolPage(t) {
  const page = await pageFor(t);
  await page.evaluate(() => {
    message.id = "a".repeat(64);
    message.content = "Read **🌱 garden** [notes](https://example.org)";
    bodyText.parentElement.dataset.messageId = message.id;
    window.add = quote => call("add", { message_id: message.id, quote });
    show();
  });
  return page;
}

test("agent tools share rendered anchors, panel, Undo and registrations across reload", async t => {
  const page = await toolPage(t);
  assert.deepEqual(await page.evaluate(() => [...tools.keys()].sort()), [
    "message_highlights_add", "message_highlights_list", "message_highlights_remove",
  ]);
  assert.match(await page.evaluate(() => [...instructions.values()].join("")), /owner.*explicit/i);
  const added = await page.evaluate(() => add("🌱 garden notes"));
  assert.equal(added.status, "added");
  assert.equal(await page.locator("blockquote").textContent(), "🌱 garden notes");
  await page.waitForFunction(() => CSS.highlights.get(registry)?.size === 1);
  assert.deepEqual(await page.evaluate(async () => {
    const again = await add("🌱 garden notes");
    const [record] = JSON.parse(localStorage.getItem(localStorage.key(0))).items;
    select(bodyText.querySelector("b").firstChild, 0, bodyText.querySelector("a").firstChild, 5);
    return [again.status, again.highlight_id, record.start, matches(), [...CSS.highlights.get(registry)][0].toString()];
  }), ["existing", added.highlight_id, 5, ["Remove highlight"], "🌱 garden notes"]);
  assert.deepEqual(await page.evaluate(async () => {
    window.stale = tools.get("message_highlights_list");
    unload();
    load();
    show();
    const records = await call("list", { message_id: message.id });
    return [tools.size, instructions.size, records.length, records[0].id, records[0].quote];
  }), [3, 1, 1, added.highlight_id, "🌱 garden notes"]);
  await assert.rejects(page.evaluate(() => stale.call(client, { channel: channel.id }, {})), /community/);
  await page.evaluate(highlight_id => call("remove", { highlight_id }), added.highlight_id);
  await page.waitForFunction(() => !CSS.highlights.has(registry));
  await page.getByText("No highlights yet").waitFor();
  await page.getByText("Undo").click();
  await page.waitForFunction(() => CSS.highlights.get(registry)?.size === 1);
});

test("offscreen edited reply keeps original metadata and paints on mount", async t => {
  const page = await toolPage(t);
  const result = await page.evaluate(async () => {
    bodyText.parentElement.remove();
    Object.assign(message, { editId: "b".repeat(64), threadRootId: "root", content: "🌱 Plant in spring." });
    const added = await add("Plant");
    const [record] = JSON.parse(localStorage.getItem(localStorage.key(0))).items;
    bodyText.textContent = message.content;
    document.querySelector("section").append(bodyText.parentElement);
    return [added.status, record.threadRootId, record.start, record.sourceEditId, record.authorId, views];
  });
  assert.deepEqual(result, ["added", "root", 3, "b".repeat(64), "author", 1]);
  await page.waitForFunction(() => CSS.highlights.get(registry)?.size === 1);
  await page.getByText("Open message").click();
  assert.equal(await page.evaluate(() => jump.threadRootId), "root");
  await page.evaluate(() => {
    show();
    bodyText.textContent = "Autumn";
    message.editId = "c".repeat(64);
    matches();
  });
  await page.getByText("Message edited").waitFor();
});

test("tool schema and runtime reject unscoped calls, unexpected fields and invalid input", async t => {
  const page = await toolPage(t);
  const schemas = await page.evaluate(() => [...tools.values()].map(tool => tool.inputSchema));
  for (const schema of schemas) {
    assert.equal(schema.type, "object");
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.channel_id.type, "string");
  }
  assert.deepEqual(schemas.map(s => s.required).sort(), [[], ["highlight_id"], ["message_id", "quote"]]);
  assert.ok(await page.evaluate(() => new TextEncoder().encode([...instructions.values()][0]).length <= 4096));
  await assert.rejects(page.evaluate(() => call("list", {}, {})), /channel or thread/);
  for (const args of [{ message_id: "short" }, { channel_id: "" }, { viewer: "second" }, { quote: "bad" }])
    await assert.rejects(page.evaluate(args => call("list", args), args), /Invalid/);
  await assert.rejects(page.evaluate(() => call("remove", {})), /Invalid/);
  await assert.rejects(page.evaluate(() => add("  ")), /Invalid/);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
});

test("shared channels stay isolated and only confirmed private pairs can target another readable channel", async t => {
  const page = await toolPage(t);
  await page.evaluate(() => {
    window.chat = { id: "personal", visibility: "private", members: ["reader", "agent"] };
    session.channels.list = () => ({ channels: [chat, channel] });
    Object.assign(channel, { channelType: "stream", members: ["reader", "agent", "other"] });
    window.fromChat = (name, args) => call(name, { channel_id: channel.id, ...args }, { channel: chat.id });
  });
  const id = await page.evaluate(async () => {
    const result = await fromChat("add", { message_id: message.id, quote: "garden" });
    return result.highlight_id;
  });
  assert.deepEqual(await page.evaluate(() => call("list", {}, { channel: chat.id })), []);
  assert.deepEqual(await page.evaluate(() => call("list", { message_id: "d".repeat(64) })), []);
  assert.deepEqual(await page.evaluate(() => fromChat("list")), [
    { id, channel_id: "room&1", message_id: "a".repeat(64), author: "Sam", quote: "garden" },
  ]);
  await assert.rejects(page.evaluate(highlight_id => call("remove", { highlight_id }, { channel: chat.id }), id),
    /No such highlight/);
  for (const channel_id of ["personal", "room&1"])
    await assert.rejects(page.evaluate(channel_id => call("list", { channel_id }), channel_id), /private chat/);
  for (const patch of [{ cached: true }, { metadataCached: true }, { metadataPending: true },
    { visibility: "public" }, { visibility: undefined }, { members: ["agent", "reader", "other"] }]) {
    await assert.rejects(page.evaluate(patch => {
      const before = chat;
      window.chat = { ...chat, ...patch };
      return fromChat("list").finally(() => { window.chat = before; });
    }, patch), /private chat|unconfirmed/);
  }
  for (const patch of [{ cached: true }, { metadataCached: true }, { members: ["agent"] }, { members: ["reader"] },
    { viewerMembership: { pubkey: "reader", joined: false } }, { members: [], visibility: "public", hidden: true },
    { members: [], visibility: "public", channelType: "dm" }]) {
    await assert.rejects(page.evaluate(patch => {
      session.channels.list = () => ({ channels: [chat, { ...channel, ...patch }] });
      return fromChat("list");
    }, patch), /access/);
  }
  await page.evaluate(highlight_id => {
    session.channels.list = () => ({ channels: [chat, { ...channel, members: [], visibility: "public" }] });
    return fromChat("remove", { highlight_id });
  }, id);
  assert.deepEqual(await page.evaluate(() => call("list", {})), []);
});

test("agent refuses missing, ambiguous, stale, excluded and unrendered formatted passages", async t => {
  const page = await toolPage(t);
  await assert.rejects(page.evaluate(() => add("**🌱 garden**")), /Quote not found/);
  await assert.rejects(page.evaluate(() => {
    window.rendered = { ...message, editId: "old" };
    return add("garden");
  }), /displayed revision/);
  await assert.rejects(page.evaluate(() => {
    delete window.rendered;
    bodyText.innerHTML = "aa<button>control</button>a";
    return add("aa");
  }), /Multiple matches/);
  await assert.rejects(page.evaluate(() => add("aaa")), /controls/);
  await page.evaluate(() => bodyText.parentElement.remove());
  for (const content of ["**garden**", "[garden](https://example.org)", "`garden`", "garden &amp; soil",
    "garden :custom:", "@Sam garden", "garden\nsoil", "garden<br>soil", "garden\n\nsoil"]) {
    await assert.rejects(page.evaluate(content => { message.content = content; return add("garden"); }, content),
      /Open the formatted message/);
  }
  assert.deepEqual(await page.evaluate(() => [localStorage.length, views]), [0, 0]);
});

test("agent needs an available exact target and matching live revision, even for edits", async t => {
  const page = await toolPage(t);
  await page.evaluate(() => {
    const thread = session.thread;
    session.thread = (...args) => {
      const view = thread(...args);
      return { ...view, snapshot: () => ({ ...view.snapshot(), ...window.snapshotPatch }) };
    };
    const effective = client.effectiveEdit;
    client.effectiveEdit = async (...args) => ({ ...await effective(...args), ...window.eventPatch });
  });
  for (const patch of [{ targetStatus: "unavailable" }, { status: "error" }, { target: undefined },
    { target: { id: "a".repeat(64), channelId: "other" } }])
    await assert.rejects(page.evaluate(p => { window.snapshotPatch = p; return add("garden"); }, patch), /unavailable/);
  await page.evaluate(() => { delete window.snapshotPatch; message.messageData = "card"; });
  await assert.rejects(page.evaluate(() => add("garden")), /unsupported/);
  await page.evaluate(() => { delete message.messageData; });
  for (const patch of [{ kind: 40008 }, { id: "other" }, { kind: 40003 }, { tags: [["h", "other"]] }])
    await assert.rejects(page.evaluate(p => { window.eventPatch = p; return add("garden"); }, patch), /revision/);
  await assert.rejects(page.evaluate(() => {
    message.editId = "b".repeat(64);
    window.eventPatch = { id: "old" };
    return add("garden");
  }), /revision/);
  await assert.rejects(page.evaluate(() => { delete client.effectiveEdit; return add("garden"); }), /verify/);
  assert.deepEqual(await page.evaluate(() => [localStorage.length, views]), [0, 0]);
});

test("tool reads release exact views and reject revoked access, cancellation, community changes and unload", async t => {
  const page = await toolPage(t);
  for (const patch of [{ owner: undefined }, { owner: "someone" }, { communityOrigin: undefined },
    { communityOrigin: "https://example.net" }]) {
    await assert.rejects(page.evaluate(patch => {
      const before = client;
      window.client = { ...client, ...patch };
      return call("list", {}).finally(() => { window.client = before; });
    }, patch), /community/);
  }
  for (const change of ["source", "target", "abort", "community", "unload"]) {
    await assert.rejects(page.evaluate(async change => {
      const chat = { id: "personal", members: ["agent", "reader"], visibility: "private" };
      const controller = new AbortController();
      channel.members = ["agent", "reader"];
      session.channels.list = () => ({ channels: [chat, channel] });
      client.signal = controller.signal;
      let finish;
      client.effectiveEdit = () => new Promise(resolve => { finish = resolve; });
      const task = call("add", { message_id: message.id, quote: "garden", channel_id: channel.id }, { channel: chat.id });
      if (change === "source") chat.members.push("other");
      if (change === "target") channel.members.pop();
      if (change === "abort") controller.abort();
      if (change === "community") switchTo({ viewer: "another" });
      if (change === "unload") unload();
      finish({ kind: 9, id: message.id, tags: [["h", channel.id]] });
      await task;
    }, change), /private chat|access|abort|community/i);
    assert.deepEqual(await page.evaluate(() => [localStorage.length, views]), [0, 0]);
    if (change === "community") await page.evaluate(() => switchTo({ viewer: "reader" }));
  }
});

test("agent storage failures never report success or overwrite previous excerpts", async t => {
  const page = await toolPage(t);
  await saveGarden(page);
  const id = await page.evaluate(async () => {
    Storage.prototype.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
    return (await call("list", {}))[0].id;
  });
  await assert.rejects(page.evaluate(() => add("notes")), /storage is full/);
  await assert.rejects(page.evaluate(highlight_id => call("remove", { highlight_id }), id), /storage is full/);
  assert.deepEqual(await page.evaluate(async () => (await call("list", {})).map(r => r.quote)), ["garden"]);
});

test("tools use the latest stored IDs even before another window’s storage event", async t => {
  const page = await toolPage(t);
  await saveGarden(page);
  const result = await page.evaluate(async () => {
    const key = localStorage.key(0);
    const data = JSON.parse(localStorage.getItem(key));
    data.items[0].id = "replacement";
    localStorage.setItem(key, JSON.stringify(data));
    return [await add("garden"), (await call("list", {})).map(r => r.id)];
  });
  assert.deepEqual(result, [{ status: "existing", highlight_id: "replacement" }, ["replacement"]]);
  await page.evaluate(() => localStorage.setItem(localStorage.key(0), "{"));
  await assert.rejects(page.evaluate(() => call("list", {})), /read highlights/);
});

test("offscreen Markdown rules and empty list markers have no visible passage", async t => {
  const page = await toolPage(t);
  await page.evaluate(() => bodyText.parentElement.remove());
  for (const content of ["---", "----", "-- -", "-", "+", "1.", "2)"]) {
    await assert.rejects(page.evaluate(text => {
      message.content = text;
      return add(text);
    }, content), /Open the formatted message/);
  }
  assert.equal(await page.evaluate(async () => {
    message.content = "-5 degrees";
    return (await add(message.content)).status;
  }), "added");
});

test("write-time authorization failures reach the agent without storage alerts or writes", async t => {
  const page = await toolPage(t);
  await saveGarden(page);
  await page.evaluate(() => {
    unload();
    window.toasts = [];
    window.ui = { toast({ message }) { toasts.push(message); return () => {}; } };
    load();
    show();
    window.writes = 0;
    Storage.prototype.setItem = () => { writes++; };
  });
  for (const action of ["add", "remove"]) {
    for (const change of ["access", "community", "abort", "revision"]) {
      if (change === "revision" && action === "remove") continue;
      await assert.rejects(page.evaluate(async ({ action, change }) => {
        const [{ id }] = await call("list", {});
        const controller = new AbortController();
        client.signal = controller.signal;
        const get = Storage.prototype.getItem;
        let reads = 0;
        Storage.prototype.getItem = function (key) {
          // First read finds the record. The second merges the latest store before writing.
          if (++reads === 2) {
            if (change === "access") channel.members.pop();
            if (change === "community") client.communityOrigin = "https://example.net";
            if (change === "abort") controller.abort();
            if (change === "revision") message.editId = "changed";
          }
          return get.call(this, key);
        };
        try {
          await (action === "add" ? add("notes") : call("remove", { highlight_id: id }));
        } finally {
          Storage.prototype.getItem = get;
          channel.members = ["reader", "agent"];
          client.communityOrigin = relay.origin;
          delete client.signal;
          delete message.editId;
        }
      }, { action, change }), new RegExp(change, "i"));
      assert.deepEqual(await page.evaluate(() => [writes, toasts, views]), [0, [], 1]);
      assert.equal(await page.getByRole("alert").count(), 0);
    }
  }
  await page.evaluate(() => unload());
});

test("message menu, tab, Solo launcher and empty states render accessible outline icons", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => {
    unload();
    window.ui = { EmptyState: ({ icon }) => icon };
    load();
    window.selectGarden = () => {
      const node = bodyText.querySelector("b").firstChild;
      select(node, 3, node, 9);
      showIcons();
    };
    selectGarden();
    show(true);
  });
  async function outline(locator) {
    return locator.locator("svg").evaluate(svg => {
      const attr = name => svg.getAttribute(name);
      if (attr("viewBox") !== "0 0 24 24" || attr("aria-hidden") !== "true" || attr("focusable") !== "false" ||
          attr("stroke") !== "currentColor" || attr("fill") !== "none" || attr("stroke-width") !== "2" ||
          attr("stroke-linecap") !== "round" || attr("stroke-linejoin") !== "round" ||
          !svg.getBoundingClientRect().width || !svg.querySelector("path").getTotalLength()) throw Error("Bad icon");
      return svg.querySelector("path").getAttribute("d");
    });
  }
  const highlighter = await outline(page.getByRole("menuitem", { name: "Highlight selection" }));
  assert.equal(await outline(page.getByRole("tab", { name: "Highlights" })), highlighter);
  assert.equal(await outline(page.getByRole("button", { name: "View highlights" })), highlighter);
  await page.evaluate(() => show());
  assert.equal(await outline(page.locator("main")), highlighter);
  await page.getByText("Current thread").click();
  assert.equal(await outline(page.locator("main")), highlighter);
  await page.evaluate(() => { selectGarden(); activate(); selectGarden(); });
  assert.notEqual(await outline(page.getByRole("menuitem", { name: "Remove highlight" })), highlighter);
});

function gardenPoint(page) {
  return page.evaluate(() => {
    const range = document.createRange();
    range.setStart(bodyText.querySelector("b").firstChild, 3);
    range.setEnd(bodyText.querySelector("b").firstChild, 9);
    const rect = range.getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  });
}

async function clickGarden(page) {
  await page.mouse.click(...await gardenPoint(page));
  await page.getByRole("menu", { name: "Highlight actions" }).waitFor();
}

test("hover marks only the shortest painted text and clears the pointer without touching messages", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    select(bodyText.querySelector("b").firstChild, 0, bodyText.querySelector("a").firstChild, 5);
    activate();
  });
  await page.waitForFunction(() => CSS.highlights.get(registry).size === 2);
  assert.deepEqual(await page.evaluate(() => {
    const underline = CSS.highlights.get(registry + "-underline");
    return [underline.priority, underline.size, [...underline].every(range => CSS.highlights.get(registry).has(range))];
  }), [0, 2, true]);
  const row = page.locator("[data-message-id]");
  const original = await row.innerHTML();
  const point = await gardenPoint(page);
  const hover = async () => {
    await page.mouse.move(...point);
    await page.waitForFunction(() => CSS.highlights.has(registry + "-hover"));
    assert.deepEqual(await page.evaluate(() => {
      const mark = CSS.highlights.get(registry + "-hover");
      return [mark.priority, ...Array.from(mark, String), getComputedStyle(bodyText.querySelector("b")).cursor];
    }), [1, "garden", "pointer"]);
    assert.equal(await row.innerHTML(), original);
  };
  const cleared = () => page.waitForFunction(() => !CSS.highlights.has(registry + "-hover") &&
    !document.documentElement.hasAttribute("data-bmh-hot") && getComputedStyle(bodyText.querySelector("b")).cursor !== "pointer");
  for (const leave of [
    () => page.locator("a").hover(),
    () => page.mouse.move(3, 3),
    () => page.evaluate(() => window.dispatchEvent(new Event("blur"))),
    () => page.evaluate(() => document.querySelector("section").dispatchEvent(new Event("scroll"))),
    () => page.evaluate(() => getSelection().selectAllChildren(bodyText)),
    () => page.evaluate(() => switchTo({ scope: "other" })),
    () => page.evaluate(() => unload()),
  ]) {
    await page.evaluate(() => getSelection().removeAllRanges());
    await page.waitForFunction(() => CSS.highlights.has(registry));
    await hover();
    await leave();
    await cleared();
  }
  await page.mouse.move(3, 3);
  await page.mouse.move(...point);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await cleared();
});

test("hover clears on pointer down and when a message is recycled", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  const point = await gardenPoint(page);
  await page.mouse.move(...point);
  await page.waitForFunction(() => CSS.highlights.has(registry + "-hover"));
  await page.mouse.down();
  await page.waitForFunction(() => !CSS.highlights.has(registry + "-hover"));
  await page.mouse.move(3, 3);
  await page.mouse.up();
  await page.evaluate(() => getSelection().removeAllRanges());
  await page.mouse.move(...point);
  await page.waitForFunction(() => CSS.highlights.has(registry + "-hover"));
  await page.evaluate(() => { bodyText.parentElement.dataset.messageId = "other"; });
  await page.waitForFunction(() => !CSS.highlights.has(registry + "-hover") &&
    !document.documentElement.hasAttribute("data-bmh-hot"));
});

test("Edit opens a DM launcher, reuses the panel and reveals a filtered highlight", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => { channel.channelType = "dm"; show(true); });
  await saveGarden(page);
  const original = await page.locator("[data-message-action-anchor]").innerHTML();
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await page.getByText("Current thread").click();
    await clickGarden(page);
    assert.deepEqual(await page.getByRole("menuitem").allTextContents(), ["Edit", "Remove"]);
    await page.keyboard.press("Enter");
    await page.locator("li:focus").waitFor();
    assert.equal(await page.locator("li:focus blockquote").textContent(), "garden");
    assert.equal(await page.evaluate(() => toggles), 1);
    assert.equal(await page.locator("li:focus").evaluate(row => getComputedStyle(row).outlineWidth), "2px");
  }
  assert.equal(await page.locator("[data-message-action-anchor]").innerHTML(), original);
  assert.equal(await page.evaluate(() => CSS.highlights.get(registry).priority), -1);
});

test("Edit requests a matching panel when no launcher is mounted", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => { message.threadRootId = "root"; });
  await saveGarden(page);
  await clickGarden(page);
  assert.equal(await page.locator('.bmh-quick-menu svg[aria-hidden="true"]').count(), 2);
  await page.getByRole("menuitem", { name: "Remove" }).hover();
  assert.equal(await page.locator(":focus").textContent(), "Remove");
  assert.equal(await page.locator(":focus").evaluate(button => getComputedStyle(button).outlineStyle), "none");
  await page.getByRole("menuitem", { name: "Edit" }).click({ position: { x: 20, y: 16 } });
  await page.locator("li:focus").waitFor();
  assert.deepEqual(await page.locator("li:focus").evaluate(row => {
    const style = getComputedStyle(row);
    return [style.outlineStyle, style.boxShadow !== "none", style.paddingLeft];
  }), ["none", true, "12px"]);
  assert.deepEqual(await page.evaluate(() => [
    requested.channelId, requested.rootId, panel.matches(requested.target), panel.matches("other"),
  ]), ["room&1", "root", true, false]);
});

test("menu keys restore focus and Remove deletes only the shortest overlap with Undo", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => {
    select(bodyText.querySelector("b").firstChild, 0, bodyText.querySelector("a").firstChild, 5);
    activate();
    show();
    document.querySelector("[data-message-actions]").focus();
  });
  await page.waitForFunction(() => CSS.highlights.get(registry).size === 2);
  await clickGarden(page);
  for (const [key, label] of [["ArrowUp", "Remove"], ["ArrowDown", "Edit"]]) {
    await page.keyboard.press(key);
    assert.equal(await page.locator(":focus").textContent(), label);
  }
  await page.keyboard.press("Escape");
  await page.locator("[data-message-actions]:focus").waitFor();
  await clickGarden(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  assert.deepEqual(await page.locator("blockquote").allTextContents(), ["🌱 garden notes"]);
  await page.locator("[data-message-actions]:focus").waitFor();
  await page.getByText("Undo").click();
  await page.waitForFunction(() => CSS.highlights.get(registry).size === 2);
});

test("link, double click, right click and drag retain native behavior", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => {
    select(bodyText.querySelector("b").firstChild, 0, bodyText.querySelector("a").firstChild, 5);
    activate();
  });
  await page.waitForFunction(() => CSS.highlights.has(registry));
  const bold = page.locator("b");
  const box = await bold.boundingBox();
  for (const gesture of [
    () => page.locator("a").click(),
    ...["Meta", "Control", "Alt", "Shift"].map(key => () => bold.click({ modifiers: [key] })),
    () => bold.dblclick(),
    () => bold.click({ clickCount: 3 }),
    () => bold.click({ button: "right" }),
    async () => {
      await page.mouse.move(box.x + 2, box.y + 5);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 2, box.y + 5, { steps: 6 });
      await page.mouse.up();
      assert.ok(await page.evaluate(() => getSelection().toString()));
    },
  ]) {
    await page.evaluate(() => getSelection().removeAllRanges());
    await gesture();
    await page.waitForTimeout(350);
    assert.equal(await page.getByRole("menu").count(), 0);
  }
});

test("menu dismisses on outside click, scroll, resize, relay switch and unload", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  for (const dismiss of [
    () => page.mouse.click(2, 2),
    () => page.evaluate(() => document.querySelector("section").dispatchEvent(new Event("scroll"))),
    () => page.setViewportSize({ width: 320, height: page.viewportSize().height }),
    () => page.evaluate(() => switchTo({ scope: "other" })),
    () => page.evaluate(() => unload()),
  ]) {
    await page.waitForFunction(() => CSS.highlights.has(registry));
    await clickGarden(page);
    await dismiss();
    await page.locator(".bmh-quick-menu").waitFor({ state: "detached" });
  }
  assert.equal(await page.evaluate(() => CSS.highlights.has(registry)), false);
});

test("editing a message dismisses its menu before an action can run", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await clickGarden(page);
  await page.evaluate(() => { bodyText.querySelector("p:last-child").append(" More"); });
  await page.locator(".bmh-quick-menu").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem(localStorage.key(0))).items.length), 1);
});

test("Edit reveals a retained hidden tab and focuses the saved passage", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => show());
  await page.getByText("Current thread").click();
  await page.locator("li").waitFor({ state: "detached" });
  await page.evaluate(() => retainPanel());
  await clickGarden(page);
  await page.keyboard.press("Enter");
  await page.locator("li:focus").waitFor();
  assert.equal(await page.evaluate(() => toggles), 1);
});

test("Edit never toggles a pressed launcher or steals later composer focus", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => { window.pressed = true; show(true); });
  await clickGarden(page);
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => !!(window.toggles || window.requested)), false);
  await page.evaluate(() => {
    const composer = document.createElement("input");
    document.body.append(composer);
    composer.focus();
    show();
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await page.locator("input:focus").waitFor();
});

test("Edit explains how to open Highlights when no opener is available", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => { delete ctx.panels.requestOpen; });
  await clickGarden(page);
  await page.keyboard.press("Enter");
  await page.getByText("Open View highlights from the channel menu to manage this highlight.").waitFor();
});

test("a fully highlighted paragraph only responds on its text", async t => {
  const page = await pageFor(t);
  await page.evaluate(() => {
    bodyText.innerHTML = "<p>First line</p><p>Mid</p><p>Last line</p>";
    select(bodyText.firstChild.firstChild, 2, bodyText.lastChild.firstChild, 3);
    activate();
  });
  await page.waitForFunction(() => CSS.highlights.has(registry));
  const middle = page.getByText("Mid", { exact: true });
  await middle.click({ position: { x: 240, y: 8 } });
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole("menu").count(), 0);
  await middle.click({ position: { x: 8, y: 8 } });
  await page.getByRole("menu").waitFor();
});

test("a stalled panel open expires before a later mount", async t => {
  const page = await pageFor(t);
  await saveGarden(page);
  await page.evaluate(() => { window.pressed = true; show(true); });
  await clickGarden(page);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(2100);
  await page.evaluate(() => show());
  await page.locator("li").waitFor();
  assert.equal(await page.locator("li:focus").count(), 0);
});
