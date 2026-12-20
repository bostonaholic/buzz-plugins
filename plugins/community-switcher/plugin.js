export const inject = ["react", "communityReader", "navigation", "pages", "shortcuts", "settingsCards"];

function origin(id) {
  if (!/^(wss|https):\/\/[^/?#\\\s@]+\/?$/i.test(id) || id.length > 2048) return;
  try {
    const url = new URL(id);
    url.protocol = "https:";
    if (url.hostname === "." || url.hostname.endsWith("..")) return;
    url.hostname = url.hostname.replace(/\.$/, "");
    return url.origin;
  } catch { return; }
}

const fold = text => text.replace(/\s+/g, " ").toLowerCase();

export function destinations(memberships, apple) {
  const rows = memberships.map(({ id, name, publishedName, icon, publishedIcon }, index) => {
    const url = origin(id);
    const address = url ? new URL(url).host : id;
    const host = address.replace(/:\d+$/, "");
    const real = [publishedName, name].map(value => value?.trim())
      .find(value => value && ![address, host].includes(value.toLowerCase()));
    const short = !url || host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host) ? address : host.split(".")[0];
    const slot = index < 9 ? index + 1 : undefined;
    return { id, url, address, label: real || short, icon: publishedIcon ?? icon, slot,
      keycap: slot ? (apple ? "⌘" : "Ctrl+") + slot : "" };
  });
  // A fallback address can itself collide with another community's name.
  for (;;) {
    const counts = new Map();
    for (const { label } of rows) counts.set(fold(label), (counts.get(fold(label)) || 0) + 1);
    const clashes = rows.filter(row => row.label !== row.address && counts.get(fold(row.label)) > 1);
    if (!clashes.length) break;
    for (const row of clashes) row.label = row.address;
  }
  return [{ id: null, label: "Personal space", address: "", keycap: "" }, ...rows];
}

export function preference(raw) {
  if (raw == null) return { checked: true };
  try {
    const checked = JSON.parse(raw);
    if (typeof checked === "boolean") return { checked };
  } catch { /* Invalid data uses the default until the next write. */ }
  return { checked: true, feedback: "Preference not saved" };
}

export function transition(last, snapshot, previous, apple) {
  const { viewer, status, selected, memberships } = snapshot;
  if (status !== "ready" || !viewer) return {
    rows: [], message: status === "loading" ? "Loading communities…" : "Communities unavailable",
  };
  const rows = destinations(memberships, apple);
  const active = rows.find(row => row.id === selected);
  const changed = !!active && last?.viewer === viewer && !!last.active && last.active.id !== selected;
  const candidate = changed ? last.active.id : previous;
  return { rows, viewer, active, changed, previous: rows.find(row => row.id === candidate)?.id };
}

const styles = `
.csw-row { display:flex; align-items:center; gap:6px; width:100%; height:28px; padding:2px 6px 2px 8px;
  box-sizing:border-box; border:none; border-radius:var(--radius-row,6px); background:transparent;
  color:var(--text-standard); font:inherit; text-align:left; cursor:pointer }
.csw-row:hover { background:var(--affordance-popover-selected) }
.csw-side .csw-row:hover { background:var(--affordance-sidebar-hover); color:var(--text-sidebar-hover) }
.csw-row[aria-current] { background:var(--surface-navigation-selected); color:var(--text-navigation-selected) }
.csw-side .csw-row[aria-current] { background:var(--surface-sidebar-selected); color:var(--text-sidebar-selected) }
.csw-row[aria-selected=true] { background:var(--affordance-popover-selected); color:var(--text-standard) }
.csw-row:focus-visible,.csw-row[aria-selected=true],.csw-search:focus { outline:2px solid var(--border-focus); outline-offset:-2px }
.csw-row > * { flex:none }
.csw-row .csw-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.csw-search { font:inherit; color:inherit; background:transparent; padding:12px; border:none; width:100%; box-sizing:border-box }
.csw-search::placeholder { color:var(--text-subtle); opacity:1 }
.csw-list { overflow:auto; scrollbar-gutter:stable; min-height:0 }
.csw-foot { padding:10px; font-size:12px; color:var(--text-subtle); text-align:center }
`;

export function apply(ctx) {
  const { createElement: h, useLayoutEffect, useRef, useState, useSyncExternalStore, useId } = ctx.react;
  const reader = ctx.communityReader;
  const ui = ctx.reflect.get("ui") ?? {};
  const sidebar = ctx.reflect.get("sidebarSections");
  const toolbar = ctx.reflect.get("navigationToolbar");
  const apple = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
  const history = new Map(), listeners = new Set(), overlays = new Set();
  let state, pending, dismiss, unregister, toolbarTitle, disposed = false;
  const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
  let header = {};
  const cardState = {
    snapshot: () => header,
    subscribe(listener) {
      let last = header;
      return subscribe(() => {
        if (last === header) return;
        last = header;
        listener();
      });
    },
  };
  const useModel = () => useSyncExternalStore(subscribe, () => state);
  const emit = () => listeners.forEach(fn => fn());
  const storageKey = viewer => "bostonaholic.community-switcher.v1." + viewer;
  function closeAll() { for (const close of [...overlays]) close(); }
  function useOverlay(close) {
    useLayoutEffect(() => { overlays.add(close); return () => overlays.delete(close); }, [close]);
  }
  function notify(message, tone) {
    dismiss?.();
    dismiss = ui.toast?.({ message, tone });
  }
  function refresh() {
    const snapshot = reader.snapshot();
    const next = transition(state, snapshot, history.get(snapshot.viewer), apple);
    const reset = next.viewer !== state?.viewer;
    if (next.viewer) {
      history.set(next.viewer, next.previous);
      if (reset) {
        try { next.pref = preference(localStorage.getItem(storageKey(next.viewer))); }
        catch { next.pref = preference(""); }
      } else next.pref = state.pref;
    }
    const switched = reset || next.active?.id !== state?.active?.id;
    state = next;
    const metadata = next.active && next.active.label + (next.active.keycap ? " · " + next.active.keycap : "");
    if (header.metadata !== metadata) header = { metadata };
    if (switched) {
      pending = undefined;
      closeAll();
      dismiss?.();
      dismiss = undefined;
    }
    if (pending && !next.rows.some(row => row.id === pending.id)) pending = undefined;
    if (next.changed && next.pref.checked) {
      notify("Switched to " + metadata, "success");
    }
    const title = "Switch community" + (next.active ? ", current " + next.active.label : "");
    if (toolbar?.register && title !== toolbarTitle) {
      unregister?.();
      toolbarTitle = title;
      unregister = toolbar.register({ id: "communities", title, content: Popup,
        icon: svg("M2 4h2m3 0h7M2 8h2m3 0h7M2 12h2m3 0h7") });
    }
    emit();
  }

  async function choose(row) {
    if (disposed || !state.rows.includes(row)) return;
    closeAll();
    pending = undefined;
    if (row === state.active) return;
    const attempt = pending = { id: row.id };
    let result;
    try {
      if (row.id !== null && !row.url) throw Error("Unknown community address");
      const scope = row.id === null ? null : { viewer: state.viewer, communityOrigin: row.url };
      result = await ctx.navigation.open({ version: 1, kind: "page", pluginId: "buzz.channels", pageId: "channels", scope });
    } catch { result = { status: "failed" }; }
    if (pending !== attempt) return;
    pending = undefined;
    if (result.status === "failed") notify("Couldn’t switch to " + row.label, "error");
  }

  function svg(d) {
    return h("svg", { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor",
      strokeWidth: 1.5, strokeLinecap: "round", "aria-hidden": true }, h("path", { d }));
  }
  function button(row, props = {}) {
    const { label, address, icon, keycap, slot } = row;
    const active = row === state.active;
    const spoken = slot ? (apple ? "Command " : "Control ") + slot : "";
    const title = address ? label + " — " + address : label;
    return h("button", { type: "button", className: "csw-row", key: row.id ?? "personal", title,
      "aria-label": "Switch to " + title + (spoken ? ", " + spoken : ""), "aria-current": active || undefined,
      onClick: () => choose(row), ...props },
    row.id === null ? svg("M15 8a7 7 0 1 1-14 0 7 7 0 1 1 14 0M1 8h14M8 1Q2 8 8 15Q14 8 8 1")
      : ui.Avatar ? h(ui.Avatar, { src: icon, alt: "", fallback: label, shape: "squircle", size: "compact" })
        : h("span", null, Array.from(label)[0]),
    h("span", { className: "csw-name" }, label),
    active && h("span", null, "✓"),
    props.role && row.id === state.previous && h("small", null, "Previous"),
    keycap && (ui.KeyboardShortcut ? h(ui.KeyboardShortcut, { text: keycap, label: spoken }) : h("kbd", null, keycap)));
  }
  function Sidebar() {
    const { rows, active, message } = useModel();
    const list = useRef(null);
    useLayoutEffect(() => {
      list.current.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    }, [active?.id]);
    return h("div", { className: "csw-side", ref: list }, message || rows.map(row => button(row)));
  }
  function move(event, index, count, select) {
    const positions = { ArrowDown: (index + 1) % count, ArrowUp: (index + count - 1) % count, Home: 0, End: count - 1 };
    if (!count || !Object.hasOwn(positions, event.key)) return false;
    event.preventDefault();
    select(positions[event.key]);
    return true;
  }
  function Popup({ close }) {
    useOverlay(close);
    const { rows, message } = useModel();
    const list = useRef(null);
    useLayoutEffect(() => {
      const node = list.current;
      (node.querySelector("[aria-current]") || node.querySelector("button"))?.focus();
    }, [!!rows.length]);
    return h("div", { ref: list, className: "csw-list", style: { width: "min(288px, 80vw)", maxHeight: "60vh" },
      onKeyDown(event) {
        const buttons = [...list.current.children];
        move(event, buttons.indexOf(event.target), rows.length, index => buttons[index].focus());
      } }, message || rows.map(row => button(row)));
  }
  function Palette({ close }) {
    useOverlay(close);
    const { rows, previous, message } = useModel();
    const [query, setQuery] = useState("");
    const [cursor, setCursor] = useState(previous);
    const id = useId(), list = useRef(null);
    const matches = rows.filter(row => fold(row.label + " " + row.address).includes(fold(query.trim())));
    const index = Math.max(0, matches.findIndex(row => row.id === cursor));
    const current = matches[index];
    useLayoutEffect(() => {
      list.current.children[index]?.scrollIntoView({ block: "nearest" });
    }, [index, current?.id, query]);
    function keydown(e) {
      if (e.nativeEvent.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (move(e, index, matches.length, i => setCursor(matches[i].id))) return;
      const row = e.key === "Enter" ? current : !query && rows.find(item => item.slot && String(item.slot) === e.key);
      if (row) { e.preventDefault(); choose(row); }
    }
    const placeholder = "Find a community";
    return h("div", { style: { display: "flex", flexDirection: "column", minHeight: 0 } },
      h("input", { autoFocus: true, placeholder, className: "csw-search", role: "combobox", "aria-label": placeholder,
        "aria-expanded": true, "aria-controls": id, "aria-activedescendant": current && id + index,
        value: query, onChange: e => { setQuery(e.target.value); setCursor(undefined); }, onKeyDown: keydown }),
      h("div", { className: "csw-list", id, ref: list, role: "listbox", "aria-label": "Communities",
        style: { height: 168 } },
      matches.map((row, i) => button(row, { role: "option", id: id + i, tabIndex: -1, "aria-selected": i === index })),
      !current && h("div", { role: "status" }, message || "No matches")),
      h("div", { className: "csw-foot" }, "↑↓ Move · Enter Switch · 1–9 Jump · Esc Close"));
  }
  function Settings() {
    const { viewer, pref, message } = useModel();
    if (!viewer) return h("div", null, message);
    function onCheckedChange(checked) {
      if (disposed || viewer !== state.viewer) return;
      let feedback;
      try { localStorage.setItem(storageKey(viewer), JSON.stringify(checked)); }
      catch { feedback = "Preference not saved"; }
      state = { ...state, pref: { checked, feedback } };
      if (!checked) { dismiss?.(); dismiss = undefined; }
      emit();
    }
    const label = "Show confirmation when switching communities";
    const description = "Buzz defaults: " + (apple ? "⌘1–⌘9 and ⌘⇧[ / ⌘⇧]" : "Ctrl+1–Ctrl+9 and Ctrl+Shift+[ / ]") +
      ". Change keys in Settings → Shortcuts. Badges show defaults.";
    return ui.SwitchPreferenceRow ? h(ui.SwitchPreferenceRow, { label, description, ...pref, onCheckedChange })
      : h("label", null, h("input", { type: "checkbox", checked: pref.checked, onChange: e => onCheckedChange(e.target.checked) }),
        label, h("p", null, description), pref.feedback);
  }

  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = styles;
    document.head.append(style);
    const off = reader.subscribe(refresh);
    refresh();
    return () => {
      disposed = true;
      pending = undefined;
      off();
      listeners.clear();
      closeAll();
      unregister?.();
      dismiss?.();
      style.remove();
    };
  });
  sidebar?.registerCard?.({ id: "communities", title: "Communities", component: Sidebar,
    ...(sidebar.cardLifecycle === true && { state: cardState }) });
  ctx.pages.registerQuickView({ id: "switch", title: "Switch community", component: Palette });
  ctx.shortcuts.register({ id: "switch", title: "Switch community", binding: { mod: true, shift: true, key: "d" },
    allowInEditable: true, run: () => ctx.pages.openQuickView("switch") });
  ctx.shortcuts.register({ id: "previous", title: "Jump to previous community", binding: { mod: true, key: "y" },
    allowInEditable: false, when: () => state.previous !== undefined,
    run: () => choose(state.rows.find(row => row.id === state.previous)) });
  ctx.settingsCards.register({ id: "community-switcher", title: "Community Switcher", group: "App", component: Settings });
}
