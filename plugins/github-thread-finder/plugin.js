export const inject = ["react", "pages", "navigation", "relay", "shortcuts"];

const pluginId = "bostonaholic.github-thread-finder";
const title = "GitHub Threads";
const kinds = [9, 40002, 40008];
const hex = /^[0-9a-f]{64}$/i;
const tag = (event, name) => event.tags.find((t) => t[0] === name)?.[1];
const refers = (event, id) => event.tags.some(([k, v]) => k === "e" && v === id);
const compareIds = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const newest = (a, b) => b.created_at - a.created_at || compareIds(a, b);

function parse(input) {
  if (typeof input !== "string") return;
  const text = input.trim();
  if (text.length > 4096 || /[\s\\]/.test(text)) return;
  let host = "github.com",
    path = text;
  const url = /^https:\/\/([a-z0-9.-]+(?::\d+)?)(\/[^?#]*)/i.exec(text);
  if (url) {
    try {
      host = new URL("https://" + url[1]).host;
    } catch {
      return;
    }
    if (host === "www.github.com") host = "github.com";
    path = url[2].slice(1);
    if (/%(?:2f|5c)/i.test(path) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(path)) return;
  }
  const match = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9_.-]+)(?:\/(pull|issues)\/(\d+)(?:\/.*)?|#(\d+))$/i.exec(
    path,
  );
  if (!match || /^\.{1,2}$/.test(match[2]) || (url && !match[3])) return;
  const repo = (match[1] + "/" + match[2]).toLowerCase();
  const n = (match[4] || match[5]).replace(/^0+/, "");
  if (!n) return;
  const route = match[3]?.toLowerCase();
  const base = "https://" + host + "/" + repo;
  const label = (host === "github.com" ? "" : host + "/") + repo + " #" + n;
  return {
    host,
    repo,
    n,
    route,
    base,
    label,
    key: base + "#" + n,
    ref: route ? base + "/" + route + "/" + n : repo + "#" + n,
  };
}

