import * as react from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const listeners = new Set(), tools = {}, instructions = [], pages = [], cleanups = [];
const messages = new Map(), channels = new Map(), opened = [];
const room = "studio", first = "a".repeat(64), second = "b".repeat(64);
function register(channelId, id) {
  channels.set(channelId, { id: channelId, visibility: "private", members: ["owner", "agent"] });
  messages.set(id, { target: { channelId, id, delivery: "accepted" }, status: "ready", targetStatus: "ready",
    event: { id, kind: 9, tags: [["h", channelId]] } });
}
register(room, first);
register(room, second);
const relay = {
  viewer: "owner", origin: location.origin, status: "ready", scope: "one",
  session: {
    channels: { get: id => channels.get(id) },
    thread(channel, id, options) {
      if (!options.exact || channel !== context.channel) throw Error("Wrong lookup");
      window.views++;
      return { snapshot: () => messages.get(id), refresh: async () => window.refreshGate?.promise, dispose: () => window.views-- };
    },
  },
};
function emptyCommunity(origin) {
  return { viewer: "owner", origin, status: "ready", scope: origin + ":owner",
    session: { channels: { list: () => ({ channels: [] }) } } };
}
const other = emptyCommunity("https://example.net"), third = emptyCommunity("https://example.com");
const communities = [relay, other, third], communityListeners = new Set();
const joined = communities.map(({ origin }, index) => ({ id: origin, name: ["Studio", "Field", "Club"][index] }));
const memberships = [...joined];
const settings = [];
let selected = relay;
function selectCommunity(next) {
  selected = next;
  communityListeners.forEach(fn => fn());
  listeners.forEach(fn => fn());
}
const client = { owner: relay.viewer, communityOrigin: relay.origin, pubkey: "agent",
  effectiveEdit: async id => messages.get(id).event };
