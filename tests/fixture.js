import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const channelId = "room&1";
const session = {
  channels: { list: () => ({ channels: [{ id: channelId, channelType: "solo" }] }) },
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
const ctx = {
  react: React,
  relay: {
    snapshot: () => relay,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  },
  reflect: { get: () => window.ui },
  navigation: { open(target) { window.jump = target; return { status: "opened" }; } },
  panels: { register(panel) { window.panel = panel; } },
  conversation: { registerMessageAction(action) { actions.push(action); } },
  effect(setup) { window.cleanup = setup(); },
};
const app = createRoot(document.querySelector("main"));
const menu = createRoot(document.querySelector("aside"));
const props = { message, session, close() {} };
const channelContext = { channelId, viewer: relay.viewer, scope: relay.scope, threadId: "root" };
Object.assign(window, {
  views: 0, events: [], ctx, session, relay, actions, message, channelContext,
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
  activate() {
    const action = actions.find(a => a.matches(message, session));
    if (!action) throw Error("no eligible action");
    flushSync(() => menu.render(React.createElement(action.component, props)));
    flushSync(() => menu.render(null));
  },
  unload() {
    flushSync(() => app.render(null));
    window.cleanup();
    actions.length = 0;
    if (listeners.size || window.views) throw Error("leaked subscription");
  },
  show(launcher = false) {
    const component = launcher ? window.panel.channelLauncher : window.panel.component;
    flushSync(() => app.render(React.createElement(component, {
      channelContext, context: channelContext, close() { window.closedPanel = true; },
      available: () => true, toggle(id) { window.toggled = id; },
    })));
  },
  switchTo(values) {
    Object.assign(relay, values);
    listeners.forEach(fn => fn());
  },
});
