export const inject = ["react", "conversation", "panels", "navigation", "relay"];

const registry = "bostonaholic-message-highlights";
const namespace = "bostonaholic.message-highlights.store.v1";
const codec = "buzz-1.0.19-dom-text-v1";
const rowSelector = "[data-message-id]";
const anchorSelector = "[data-message-action-anchor]";
const scroller = "[data-message-scroller]";
const excluded = [
  "button", "input", "textarea", "select", "svg", "img", "video", "audio",
  "script", "style", "[hidden]", "[aria-hidden=true]", "[contenteditable]",
  "[role=button]", "[data-buzz-ui]", "[data-message-actions]", ".select-none",
  "[data-spoiler]", "[data-message-reactions]", "[data-media-timecode]", rowSelector,
].join(",");
const block = "p,div,li,blockquote,pre,h1,h2,h3,h4,h5,h6,tr,td,th";

// Rendered text uses DOM UTF-16 offsets. A block boundary contributes one
// newline, each explicit break one more. Never paint through omitted controls.
function encode(root) {
  let text = "", boundary = false;
  const spans = [], omitted = [];
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE && node.length) {
      if (boundary && text && !text.endsWith("\n")) text += "\n";
      boundary = false;
      spans.push({ node, start: text.length, end: text.length + node.length });
      text += node.data;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.matches(excluded)) return omitted.push(node);
      if (node.tagName === "BR") {
        text += "\n";
        boundary = false;
        return;
      }
      const separate = node.matches(block);
      if (separate) boundary = true;
      node.childNodes.forEach(walk);
      if (separate) boundary = true;
    }
  }
  root.childNodes.forEach(walk);

  function range(start, end) {
    const a = spans.find(s => s.start <= start && start < s.end);
    const b = spans.find(s => s.start < end && end <= s.end);
    if (!a || !b || end <= start) return;
    const result = document.createRange();
    result.setStart(a.node, start - a.start);
    result.setEnd(b.node, end - b.start);
    if (!omitted.some(node => result.intersectsNode(node))) return result;
  }

  function selection(input) {
    if (!root.contains(input.commonAncestorContainer) ||
        omitted.some(node => input.intersectsNode(node))) return;
    const selected = spans.filter(s => input.intersectsNode(s.node)
      && !(s.node === input.startContainer && input.startOffset === s.node.length)
      && !(s.node === input.endContainer && !input.endOffset));
    if (!selected.length) return;
    const first = selected[0], last = selected.at(-1);
    const start = first.start + (input.startContainer === first.node ? input.startOffset : 0);
    const end = input.endContainer === last.node ? last.start + input.endOffset : last.end;
    const quote = text.slice(start, end);
    if (quote.trim()) return {
      textVersion: codec, start, end, quote, prefix: text.slice(Math.max(0, start - 64), start),
      suffix: text.slice(end, end + 64), fingerprint: fingerprint(text),
    };
  }
  return { text, range, selection };
}

// Keep the checksum for stored-anchor deduplication only.
function fingerprint(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return text.length + ":" + hash;
}

// null means Buzz confirmed the original message. undefined means no live
// revision was supplied, so a unique quote still needs surrounding context.
function resolve(record, text, editId) {
  const { start, end, quote, prefix, suffix } = record;
  const context = i => text.slice(Math.max(0, i - prefix.length), i) === prefix &&
    text.startsWith(suffix, i + quote.length);
  if (text.slice(start, end) === quote && context(start))
    return { start, end };
  let count = 0, full = 0, offset, unique, partial;
  for (let i = text.indexOf(quote); i >= 0; i = text.indexOf(quote, i + 1)) {
    count++;
    unique = i;
    if ((prefix.trim() || suffix.trim()) && context(i)) {
      full++;
      offset = i;
    }
    if ((prefix.trim() && text.slice(Math.max(0, i - prefix.length), i) === prefix) ||
        (suffix.trim() && text.startsWith(suffix, i + quote.length))) partial = i;
  }
  if (full === 1) return { start: offset, end: offset + quote.length };
  if (count > 1) return { status: "Multiple matches" };
  if (count === 1 && (editId === record.sourceEditId || partial !== undefined))
    return { start: unique, end: unique + quote.length };
  const edited = editId !== undefined && editId !== record.sourceEditId;
  return { status: edited ? "Message edited" : "Quote not found" };
}

