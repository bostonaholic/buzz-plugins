import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium } from "playwright";

const code = readFileSync("plugins/github-thread-finder/plugin.js", "utf8");
const bundle = buildSync({
  entryPoints: ["tests/github-thread-finder-fixture.js"],
  bundle: true,
  write: false,
}).outputFiles[0].text;
let browser;
before(async () => {
  browser = await chromium.launch();
});
after(() => browser.close());

async function fixture(t) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  page.setDefaultTimeout(3000);
  await page.route("**/*", (route) => {
    if (route.request().url() !== "https://example.org/") {
      errors.push("Unexpected request");
      return route.abort();
    }
    return route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><style>body{color-scheme:light dark;background:Canvas;color:CanvasText}</style><body>",
    });
  });
  await page.goto("https://example.org/");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const plugin = await import(url);
    URL.revokeObjectURL(url);
    data.load = () => plugin.apply(data.ctx);
    data.load();
  }, code);
  return page;
}

test("search supplement normalizes routes without reads and rejects ambiguous input", async (t) => {
  const p = await fixture(t);
  const result = await p.evaluate(() => {
    const search = (query) =>
      data.supplement.search({
        query,
        scope: { viewer: "viewer", communityOrigin: "https://example.org" },
        limit: 1,
        signal: new AbortController().signal,
      }).items[0]?.target.route.params.ref ?? null;
    return [
      [
        "https://www.github.com/ACME/Rocket/pull/00123/files?q=1#discussion_r1",
        data.ref + "/checks",
        data.ref + "/commits/ab",
        "acme/rocket/issues/123",
        "acme/rocket#123",
        "https://git.example.org:8443/acme/rocket/issues/123/#issuecomment-1",
        "#123",
        "acme/rocket#0",
        "acme/rocket#123x",
        "http://github.com/acme/rocket/pull/123",
        "https://user:@github.com/acme/rocket/pull/123",
        data.ref + "%2Ffiles",
        data.ref + "a",
      ].map(search),
      data.reads.length,
    ];
  });
  const ref = "https://github.com/acme/rocket/pull/123";
  assert.deepEqual(result, [
    [
      ref,
      ref,
      ref,
      "https://github.com/acme/rocket/issues/123",
      "acme/rocket#123",
      "https://git.example.org:8443/acme/rocket/issues/123",
      ...Array(7).fill(null),
    ],
    0,
  ]);
});

test("all tiers, current Solo UUID, deterministic order, exact reply, copy and topic targets", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.addSolo();
    const { event, ref, solo } = data;
    data.channels.push({ id: "topic", name: "planning", description: ref });
    data.messages.push(event(8, ref, solo), event(9, ref, "launch", 9, 20), event(10, ref, "launch", 9, 20));
    data.messages.reverse();
    data.page(ref);
  });
  await p.locator("li").last().waitFor();
  assert.deepEqual(await p.locator("li .gt-line:first-child small").allTextContents(), [
    "Linked PR",
    "Thread root",
    "2 matches",
    "Mention",
    "Channel topic",
  ]);
  const thread = p.locator("li").nth(1);
  await thread.getByText("Copy link").click();
  assert.equal(
    new URL(await p.evaluate(() => data.copied)).searchParams.get("thread"),
    "1".padStart(64, "0"),
  );
  await thread.locator("summary").click();
  await thread.getByRole("button", { name: /Mina/ }).click();
  await p.locator("li").last().getByText("Open chat").click();
  const [reply, topic] = await p.evaluate(() => data.opens);
  assert.equal(reply.messageId, "3".padStart(64, "0"));
  assert.equal(reply.threadRootId, "1".padStart(64, "0"));
  assert.equal(topic.channelId, "topic");
  assert.ok(!("messageId" in topic));
  await p.evaluate(() => {
    data.artifacts[0].content = '{"url":null}';
    data.messages = [];
    data.page("acme/rocket#123");
  });
  await p.waitForFunction(() => document.querySelectorAll("li").length === 1);
  assert.equal(await p.locator("li strong").textContent(), "#planning");
});

