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
  return [{ id: null, label: "Personal space", address: "", slot: 0, keycap: apple ? "⌘⇧0" : "Ctrl+Shift+0" }, ...rows];
}

const globe = "M15 8a7 7 0 1 1-14 0 7 7 0 1 1 14 0M1 8h14M8 1Q2 8 8 15Q14 8 8 1";

function imageSource(value) {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if ((url.protocol === "https:" && !url.username && !url.password) ||
        url.protocol === "blob:" || /^data:image\//i.test(value)) return url.href;
  } catch { /* Keep initials for invalid addresses. */ }
}

export function preference(raw) {
  const defaults = { checked:true, rail:true };
  if (raw == null) return defaults;
  try {
    const value = JSON.parse(raw);
    if (typeof value === "boolean") return { checked:value, rail:true };
    if (typeof value?.checked === "boolean") defaults.checked = value.checked;
    if (typeof value?.rail === "boolean") defaults.rail = value.rail;
    if (typeof value?.checked === "boolean" && typeof value?.rail === "boolean") return defaults;
  } catch { /* Invalid data uses the defaults until the next write. */ }
  return { ...defaults, feedback:"Preference not saved" };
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

// Observe existing sessions only. Buzz owns connections and unread repair.
function observeUnread(session, viewer, solo, changed) {
  const { live, sidebarPreferences, relayActivity, channels, unread } = session;
  const rows = new Map(), stops = [];
  let closed = false, queued = false;
  const watch = { session, viewer, solo, stop() {
    closed = true;
    for (const stop of stops) stop();
    for (const row of rows.values()) row.stop();
    rows.clear();
  } };
  const activity = relayActivity?.mode === "on" && relayActivity.snapshot && relayActivity.subscribe
    ? relayActivity : undefined;
  function count() {
    const prefs = sidebarPreferences.snapshot();
    if (!["ready","unsupported"].includes(prefs.status) || live.snapshot().status !== "connected") return;
    if (activity && activity.carried !== false) {
      const { status, totals } = activity.snapshot();
      if (totals && status === "stale") return;
      if (totals && status === "ready") {
        const attention = totals.dm + totals.solo + totals.thread + totals.mention;
        if (attention + totals.channel > 0) return { attention };
        return;
      }
    }
    const muted = new Set(prefs.data?.muted);
    let attention = 0, any = false;
    for (const row of rows.values()) {
      const snap = row.snapshot ??= unread.snapshot(row.target);
      if (snap.freshness === "stale") return;
      if (snap.coverage !== "observed") continue;
      const counts = snap.row ?? snap;
      attention += counts.attentionCount ?? 0;
      if ((snap.manual && snap.manual !== "none") || snap.row?.markedCount ||
          (counts.observedCount > 0 && (row.dm || !muted.has(row.target.channelId) || counts.attentionCount > 0))) any = true;
    }
    if (any || attention > 0) return { attention };
  }
  function invalidate() {
    for (const row of rows.values()) row.snapshot = undefined;
    update();
  }
  function update() {
    if (closed || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (closed) return;
      const next = count();
      if (next?.attention === watch.badge?.attention) return;
      watch.badge = next;
      changed();
    });
  }
  function roster() {
    if (closed) return;
    const ids = new Set();
    for (const channel of channels.list().channels) {
      const { id, channelType, viewerMembership } = channel;
      const dm = channelType === "dm";
      if (channel.huddle || channel.metadataPending || channel.archived || (!dm && channel.hidden) ||
          (solo && channelType !== "solo")) continue;
      if (viewerMembership ? viewerMembership.pubkey !== viewer || !viewerMembership.joined
        : !channel.members?.includes(viewer)) continue;
      ids.add(id);
      if (!rows.has(id)) {
        const target = { kind:"channel", channelId:id };
        const row = { target };
        row.stop = unread.subscribe(target, () => { row.snapshot = undefined; update(); });
        rows.set(id, row);
      }
      rows.get(id).dm = dm;
    }
    for (const [id, row] of rows) {
      if (ids.has(id)) continue;
      row.stop();
      rows.delete(id);
    }
    update();
  }
  try {
    stops.push(live.subscribe(invalidate));
    stops.push(sidebarPreferences.subscribe(invalidate));
    if (activity) stops.push(activity.subscribe(invalidate));
    if (channels?.subscribeList && channels.list && unread?.subscribe && unread.snapshot) {
      stops.push(channels.subscribeList(roster, { traffic:false }));
      roster();
    }
    watch.badge = count();
    return watch;
  } catch {
    watch.stop();
    console.warn("Community Switcher could not observe unread activity");
  }
}