function capture(selection, state) {
  if (!state || selection?.rangeCount !== 1 || selection.isCollapsed) return;
  const range = selection.getRangeAt(0).cloneRange();
  const node = range.startContainer;
  const body = (node.parentElement && node.nodeType === 3 ? node.parentElement : node)
    .closest?.(anchorSelector);
  const row = body?.closest(rowSelector);
  const timeline = row?.closest(scroller);
  // Unlike ChannelTimeline, ThreadPanel has no channel attribute. Its
  // globally unique event ID must match the action's own ChannelMessage.
  if (!row?.isConnected || !timeline ||
      !(timeline.dataset.channelTimeline || timeline.closest("[data-thread-history-frame]"))) return;
  const encoded = encode(body);
  const anchor = encoded.selection(range);
  if (anchor) return {
    body, row, timeline, anchor, text: encoded.text, session: state.session,
    channelId: timeline.dataset.channelTimeline, messageId: row.dataset.messageId,
  };
}

function valid(candidate, message, session) {
  if (!candidate || session !== candidate.session || message.id !== candidate.messageId ||
      !message.channelId || (candidate.channelId && message.channelId !== candidate.channelId) ||
      message.membership || message.huddle || message.messageData || message.diff || message.forward ||
      (message.delivery && !["accepted", "seen"].includes(message.delivery))) return false;
  const { body, row, timeline, text, anchor } = candidate;
  if (!body.isConnected || body.closest(rowSelector) !== row || row.closest(scroller) !== timeline ||
      row.dataset.messageId !== message.id || timeline.dataset.channelTimeline !== candidate.channelId)
    return false;
  const current = encode(body);
  return current.text === text && !!current.range(anchor.start, anchor.end);
}

function validRecord(r) {
  const string = value => typeof value === "string" && !!value.trim();
  return r && r.textVersion === codec && [r.id, r.channelId, r.messageId, r.authorId,
    r.signerId, r.author, r.quote, r.fingerprint].every(string) &&
    (r.threadRootId === undefined || string(r.threadRootId)) &&
    (r.sourceEditId === null || string(r.sourceEditId)) &&
    [r.createdAt, r.messageCreatedAt, r.start, r.end].every(n => Number.isSafeInteger(n) && n >= 0) &&
    r.messageCreatedAt <= 8640000000000 && r.end === r.start + r.quote.length &&
    [r.prefix, r.suffix].every(v => typeof v === "string" && v.length <= 64);
}

function sameAnchor(a, b) {
  return a.messageId === b.messageId && a.channelId === b.channelId &&
    a.start === b.start && a.end === b.end && a.quote === b.quote &&
    a.fingerprint === b.fingerprint && a.sourceEditId === b.sourceEditId;
}

function read(key) {
  const raw = localStorage.getItem(key);
  if (raw === null) return [];
  const data = JSON.parse(raw);
  if (data?.version !== 1 || !Array.isArray(data.items) || !data.items.every(validRecord) ||
      new Set(data.items.map(r => r.id)).size !== data.items.length) throw Error("Invalid store");
  return data.items;
}

function write(key, record, remove) {
  const previous = read(key);
  if (!validRecord(record)) throw Error("Invalid highlight");
  if (!remove && previous.some(r => r.id === record.id || sameAnchor(record, r))) return previous;
  const items = remove ? previous.filter(r => r.id !== record.id) : [record, ...previous];
  const raw = JSON.stringify({ version: 1, items });
  if (!remove && raw.length > 2_000_000) throw Error("Storage full");
  localStorage.setItem(key, raw);
  return items;
}

