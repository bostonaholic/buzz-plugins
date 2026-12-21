import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const channelId = "room&1";
const channel = { id: channelId, channelType: "solo", visibility: "private", members: ["reader", "agent"] };
const tools = new Map(), instructions = new Map();
const session = {
  channels: { list: () => ({ channels: [channel] }) },
  thread(id, messageId, options) {
    if (id !== channelId || messageId !== message.id || !options.exact) throw Error("wrong target");
    window.views++;
    return {
      async refresh() {},
      snapshot: () => ({ status: "ready", targetStatus: "ready", target: message }),
      dispose() { window.views--; },
    };
  },
  observe(filters, options) {
    if (!options.passive || !filters[0]["#e"]) throw Error("expected passive observation");
    window.views++;
    return {
      snapshot: () => ({ events: window.events }),
      subscribe(fn) { window.emit = fn; return () => { window.emit = null; }; },
      dispose() { window.views--; },
    };
  },
};
const actions = [], listeners = new Set();
const relay = { status: "ready", scope: "first", viewer: "reader", origin: "https://example.org", session };
const message = { id: "example", authorId: "author", channelId, createdAt: 1700000000 };
// MessageRow checks marker eligibility through useSyncExternalStore.
const marker = createRoot(document.createElement("div"));
function Marker({ action }) {
  React.useSyncExternalStore(action.subscribe, () => action.matches(window.rendered ?? message, session));
  return null;
}
const ctx = {
  react: React,
  agents: {
    addTool(tool) {
      if (tools.has(tool.name)) throw Error("duplicate tool");
      tools.set(tool.name, tool);
    },
    addInstructions(rule) {
      if (instructions.has(rule.id)) throw Error("duplicate instructions");
      instructions.set(rule.id, rule.text);
    },
  },
  relay: {
    snapshot: () => relay,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  },
  reflect: { get: () => window.ui },
  navigation: { open(target) { window.jump = target; return { status: "opened" }; } },
  panels: {
    register(panel) { window.panel = panel; },
    requestOpen(request) {
      if (!panel.matches(request.target)) return false;
      window.requested = request;
      window.show();
      return true;
    },
  },
  conversation: {
    registerMessageAction(action) {
      actions.push(action);
      if (action.marker) flushSync(() => marker.render(React.createElement(Marker, { action })));
    },
  },
  effect(setup) { window.cleanup = setup(); },
};
const header = createRoot(document.createElement("header"));
function focusHostTab() {
  const tab = document.createElement("button");
  tab.setAttribute("role", "tab");
  tab.textContent = "Highlights";
  document.body.append(tab);
  tab.focus();
}
const app = createRoot(document.querySelector("main"));
const menu = createRoot(document.querySelector("aside"));
const props = { message, session, close() {} };
const channelContext = { channelId, viewer: relay.viewer, scope: relay.scope, threadId: "root" };
Object.assign(window, {
  views: 0, events: [], ctx, session, relay, actions, message, channelContext,
  tools, instructions, channel,
  client: {
    pubkey: "agent", owner: relay.viewer, communityOrigin: relay.origin,
    async effectiveEdit(id, target) {
      return {
        kind: message.editId ? 40003 : 9, id: message.editId ?? id, content: message.content,
        tags: [["h", target], ...(message.editId ? [["e", id]] : [])],
      };
    },
  },
  async call(name, args, context = { channel: channelId }) {
    return JSON.parse(await tools.get("message_highlights_" + name).call(window.client, context, args));
  },
  bodyText: document.querySelector("[data-message-action-anchor]"),
  registry: "bostonaholic-message-highlights",
  select(from, start, to, end, via = "contextmenu") {
    getSelection().setBaseAndExtent(from, start, to, end);
    if (via === "pointerdown") document.querySelector("button").dispatchEvent(new PointerEvent(via, { bubbles: true }));
    else if (via === "keyboard") document.dispatchEvent(new KeyboardEvent("keydown", { key: "ContextMenu" }));
    else from.dispatchEvent(new MouseEvent(via, { bubbles: true }));
    getSelection().removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
  },
  matches: () => actions.filter(a => a.matches(message, session)).map(a => a.title),
  showIcons() {
    const h = React.createElement;
    const action = actions.find(a => a.matches(message, session));
    flushSync(() => menu.render(h(React.Fragment, null,
      h("button", { role: "menuitem" },
        h("span", { className: "buzz-menu-icon" }, action.icon && h(action.icon)), action.title),
      h("button", { role: "tab" },
        h("span", { className: "buzz-tabs-icon" }, panel.tabIcon && h(panel.tabIcon)), panel.title))));
  },
  activate() {
    const action = actions.find(a => a.matches(message, session));
    if (!action) throw Error("no eligible action");
    flushSync(() => menu.render(React.createElement(action.component, props)));
    flushSync(() => menu.render(null));
  },
  unload() {
    flushSync(() => app.render(null));
    flushSync(() => header.render(null));
    window.cleanup();
    flushSync(() => marker.render(null));
    actions.length = 0;
    tools.clear();
    instructions.clear();
    if (listeners.size || window.views) throw Error("leaked subscription");
  },
  retainPanel() {
    window.show();
    const main = document.querySelector("main");
    main.hidden = main.inert = true;
    flushSync(() => header.render(React.createElement(panel.channelLauncher, {
      context: channelContext, pressed: false, available: () => true,
      toggle() {
        window.toggles = (window.toggles ?? 0) + 1;
        main.hidden = main.inert = false;
        focusHostTab();
      },
    })));
  },
  show(launcher = false) {
    const component = launcher ? window.panel.channelLauncher : window.panel.component;
    flushSync(() => app.render(React.createElement(component, {
      channelContext, context: channelContext, close() { window.closedPanel = true; },
      pressed: !!window.pressed, available: () => true,
      toggle(id) {
        window.toggled = id;
        window.toggles = (window.toggles ?? 0) + 1;
        window.show();
        focusHostTab();
      },
    })));
  },
  switchTo(values) {
    Object.assign(relay, values);
    listeners.forEach(fn => fn());
  },
});