function evidence(text, query) {
  let hit;
  for (const m of text.matchAll(/(?:^|[\s(`"'<>[{|*])([^\s`"'<>\])}|*]+)/g)) {
    const ref = parse(m[1].replace(/[.,;:!?]+$/, ""));
    if (ref?.key !== query.key) continue;
    const start = Math.max(0, m.index - 66);
    hit = {
      exact: !!query.route && ref.route === query.route,
      snippet:
        (start ? "…" : "") +
        text
          .slice(start, m.index + 150)
          .replace(/\s+/g, " ")
          .trim(),
    };
    if (hit.exact) break;
  }
  return hit;
}

function rootOf(event) {
  let root, reply;
  for (const [name, value, , marker] of event.tags) {
    if (name !== "e" || !hex.test(value)) continue;
    if (marker === "root") root = value.toLowerCase();
    if (marker === "reply") reply = value.toLowerCase();
  }
  return reply && (root || reply);
}

function body(event) {
  try {
    return JSON.parse(event.content) ?? {};
  } catch {
    return {};
  }
}

function author(event, session) {
  if (event.pubkey !== session.workflowAuthority) return event.pubkey;
  const actor = event.tags.find(([k, v]) => k === "actor" && hex.test(v));
  const first = event.tags[0];
  return actor?.[1] || (first?.[0] === "p" && hex.test(first[1]) ? first[1] : event.pubkey);
}

// Verify a bounded batch from one channel, including deletions of edits.
async function verify(session, channel, events, query, signal) {
  const ids = [...new Set(events.flatMap((e) => [e.id, rootOf(e)]).filter(Boolean))];
  async function overlays(targets, types) {
    const rows = await session.read([{ kinds: types, "#e": targets, limit: 500, consistency: "strong" }], {
      signal,
      fresh: true,
    });
    if (rows.length >= 500) throw Error("Incomplete history");
    return rows;
  }
  const aux = await overlays(ids, [40003, 5, 9005, 39005]);
  const edits = aux.filter((e) => e.kind === 40003).sort(newest);
  for (let i = 0; i < edits.length; i += 100)
    aux.push(
      ...(await overlays(
        edits.slice(i, i + 100).map((e) => e.id),
        [5, 9005],
      )),
    );
  const deletes = aux.filter((e) => e.kind === 5 || e.kind === 9005);
  function removed(event) {
    const who = author(event, session);
    return deletes.some((d) => {
      if (!refers(d, event.id)) return false;
      if (d.pubkey === event.pubkey) return true;
      if (event.kind !== 9 && event.kind !== 40002) return false;
      return (
        d.pubkey === who || (d.kind === 5 && d.tags.some(([k, v]) => k === "k" && v === String(event.kind)))
      );
    });
  }
  // A deletion naming a root needs the root's author and kind to decide whether it applies.
  const roots = new Map(events.map((e) => [e.id, e]));
  const needed = [
    ...new Set(events.map(rootOf).filter((id) => id && !roots.has(id) && deletes.some((d) => refers(d, id)))),
  ];
  if (needed.length) {
    const originals = await session.read([{ ids: needed, kinds, "#h": [channel], limit: needed.length }], {
      signal,
      fresh: true,
    });
    for (const original of originals) roots.set(original.id, original);
  }
  const unknown = new Set(needed.filter((id) => !roots.has(id)));
  const hits = [];
  for (const e of events) {
    const root = rootOf(e);
    const who = author(e, session);
    const message = e.kind !== 40008;
    if (unknown.has(root) || removed(e) || (root && roots.has(root) && removed(roots.get(root)))) continue;
    const edit = edits.find(
      (item) =>
        refers(item, e.id) &&
        (item.pubkey === e.pubkey ||
          item.pubkey === who ||
          (message && tag(item, "h") === channel && item.pubkey === session.profiles.owner?.(who))) &&
        !removed(item),
    );
    const current = edit ?? e;
    const content = e.kind === 40002 ? body(current).content : current.content;
    if (typeof content !== "string") continue;
    const hit = evidence(content, query);
    if (!hit) continue;
    const summary = aux
      .filter((a) => a.kind === 39005 && a.pubkey === session.relayAuthor && tag(a, "e") === (root || e.id))
      .sort(newest)[0];
    const counts = summary && body(summary);
    hits.push({
      ...hit,
      id: e.id,
      created_at: e.created_at,
      root,
      thread: !!root || (counts?.descendant_count ?? counts?.reply_count) > 0,
      activity: summary?.created_at ?? e.created_at,
      name: session.profiles.snapshot().get(who)?.name,
    });
  }
  return { hits, incomplete: unknown.size > 0 };
}

async function linkId(channel) {
  const bytes = channel
    .replaceAll("-", "")
    .match(/../g)
    .map((x) => parseInt(x, 16));
  const input = new Uint8Array([...bytes, ...new TextEncoder().encode("buzz.solo.pr")]);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", input));
  hash[6] = (hash[6] & 15) | 80;
  hash[8] = (hash[8] & 63) | 128;
  return Array.from(
    hash.slice(0, 16),
    (n, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + n.toString(16).padStart(2, "0"),
  ).join("");
}

function unresolved(c) {
  return c.pending || c.cached || c.metadataCached || c.metadataPending;
}

function available(c) {
  return (
    c &&
    !unresolved(c) &&
    c.channelType !== "system" &&
    (c.visibility === "public" || c.viewerMembership?.joined !== false)
  );
}

function lookup(session, id) {
  return session.channels.get
    ? session.channels.get(id)
    : session.channels.list().channels.find((c) => c.id === id);
}

async function find(session, query, signal) {
  const list = session.channels.list();
  const channels = list.channels.filter(available);
  const missing = new Set();
  if (
    list.status !== "ready" ||
    list.coverage === "partial" ||
    list.channels.some((c) => c.channelType !== "system" && unresolved(c))
  )
    missing.add("channel list");
  const groups = new Map();
  function group(c, key = "") {
    const id = c.id + ":" + (c.channelType === "solo" ? "" : key);
    if (!groups.has(id)) groups.set(id, { id, c, hits: [] });
    return groups.get(id);
  }
  for (const c of channels) {
    const topic = evidence([c.name, c.about, c.description].join(" "), query);
    if (topic) group(c).topic = topic;
  }
  async function links() {
    const solo = channels.filter((c) => c.channelType === "solo").map((c) => c.id);
    for (let i = 0; i < solo.length; i += 100) {
      signal.throwIfAborted();
      const page = solo
        .slice(i, i + 100)
        .filter((id) => /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id));
      if (!page.length) continue;
      const ids = await Promise.all(page.map(linkId));
      const rows = await session.snapshotRead(
        [{ kinds: [45010], "#h": page, "#d": ids, artifact: "current", limit: 500 }],
        { signal },
      );
      if (rows.length >= 500) missing.add("Solo links");
      for (const id of page) {
        const row = rows
          .filter(
            (e) =>
              e.kind === 45010 &&
              tag(e, "h") === id &&
              tag(e, "type") === "buzz.solo.pr" &&
              tag(e, "d") === ids[page.indexOf(id)],
          )
          .sort(newest)[0];
        const ref = row && parse(body(row).url);
        if (ref?.route === "pull" && ref.key === query.key)
          group(channels.find((c) => c.id === id)).link = row.created_at;
      }
    }
  }
  const candidates = new Map();
  const { repo, host, n, base } = query;
  const terms = [repo, repo.split("/")[1], host].map((word) => '"' + word + '" ' + n);
  terms.push(base + "/pull/" + n, base + "/issues/" + n);
  async function search(search) {
    for (let page = 1; page <= 3; page++) {
      signal.throwIfAborted();
      const rows = await session.read(
        [
          {
            kinds,
            search,
            search_mode: "fulltext",
            limit: 50,
            ...(session.searchSort && { search_sort: "newest" }),
            ...(page > 1 && { page }),
          },
        ],
        { signal, fresh: true },
      );
      for (const e of rows) {
        if (kinds.includes(e.kind) && hex.test(e.id)) candidates.set(e.id, e);
      }
      if (rows.length < 50) return;
    }
    missing.add("older messages");
  }
  await Promise.all([
    links().catch(() => missing.add("Solo links")),
    ...terms.map((term) => search(term).catch(() => missing.add("message search"))),
  ]);
  const batches = new Map();
  for (const e of candidates.values()) {
    const id = tag(e, "h");
    if (!id || !available(lookup(session, id))) continue;
    if (!batches.has(id)) batches.set(id, []);
    batches.get(id).push(e);
  }
  for (const [id, events] of batches) {
    for (let i = 0; i < events.length; i += 50) {
      signal.throwIfAborted();
      try {
        const { hits, incomplete } = await verify(session, id, events.slice(i, i + 50), query, signal);
        if (incomplete) missing.add("message history");
        const c = lookup(session, id);
        if (available(c)) for (const hit of hits) group(c, hit.root || hit.id).hits.push(hit);
      } catch {
        missing.add("message history");
      }
    }
  }
  const rows = [...groups.values()].filter((g) => available(lookup(session, g.c.id)));
  for (const g of rows) {
    const hits = g.hits.sort(newest);
    g.thread = g.c.channelType !== "solo" && hits.some((h) => h.thread);
    const root = g.thread && hits.find((h) => !h.root);
    g.best = root || hits[0];
    g.tier = g.link != null ? 0 : root ? 1 : hits.length > 1 ? 2 : hits.length ? 3 : 4;
    g.exact =
      g.link != null ? query.route === "pull" : hits.length ? hits.some((h) => h.exact) : g.topic.exact;
    g.time = Math.max(g.link ?? 0, hits[0]?.created_at ?? 0);
    g.activity = Math.max(0, ...hits.map((h) => h.activity));
  }
  rows.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.exact - a.exact ||
      b.hits.length - a.hits.length ||
      b.time - a.time ||
      b.activity - a.activity ||
      compareIds(a, b),
  );
  return { rows, warning: [...missing].sort().join(", ") };
}

function destination(c) {
  return (c.channelType === "solo" ? "Solo · " : c.channelType === "dm" ? "DM · " : "#") + c.name;
}

export function apply(ctx) {
  const { react: React, pages, relay, navigation } = ctx;
  const { createElement: h, useState, useRef, useEffect } = React;
  const ui = ctx.reflect.get("ui") ?? {};
  const subscribers = new Set();
  let version = 0,
    recent = [],
    current = relay.snapshot(),
    disposed = false;
  let unsubscribe;
  function reset() {
    version++;
    recent = [];
    for (const notify of subscribers) notify();
  }
  function sync() {
    const next = relay.snapshot();
    if (
      ["viewer", "origin", "scope", "generation", "session", "status"].some((k) => current[k] !== next[k])
    ) {
      current = next;
      reset();
      watch();
    }
  }
  function watch() {
    unsubscribe?.();
    const fingerprint = () =>
      JSON.stringify(
        current.session.channels
          .list()
          .channels.map((c) => [
            c.id,
            available(c),
            c.visibility,
            c.name,
            c.description,
            c.about,
            c.channelType,
          ]),
      );
    let previous = fingerprint();
    unsubscribe = current.session.channels.subscribeList(() => {
      const next = fingerprint();
      if (next !== previous) {
        previous = next;
        reset();
      }
    });
  }
  ctx.effect(() => {
    watch();
    const stop = relay.subscribe(sync);
    return () => {
      disposed = true;
      stop();
      unsubscribe();
      reset();
      subscribers.clear();
    };
  });
  function pageTarget(scope, ref) {
    return {
      kind: "page",
      version: 1,
      pluginId,
      pageId: "finder",
      scope,
      ...(ref && { route: { version: 1, params: { ref } } }),
    };
  }
  function button(label, onClick, primary = false, key) {
    const props = { key, type: onClick ? "button" : "submit", onClick };
    return ui.Button
      ? h(ui.Button, { ...props, shape: "control", size: "sm", variant: primary ? "subtle" : "ghost" }, label)
      : h("button", { ...props, "data-primary": primary }, label);
  }

  function Finder({ close, navigation: visit, toolbar }) {
    const [, refresh] = useState(0);
    const initial = useRef({ version, opening: visit?.openingId });
    if (initial.current.opening !== visit?.openingId)
      initial.current = { version, opening: visit?.openingId };
    const stamp = version;
    const target = visit?.target;
    const scope = target?.scope;
    const ref =
      !scope || (scope.viewer === current.viewer && scope.communityOrigin === current.origin)
        ? target?.route?.params?.ref
        : undefined;
    useEffect(() => {
      const notify = () => refresh((v) => v + 1);
      subscribers.add(notify);
      if (version !== stamp) notify();
      return () => subscribers.delete(notify);
    }, []);
    if (disposed) return null;
    return h(Form, {
      key: JSON.stringify([stamp, ref, visit?.openingId]),
      close,
      toolbar,
      stamp,
      initial: initial.current.version === stamp ? ref : undefined,
    });
  }

  function Form({ close, toolbar, stamp, initial }) {
    const input = useRef(),
      list = useRef(),
      pending = useRef();
    const [value, setValue] = useState(initial || "");
    const [state, setState] = useState({});
    const [index, select] = useState(0);
    const [note, announce] = useState("");
    const [fallback, setFallback] = useState("");
    const errorId = React.useId();
    const { session, viewer, origin, status } = current;
    const { rows = [], warning, loading, invalid, failed } = state;
    const query = parse(value);
    const live = () => {
      sync();
      return !disposed && stamp === version;
    };
    function change(text) {
      pending.current?.abort();
      setValue(text);
      select(0);
      announce("");
      setFallback("");
      setState({});
    }
    async function run(text) {
      if (!live()) return;
      change(text);
      const q = parse(text);
      if (!q) return setState({ invalid: true });
      if (status !== "ready" || !viewer || !origin) return setState({ failed: true });
      const controller = (pending.current = new AbortController());
      setState({ loading: true });
      try {
        const result = await find(session, q, controller.signal);
        if (!live() || controller.signal.aborted) return;
        recent = [
          { ...q, linked: result.rows.some((g) => g.tier === 0) },
          ...recent.filter((r) => r.key !== q.key),
        ].slice(0, 5);
        setState(result);
      } catch {
        if (live() && !controller.signal.aborted) setState({ failed: true });
      }
    }
    useEffect(() => {
      const cancel = () => pending.current?.abort();
      subscribers.add(cancel);
      if (initial) run(initial);
      return () => {
        cancel();
        subscribers.delete(cancel);
      };
    }, []);
    async function paste() {
      change(value);
      const controller = (pending.current = new AbortController());
      try {
        const text = await navigator.clipboard.readText();
        if (!controller.signal.aborted) run(text);
      } catch {
        if (!controller.signal.aborted) announce("Paste with ⌘V or Ctrl+V.");
      }
      input.current?.focus();
    }
    async function act(g, hit, copy = false) {
      if (!live()) return;
      if (!available(lookup(session, g.c.id))) return reset();
      const channelId = g.c.id;
      const messageId = hit?.id;
      const threadRootId = hit && (hit.root || (g.thread ? hit.id : undefined));
      const controller = pending.current;
      if (copy) {
        const params = new URLSearchParams({ channel: channelId, id: messageId });
        if (threadRootId) params.set("thread", threadRootId);
        const link = "buzz://message?" + params;
        try {
          await navigator.clipboard.writeText(link);
          if (!controller.signal.aborted) announce("Copied");
        } catch {
          if (!controller.signal.aborted) setFallback(link);
        }
        return;
      }
      try {
        const result = await navigation.open({
          version: 1,
          kind: "conversation",
          scope: { viewer, communityOrigin: origin },
          channelId,
          ...(messageId && { messageId }),
          ...(threadRootId && { threadRootId }),
        });
        if (result.status === "opened" && live() && !controller.signal.aborted) return close?.();
        if (result.status !== "failed") return;
      } catch {
        /* Keep the finder open for retry. */
      }
      if (!controller.signal.aborted) announce("Couldn’t open this conversation.");
    }
    function open(g) {
      return act(g, g.tier === 0 ? undefined : g.best);
    }
    const scrollSelection = useRef(false);
    React.useLayoutEffect(() => {
      if (!scrollSelection.current) return;
      scrollSelection.current = false;
      list.current.children[index]?.scrollIntoView({ block: "nearest" });
    }, [index, note]);

    function keys(e) {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape" && !close) {
        change("");
        input.current.focus();
      }
      if (!rows.length) return;
      if (e.key === "Enter") {
        e.preventDefault();
        open(rows[index]);
      }
      if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        const next = (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
        select(next);
        scrollSelection.current = true;
        announce(next + 1 + " of " + rows.length + " · " + destination(rows[next].c));
      }
    }
    function time(hit) {
      const date = new Date(hit.created_at * 1000);
      return h(
        "time",
        { dateTime: date.toISOString() },
        date.toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
        }),
      );
    }
    function card(g, i) {
      const { best, hits, tier, c } = g;
      const count = hits.length + " matches";
      const badge = ["Linked PR", "Thread root", count, "Mention", "Channel topic"][tier];
      return h(
        "li",
        { key: g.id, "aria-current": index === i },
        h("div", { className: "gt-line" }, h("strong", null, destination(c)), h("small", null, badge)),
        h("p", null, best?.snippet || g.topic?.snippet || query.label),
        best && h("small", null, best.name && best.name + " · ", time(best)),
        h(
          "div",
          { className: "gt-line" },
          button(g.thread ? "Open thread" : "Open chat", () => open(g), true),
          best && button("Copy link", () => act(g, best, true)),
        ),
        hits.length > 1 &&
          h(
            "details",
            null,
            h("summary", null, tier === 2 ? "Show messages" : count),
            hits.map((hit) =>
              h(
                "button",
                { type: "button", key: hit.id, onClick: () => act(g, hit) },
                hit.name && hit.name + " · ",
                time(hit),
                h("br"),
                hit.snippet,
              ),
            ),
          ),
      );
    }
    const pr = query?.route === "pull" && ctx.reflect.get("githubPulls")?.prState(query.ref)?.state;
    return h(
      "section",
      { className: "gt-finder" + (toolbar ? " gt-toolbar" : close ? " gt-quick" : "") },
      h("style", null, styles),
      !toolbar && h(close ? "h2" : "h1", null, title),
      h(
        "form",
        {
          onSubmit: (e) => {
            e.preventDefault();
            run(value);
          },
        },
        h("input", {
          ref: input,
          autoFocus: true,
          autoComplete: "off",
          spellCheck: false,
          value,
          placeholder: "GitHub URL or owner/repo#123",
          "aria-label": "GitHub URL or owner/repo#123",
          "aria-invalid": !!invalid,
          "aria-describedby": invalid ? errorId : undefined,
          onChange: (e) => change(e.target.value),
          onKeyDown: keys,
          onPaste: (e) => {
            e.preventDefault();
            run(e.clipboardData.getData("text/plain"));
          },
        }),
        button("Paste", paste),
        button("Find", undefined, true),
      ),
      invalid &&
        h(
          "div",
          { role: "alert", id: errorId },
          "Include the owner, repository and number, e.g. acme/rocket#123.",
        ),
      !value &&
        !invalid &&
        h(
          "div",
          null,
          "Paste a GitHub pull request or issue link",
          recent.length > 0 &&
            h(
              "div",
              { className: "gt-line" },
              "Recent",
              recent.map((r) => button(r.label, () => run(r.ref), false, r.key)),
            ),
        ),
      query &&
        h(
          "small",
          null,
          query.label,
          " · ",
          query.route === "pull" ? "Pull request" : query.route ? "Issue" : "Issue or PR",
          pr && " · " + pr,
        ),
      h("div", { role: "status" }, loading ? "Searching Buzz…" : note),
      (warning || failed) &&
        h(
          "div",
          { role: "alert" },
          failed ? "Couldn’t search Buzz" : "Incomplete results · " + warning,
          button("Retry", () => run(value)),
        ),
      state.rows &&
        !rows.length &&
        !warning &&
        h("h3", null, "No conversations found for " + query.label + "."),
      fallback &&
        h("input", {
          readOnly: true,
          value: fallback,
          "aria-label": "Message link",
          onFocus: (e) => e.target.select(),
        }),
      h("ol", { ref: list, "aria-busy": !!loading }, rows.map(card)),
    );
  }

  pages.register({
    id: "finder",
    title,
    primary: true,
    component: Finder,
    route: { version: 1, validate: (params) => !!parse(params?.ref) },
  });
  pages.registerQuickView?.({ id: "finder", title, component: Finder });
  ctx.shortcuts.register({
    id: "finder",
    title,
    binding: { mod: true, shift: true, key: "g" },
    run: () => {
      if (pages.registerQuickView && pages.openQuickView) return pages.openQuickView("finder");
      return navigation.open(pageTarget()).then(() => {});
    },
  });
  ctx.reflect.get("navigationToolbar")?.register({
    id: "finder",
    title,
    icon: h(
      "svg",
      { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5 },
      h("path", { d: "M4 5v6m0-1q8 0 8-5" }),
      ...[
        [4, 3],
        [4, 13],
        [12, 3],
      ].map(([cx, cy]) => h("circle", { key: cy + ":" + cx, cx, cy, r: 2 })),
    ),
    content: (props) => h(Finder, { ...props, toolbar: true }),
  });
  pages.registerSearchSupplement?.({
    id: "finder",
    title,
    search({ query, scope, signal, limit }) {
      const q = parse(query);
      if (!q || signal.aborted || !limit || disposed) return { items: [] };
      const linked =
        scope.viewer === current.viewer &&
        scope.communityOrigin === current.origin &&
        recent.some((r) => r.key === q.key && r.linked);
      return {
        items: [
          {
            id: "find",
            label: "Find " + (q.label.length > 187 ? q.label.slice(0, 186) + "…" : q.label) + " in Buzz",
            ...(linked && { detail: "Linked Solo chat" }),
            target: pageTarget(scope, q.ref),
          },
        ],
      };
    },
  });
}