function makeSelection(state, changed) {
  let pending, holding, menu, timer;
  function clear() {
    clearTimeout(timer);
    holding = menu = undefined;
    if (!pending) return;
    pending = undefined;
    changed();
  }
  function update() {
    const selection = document.getSelection();
    if (selection?.isCollapsed && holding) return;
    const next = capture(selection, state());
    if (!next) return clear();
    if (pending && next.row === pending.row && next.text === pending.text &&
        next.anchor.start === pending.anchor.start && next.anchor.end === pending.anchor.end) return;
    clearTimeout(timer);
    holding = menu = undefined;
    pending = next;
    changed();
  }
  function hold() {
    if (!document.getSelection()?.isCollapsed) update();
    if (!pending) return;
    holding = true;
    clearTimeout(timer);
    timer = setTimeout(clear, 30000);
  }
  function pointer(event) {
    if (event.target.closest?.('[role="menu"]') && holding) return;
    if (event.button === 2 || event.ctrlKey || event.target.closest?.("[data-message-actions]")) hold();
    else clear();
  }
  function keyboard(event) {
    if (event.key === "Escape") clear();
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) hold();
  }
  function check() {
    if (!pending) return;
    if (!pending.body.isConnected || pending.row.dataset.messageId !== pending.messageId ||
        pending.timeline.dataset.channelTimeline !== pending.channelId ||
        encode(pending.body).text !== pending.text) clear();
    else if (holding) {
      if (menu && !menu.isConnected) clear();
      else menu ??= document.querySelector('[role="menu"]');
    }
  }
  return { clear, update, hold, pointer, keyboard, check, get: () => pending };
}

function deleted(record, events) {
  return events.some(event => event.sig && [5, 9005].includes(event.kind) &&
    [record.signerId, record.authorId].includes(event.pubkey) &&
    event.tags.some(([name, id]) => name === "e" && id === record.messageId));
}

function paint(items, events, statuses, revisions) {
  const ranges = [];
  const byMessage = new Map();
  let changed = false;
  function status(record, value) {
    if (statuses.get(record.id) === value) return;
    statuses.set(record.id, value);
    changed = true;
  }
  for (const item of items) {
    if (deleted(item, events)) status(item, "Deleted");
    if (statuses.get(item.id) === "Deleted") continue;
    if (!byMessage.has(item.messageId)) byMessage.set(item.messageId, []);
    byMessage.get(item.messageId).push(item);
  }
  if (byMessage.size) for (const row of document.querySelectorAll("[data-message-scroller] [data-message-id]")) {
    const records = byMessage.get(row.dataset.messageId);
    if (!records) continue;
    const timeline = row.closest(scroller);
    const channel = timeline.dataset.channelTimeline;
    if (!channel && !timeline.closest("[data-thread-history-frame]")) continue;
    const body = row.querySelector(anchorSelector);
    if (!body || body.closest(rowSelector) !== row) continue;
    const content = encode(body);
    for (const item of records) {
      if (channel && item.channelId !== channel) continue;
      const match = resolve(item, content.text, revisions.get(item.messageId)?.editId);
      const range = match.start === undefined ? null : content.range(match.start, match.end);
      if (range) ranges.push(range);
      status(item, match.status ?? (range ? undefined : "Unsupported content"));
    }
  }
  if (ranges.length) {
    const highlight = new Highlight(...ranges);
    highlight.priority = -1;
    CSS.highlights.set(registry, highlight);
  } else globalThis.CSS?.highlights?.delete(registry);
  return changed;
}

function signal() {
  const listeners = new Set();
  let version = 0;
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => version,
    notify() {
      version++;
      for (const listener of [...listeners]) listener();
    },
  };
}

