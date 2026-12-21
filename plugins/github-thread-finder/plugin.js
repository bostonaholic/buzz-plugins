export const inject = ["react", "pages", "navigation", "relay"];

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

function references(text) {
  const refs = new Map();
  for (const m of text.matchAll(/(?:^|[\s(`"'<>[{|*])([^\s`"'<>\])}|*]+)/g)) {
    const ref = parse(m[1].replace(/[.,;:!?]+$/, ""));
    if (!ref) continue;
    const start = Math.max(0, m.index - 66);
    const hit = refs.get(ref.key) ?? {
      routes: new Set(),
      snippet:
        (start ? "…" : "") +
        text
          .slice(start, m.index + 150)
          .replace(/\s+/g, " ")
          .trim(),
    };
    hit.routes.add(ref.route);
    refs.set(ref.key, hit);
  }
  return refs;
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
async function verify(session, channel, events, signal) {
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
    const refs = references(content);
    if (!refs.size) continue;
    const summary = aux
      .filter((a) => a.kind === 39005 && a.pubkey === session.relayAuthor && tag(a, "e") === (root || e.id))
      .sort(newest)[0];
    const counts = summary && body(summary);
    hits.push({
      refs,
      channel,
      editId: edit?.id,
      id: e.id,
      created_at: e.created_at,
      root,
      thread: !!root || (counts?.descendant_count ?? counts?.reply_count) > 0,
      activity: summary?.created_at ?? e.created_at,
      name: session.profiles.snapshot().get(who)?.name,
    });
  }
  return { hits, incomplete: unknown.size > 0, dependencies: ids.concat(edits.map((edit) => edit.id)) };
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

async function readLinks(session, channels, signal, onLink) {
  const solo = channels.filter((c) => c.channelType === "solo").map((c) => c.id);
  for (let i = 0; i < solo.length; i += 100) {
    signal.throwIfAborted();
    const page = solo.slice(i, i + 100).filter((id) => /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(id));
    if (!page.length) continue;
    const ids = await Promise.all(page.map(linkId));
    signal.throwIfAborted();
    const rows = await session.snapshotRead(
      [{ kinds: [45010], "#h": page, "#d": ids, artifact: "current", limit: 500 }],
      { signal },
    );
    if (rows.length >= 500) throw Error("Incomplete links");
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
      if (ref?.route === "pull")
        onLink(
          ref.key,
          channels.find((c) => c.id === id),
          row.created_at,
        );
    }
  }
}

async function candidatesFor(session, query, signal, missing) {
  const candidates = new Map();
  const { repo, host, n, base } = query ?? {};
  const terms = query
    ? [repo, repo.split("/")[1], host].map((word) => '"' + word + '" ' + n)
    : ['"github.com"'];
  if (query) terms.push(base + "/pull/" + n, base + "/issues/" + n);
  async function search(search) {
    for (let page = 1; page <= (query ? 3 : 1); page++) {
      signal.throwIfAborted();
      const rows = await session.read(
        [
          {
            kinds,
            search,
            search_mode: "fulltext",
            limit: query ? 50 : 200,
            ...(session.searchSort && { search_sort: "newest" }),
            ...(page > 1 && { page }),
          },
        ],
        { signal, fresh: true },
      );
      for (const e of rows) {
        if (kinds.includes(e.kind) && hex.test(e.id)) candidates.set(e.id, e);
      }
      if (!query || rows.length < 50) return;
    }
    missing.add("older messages");
  }

  await Promise.all(terms.map((term) => search(term).catch(() => missing.add("message search"))));
  return [...candidates.values()];
}

function ranked(index, query) {
  const { session, topics, links, messages } = index;
  const groups = new Map();
  function group(c, key = "") {
    const id = c.id + ":" + (c.channelType === "solo" ? "" : key);
    if (!groups.has(id)) groups.set(id, { id, c, hits: [] });
    return groups.get(id);
  }

  for (const [id, refs] of topics) {
    const topic = refs.get(query.key);
    const c = lookup(session, id);
    if (topic && available(c))
      group(c).topic = { ...topic, exact: !!query.route && topic.routes.has(query.route) };
  }
  for (const [id, link] of links) {
    const c = lookup(session, id);
    if (link.key === query.key && available(c)) group(c).link = link.time;
  }
  for (const hit of messages.values()) {
    const ref = hit.refs.get(query.key);
    if (!ref) continue;
    const c = lookup(session, hit.channel);
    if (available(c))
      group(c, hit.root || hit.id).hits.push({
        ...hit,
        snippet: ref.snippet,
        exact: !!query.route && ref.routes.has(query.route),
      });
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
  return rows;
}

function destination(c) {
  return (c.channelType === "solo" ? "Solo · " : c.channelType === "dm" ? "DM · " : "#") + c.name;
}

function valid(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return false;
  if ("ref" in p) return Object.keys(p).length === 1 && !!parse(p.ref);
  return (
    Object.keys(p).every((k) => ["c", "m", "t"].includes(k)) &&
    typeof p.c === "string" &&
    /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,255}$/.test(p.c) &&
    (!("m" in p) || (typeof p.m === "string" && hex.test(p.m))) &&
    (!("t" in p) || (!!p.m && typeof p.t === "string" && hex.test(p.t)))
  );
}

function params(g) {
  const hit = g.tier === 0 ? undefined : g.best;
  const t = hit?.root || (g.thread && hit?.id);
  return { c: g.c.id, ...(hit && { m: hit.id }), ...(t && { t }) };
}

function line(value) {
  const text = value.replace(/\s+/g, " ").trim();
  return text.length <= 200 ? text : text.slice(0, 199) + "…";
}

function rowId(prefix, key) {
  if (prefix.length + key.length <= 200 && !/\s/.test(key)) return prefix + key;
  let hash = 14695981039346656037n;
  for (const b of new TextEncoder().encode(key))
    hash = BigInt.asUintN(64, (hash ^ BigInt(b)) * 1099511628211n);
  return prefix + hash.toString(16);
}

function target(scope, params) {
  return { kind: "page", version: 1, pluginId, pageId: "jump", scope, route: { version: 1, params } };
}

function row(g, scope) {
  const p = params(g);
  const count = g.hits.length;
  const tier = ["Linked PR", "Thread root", count + " matches", "Mention", "Channel topic"][g.tier];
  const detail = [
    tier,
    count > 1 && g.tier !== 2 && count + " matches",
    g.best?.name,
    g.best?.snippet || g.topic?.snippet,
  ];
  return {
    id: rowId(p.t ? "t:" : p.m ? "m:" : "c:", [p.c, p.m, p.t].filter(Boolean).join(":")),
    label: line(destination(g.c) || g.c.id),
    detail: line(detail.filter(Boolean).join(" · ")),
    target: target(scope, p),
  };
}

// Only startup, live updates and explicit navigation may read the relay.
function createIndex(session, notify) {
  const controller = new AbortController(),
    { signal } = controller;
  const messages = new Map(),
    topics = new Map(),
    links = new Map(),
    searched = new Set(),
    failures = new Map(),
    missing = new Set();
  const list = session.channels.list();
  const channels = list.channels.filter(available);
  if (list.status !== "ready" || list.coverage === "partial" || list.channels.some(unresolved))
    missing.add("channel list");
  for (const c of channels) topics.set(c.id, references([c.name, c.about, c.description].join(" ")));
  const index = { session, messages, topics, links, searched, failures, missing, signal };
  function changed() {
    if (!signal.aborted) notify();
  }
  const verifying = new Set();
  let linkRevision = 0;
  async function update(events, errors, requestSignal = signal) {
    const batches = new Map();
    for (const e of events) {
      const channel = tag(e, "h");
      if (!channel || !available(lookup(session, channel)) || !kinds.includes(e.kind) || !hex.test(e.id))
        continue;
      if (!batches.has(channel)) batches.set(channel, []);
      batches.get(channel).push(e);
    }
    for (const [channel, batch] of batches) {
      for (let i = 0; i < batch.length; i += 50) {
        requestSignal.throwIfAborted();
        const part = batch.slice(i, i + 50);
        // A deletion can target an edit whose ID we only learn during verification.
        const touched = new Set();
        verifying.add(touched);
        try {
          let result,
            attempts = 0;
          do {
            if (++attempts > 3) throw Error("History changed during verification");
            touched.clear();
            result = await verify(session, channel, part, requestSignal);
            if (signal.aborted || requestSignal.aborted) return;
          } while (result.dependencies.some((id) => touched.has(id)));
          const { hits, incomplete } = result;
          if (incomplete) errors.add("message history");
          for (const e of part) messages.delete(e.id);
          for (const hit of hits) messages.set(hit.id, hit);
          if (messages.size > 5000) {
            while (messages.size > 5000) messages.delete(messages.keys().next().value);
            searched.clear();
            errors.add("index limit");
          }
        } catch {
          errors.add("message history");
        } finally {
          verifying.delete(touched);
        }
      }
    }
  }
  async function load(query, requestSignal) {
    const errors = new Set();
    const events = await candidatesFor(session, query, requestSignal, errors);
    requestSignal.throwIfAborted();
    await update(events, errors, requestSignal);
    requestSignal.throwIfAborted();
    if (!query) {
      for (const error of errors) missing.add(error);
    } else if (errors.size) {
      if (failures.size >= 500) failures.delete(failures.keys().next().value);
      failures.set(query.key, errors);
      searched.delete(query.key);
    } else {
      failures.delete(query.key);
      if (searched.size >= 500) searched.delete(searched.values().next().value);
      searched.add(query.key);
    }
    changed();
    return !errors.size;
  }
  index.load = load;
  function refreshLinks() {
    const request = ++linkRevision;
    const fresh = new Map();
    readLinks(session, channels, signal, (key, c, time) => fresh.set(c.id, { key, time })).then(
      () => {
        if (signal.aborted || request !== linkRevision) return;
        links.clear();
        missing.delete("Solo links");
        for (const [id, value] of fresh) links.set(id, value);
        changed();
      },
      () => {
        if (signal.aborted || request !== linkRevision) return;
        missing.add("Solo links");
        changed();
      },
    );
  }
  async function incoming({ events }) {
    if (signal.aborted) return;
    const ids = new Set();
    const additions = [];
    let reloadLinks = false;
    for (const e of events) {
      if (kinds.includes(e.kind)) {
        const text = e.kind === 40002 ? body(e).content : e.content;
        if (typeof text === "string" && references(text).size) additions.push(e);
      }
      if ([40003, 5, 9005, 39005].includes(e.kind)) {
        for (const [name, id] of e.tags) if (name === "e" && hex.test(id)) ids.add(id);
      }
      if (e.kind === 45010 && tag(e, "type") === "buzz.solo.pr") {
        links.delete(tag(e, "h"));
        reloadLinks = true;
      }
    }
    if (reloadLinks) {
      changed();
      refreshLinks();
    }
    if (ids.size) {
      for (const touched of verifying) for (const id of ids) touched.add(id);
      for (const [id, hit] of messages) {
        if (ids.has(id) || ids.has(hit.root) || ids.has(hit.editId)) {
          messages.delete(id);
          ids.add(id);
        }
      }
      changed();
    }
    try {
      const targets = [...ids];
      for (let i = 0; i < targets.length; i += 100) {
        const originals = await session.read([{ kinds, ids: targets.slice(i, i + 100), limit: 100 }], {
          signal,
          fresh: true,
        });
        additions.push(...originals);
      }
      if (additions.length) {
        const errors = new Set();
        await update(additions, errors);
        if (errors.size) searched.clear();
        for (const error of errors) missing.add(error);
      }
    } catch {
      searched.clear();
      missing.add("message history");
    }
    if (ids.size || additions.length) changed();
  }
  // Full live batches include edits and deletions. Preview-only incoming messages
  // need an exact read before they can enter the same verification path.
  const stop = session.subscribeLive
    ? session.subscribeLive(incoming)
    : session.subscribeIncoming?.(async (batch) => {
        const ids = batch.filter((m) => references(m.previewContent).size).map((m) => m.messageId);
        if (!ids.length || signal.aborted) return;
        try {
          const events = await session.read([{ kinds, ids, limit: ids.length }], { signal, fresh: true });
          await incoming({ events });
        } catch {
          searched.clear();
          missing.add("message history");
          changed();
        }
      });
  index.dispose = () => {
    controller.abort();
    stop?.();
    messages.clear();
    topics.clear();
    links.clear();
    searched.clear();
    failures.clear();
  };
  refreshLinks();
  load(null, signal).catch(() => {
    if (!signal.aborted) {
      missing.add("message search");
      changed();
    }
  });
  return index;
}

export function apply(ctx) {
  const { react: React, relay, pages, navigation } = ctx;
  const listeners = new Set();
  let current,
    index,
    stopList,
    disposed = false,
    dismiss;
  function notify() {
    for (const listener of listeners) listener();
  }
  function rebuild() {
    index?.dispose();
    index = undefined;
    dismiss?.();
    dismiss = undefined;
    if (!disposed && current.status === "ready" && current.origin && current.viewer)
      index = createIndex(current.session, notify);
    notify();
  }
  function sync() {
    const next = relay.snapshot();
    if (
      disposed ||
      (current &&
        ["viewer", "origin", "scope", "session", "generation", "status"].every((k) => current[k] === next[k]))
    )
      return;
    stopList?.();
    current = next;
    const fingerprint = () => {
      const list = next.session.channels.list();
      return JSON.stringify([
        list.status,
        list.coverage,
        list.channels
          .map((c) => [c.id, available(c), c.channelType, c.visibility, c.name, c.about, c.description])
          .sort(),
      ]);
    };
    let previous = fingerprint();
    stopList = next.session.channels.subscribeList(() => {
      const value = fingerprint();
      if (previous !== value) {
        previous = value;
        rebuild();
      }
    });
    rebuild();
  }
  ctx.effect(() => {
    sync();
    const stop = relay.subscribe(sync);
    return () => {
      disposed = true;
      stop();
      stopList?.();
      listeners.clear();
      rebuild();
    };
  });
  function matches(scope) {
    return !!index && scope?.viewer === current.viewer && scope.communityOrigin === current.origin;
  }
  function Jump({ navigation: visit }) {
    React.useLayoutEffect(() => {
      sync();
      if (!visit || visit.signal?.aborted || disposed) return;
      const { scope, route } = visit.target;
      const release = visit.passThrough?.(() => true);
      const connection = current;
      let owner = index;
      const work = new AbortController();
      const cancel = () => work.abort();
      visit.signal?.addEventListener("abort", cancel);
      function back(message) {
        if (visit.signal?.aborted || disposed) return;
        if (message) dismiss = ctx.reflect.get("ui")?.toast?.({ message, tone: "info", duration: 4000 });
        if (navigation.snapshot?.().canGoBack) navigation.back();
      }
      async function open() {
        let p = route?.params;
        if (!matches(scope) || route?.version !== 1 || !valid(p)) return back();
        if (p.ref) {
          const q = parse(p.ref);
          // A channel refresh replaces the index, but the same visit can continue.
          let complete = false;
          for (let attempt = 0; attempt < 3; attempt++) {
            owner = index;
            const signal = AbortSignal.any([work.signal, owner.signal]);
            try {
              complete = await owner.load(q, signal);
            } catch (error) {
              if (!signal.aborted) throw error;
            }
            if (work.signal.aborted || disposed) return;
            sync();
            if (current !== connection || !matches(scope)) return back();
            if (owner === index) break;
            complete = false;
          }
          if (!complete) return back("Couldn’t search all messages. Try again.");
          const best = ranked(owner, q)[0];
          if (!best) return back("No matching conversations found.");
          p = params(best);
        }
        sync();
        if (work.signal.aborted || owner !== index || !matches(scope)) return;
        if (!available(lookup(current.session, p.c))) return back("This conversation is unavailable.");
        const destination = {
          kind: "conversation",
          version: 1,
          scope,
          channelId: p.c,
          ...(p.m && { messageId: p.m }),
          ...(p.t && { threadRootId: p.t }),
        };
        if (visit.resolve?.(destination) || work.signal.aborted) return;
        const result = await navigation.open(destination, { replace: true });
        if (result.status === "failed" && !work.signal.aborted) back("Couldn’t open this conversation.");
      }
      open().catch(() => {
        if (!work.signal.aborted) back("Couldn’t open this conversation.");
      });
      return () => {
        cancel();
        release?.();
        visit.signal?.removeEventListener("abort", cancel);
      };
    }, [visit?.openingId, visit?.signal]);
    return null;
  }
  pages.register({ id: "jump", title, component: Jump, route: { version: 1, validate: valid } });
  pages.registerSearchSupplement?.({
    id: "finder",
    title,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    search({ query, scope, signal, limit }) {
      const q = parse(query);
      if (!q || signal.aborted || limit < 1 || !matches(scope)) return { items: [] };
      const groups = ranked(index, q);
      const more = !index.searched.has(q.key);
      const items = groups.slice(0, Math.min(limit, 8) - Number(more)).map((g) => row(g, scope));
      if (more) {
        const text = query.trim();
        items.push({
          id: rowId("search:", q.key),
          label: items.length
            ? line("Search all messages for " + q.label)
            : text.length <= 200
              ? text
              : line(q.label),
          detail: items.length
            ? "Find older threads and shorthand mentions"
            : line("Search all Buzz messages for " + q.label),
          target: target(scope, { ref: q.ref }),
        });
      }
      const state = q.route === "pull" && ctx.reflect.get("githubPulls")?.prState(q.ref)?.state;
      const kind = q.route === "pull" ? "Pull request" : q.route ? "Issue" : "Issue or PR";
      const missing = new Set(index.missing);
      if (!more) {
        missing.delete("message history");
        missing.delete("message search");
      }
      for (const error of index.failures.get(q.key) ?? []) missing.add(error);
      const warning = missing.size && "Incomplete: " + [...missing].sort().join(", ");
      return { items, status: line([q.label, kind, state, warning].filter(Boolean).join(" · ")) };
    },
  });
}
