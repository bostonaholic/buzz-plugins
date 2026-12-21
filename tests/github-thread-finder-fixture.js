import * as react from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const h = react.createElement;
const root = createRoot(document.body.appendChild(document.createElement("main")));
const listeners = new Set(),
  cleanups = [];
const id = (n) => n.toString(16).padStart(64, "0");
const ref = "https://github.com/acme/rocket/pull/123";
const solo = "00000000-0000-0000-0000-000000000001";
function event(n, content, channel = "launch", kind = 9, target) {
  const tags = [["h", channel]];
  if (target) tags.push(["e", id(target), "", kind === 9 ? "reply" : ""]);
  return {
    id: id(n),
    kind,
    content,
    tags,
    pubkey: n === 3 ? "mina" : "alex",
    created_at: 1800010000 + n * 60,
  };
}
const data = (window.data = {
  id,
  ref,
  solo,
  event,
  reads: [],
  opens: [],
  listeners,
  channels: ["launch", "design"].map((name) => ({ id: name, name, channelType: "stream" })),
  messages: [
    event(1, "Ready for launch review? " + ref),
    event(2, "I checked the release notes for acme/rocket#123.", "launch", 9, 1),
    event(3, "Launch checklist is ready for review. acme/rocket#123", "launch", 9, 1),
    event(4, "Updated the flight controls in acme/rocket#123.", "design"),
  ],
  aux: [],
  artifacts: [],
  notify: () => listeners.forEach((fn) => fn()),
  addSolo() {
    this.channels.push({ id: solo, name: "Flight checks", channelType: "solo" });
    const link = event(7, JSON.stringify({ version: 1, url: ref }), solo, 45010);
    link.tags.push(["type", "buzz.solo.pr"], ["d", "fe78d521-4e5c-56e1-a5b5-f7b592672227"]);
    this.artifacts.push(link);
  },
});
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
function filtered(rows, filter) {
  const start = ((filter.page ?? 1) - 1) * filter.limit;
  return rows
    .filter(
      (e) =>
        filter.kinds.includes(e.kind) &&
        (!filter.ids || filter.ids.includes(e.id)) &&
        ["h", "e", "d"].every(
          (key) => !filter["#" + key] || e.tags.some(([k, v]) => k === key && filter["#" + key].includes(v)),
        ),
    )
    .slice(start, start + filter.limit);
}

const session = {
  subscribeLive(fn) {
    data.live = fn;
    return () => {
      delete data.live;
    };
  },
  relayAuthor: "relay",
  workflowAuthority: "authority",
  searchSort: true,
  channels: {
    list: () => ({ status: "ready", channels: data.channels }),
    subscribeList: subscribe,
    get: (id) => data.channels.find((c) => c.id === id),
  },
  profiles: {
    snapshot: () =>
      new Map([
        ["mina", { name: "Mina" }],
        ["alex", { name: "Alex" }],
        [id(77), { name: "Kai" }],
      ]),
  },
  async read([filter], { signal }) {
    data.reads.push(filter);
    if (data.delay) await new Promise((resolve) => setTimeout(resolve, data.delay));
    if (signal.aborted) data.aborted = true;
    signal.throwIfAborted();
    if (filter.search) {
      // Simulate an index returning candidates from the original or an edit.
      const terms = filter.search.toLowerCase().replaceAll('"', "").split(" ");
      return filtered(
        data.messages.filter((e) => {
          const revisions = data.aux.filter(
            (a) => a.kind === 40003 && a.tags.some(([k, v]) => k === "e" && v === e.id),
          );
          return [e, ...revisions].some((r) => terms.every((term) => r.content.toLowerCase().includes(term)));
        }),
        filter,
      );
    }
    if (data.fail) throw Error("Unavailable");
    const rows = filtered(filter.ids ? data.messages : data.aux, filter);
    if (filter["#e"] && data.pauseHistory) {
      data.pauseHistory = false;
      await new Promise((resolve) => (data.resume = resolve));
    }
    return rows;
  },
  async snapshotRead([filter], { signal }) {
    if (data.hold) await data.hold(signal);
    data.reads.push(filter);
    if (filter.artifact !== "current") throw Error("Expected current heads");
    return filtered(data.artifacts, filter);
  },
};
data.snapshot = {
  session,
  status: "ready",
  generation: 1,
  scope: "sample",
  viewer: "viewer",
  origin: "https://example.org",
};
data.scope = () => ({ viewer: data.snapshot.viewer, communityOrigin: data.snapshot.origin });
data.search = (query = data.ref, scope = data.scope(), limit = 8) =>
  data.supplement.search({ query, scope, limit, signal: new AbortController().signal });
data.resolved = [];
data.backs = 0;
data.pass = 0;
data.toasts = [];
data.opening = 0;
data.visit = (target, resolve = true) => {
  data.controller?.abort();
  data.controller = new AbortController();
  const navigation = {
    target,
    signal: data.controller.signal,
    openingId: String(++data.opening),
    passThrough: (fn) => {
      if (fn()) data.pass++;
      return () => data.pass--;
    },
    resolve: (dest) => {
      if (resolve) data.resolved.push(dest);
      return resolve;
    },
  };
  flushSync(() => root.render(h(data.registration.component, { navigation })));
};
data.full = (ref = data.ref) => data.visit({ scope: data.scope(), route: { version: 1, params: { ref } } });
data.unload = () => {
  flushSync(() => root.render(null));
  cleanups
    .splice(0)
    .reverse()
    .forEach((fn) => fn());
};
data.ctx = {
  react,
  effect: (fn) => cleanups.push(fn()),
  reflect: {
    get: (key) =>
      key === "ui"
        ? {
            toast: ({ message }) => {
              data.toasts.push(message);
            },
          }
        : key === "githubPulls"
          ? { prState: () => ({ state: "open" }) }
          : undefined,
  },
  relay: { snapshot: () => data.snapshot, subscribe },
  navigation: {
    snapshot: () => ({ canGoBack: true }),
    back: () => data.backs++,
    open: async (target, options) => {
      data.options = options;
      data.opens.push(target);
      return { status: data.openStatus ?? "opened" };
    },
  },
  pages: {
    register: (p) => (data.registration = p),
    registerSearchSupplement: (s) => (data.supplement = s),
  },
};