export function apply(ctx) {
  const React = ctx.react, h = React.createElement;
  const ui = ctx.reflect.get("ui") ?? {};
  const actions = signal(), panels = signal();
  const statuses = new Map(), revisions = new Map();
  const selection = makeSelection(current, actions.notify);
  let state, key, items = [], frame, stopView, view, dismiss, disposed = false;
  let readError = false, writeError = false, fallback;
  const supported = !!(globalThis.Highlight && globalThis.CSS?.highlights);

  function current() {
    const now = ctx.relay.snapshot();
    if (!disposed && state && now.status === "ready" && now.scope === state.scope &&
        now.origin === state.origin && now.viewer === state.viewer && now.session === state.session)
      return state;
  }

  function schedule() {
    if (frame || disposed) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      selection.check();
      if (supported && current() && paint(items, view?.snapshot().events ?? [], statuses, revisions)) panels.notify();
    });
  }

  function refresh() {
    stopView?.();
    view?.dispose();
    view = stopView = undefined;
    revisions.clear();
    for (const item of items) revisions.set(item.messageId, { channelId: item.channelId });
    if (items.length) {
      const ids = [...revisions.keys()];
      try {
        view = state.session.observe([{ kinds: [5, 9005], "#e": ids, limit: ids.length }], { passive: true });
        stopView = view.subscribe(schedule);
      } catch {
        // An exhausted relay view budget means no new deletion evidence.
        console.warn("Highlights cannot observe message deletions.");
      }
    }
    actions.notify();
    panels.notify();
    schedule();
  }

  function load() {
    selection.clear();
    dismiss?.();
    fallback = undefined;
    statuses.clear();
    globalThis.CSS?.highlights?.delete(registry);
    const now = ctx.relay.snapshot();
    state = now.status === "ready" && now.scope && now.origin && now.viewer ? now : undefined;
    key = state && namespace + ":" + JSON.stringify([state.viewer, state.origin]);
    items = [];
    readError = writeError = false;
    try {
      if (key) items = read(key);
    } catch {
      readError = true;
    }
    refresh();
  }

  function notify(message, undo, error = false) {
    dismiss?.();
    const options = { message, tone: error ? "error" : "info", duration: undo ? 8000 : 4000 };
    if (undo) options.action = { label: "Undo", onClick: undo };
    dismiss = ui.toast?.(options);
    if (dismiss) return;
    if (undo) {
      fallback = options;
      panels.notify();
      return;
    }
    const note = document.createElement("div");
    note.className = "bmh-notice";
    note.setAttribute("role", error ? "alert" : "status");
    note.textContent = message;
    document.body.append(note);
    const timer = setTimeout(() => note.remove(), options.duration);
    dismiss = () => { clearTimeout(timer); note.remove(); };
  }

  function save(record, remove) {
    if (!current() || readError) {
      if (readError) notify("Can’t read highlights on this device.", null, true);
      return;
    }
    try {
      items = write(key, record, remove);
    } catch (error) {
      writeError = error.name === "QuotaExceededError" || error.message === "Storage full"
        ? "Highlight wasn’t saved. Device storage is full."
        : remove ? "Couldn’t remove highlight. Try again." : "Couldn’t save highlight. Try again.";
      panels.notify();
      notify(writeError, null, true);
      return;
    }
    writeError = false;
    if (remove) statuses.delete(record.id);
    refresh();
    if (remove) {
      const owner = state;
      notify("Highlight removed", () => {
        if (owner === current()) {
          fallback = undefined;
          save(record, false);
        }
      });
    } else notify("Highlight saved on this device.");
    return true;
  }

  function match(message, session) {
    const pending = selection.get();
    if (!supported || !session || current()?.session !== session || !valid(pending, message, session)) return;
    const revision = JSON.stringify([message.channelId, message.threadRootId, message.authorId, message.editId]);
    pending.revision ??= revision;
    if (pending.revision !== revision) return;
    const { start, end } = pending.anchor;
    const matching = items.filter(r => {
      if (r.messageId !== message.id || r.channelId !== message.channelId) return false;
      const position = resolve(r, pending.text, message.editId ?? null);
      return start === position.start && end === position.end;
    });
    if (matching.length <= 1) return { pending, existing: matching[0] };
  }

  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = styles;
    document.head.append(style);
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    document.addEventListener("selectionchange", selection.update, options);
    document.addEventListener("pointerdown", selection.pointer, options);
    document.addEventListener("contextmenu", selection.hold, options);
    document.addEventListener("keydown", selection.keyboard, options);
    window.addEventListener("storage", event => {
      if (event.key === key || event.key === null) load();
    }, options);
    const observer = new MutationObserver(changes => {
      if (selection.get() || (items.length && changes.some(change =>
        change.target.parentElement?.closest(scroller) || change.target.matches?.(scroller) ||
        [...change.addedNodes, ...change.removedNodes].some(node =>
          node.matches?.(scroller) || node.querySelector?.(scroller))))) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["data-message-id", "data-channel-timeline", "hidden", "aria-hidden"] });
    const unsubscribe = ctx.relay.subscribe(load);
    load();
    return () => {
      disposed = true;
      controller.abort();
      observer.disconnect();
      unsubscribe();
      stopView?.();
      view?.dispose();
      cancelAnimationFrame(frame);
      selection.clear();
      dismiss?.();
      globalThis.CSS?.highlights?.delete(registry);
      style.remove();
    };
  });

  for (const remove of [false, true]) {
    ctx.conversation.registerMessageAction({
      id: remove ? "remove-highlight" : "highlight-selection",
      title: remove ? "Remove highlight" : "Highlight selection",
      group: "primary",
      subscribe: actions.subscribe,
      // In 1.0.19 MessageRow checks marker actions on every row render,
      // including edits with no open menu. No extra byline UI is needed.
      marker: remove ? () => null : undefined,
      matches(message, session) {
        const tracked = revisions.get(message.id);
        if (remove && tracked && tracked.channelId === message.channelId &&
            current()?.session === session && tracked.editId !== (message.editId ?? null)) {
          tracked.editId = message.editId ?? null;
          schedule();
        }
        const result = match(message, session);
        return !!result && !!result.existing === remove;
      },
      component({ message, session, close }) {
        React.useLayoutEffect(() => {
          const result = match(message, session);
          if (result && !!result.existing === remove) {
            const { pending, existing } = result;
            const author = pending.row.querySelector("[data-row-author]")?.textContent.trim();
            selection.clear();
            save(existing ?? {
              ...pending.anchor, id: crypto.randomUUID(), messageId: message.id,
              channelId: message.channelId, threadRootId: message.threadRootId,
              sourceEditId: message.editId ?? null, messageCreatedAt: message.createdAt,
              authorId: message.authorId, signerId: message.signerId ?? message.authorId,
              author: author || message.authorId.slice(0, 12), createdAt: Date.now(),
            }, remove);
            document.getSelection()?.removeAllRanges();
          } else if (selection.get()) {
            selection.clear();
            notify("Select the text again.", null, true);
          }
          close();
        }, []);
        return null;
      },
    });
  }

  function inScope(context) {
    const live = current();
    return !!live && live.scope === context?.scope && live.viewer === context.viewer;
  }

  function button(label, onClick, variant = "ghost", name = label) {
    const props = { onClick, "aria-label": name, type: "button" };
    return ui.Button
      ? h(ui.Button, { ...props, shape: "control", size: "sm", variant }, label)
      : h("button", { ...props, className: "bmh-button", "data-variant": variant }, label);
  }

  function Row({ record, context, close, remove }) {
    const [copyState, setCopy] = React.useState("");
    React.useEffect(() => {
      if (copyState !== "copied") return;
      const timeout = setTimeout(() => setCopy(""), 1500);
      return () => clearTimeout(timeout);
    }, [copyState]);
    const { channelId, messageId, threadRootId, author } = record;
    const validRow = () => inScope(context) && channelId === context.channelId &&
      items.some(item => item.id === record.id) && statuses.get(record.id) !== "Deleted";
    async function open() {
      if (!validRow()) return;
      const { viewer, origin } = state;
      close();
      try {
        const result = await ctx.navigation.open({
          version: 1, kind: "conversation", scope: { viewer, communityOrigin: origin },
          channelId, messageId, ...(threadRootId && { threadRootId }),
        });
        if (result.status !== "failed") return;
      } catch {
        // A rejected jump leaves the saved quote intact.
      }
      if (inScope(context)) notify("Couldn’t open this message. Reopen View highlights to try again.", null, true);
    }
    async function copy() {
      if (!validRow()) return;
      const params = new URLSearchParams({ channel: channelId, id: messageId });
      if (threadRootId) params.set("thread", threadRootId);
      const link = "buzz://message?" + params;
      try {
        await navigator.clipboard.writeText(link);
        setCopy("copied");
      } catch {
        setCopy(link);
      }
    }
    const status = statuses.get(record.id);
    const date = new Date(record.messageCreatedAt * 1000);
    const when = date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
    const suffix = " for " + author + ", " + when;
    return h("li", null,
      h("div", { className: "bmh-flex bmh-meta" },
        h("strong", null, author), h("time", { dateTime: date.toISOString() }, when),
        threadRootId && h("span", null, "Thread"),
        status && h("span", null, status === "Deleted" ? "Message deleted" : status)),
      h("blockquote", { dir: "auto" }, record.quote),
      h("div", { className: "bmh-flex" },
        status !== "Deleted" && button("Open message", open, "subtle", "Open message" + suffix),
        status !== "Deleted" && h("span", { "aria-live": "polite" },
          button(copyState === "copied" ? "✓ Copied" : "Copy link", copy, "ghost", "Copy link" + suffix)),
        h("span", { className: "bmh-remove" }, button("Remove", remove, "ghost", "Remove highlight" + suffix))),
      copyState.startsWith("buzz:") && h("p", { role: "status" }, "Copy this link manually ", h("code", null, copyState)));
  }

  function List({ channelContext: context, close }) {
    const [filter, setFilter] = React.useState("all");
    const container = React.useRef(null);
    const focus = React.useRef(null);
    React.useLayoutEffect(() => {
      if (focus.current === null) return;
      const buttons = container.current.querySelectorAll(".bmh-remove button");
      (buttons[Math.min(focus.current, buttons.length - 1)] ?? container.current.querySelector("h2")).focus();
      focus.current = null;
    });
    const thread = context.threadId;
    const visible = items.filter(r => r.channelId === context.channelId &&
      (filter === "all" || r.threadRootId === thread || r.messageId === thread))
      .sort((a, b) => b.createdAt - a.createdAt);
    const tabs = [{ value: "all", label: "All" }, { value: "thread", label: "Current thread" }];
    const label = "Show highlights";
    const filters = ui.Tabs
      ? h(ui.Tabs, { label, variant: "segmented", size: "sm", items: tabs, value: filter, onValueChange: setFilter })
      : h("div", { role: "group", "aria-label": label }, tabs.map(tab =>
        h("button", { key: tab.value, className: "bmh-button", "aria-pressed": tab.value === filter,
          onClick: () => setFilter(tab.value) }, tab.label)));
    const empty = filter === "all"
      ? { title: "No highlights yet", description: "Select text in one message, then choose Highlight selection from its menu." }
      : { title: "No highlights in this thread", action: button("Show all", () => setFilter("all")) };
    return h("section", { className: "bmh", ref: container },
      h("header", { className: "bmh-flex" }, h("h2", { tabIndex: -1 }, "Highlights ",
        !readError && h("span", { "aria-live": "polite" }, visible.length)), thread && !readError && filters),
      !supported && h("p", { role: "status" }, "Highlighting is unavailable in this version of Buzz."),
      readError && h("p", { role: "alert" }, "Can’t read highlights on this device. ", button("Retry", load)),
      writeError && h("p", { role: "alert" }, writeError),
      fallback && h("div", { role: "status" }, fallback.message, button("Undo", fallback.action.onClick),
        button("Dismiss", () => { fallback = undefined; panels.notify(); })),
      !readError && !visible.length && (ui.EmptyState
        ? h(ui.EmptyState, { ...empty, frame: "none" })
        : h("div", null, h("h3", null, empty.title), empty.description && h("p", null, empty.description), empty.action)),
      visible.length > 0 && h("ul", { role: "list" }, visible.map((record, index) =>
        h(Row, { key: record.id, context, record, close, remove() {
          if (inScope(context) && save(record, true)) focus.current = index;
        } }))));
  }

  function Loading() {
    const [visible, setVisible] = React.useState(false);
    React.useEffect(() => {
      const timer = setTimeout(() => setVisible(true), 1000);
      return () => clearTimeout(timer);
    }, []);
    return h("p", { "aria-busy": true }, visible ? "Loading highlights…" : null);
  }

  ctx.panels.register({
    id: "highlights", title: "Highlights", matches: () => false,
    inline: false, channelPlacement: "tab",
    channelMenu: { label: "View highlights", eligible: channel => !channel.cached },
    channelLauncher({ context, pressed, toggle, available }) {
      React.useSyncExternalStore(panels.subscribe, panels.snapshot);
      if (!inScope(context)) return null;
      const channel = state.session.channels.list().channels.find(c => c.id === context.channelId);
      if (channel?.channelType !== "solo" || channel.cached || channel.archived) return null;
      return h("button", {
        type: "button", className: "bmh-button", "aria-pressed": pressed,
        "aria-label": "View highlights", title: "View highlights",
        onClick() { if (available() && inScope(context)) toggle(context.channelId); },
      }, h("svg", { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
        "aria-hidden": true }, h("path", { d: "M4 21h16M6 15l3 3 11-11-3-3zM12 9l3 3M5 19l2-3" })));
    },
    component(props) {
      React.useSyncExternalStore(panels.subscribe, panels.snapshot);
      const context = props.channelContext;
      if (!inScope(context)) return ui.LoadingRegion
        ? h(ui.LoadingRegion, { pending: true, label: "Loading highlights…" })
        : h(Loading);
      return h(List, { ...props, key: JSON.stringify([key, context.channelId, context.threadId]) });
    },
  });
}