const attentionLabel = n => n + (n === 1 ? " item needs you" : " items need you");

const styles = `
.csw-side .csw-row[aria-current] kbd { background:transparent; color:inherit; box-shadow:none; white-space:nowrap }
.csw-rail { flex:0 0 56px; display:flex; flex-direction:column; align-items:center; align-self:stretch; gap:4px;
  min-height:0; box-sizing:border-box; margin-inline-end:4px; padding:8px 0; border-radius:16px; background:var(--surface-inset) }
.csw-tiles { flex:1; width:100%; overflow-y:auto; overflow-x:hidden; scrollbar-width:none; padding:2px 0 }
.csw-tiles::-webkit-scrollbar { display:none }
.csw-rail button { position:relative; display:flex; flex:none; align-items:center; justify-content:center; gap:2px;
  flex-direction:column; width:36px; height:36px; border:0; padding:0; background:transparent; color:var(--text-standard);
  cursor:pointer; border-radius:var(--radius-icon-button,8px); box-sizing:border-box }
.csw-tiles button { margin:0 auto 4px; width:48px; height:44px; border-radius:var(--radius-row,8px) }
.csw-tiles button:has(small) { height:58px; padding:4px 0 2px }
.csw-tiles small { font:600 12px/14px system-ui; font-variant-numeric:tabular-nums; color:inherit }
.csw-tiles hr { width:24px; border:0; height:1px; margin:4px auto; background:var(--border-standard) }
.csw-rail button[aria-current] { background:var(--surface-sidebar-selected); color:var(--text-sidebar-selected) }
.csw-rail button[aria-current]::before { content:""; position:absolute; top:12px; left:1px; width:3px; height:20px; background:currentColor; border-radius:4px }
.csw-rail button:not([aria-current]):hover { background:var(--affordance-sidebar-hover); color:var(--text-sidebar-hover) }
.csw-rail button:focus-visible { outline:2px solid var(--border-focus); outline-offset:1px }
.csw-art { display:grid; place-items:center; width:36px; height:36px; position:relative; font:600 14px system-ui }
.csw-dot { display:inline-block; vertical-align:middle; width:var(--space-2,8px); height:var(--space-2,8px);
  border-radius:var(--radius-pill,999px); background:var(--text-navigation-unread,currentColor) }
.csw-art .csw-dot,.csw-trigger .csw-dot { position:absolute; pointer-events:none;
  inset-block-start:calc(var(--space-1,4px) * -1); inset-inline-end:calc(var(--space-1,4px) * -1);
  box-shadow:0 0 0 2px var(--surface-inset) }
.csw-tiles button:hover .csw-dot { box-shadow:0 0 0 2px var(--affordance-sidebar-hover) }
.csw-trigger { position:relative; display:inline-flex }
.csw-trigger .csw-dot { inset-block-start:0; inset-inline-end:0; box-shadow:0 0 0 2px var(--bg-app) }
.csw-count { display:grid; place-items:center; min-width:1lh; height:1lh; padding-inline:var(--space-1,4px);
  box-sizing:border-box; font:12px/16px system-ui; font-variant-numeric:tabular-nums; border-radius:var(--radius-pill,999px);
  background:var(--affordance-subtle,#8883); color:var(--text-subtle) }
@media (forced-colors:active) { .csw-dot { forced-color-adjust:none; background:ButtonText } }
.csw-art img { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; border-radius:var(--radius-chip,9px) }
.csw-rail svg { width:20px; height:20px; fill:none; stroke:currentColor; stroke-width:1.4; stroke-linecap:round; stroke-linejoin:round }
@media (max-width:639px) { .csw-rail { display:none } }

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
  const scope = ctx.reflect.get("sidebarScope");
  const watches = new Map();
  const badge = row => watches.get(row.id)?.badge;
  let discovery, popupOpen = false;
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
  const wide = matchMedia("(min-width: 640px)");
  const rail = document.createElement("nav");
  rail.className = "csw-rail";
  rail.setAttribute("aria-label", "Communities");
  const tiles = rail.appendChild(document.createElement("div"));
  tiles.className = "csw-tiles";
  const observer = new MutationObserver(layoutChanged);
  let rendered, focusFrame;

  function drawing(path) {
    const ns = "http://www.w3.org/2000/svg";
    const icon = document.createElementNS(ns, "svg");
    icon.setAttribute("viewBox", "0 0 16 16");
    icon.setAttribute("aria-hidden", "true");
    icon.appendChild(document.createElementNS(ns, "path")).setAttribute("d", path);
    return icon;
  }
  function control(title, action) {
    const node = document.createElement("button");
    node.type = "button";
    node.title = title;
    node.setAttribute("aria-label", title);
    node.onclick = action;
    return node;
  }
  const find = control("Find a community (" + (apple ? "⌘⇧D" : "Ctrl+Shift+D") + ")", () => ctx.pages.openQuickView("switch"));
  find.append(drawing("M11 6.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0M10 10l4 4"));
  const dock = control("Use sidebar card", () => {
    const viewer = state.viewer;
    save(viewer, { rail: false });
    focusFrame = requestAnimationFrame(() => {
      if (viewer !== state.viewer || rail.isConnected || document.activeElement !== document.body) return;
      const side = document.querySelector(".csw-side");
      const row = side?.querySelector("[aria-current]");
      const heading = side?.closest("[data-sidebar-card]")?.querySelector("summary");
      for (const target of [row, heading, document.getElementById("main-content")]) {
        if (!target?.getClientRects().length || target.closest("[inert]")) continue;
        target.focus();
        if (document.activeElement === target) break;
      }
    });
  });
  dock.append(drawing("M2 2h12v12H2zM6 2v12M9 6l2 2-2 2"));
  rail.append(find, dock);

  function rowLabels(row) {
    const { label, address, keycap, slot } = row;
    const mark = badge(row);
    const suffix = mark?.attention ? ", " + attentionLabel(mark.attention) : mark ? ", unread" : "";
    const name = address ? label + " — " + address : label;
    const spoken = slot === undefined ? "" : (apple ? "Command " : "Control ") + (slot === 0 ? "Shift " : "") + slot;
    return { title: name + (keycap ? " · " + keycap : ""), spoken,
      aria: "Switch to " + name + (spoken ? ", " + spoken : "") + suffix };
  }

  function tile(row) {
    const { id, label, slot, icon } = row;
    const { title } = rowLabels(row);
    const node = control(title, () => choose(state.rows.find(item => item.id === id)));
    const art = node.appendChild(document.createElement("span"));
    art.className = "csw-art";
    if (id === null) art.append(drawing(globe));
    else {
      const initials = art.appendChild(document.createElement("span"));
      initials.textContent = label.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join("").toUpperCase();
      const src = imageSource(icon);
      if (src) {
        const image = document.createElement("img");
        image.alt = "";
        image.referrerPolicy = "no-referrer";
        image.onload = () => initials.replaceWith(image);
        image.onerror = () => image.remove();
        image.src = src;
      }
    }
    if (slot !== undefined) node.appendChild(document.createElement("small")).textContent = slot === 0 ? "⇧0" : slot;
    return node;
  }

  function paint() {
    const { rows, active } = state;
    if (rendered === state) return;
    const previous = rendered?.rows;
    const buttons = [...tiles.querySelectorAll("button")];
    if (!previous || previous.length !== rows.length || rows.some((row, i) =>
      row.id !== previous[i].id || row.label !== previous[i].label || row.icon !== previous[i].icon)) {
      const focused = previous?.[buttons.indexOf(document.activeElement)];
      tiles.replaceChildren(...rows.map(tile));
      tiles.firstChild.after(document.createElement("hr"));
      if (focused) (tiles.querySelectorAll("button")[rows.findIndex(row => row.id === focused.id)] ?? find).focus();
    }
    const current = rows.indexOf(active);
    tiles.querySelectorAll("button").forEach((node, i) => {
      node.setAttribute("aria-label", rowLabels(rows[i]).aria);
      const dot = node.querySelector(".csw-dot");
      if (!badge(rows[i])) dot?.remove();
      else if (!dot) {
        const mark = node.querySelector(".csw-art").appendChild(document.createElement("span"));
        mark.className = "csw-dot";
        mark.setAttribute("aria-hidden","true");
      }
      if (i === current) node.setAttribute("aria-current", "true");
      else node.removeAttribute("aria-current");
      if (i === current && (rendered?.active?.id !== active.id || previous?.[i]?.id !== active.id)) node.scrollIntoView({ block: "nearest" });
    });
    rendered = state;
  }

  function syncRail() {
    observer.disconnect();
    const enabled = !disposed && sidebar?.cardLifecycle === true && wide.matches && state.pref?.rail;
    const content = enabled && document.querySelector(".shell-body > div > .shell-content");
    if (content) {
      if (rail.nextElementSibling !== content) content.parentNode.insertBefore(rail, content);
      paint();
      // After discovery only watch the shell's ancestry, never message or tile updates.
      for (let node = content.parentNode; node; node = node.parentElement) observer.observe(node, { childList:true });
    } else {
      rail.remove();
      tiles.replaceChildren();
      rendered = undefined;
      if (enabled) observer.observe(document.documentElement, { childList:true, subtree:true });
    }
    const hidden = rail.isConnected;
    const metadata = hidden || disposed ? undefined : state.metadata;
    if (header.hidden !== hidden || header.metadata !== metadata) header = { hidden, metadata };
  }
  function layoutChanged() {
    const before = header;
    syncRail();
    if (header !== before) emit();
  }

  function ToolbarIcon() {
    const { rows } = useModel();
    return h("span", { className:"csw-trigger" }, svg("M2 4h2m3 0h7M2 8h2m3 0h7M2 12h2m3 0h7"),
      rows.some(badge) && dot());
  }
  function syncToolbar() {
    // Replacing the registration closes Buzz's overflow popover.
    if (disposed || popupOpen) return;
    const title = "Switch community" + (state.active ? ", current " + state.active.label : "") +
      (state.rows.some(badge) ? ", unread in other communities" : "");
    if (toolbar?.register && title !== toolbarTitle) {
      const focused = document.activeElement?.matches("button:has(.csw-trigger)");
      unregister?.();
      toolbarTitle = title;
      unregister = toolbar.register({ id: "communities", title, content: Popup,
        icon: h(ToolbarIcon) });
      if (focused && document.activeElement === document.body) {
        document.querySelector(".csw-trigger")?.closest("button")?.focus({ preventScroll:true });
      }
    }
  }
  function badgesChanged() {
    state = { ...state };
    if (rail.isConnected) paint();
    syncToolbar();
    emit();
  }
  function syncSessions() {
    const { viewer, rows, active } = state;
    const solo = !!scope?.snapshot?.().some(entry => entry.scope === "solo");
    const keep = new Set();
    let changed = false;
    for (const row of rows) {
      if (!row.url || row === active) continue;
      let relay;
      try { relay = reader.retained({ viewer, communityOrigin:row.url }); }
      catch { continue; } // Deployment policy can reject an origin.
      if (relay?.status !== "ready" || relay.viewer !== viewer || (relay.origin && relay.origin !== row.url)) continue;
      const { session } = relay;
      if (!session?.live?.subscribe || !session.live.snapshot ||
          !session.sidebarPreferences?.subscribe || !session.sidebarPreferences.snapshot) continue;
      const old = watches.get(row.id);
      if (old?.session !== session || old.viewer !== viewer || old.solo !== solo) {
        old?.stop();
        watches.delete(row.id);
        changed = true;
        const watch = observeUnread(session, viewer, solo, badgesChanged);
        if (!watch) continue;
        watches.set(row.id, watch);
      }
      keep.add(row.id);
    }
    for (const [id, watch] of watches) {
      if (keep.has(id)) continue;
      watch.stop();
      watches.delete(id);
      changed = true;
    }
    return changed;
  }
  // The reader publishes membership changes, but background sessions open
  // independently after the foreground repair and up to 3s of jitter.
  function discover(attempt = 0, refreshing = false) {
    clearTimeout(discovery);
    if (disposed || typeof reader.retained !== "function") return;
    if (syncSessions() && !refreshing) badgesChanged();
    if (attempt < 6 && state.rows.some(row => row.url && row !== state.active && !watches.has(row.id))) {
      discovery = setTimeout(() => discover(attempt + 1), 500 * 2 ** attempt);
    }
  }
  const rediscover = () => discover();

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
    next.metadata = metadata;
    discover(0, true);
    syncRail();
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
    syncToolbar();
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
  function dot() {
    return h("span", { className:"csw-dot", "aria-hidden":true });
  }
  function indicator(row) {
    const mark = badge(row);
    if (!mark) return null;
    const count = mark.attention;
    if (!count) return dot();
    const label = attentionLabel(count);
    return ui.CountBadge ? h(ui.CountBadge, { count, label })
      : h("span", { className:"csw-count", role:"img", "aria-label":label }, count > 99 ? "99+" : count);
  }
  function button(row, props = {}) {
    const { label, icon, keycap } = row;
    const active = row === state.active;
    const { title, spoken, aria } = rowLabels(row);
    return h("button", { type: "button", className: "csw-row", key: row.id ?? "personal", title,
      "aria-label": aria, "aria-current": active || undefined,
      onClick: () => choose(row), ...props },
    row.id === null ? svg(globe)
      : ui.Avatar ? h(ui.Avatar, { src: imageSource(icon), alt: "", fallback: label, shape: "squircle", size: "compact" })
        : h("span", null, Array.from(label)[0]),
    h("span", { className: "csw-name" }, label),
    active && h("span", null, "✓"),
    indicator(row),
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
    useLayoutEffect(() => {
      popupOpen = true;
      return () => { popupOpen = false; queueMicrotask(syncToolbar); };
    }, []);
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
      const row = e.key === "Enter" ? current : !query && rows.find(item => item.slot !== undefined && String(item.slot) === e.key);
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
      h("div", { className: "csw-foot" }, "↑↓ Move · Enter Switch · 0–9 Jump · Esc Close"));
  }
  function save(viewer, patch) {
    if (disposed || !viewer || viewer !== state.viewer) return;
    const { checked, rail } = { ...state.pref, ...patch };
    const pref = { checked, rail };
    try { localStorage.setItem(storageKey(viewer), JSON.stringify(pref)); }
    catch { pref.feedback = "Preference not saved"; }
    state = { ...state, pref };
    if (!checked) { dismiss?.(); dismiss = undefined; }
    syncRail();
    emit();
  }
  function Settings() {
    const { viewer, pref, message } = useModel();
    if (!viewer) return h("div", null, message);
    function toggle(field, label, description) {
      const checked = pref[field];
      const onCheckedChange = value => save(viewer, { [field]: value });
      return ui.SwitchPreferenceRow ? h(ui.SwitchPreferenceRow, { label, description, checked, onCheckedChange })
        : h("label", null, h("input", { type:"checkbox", checked, onChange:e => onCheckedChange(e.target.checked) }),
          label, h("p", null, description));
    }
    return h("div", null,
      toggle("rail", "Show far-left community rail",
        "Turn off for the collapsible sidebar card. Buzz Desktop falls back to the card on narrow windows or unsupported workspace layouts."),
      toggle("checked", "Show confirmation when switching communities",
        "Buzz defaults: " + (apple ? "⌘1–⌘9 and ⌘⇧[ / ⌘⇧]" : "Ctrl+1–Ctrl+9 and Ctrl+Shift+[ / ]") +
        ". Change keys in Settings → Shortcuts. Badges show defaults."),
      pref.feedback && h("p", { role:"alert" }, pref.feedback));
  }

  ctx.effect(() => {
    const style = document.createElement("style");
    style.textContent = styles;
    document.head.append(style);
    wide.addEventListener("change", layoutChanged);
    const off = reader.subscribe(refresh);
    const offScope = scope?.subscribe?.(rediscover);
    window.addEventListener("focus", rediscover);
    document.addEventListener("visibilitychange", rediscover);
    refresh();
    return () => {
      disposed = true;
      pending = undefined;
      off();
      offScope?.();
      window.removeEventListener("focus", rediscover);
      document.removeEventListener("visibilitychange", rediscover);
      clearTimeout(discovery);
      for (const watch of watches.values()) watch.stop();
      watches.clear();
      wide.removeEventListener("change", layoutChanged);
      cancelAnimationFrame(focusFrame);
      syncRail();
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
  ctx.shortcuts.register({ id: "personal", title: "Switch to Personal space",
    binding: [{ mod: true, shift: true, key: "0" }, { mod: true, shift: true, key: ")" }],
    allowInEditable: true, when: () => Boolean(state.viewer),
    run: () => choose(state.rows.find(row => row.id === null)) });
  ctx.shortcuts.register({ id: "previous", title: "Jump to previous community", binding: { mod: true, key: "y" },
    allowInEditable: false, when: () => state.previous !== undefined,
    run: () => choose(state.rows.find(row => row.id === state.previous)) });
  ctx.settingsCards.register({ id: "community-switcher", title: "Community Switcher", group: "App", component: Settings });
}
