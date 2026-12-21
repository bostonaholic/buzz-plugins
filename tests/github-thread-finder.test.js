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
    data.unload();
    data.messages = [];
    data.load();
    const before = data.reads.length;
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
      data.reads.length - before,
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
    data.unload();
    data.load();
    data.full();
  });
  await p.waitForFunction(() => data.resolved.length);
  const rows = await p.evaluate(() => data.search().items);
  assert.equal(rows.length, 2);
  assert.match(rows[0].detail, /\[link\].*123\/files/);
  assert.match(rows[1].detail, /new ACME\/rocket#123/);
  await p.evaluate(() => {
    data.unload();
    data.fail = true;
    data.load();
    data.full();
  });
  await p.waitForFunction(() => data.backs === 1);
  assert.match(await p.evaluate(() => data.search().status), /Incomplete.*message history/);
  assert.deepEqual(await p.evaluate(() => data.search().items.map((r) => r.target.route.params)), [
    { ref: "https://github.com/acme/rocket/pull/123" },
  ]);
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
    data.unload();
    data.load();
  });
  await p.waitForFunction(() => data.search().items.length === 3);
  const result = await p.evaluate(() => data.search());
  assert.match(result.items[0].detail, /restored /);
  assert.match(result.items[1].detail, /keep /);
  assert.match(result.status, /Incomplete.*message history/);
  assert.ok(await p.evaluate(() => data.reads.filter((f) => f["#e"]).every((f) => !f["#h"])));
});

test("attributed envelope edits and relay thread summary render in native rows", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    const { event, id, ref } = data;
    data.unload();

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
    data.load();
    data.full();
  });
  await p.waitForFunction(() => data.resolved.length);
  const rows = await p.evaluate(() => data.search().items);
  assert.equal(rows.length, 2);
  assert.match(rows[0].detail, /Thread root.*Kai.*edited/);
  assert.match(rows[1].detail, /Kai/);
  assert.deepEqual(
    await p.evaluate(() => data.reads.filter((f) => f.search && f.limit === 50).map((f) => f.search)),
    [
      '"acme/rocket" 123',
      '"rocket" 123',
      '"github.com" 123',
      "https://github.com/acme/rocket/pull/123",
      "https://github.com/acme/rocket/issues/123",
    ],
  );
});

test("warm and full results rank all five tiers and resolve directly without plugin DOM", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.addSolo();
    const { event, ref, solo } = data;
    data.channels.push({ id: "topic", name: "planning", description: ref });
    data.messages.push(event(8, ref, solo), event(9, ref, "launch", 9, 20), event(10, ref, "launch", 9, 20));
    data.messages.reverse();
    data.load();
  });
  await p.waitForFunction(() => data.search().items.some((r) => r.detail.startsWith("Linked PR")));
  const warm = await p.evaluate(() => data.search());
  assert.match(warm.status, /Pull request · open/);
  assert.equal(warm.items[0].label, "Solo · Flight checks");
  assert.equal(warm.items.at(-1).label, "Search all messages for acme/rocket #123");
  await p.evaluate((target) => data.visit(target), warm.items.at(-1).target);
  await p.waitForFunction(() => data.resolved.length === 1);
  const rows = await p.evaluate(() => data.search().items);
  assert.deepEqual(
    rows.map((r) => r.detail.split(" · ")[0]),
    ["Linked PR", "Thread root", "2 matches", "Mention", "Channel topic"],
  );
  assert.match(rows[1].detail, /3 matches/);
  assert.deepEqual(rows[4].target.route.params, { c: "topic" });
  assert.deepEqual(rows[2].target.route.params, {
    c: "launch",
    m: "a".padStart(64, "0"),
    t: "14".padStart(64, "0"),
  });
  assert.ok(await p.evaluate(() => data.resolved[0].channelId === data.solo && !data.resolved[0].messageId));
  await p.evaluate((target) => data.visit(target), rows[1].target);
  assert.ok(
    await p.evaluate(
      () =>
        data.pass === 1 &&
        data.resolved[1].threadRootId === data.id(1) &&
        data.resolved[1].messageId === data.id(1),
    ),
  );
  assert.equal(await p.locator("main").innerHTML(), "");
  assert.equal(await p.locator("style").count(), 1);
  await p.evaluate(() => {
    data.unload();
    data.artifacts[0].content = '{"url":null}';
    data.messages = [];
    data.load();
    data.full();
  });
  await p.waitForFunction(() => data.resolved.length === 3);
  assert.deepEqual(await p.evaluate(() => data.search().items.map((r) => r.label)), ["#planning"]);
});