const styles = `
::highlight(bostonaholic-message-highlights) {
  background-color: #ffe28a;
  color: #362d13;
  background-color: light-dark(#ffe28a, #705319);
  color: light-dark(#362d13, #fff4cc);
}
.bmh {
  box-sizing: border-box; width: 100%; max-width: 44rem; margin-inline: auto;
  min-width: 0; height: 100%; overflow: auto; overflow-wrap: anywhere; user-select: text;
  padding: clamp(16px, 5%, var(--space-panel-inset, 24px)); color: var(--text-standard, inherit);
}
.bmh-flex { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2, 8px); }
.bmh header { justify-content: space-between; margin-bottom: 12px; }
.bmh h2 { margin: 0; font-weight: 600; line-height: 1.4; font-size: 1.25rem; }
.bmh h2 span { font-size: 1rem; font-weight: 400; }
.bmh-meta, .bmh h2 span { color: var(--text-subtle, light-dark(#545454, #ccc)); }
.bmh-meta { font-size: .8125rem; line-height: 1.25rem; }
.bmh strong { color: var(--text-standard, CanvasText); font-weight: 600; }
.bmh ul { list-style: none; margin: 0; padding: 0; }
.bmh li { padding: 16px 0; border-top: 1px solid var(--border-standard, #8885); }
.bmh blockquote {
  margin: 10px 0 12px; padding-inline-start: 12px;
  border-inline-start: 3px solid light-dark(#b47a00, #ffd35a);
  white-space: pre-wrap; font-size: .9375rem; line-height: 1.5;
}
.bmh-remove { margin-inline-start: auto; }
.bmh-button {
  font: inherit; font-size: .875rem; padding: 4px 8px; border-radius: 8px; color: inherit;
  background: transparent; border: 1px solid transparent; cursor: pointer; min-height: 32px;
}
.bmh-button:hover, .bmh-button[data-variant=subtle] { background: var(--fill-subtle, #8882); }
.bmh-button[aria-pressed=true] { border-color: currentColor; }
.bmh-button:focus-visible { outline: 2px solid var(--border-focus, currentColor); outline-offset: 2px; }
.bmh-notice {
  position: fixed; inset-block-end: 16px; inset-inline-start: 16px; max-width: calc(100% - 32px);
  z-index: 9999; color: CanvasText; background: Canvas; padding: 12px; border: 1px solid; border-radius: 8px;
}
@media (pointer: coarse) { .bmh-button { min-height: 44px; } }
@media (forced-colors: active) {
  ::highlight(bostonaholic-message-highlights) { background-color: Mark; color: MarkText; text-decoration: underline double; }
  .bmh blockquote { border-color: CanvasText; }
}
`;
