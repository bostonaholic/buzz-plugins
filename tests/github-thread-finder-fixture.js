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
    return filtered(filter.ids ? data.messages : data.aux, filter);
  },
  async snapshotRead([filter]) {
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
const close = () => {
  root.render(null);
  data.closed = true;
};
const mount = (component, props) => {
  data.closed = false;
  flushSync(() => root.render(h(component, props)));
};
data.page = (ref) =>
  mount(data.registration.component, { navigation: { target: { route: { params: { ref } } } } });
data.toolbar = () => mount(data.control.content, { close });
data.unload = () => {
  flushSync(close);
  cleanups
    .splice(0)
    .reverse()
    .forEach((fn) => fn());
  delete data.control;
};
data.ctx = {
  react,
  effect: (fn) => cleanups.push(fn()),
  reflect: {
    get: (key) =>
      key === "ui" && data.useUI
        ? { Button: ({ shape, size, variant, ...props }) => h("button", { ...props, "data-ui": variant }) }
        : key === "navigationToolbar" && !data.legacy
          ? { register: (control) => (data.control = control) }
          : undefined,
  },
  relay: { snapshot: () => data.snapshot, subscribe },
  navigation: {
    open: async (target) => {
      data.opens.push(target);
      return { status: data.openStatus ?? "opened" };
    },
  },
  shortcuts: { register: (s) => (data.shortcut = s) },
  pages: {
    register: (p) => (data.registration = p),
    registerQuickView: (q) => (data.quick = q),
    openQuickView: () => mount(data.quick.component, { close }),
    registerSearchSupplement: (s) => (data.supplement = s),
  },
};
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: {
    async readText() {
      if (data.denied) throw Error();
      return ref + "/files";
    },
    async writeText(text) {
      if (data.denied) throw Error();
      data.copied = text;
    },
  },
});