const styles = `
.gt-finder{display:flex;flex-direction:column;gap:8px;box-sizing:border-box;width:100%;max-width:720px;
 margin:auto;padding:16px;max-height:100%;color:var(--text-standard,CanvasText);font:14px/1.45 system-ui;
 min-width:0;overflow-wrap:anywhere;user-select:text}
.gt-finder.gt-toolbar{width:min(400px,100vw - 48px);max-height:65dvh;padding:8px}
.gt-finder.gt-quick{max-height:65dvh}
.gt-finder :is(h1,h2,h3,p,ol){margin:0}
.gt-finder h1{font-size:22px}
.gt-finder h2{font-size:16px}
.gt-finder form,.gt-line{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.gt-finder input,.gt-finder button{font:inherit;color:inherit;background:transparent;border:0;border-radius:6px;padding:5px 8px;min-width:0}
.gt-finder input{flex:1 1 160px;border:1px solid var(--border-standard,GrayText)}
.gt-finder :focus-visible{outline:2px solid var(--border-focus,Highlight);outline-offset:1px}
.gt-finder button,.gt-finder summary{cursor:pointer}
.gt-finder button:hover,.gt-finder [data-primary=true],.gt-finder li[aria-current=true],.gt-finder li:hover{background:var(--fill-subtle,color-mix(in srgb,currentColor 7%,transparent))}
.gt-finder ol{overflow:auto;list-style:none;padding:0}
.gt-finder li{padding:12px;border-top:1px solid var(--border-standard,GrayText);border-left:2px solid transparent}
.gt-finder li[aria-current=true]{border-left-color:var(--border-focus,Highlight)}
.gt-finder strong{margin-right:auto}
.gt-finder small,.gt-finder time{font-size:13px;color:var(--text-subtle,light-dark(#525252,#ccc))}
.gt-finder p{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:4px 0}
.gt-finder details button{display:block;text-align:left;overflow-wrap:anywhere;width:100%}
.gt-finder li .gt-line+details,.gt-finder li small+.gt-line{margin-top:6px}
.gt-finder [role=status]:empty{display:none}
`;
