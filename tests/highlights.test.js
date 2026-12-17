import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const source = readFileSync("plugins/message-highlights/plugin.js", "utf8");
const fixture = buildSync({ entryPoints: ["tests/fixture.js"], bundle: true, write: false }).outputFiles[0].text;
let browser;
before(async () => { browser = await chromium.launch(); });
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
  assert.equal(await page.getByText("Message deleted").count(), 0);
  await page.evaluate(() => document.querySelector("section").append(row.cloneNode(true)));
  await page.waitForFunction(() => CSS.highlights.has(registry));
  assert.deepEqual(await page.evaluate(() => {
    unload();
    return [CSS.highlights.has(registry), CSS.highlights.has("buzz-message-highlight"),
      document.querySelectorAll("style").length, views];
  }), [false, true, 1, 0]);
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