test("current edits, deletes, agent envelope and exact identity", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    const { event, ref } = data;
    data.messages = [
      event(1, ref),
      event(2, "old"),
      event(3, ref),
      event(4, ref),
      event(5, JSON.stringify({ content: "[link](" + ref + "/files)" }), "launch", 40002),
      ...[
        ref + "4",
        ref + "x",
        "other/rocket#123",
        "acme/other#123",
        "https://github.com.evil.test/acme/rocket/pull/123",
        "https://git.example.org/acme/rocket/pull/123",
        "acme/rocket#1234",
      ].map((text, i) => event(30 + i, text)),
    ];
    data.aux = [
      event(11, "removed", "launch", 40003, 1),
      event(12, "new ACME/rocket#123", "launch", 40003, 2),
      { ...event(13, "", "launch", 5, 3), pubkey: "mina" },
      event(14, "", "launch", 9005, 4),
    ];
    data.page(ref);
  });
  await p.locator("li").first().waitFor();
  assert.deepEqual(await p.locator("li p").allTextContents(), [
    "[link](https://github.com/acme/rocket/pull/123/files)",
    "new ACME/rocket#123",
  ]);
  await p.evaluate(() => {
    data.fail = true;
    data.page("acme/rocket#123");
  });
  await p.getByText(/Incomplete results/).waitFor();
  assert.equal(await p.locator("li").count(), 0);
});

test("page denied clipboard, paste once, keyboard and unload", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.denied = true;
    data.page();
  });
  await p.getByText("Paste", { exact: true }).click();
  await p.getByText(/Ctrl\+V/).waitFor();
  await p.evaluate(() => {
    data.unload();
    data.load();
    data.page();
  });
  await p.locator("input").evaluate((el) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", data.ref);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
  });
  await p.locator("li").first().waitFor();
  assert.equal(await p.evaluate(() => data.reads.filter((f) => f.search).length), 5);
  await p.keyboard.press("ArrowDown");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => data.opens.length === 1);
  assert.equal(await p.evaluate(() => data.opens[0].channelId), "design");
  assert.equal(
    await p.evaluate(() => {
      data.unload();
      return data.listeners.size;
    }),
    0,
  );
});

test("scope changes abort reads, clear the input and remove destinations", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => data.page(data.ref));
  await p.locator("li").first().waitFor();
  await p.evaluate(() => {
    data.delay = 80;
    data.page("acme/rocket#123");
  });
  await p.getByText("Searching Buzz…").waitFor();
  await p.evaluate(() => {
    data.snapshot = { ...data.snapshot, viewer: "next" };
    data.notify();
  });
  await p.waitForFunction(() => data.aborted);
  assert.equal(await p.locator("li").count(), 0);
  assert.equal(await p.locator("input").inputValue(), "");
  await p.getByText("Press ⌘K and paste a GitHub issue or pull request URL.").waitFor();
});

test("enterprise host, NIP-10 last marked references and empty results", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    const ref = "https://git.example.org:8443/acme/rocket/issues/123";
    const hit = data.event(21, ref, "design", 40008);
    hit.tags.push(
      ["e", data.id(1), "", "root"],
      ["e", data.id(2), "", "reply"],
      ["e", data.id(6), "", "root"],
      ["e", "bad", "", "reply"],
    );
    data.messages.push(hit, data.event(22, ref.replace(":8443", "")));
    data.page(ref);
  });
  await p.getByText("Open thread").click();
  assert.equal(await p.evaluate(() => data.opens[0].threadRootId), "6".padStart(64, "0"));
  await p.evaluate(() => data.page("acme/rocket#700"));
  await p.getByText(/No conversations/).waitFor();
  assert.equal(await p.locator("li").count(), 0);
});

test("failed activation context can retry, invalid input and no overflow at narrow widths", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.snapshot.status = "disconnected";
    data.page(data.ref);
  });
  await p.getByText(/Couldn’t search/).waitFor();
  await p.evaluate(() => {
    data.snapshot = { ...data.snapshot, status: "ready" };
    data.notify();
  });
  await p.locator("input").fill("#123");
  await p.keyboard.press("Enter");
  await p.getByText(/Include the owner/).waitFor();
  await p.getByText("Paste", { exact: true }).click();
  await p.locator("li").first().waitFor();
  for (const width of [1280, 320]) {
    for (const colorScheme of ["dark", "light"]) {
      await p.setViewportSize({ width, height: 800 });
      await p.emulateMedia({ colorScheme });
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (process.env.FINDER_STILLS)
        await p.screenshot({
          path: process.env.FINDER_STILLS + "/page-" + width + "-" + colorScheme + ".png",
        });
    }
  }
});