const context = { channel: room };
const actions = [];
const h = react.createElement;
const hostUI = {
  SettingsGroup: ({ children }) => h("section", null, children),
  SwitchPreferenceRow: ({ checked, label, description, onCheckedChange }) =>
    h("div", null, h("input", { role: "switch", type: "checkbox", checked, "aria-label": label,
      onChange: e => onCheckedChange(e.target.checked) }), description),
  Select: ({ options, label, value, onValueChange }) =>
    h("select", { value, "aria-label": label, onChange: e => onValueChange(e.target.value) },
      options.map(o => h("option", { key: o.value, value: o.value }, o.label))),
  RadioGroup({ options, value, onValueChange, "aria-label": label }) {
    return h("div", { role: "radiogroup", "aria-label": label },
      options.map(option => h("label", { key: option.value },
        h("input", { type: "radio", checked: option.value === value, onChange: () => onValueChange(option.value) }),
        option.label, option.description)));
  },
  Dialog({ open, onOpenChange, title, size, actions, children }) {
    return open && h("div", { role: "dialog", "aria-label": title, "data-size": size,
      onKeyDown: e => { if (e.key === "Escape") onOpenChange(false); },
      onClick: e => { if (e.target === e.currentTarget) onOpenChange(false); } }, children, actions);
  },
  Field: ({ label, children, error }) => h("label", { className: "host-field" }, label, children,
    error && h("span", { role: "alert" }, error)),
  Input: ({ value, onValueChange, maxLength, placeholder, "aria-label": label }) =>
    h("input", { value, maxLength, placeholder, "aria-label": label, onChange: e => onValueChange(e.target.value) }),
  Button: ({ variant, type, form, disabled, onClick, children, "aria-label": label }) =>
    h("button", { "data-variant": variant, type, form, disabled, onClick, "aria-label": label }, children),
};
let root, badgeRoot, actionRoot, settingsRoot;
function showSettings() {
  settingsRoot = createRoot(document.body.appendChild(document.createElement("aside")));
  flushSync(() => settingsRoot.render(h(settings[0].component)));
}
function showAction(message, session = relay.session) {
  const [action] = actions;
  if (!action.matches(message, session)) throw Error("Unavailable action");
  actionRoot ??= createRoot(document.body.appendChild(document.createElement("div")));
  flushSync(() => actionRoot.render(h(action.component, { message, session, close: () => actionRoot.render(null) })));
}
const smart = {
  statuses: {}, requests: [], checks: [], opened: [], cleared: [], outcome: "saved",
  key: "bostonaholic.todo-list.summarizer.v1:" + JSON.stringify(relay.viewer),
  config: { version: 1, enabled: true, provider: "anthropic", model: "claude-haiku-4-5" },
  configure(patch = {}) {
    localStorage.setItem(this.key, JSON.stringify({ ...this.config, ...patch }));
    window.dispatchEvent(new StorageEvent("storage", { key: this.key }));
  },
  result: "Verify the invitation date",
};
const ctx = {
  host: {
    secrets: {
      async status(slot) {
        smart.checks.push(slot);
        return smart.checkGate?.promise ?? smart.statuses[slot] ?? "missing";
      },
      entryButton(slot, { label, disabled, onResult }) {
        return h("button", { disabled, onClick: () => {
          if (smart.outcome === "saved") smart.statuses[slot] = "saved";
          onResult({ outcome: smart.outcome });
        } }, label);
      },
      async clear(slot) { smart.cleared.push(slot); smart.statuses[slot] = "missing"; },
      async openSettings(slot) { smart.opened.push(slot); },
    },
    async request(request) {
      smart.requests.push(request);
      if (smart.gate) return smart.gate.promise;
      const body = request.secretSlot === "anthropic" ? { content: [{ type: "text", text: smart.result }] } :
        { choices: [{ message: { content: smart.result } }] };
      return { status: 200, body: JSON.stringify(body) };
    },
  },
  react, reflect: { get: () => undefined },
  effect: start => cleanups.push(start()),
  communityReader: {
    snapshot: () => ({ status: "ready", viewer: relay.viewer, selected: selected?.origin ?? null, memberships }),
    subscribe(fn) { communityListeners.add(fn); return () => communityListeners.delete(fn); },
    retained({ viewer, communityOrigin }) {
      if (viewer === relay.viewer) return communities.find((c, index) =>
        memberships.includes(joined[index]) && (c.origin === communityOrigin || joined[index].id === communityOrigin));
    },
  },
  relay: { snapshot: () => selected ?? { status: "disconnected" }, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } },
  settingsCards: { register(card) { settings.push(card); } },
  conversation: { registerMessageAction(action) { actions.push(action); } },
  pages: { register(page) {
    pages.push(page);
    root = createRoot(document.querySelector("main"));
    badgeRoot = createRoot(document.querySelector("[data-badge]"));
    flushSync(() => {
      root.render(react.createElement(page.component));
      if (page.badge) badgeRoot.render(react.createElement(page.badge));
    });
  } },
  navigation: { async open(target) { opened.push(target); return { status: "opened" }; } },
  agents: {
    addTool(tool) { tools[tool.name] = tool; },
    addInstructions(value) { instructions.push(value); },
  },
};
function unload() {
  settingsRoot?.unmount();
  settingsRoot = undefined;
  settings.length = 0;
  actionRoot?.unmount();
  actionRoot = undefined;
  actions.length = 0;
  badgeRoot.unmount();
  root.unmount();
  cleanups.splice(0).reverse().forEach(fn => fn());
  for (const name of Object.keys(tools)) delete tools[name];
  pages.length = instructions.length = 0;
}
Object.assign(window, {
  smart, other, third, selectCommunity, communityListeners, memberships, settings, showSettings,
  actions, showAction, hostUI, flushSync, ctx, client, context, relay, listeners, messages, channels, register, first, second, room, tools, pages,
  opened, instructions, unload, views: 0, notifyRelay: () => listeners.forEach(fn => fn()),
  add: async (title = "Review proof", message_id = first) =>
    JSON.parse(await tools.todo_list_add.call(client, context, { title, message_id })),
  list: async () => JSON.parse(await tools.todo_list_list.call(client, context, {})).items,
  store: () => JSON.parse(localStorage.getItem(localStorage.key(0))),
});