test("typing slowly never reads, exact action searches only on selection and caches", async (t) => {
  const p = await fixture(t);
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  const before = await p.evaluate(() => data.reads.length);
  for (const digits of ["1", "12", "123"]) {
    const row = await p.evaluate((n) => data.search("  acme/other#" + n + "  ").items[0], digits);
    assert.equal(row.label, "acme/other#" + digits);
    await new Promise((resolve) => setTimeout(resolve, 310));
  }
  const action = await p.evaluate(() => {
    data.channels[1].channelType = "dm";
    data.channels[1].name = "Mina";
    data.messages.push(data.event(17, "acme/other#123", "design"));
    data.notified = 0;
    data.supplement.subscribe(() => data.notified++);
    return data.search("acme/other#123").items[0];
  });
  assert.equal(await p.evaluate(() => data.reads.length), before);
  assert.match(action.detail, /Search all Buzz messages/);
  assert.equal(action.target.pageId, "jump");
  assert.equal(await p.evaluate(() => !!data.registration.primary), false);
  await p.evaluate((target) => data.visit(target), action.target);
  await p.waitForFunction(() => data.resolved.length);
  assert.equal(await p.evaluate(() => data.search("acme/other#123").items[0].label), "DM · Mina");
  assert.equal(await p.evaluate(() => data.notified), 1);
  assert.equal(await p.evaluate(() => data.reads.filter((f) => f.limit === 50 && f.search).length), 5);
});

test("stable target IDs survive ranking changes and reserve room for history", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.messages = Array.from({ length: 9 }, (_, i) => data.event(i + 10, data.ref));
    data.load();
  });
  await p.waitForFunction(() => data.search().items.length === 8);
  const first = await p.evaluate(() => data.search().items);
  assert.equal(first.filter((r) => r.target.route.params.c).length, 7);
  assert.equal(new Set(first.map((r) => r.id)).size, 8);
  await p.evaluate(() => {
    const e = data.event(30, data.ref);
    data.messages.push(e);
    return data.live({ events: [e] });
  });
  assert.equal(await p.evaluate(() => data.search().items[1].id), first[0].id);
  await p.evaluate((target) => data.visit(target), first[7].target);
  await p.waitForFunction(() => data.resolved.length);
  assert.equal(await p.evaluate(() => data.search().items.filter((r) => r.target.route.params.c).length), 8);
});

test("live edits and removals retire stale hits and notify subscribers", async (t) => {
  const p = await fixture(t);
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  const labels = await p.evaluate(async () => {
    let calls = 0;
    const stop = data.supplement.subscribe(() => calls++);
    const edit = data.event(20, "acme/rocket#888", "launch", 40003, 1);
    edit.tags.shift();
    data.aux.push(edit);
    await data.live({ events: [edit] });
    const changed = data.search("acme/rocket#888").items[0].label;
    const del = data.event(21, "", "launch", 9005, 1);
    del.tags.shift();
    data.aux.push(del);
    await data.live({ events: [del] });
    stop();
    return [changed, data.search("acme/rocket#888").items[0].label, calls];
  });
  assert.deepEqual(labels.slice(0, 2), ["#launch", "acme/rocket#888"]);
  assert.ok(labels[2] >= 2);
});

test("Jump validates routes, replaces visits, rejects revoked channels and handles bare visits", async (t) => {
  const p = await fixture(t);
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  assert.deepEqual(
    await p.evaluate(() => {
      const { id } = data;
      return [
        { c: "launch" },
        { c: "" },
        { c: " " },
        { c: "launch", m: "bad" },
        { c: "launch", t: id(1) },
        { c: "launch", m: id(2), t: id(1) },
        { c: "launch", ref: data.ref },
        { ref: "bad" },
      ].map(data.registration.route.validate);
    }),
    [true, false, false, false, false, true, false, false],
  );
  await p.evaluate(() => {
    const target = data.search().items[0].target;
    data.visit(target, false);
    data.visit({ ...target, scope: { ...target.scope, viewer: "different" } });
    data.channels[0].viewerMembership = { joined: false };
    data.visit(target);
    data.visit({});
  });
  assert.deepEqual(
    await p.evaluate(() => [data.options, data.opens.length, data.backs, data.resolved.length]),
    [{ replace: true }, 1, 3, 0],
  );
  assert.equal(await p.locator("main").innerHTML(), "");
});

test("pending metadata, scope isolation, cancelled visits and unload", async (t) => {
  const p = await fixture(t);
  await p.evaluate(() => {
    data.unload();
    data.channels[1].metadataPending = true;
    data.load();
  });
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  assert.match(await p.evaluate(() => data.search().status), /Incomplete.*channel list/);
  assert.deepEqual(
    await p.evaluate(() => data.search(data.ref, { ...data.scope(), viewer: "other" }).items),
    [],
  );
  assert.deepEqual(
    await p.evaluate(
      () => data.search(data.ref, { ...data.scope(), communityOrigin: "https://other.example.org" }).items,
    ),
    [],
  );
  await p.evaluate(() => {
    data.delay = 80;
    data.full();
    data.snapshot = { ...data.snapshot, generation: 2, status: "connecting" };
    data.notify();
  });
  await p.waitForFunction(() => data.aborted);
  assert.deepEqual(await p.evaluate(() => data.search().items), []);
  assert.deepEqual(
    await p.evaluate(() => {
      data.unload();
      return [data.resolved.length, data.pass, data.listeners.size, !!data.live];
    }),
    [0, 0, 0, false],
  );
});