test("channel-less removals, including edits, and root author checks", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    const { event, ref } = data;
    const unscoped = (...args) => {
      const e = event(...args);
      e.tags.shift();
      return e;
    };
    data.messages = [
      event(1, "root"),
      event(2, "keep " + ref, "launch", 9, 1),
      event(4, ref),
      event(5, "restored " + ref),
      event(6, "root"),
      event(7, "hidden " + ref, "launch", 9, 6),
      event(8, "edited away " + ref),
      event(9, "missing root " + ref, "launch", 9, 99),
    ];
    data.aux = [
      { ...unscoped(11, "", "launch", 5, 1), pubkey: "mina" },
      unscoped(12, "", "launch", 9005, 4),
      unscoped(13, "removed", "launch", 40003, 5),
      unscoped(14, "", "launch", 5, 13),
      unscoped(15, "", "launch", 5, 6),
      unscoped(16, "removed", "launch", 40003, 8),
      unscoped(17, "", "launch", 9005, 99),
    ];
    data.page(ref);
  });
  await p.locator("ol[aria-busy=false] li").first().waitFor();
  assert.deepEqual(
    await p.locator("li p").allTextContents(),
    ["restored ", "keep "].map((s) => s + "https://github.com/acme/rocket/pull/123"),
  );
  await p.getByText(/Incomplete results.*message history/).waitFor();
  assert.ok(await p.evaluate(() => data.reads.filter((f) => f["#e"]).every((f) => !f["#h"])));
});

test("attributed envelope edits and relay thread summary render with host controls", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    const { event, id, ref } = data;
    data.unload();
    data.useUI = true;
    data.load();
    data.messages = ["actor", "p"].map((tag, i) => {
      const e = event(i + 1, JSON.stringify({ content: ref }), "launch", 40002);
      e.pubkey = "authority";
      e.tags.unshift([tag, id(77)]);
      return e;
    });
    data.aux = [
      { ...event(10, JSON.stringify({ content: "edited " + ref }), "launch", 40003, 1), pubkey: id(77) },
      { ...event(11, '{"reply_count":1}', "launch", 39005, 1), pubkey: "relay" },
    ];
    data.page(ref);
  });
  await p.getByText("Thread root").waitFor();
  assert.match(await p.locator("li").first().innerText(), /edited/);
  assert.equal(await p.locator("li small").filter({ hasText: "Kai" }).count(), 2);
  assert.equal(await p.locator("button[data-ui]").filter({ hasText: "Open thread" }).count(), 1);
  assert.deepEqual(await p.evaluate(() => data.reads.filter((f) => f.search).map((f) => f.search)), [
    '"acme/rocket" 123',
    '"rocket" 123',
    '"github.com" 123',
    "https://github.com/acme/rocket/pull/123",
    "https://github.com/acme/rocket/issues/123",
  ]);
});

test("pending metadata warns and only failed navigation announces failure", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.channels[1].metadataPending = true;
    data.page(data.ref);
  });
  await p.getByText(/Incomplete results.*channel/).waitFor();
  assert.equal(await p.locator("li").count(), 1);
  for (const status of ["cancelled", "superseded", "failed"]) {
    await p.evaluate((status) => (data.openStatus = status), status);
    await p.getByText("Open thread").click();
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    assert.equal(
      await p.getByRole("status", { includeHidden: true }).textContent(),
      status === "failed" ? "Couldn’t open this conversation." : "",
    );
  }
});

