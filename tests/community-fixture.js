import * as React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const h = React.createElement;
const style = document.createElement("style");
style.textContent = `
:root{--text-standard:#21242a;--text-subtle:#505765;--surface-popover:white;--side:#f4f5f7;
--affordance-sidebar-hover:#eaecef;--surface-sidebar-selected:#dce2ea;--border-focus:#215ac1;
--surface-navigation-selected:var(--surface-sidebar-selected);--affordance-popover-selected:var(--affordance-sidebar-hover);
--text-sidebar-hover:var(--text-standard);--text-sidebar-selected:var(--text-standard);--text-navigation-selected:var(--text-standard)}
:root.dark{--text-standard:#f3f4f7;--text-subtle:#bdc4d1;--surface-popover:#202227;--side:#181a1e;
--affordance-sidebar-hover:#333742;--surface-sidebar-selected:#404653;--border-focus:#91bcff}
.buzz-count-badge{display:grid;place-items:center;min-width:16px;height:16px;box-sizing:border-box;
padding:0 4px;font:12px system-ui;border-radius:999px;background:#8883;color:var(--text-subtle)}
:root{--text-navigation-unread:#262626;--bg-app:#f5f5f6}
:root.dark{--text-navigation-unread:#fff;--bg-app:#101010}
#trigger>span{display:grid;width:16px;height:16px;overflow:hidden}
body{margin:0;font:14px system-ui;color:var(--text-standard);background:var(--surface-popover)}
button{color:inherit;background:none;border:none;cursor:pointer}
header{height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;background:var(--side)}
header strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
aside{width:220px;background:var(--side);padding:12px;box-sizing:border-box;min-height:calc(100vh - 48px);font-size:13px}
h4{margin:12px 8px;color:var(--text-subtle)} kbd{font:12px system-ui;box-shadow:0 0 0 1px #8886;border-radius:4px;padding:1px 5px}
.popup,[role=dialog],output{position:fixed;background:var(--surface-popover);box-shadow:0 8px 44px #0002,0 0 0 1px #8884;border-radius:12px}
.popup{right:12px;top:46px;padding:6px}
[role=dialog]{top:16vh;left:50%;transform:translateX(-50%);width:min(510px,92vw);padding:8px;box-sizing:border-box}
output{bottom:36px;left:50%;transform:translateX(-50%);padding:12px 18px;white-space:nowrap}
.shell-body{padding:6px;background:var(--side)}
.shell-body>div,.shell-content{display:flex;height:calc(100vh - 60px);min-width:0}
.shell-content{position:relative;flex:1}
aside{min-height:0;overflow:auto;background:var(--surface-inset);border-radius:16px}
:root{--surface-inset:#fff;--border-standard:#ccd0d8;--surface-sidebar-selected:#bcfa69}
:root.dark{--surface-inset:#272931;--border-standard:#595d66;--surface-sidebar-selected:#404653}
aside [aria-current] kbd{background:white;color:black}
main{position:absolute;left:252px;top:70px;right:32px}
@media(max-width:660px){main{display:none}}
`;
document.head.append(style);
const root = createRoot(document.body.appendChild(document.createElement("div")));
const listeners = new Set(), effects = [], registry = {};
const data = window.data = { viewer: "first", status: "ready", selected: "https://northstar.example.org",
  memberships: ["Northstar","Fieldwork","Loomhouse","Sandbox", ...Array.from({length:7}, (_,i) => "Team " + (5+i))]
    .map((name,i) => ({ name, id: "https://" + name.toLowerCase().replace(" ","") + ".example.org",
      icon: "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect width="20" height="20" rx="5" fill="${["#4057a8","#097760","#99582e","#85489a"][i%4]}"/><path d="${["M10 2L12 8L18 10L12 12L10 18L8 12L2 10L8 8Z","M4 14L9 4H16L11 14Z","M4 4H9V11H16V16H4Z","M3 10L10 3L17 10L10 17Z"][i%4]}" fill="white"/></svg>`) })) };
const calls = window.calls = [], notices = window.notices = [], deferred = window.deferred = [];
let surface, opener, loading, module;
const render = () => { if (!loading) flushSync(() => root.render(h(Host))); };
function close() {
  surface = undefined;
  render();
  opener?.focus();
}
function show(name) {
  opener = document.activeElement;
  surface = name;
  render();
}
function Card({ side }) {
  const snapshot = React.useSyncExternalStore(side.state?.subscribe ?? (() => () => {}),
    side.state?.snapshot ?? (() => null));
  if (snapshot?.hidden) return null;
  return h("div", { "data-sidebar-card": "" },
    window.collapsed ? h("details", null,
      h("summary", { "aria-controls":"community-body" }, side.title,
        h("span", { "data-card-metadata": true }, snapshot?.metadata))) : h("h4", null, side.title),
    h("div", { id:"community-body", hidden:window.collapsed, inert:window.collapsed }, h(side.component)));
}
function Host() {
  const { toolbar, side, palette, settings } = registry;
  const active = data.memberships.find(row => row.id === data.selected)?.name ?? "Personal space";
  return h(React.Fragment, null,
    h("header", null, h("strong", null, "Buzz   /   " + active),
      toolbar && h("button", { id:"trigger", "aria-label": toolbar.title, onClick: () => show("popup") }, h("span", null, toolbar.icon))),
    h("div", { className:"shell-body" }, h("div", null,
      h("div", { className:"shell-content", key:window.shellKey },
        h("aside", { id:"shell-navigation" }, side && h(Card, { side }), h("h4", null, "Channels")),
        window.demo && h(window.demo, { active })))),
    surface === "settings" && h(settings.component),
    surface === "popup" && toolbar && h("div", { className:"popup" }, h(toolbar.content, { close })),
    surface === "palette" && h("div", { role:"dialog" }, h(palette.component, { close })));
}
function register(key, value) {
  if (registry[key]) throw Error("Duplicate " + key);
  registry[key] = value;
  render();
  const remove = () => { if (registry[key] === value) { delete registry[key]; render(); } };
  effects.push(remove);
  return remove;
}
const ui = window.ui = {
  CountBadge: ({ count, label }) => h("span", { className:"buzz-count-badge", role:"img", "aria-label":label },
    count > 99 ? "99+" : count),
  KeyboardShortcut: ({ text }) => h("kbd", null, text),
  Avatar: ({ src, fallback }) => src ? h("img", { width:18, height:18, src, alt:"" }) : fallback[0],
  SwitchPreferenceRow: ({ label, checked, onCheckedChange, feedback }) => h("label", null,
    h("input", { type:"checkbox", checked, onChange:e => onCheckedChange(e.target.checked) }), label, feedback),
  toast({ message }) {
    notices.push(message);
    const node = document.body.appendChild(document.createElement("output"));
    node.textContent = message;
    return () => node.remove();
  },
};
const restrictions = new Set();
window.focusMode = enabled => {
  window.soloOnly = enabled;
  for (const fn of restrictions) fn();
};
const services = { ui, sidebarScope:{
  snapshot:() => window.soloOnly ? [{scope:"solo"}] : [],
  subscribe(fn) { restrictions.add(fn); return () => restrictions.delete(fn); },
}, sidebarSections:{ cardLifecycle:true, registerCard:c => register("side",c) },
  navigationToolbar:{ register:c => register("toolbar",c) } };
window.update = patch => {
  Object.assign(data, patch);
  for (const listener of listeners) listener();
  render();
};
const retained = window.retained = new Map();
window.retain = (index, totals) => {
  const origin = data.memberships[index].id;
  const subscribers = new Set();
  function store(value) {
    const listeners = new Set();
    return {
      snapshot: () => value,
      set(next) { value = next; for (const notify of [...listeners]) notify(); },
      subscribe(fn) {
        const notify = () => fn();
        subscribers.add(notify);
        listeners.add(notify);
        return () => { subscribers.delete(notify); listeners.delete(notify); };
      },
    };
  }
  const roster = store({ channels:[] });
  const rows = new Map();
  function row(id) {
    if (!rows.has(id)) rows.set(id, store({ manual:"none", coverage:"observed", observedCount:0 }));
    return rows.get(id);
  }
  const session = {
    live:store({ status:"connected" }), sidebarPreferences:store({ status:"ready" }),
    channels:{ list:roster.snapshot, subscribeList:roster.subscribe },
    unread:{
      snapshot:target => row(target.channelId).snapshot(),
      subscribe:(target, fn) => row(target.channelId).subscribe(fn),
    },
    relayActivity:{ mode:"on", ...store({ status:"ready", totals }) },
  };
  const relay = { status:"ready", viewer:data.viewer, origin, session, subscribers, roster, row };
  retained.set(origin, relay);
  return relay;
};
const ctx = {
  react: React, effect: fn => effects.push(fn()), reflect:{ get:key => services[key] },
  communityReader:{ retained:({ communityOrigin }) => retained.get(communityOrigin),
    snapshot:() => data, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } },
  pages:{ registerQuickView:c => register("palette",c), openQuickView:id => {
    if (id !== registry.palette.id) throw Error(id);
    show("palette");
  } },
  settingsCards:{ register:c => register("settings",c) },
  shortcuts:{ register:c => register(c.id,c) },
  navigation:{ async open(target) {
    calls.push(target);
    if (window.hold) return new Promise((resolve,reject) => deferred.push({ resolve,reject }));
    update({ selected:target.scope?.communityOrigin ?? null });
    return { status:"opened" };
  } },
};
window.run = id => {
  const item = registry[id];
  if (item && (!item.when || item.when())) void item.run();
};
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && surface) close();
  if (!(e.metaKey || e.ctrlKey)) return;
  if (e.shiftKey && e.key.toLowerCase() === "d") run("switch");
  else if (/^[1-9]$/.test(e.key) && data.memberships[e.key-1]) update({selected:data.memberships[e.key-1].id});
  else return;
  e.preventDefault();
});
document.addEventListener("pointerdown", e => {
  if (["popup","palette"].includes(surface) && !e.target.closest(".popup,[role=dialog],#trigger")) close();
});
Object.assign(window, { show, registry, listeners,
  unload() { loading = true; surface = undefined; while (effects.length) effects.pop()(); loading = false; render(); },
  async load(code, legacy = false) {
    if (code) {
      const url = URL.createObjectURL(new Blob([code], { type:"text/javascript" }));
      try { module = await import(url); } finally { URL.revokeObjectURL(url); }
    }
    if (legacy) { delete ctx.communityReader.retained; delete services.navigationToolbar; delete services.sidebarSections.cardLifecycle; delete services.ui; }
    loading = true;
    module.apply(ctx);
    loading = false;
    render();
  },
});