test("enterprise references honor last marked roots and failed navigation alone shows an error", async (t) => {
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
    data.full(ref);
  });
  await p.waitForFunction(() => data.resolved.length);
  assert.equal(await p.evaluate(() => data.resolved[0].threadRootId), "6".padStart(64, "0"));
  for (const status of ["cancelled", "superseded", "failed"]) {
    await p.evaluate((status) => {
      data.openStatus = status;
      data.visit(data.search().items[0].target, false);
    }, status);
    assert.equal(await p.evaluate(() => data.toasts.length), status === "failed" ? 1 : 0);
  }
  await p.evaluate(() => data.full("acme/rocket#700"));
  await p.waitForFunction(() => data.toasts.length === 2);
  assert.match(await p.evaluate(() => data.toasts[1]), /No matching/);
});

test("live arrivals, bounded IDs, one-line labels and retained retry on history failure", async (t) => {
  const p = await fixture(t);
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  const result = await p.evaluate(async () => {
    const channel = "c".repeat(220);
    data.channels.push({ id: channel, name: "Large\n" + "x".repeat(250) });
    const e = data.event(202, "x".repeat(120) + " acme/rocket#5678 " + "y".repeat(200), channel);
    data.messages.push(e);
    await data.live({ events: [e] });
    return data.search("acme/rocket#5678").items[0];
  });
  assert.equal(result.label.length, 200);
  assert.match(result.id, /^\S{1,200}$/);
  assert.doesNotMatch(result.label + result.detail, /[\r\n]/);
  assert.ok(result.detail.length <= 200);
  await p.evaluate(() => {
    data.fail = true;
    data.full();
  });
  await p.waitForFunction(() => data.backs === 1);
  assert.ok(await p.evaluate(() => data.search().items.at(-1).target.route.params.ref));
  assert.match(await p.evaluate(() => data.search().status), /Incomplete.*message history/);
  assert.doesNotMatch(await p.evaluate(() => data.search("acme/rocket#5678").status), /Incomplete/);
  await p.evaluate(() => {
    data.fail = false;
    data.full();
  });
  await p.waitForFunction(() => data.resolved.length);
  assert.ok(await p.evaluate(() => data.search().items.every((item) => item.target.route.params.c)));
  assert.doesNotMatch(await p.evaluate(() => data.search().status), /Incomplete/);
});

test("delayed Solo snapshots cannot cross viewers or survive unload", async (t) => {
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
    data.snapshot = { ...data.snapshot, scope: "next", viewer: "another" };
    data.notify();
    data.pending[0].resolve();
  });
  await p.waitForFunction(() => data.pending.length === 2);
  assert.ok(
    await p.evaluate(
      () => data.pending[0].signal.aborted && !data.search().items.some((r) => r.label.startsWith("Solo")),
    ),
  );
  assert.ok(
    await p.evaluate(() => {
      data.unload();
      data.pending[1].resolve();
      return data.pending[1].signal.aborted && !data.live && !data.listeners.size;
    }),
  );
});

test("a cancelled history visit cannot redirect a new navigation", async (t) => {
  const p = await fixture(t);
  await p.waitForFunction(() => data.search().items[0].label === "#launch");
  await p.evaluate(() => {
    data.delay = 60;
    data.full();
    data.controller.abort();
  });
  await p.waitForFunction(() => data.aborted);
  assert.deepEqual(await p.evaluate(() => [data.backs, data.opens.length, data.resolved.length]), [0, 0, 0]);
});

for (const scenario of ["live arrival", "full lookup", "overlapping deletion", "channel rename"]) {
  test("paused verification survives " + scenario, async (t) => {
    const p = await fixture(t);
    await p.waitForFunction(() => data.search().items[0].label === "#launch");
    const live = scenario === "live arrival" || scenario === "overlapping deletion";
    await p.evaluate((live) => {
      data.pauseHistory = true;
      if (live) {
        const message = data.event(777, "acme/rocket#777");
        data.messages.push(message);
        data.pending = data.live({ events: [message] });
      } else data.full();
    }, live);
    await p.waitForFunction(() => !!data.resume);
    await p.evaluate(async (scenario) => {
      if (scenario === "channel rename") {
        data.channels[0].name = "renamed";
        data.notify();
      } else {
        const change =
          scenario === "overlapping deletion"
            ? data.event(778, "", "launch", 5, 777)
            : data.event(779, "unrelated", "launch", 40003, 8888);
        data.aux.push(change);
        await data.live({ events: [change] });
      }
      data.resume();
      await data.pending;
    }, scenario);
    if (!live) {
      await p.waitForFunction(() => data.resolved.length || data.backs);
      assert.deepEqual(await p.evaluate(() => [data.resolved[0]?.channelId, data.backs, data.toasts]), [
        "launch",
        0,
        [],
      ]);
    }
    const result = await p.evaluate((live) => data.search(live ? "acme/rocket#777" : data.ref), live);
    assert.doesNotMatch(result.status, /Incomplete/);
    if (scenario === "overlapping deletion")
      assert.ok(result.items.every((item) => !item.target.route.params.c));
    else assert.equal(result.items[0].label, scenario === "channel rename" ? "#renamed" : "#launch");
  });
}