test("native Search echoes the query, bounds text and opens the ranked results page", async (t) => {
  const p = await fixture(t);
  const row = await p.evaluate(() => {
    const query = data.ref + "/files?view=1#discussion_r5";
    const row = data.search(" " + query + " ");
    const long = data.search(data.ref + "?x=" + "a".repeat(201));
    const issue = data.search("acme/rocket/issues/123");
    const huge = data.search("acme/" + "r".repeat(220) + "#123");
    return { row, query, long, issue, huge, primary: !!data.registration.primary, reads: data.reads.length };
  });
  assert.equal(row.primary, false);
  assert.equal(row.reads, 0);
  assert.equal(row.row.label, row.query);
  assert.equal(row.long.label, "acme/rocket #123");
  assert.equal(row.row.detail, "Find acme/rocket #123 · Pull request");
  assert.equal(row.issue.detail, "Find acme/rocket #123 · Issue");
  assert.ok(row.huge.label.length <= 200 && row.huge.detail.length <= 200);
  assert.deepEqual(row.row.target, {
    kind: "page",
    version: 1,
    pluginId: "bostonaholic.github-thread-finder",
    pageId: "finder",
    scope: { viewer: "viewer", communityOrigin: "https://example.org" },
    route: { version: 1, params: { ref: "https://github.com/acme/rocket/pull/123" } },
  });
  await p.evaluate((target) => data.visit(target), row.row.target);
  await p.locator("li").first().waitFor();
  assert.deepEqual(await p.locator("li strong").allTextContents(), ["#launch", "#design"]);
  assert.ok(await p.locator("input").evaluate((el) => el === document.activeElement));
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => data.opens.length === 1);
  assert.ok(
    await p.evaluate(
      () => data.opens[0].threadRootId === data.id(1) && data.opens[0].messageId === data.id(1),
    ),
  );
});

test("ready session warms Solo hints once, notifies search and isolates scopes", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.addSolo();
    data.load();
    data.notifications = 0;
    data.stop = data.supplement.subscribe(() => data.notifications++);
  });
  await p.waitForFunction(() => data.notifications === 1);
  const details = await p.evaluate(() => {
    const detail = data.search("acme/rocket#123").detail;
    for (let i = 0; i < 10; i++) data.search(data.ref);
    const viewer = data.search(data.ref, { viewer: "other", communityOrigin: data.snapshot.origin }).detail;
    const origin = data.search(data.ref, {
      viewer: "viewer",
      communityOrigin: "https://other.example.org",
    }).detail;
    const reads = data.reads.length;
    data.stop();
    data.snapshot = { ...data.snapshot, generation: 2, status: "connecting" };
    data.notify();
    return {
      detail,
      viewer,
      origin,
      reads,
      after: data.search(data.ref).detail,
      notifications: data.notifications,
    };
  });
  assert.equal(details.detail, "Linked Solo chat · Flight checks · Find acme/rocket #123");
  assert.equal(details.reads, 1);
  assert.equal(details.notifications, 1);
  for (const key of ["viewer", "origin", "after"])
    assert.equal(details[key], "Find acme/rocket #123 · Pull request");
});

test("in-flight Solo reads cannot repopulate another session or survive unload", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.addSolo();
    data.pending = [];
    data.hold = (signal) => new Promise((resolve) => data.pending.push({ signal, resolve }));
    data.load();
  });
  await p.waitForFunction(() => data.pending.length === 1);
  await p.evaluate(() => {
    data.snapshot = { ...data.snapshot, scope: "other", viewer: "next" };
    data.notify();
    data.pending[0].resolve();
  });
  await p.waitForFunction(() => data.pending.length === 2);
  assert.ok(await p.evaluate(() => data.pending[0].signal.aborted));
  assert.equal(await p.evaluate(() => data.search(data.ref).detail), "Find acme/rocket #123 · Pull request");
  assert.ok(
    await p.evaluate(() => {
      data.unload();
      data.pending[1].resolve();
      return data.pending[1].signal.aborted && !data.search(data.ref) && !data.listeners.size;
    }),
  );
});

test("Solo hints follow readiness and access without reads on unrelated channel changes", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.addSolo();
    data.channels.at(-1).name = "Flight\n" + "x".repeat(220);
    data.snapshot = { ...data.snapshot, status: "connecting" };
    data.load();
  });
  assert.equal(await p.evaluate(() => data.reads.length), 0);
  await p.evaluate(() => {
    data.snapshot = { ...data.snapshot, status: "ready" };
    data.notify();
  });
  await p.waitForFunction(() => data.search(data.ref).detail.startsWith("Linked Solo chat"));
  const result = await p.evaluate(() => {
    const detail = data.search(data.ref).detail;
    data.channels.reverse();
    data.channels[1].name = "other";
    data.notify();
    const retained = data.search(data.ref).detail;
    data.channels[0].metadataCached = true;
    data.notify();
    return { detail, retained, after: data.search(data.ref).detail, reads: data.reads.length };
  });
  assert.equal(result.detail.length, 200);
  assert.doesNotMatch(result.detail, /[\r\n]/);
  assert.equal(result.retained, result.detail);
  assert.equal(result.after, "Find acme/rocket #123 · Pull request");
  assert.equal(result.reads, 1);
});
