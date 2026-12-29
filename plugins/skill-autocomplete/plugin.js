export const inject = ["react", "conversation", "settingsCards", "host"];

const key = "bostonaholic.skill-autocomplete.settings.v1";
const defaults = {
  enabled: true, prefix: "/",
  folders: ["~/.agents/skills", "~/.claude/skills", "~/.codex/skills",
    "~/.gemini/skills", "~/.gemini/config/skills", "~/.gemini/antigravity-cli/skills"],
};

export function folderError(folders) {
  if (!Array.isArray(folders) || folders.length > 16) return "Choose up to 16 folders.";
  for (const path of folders) {
    if (typeof path !== "string" || !/^(?:~|\$CODEX_HOME)?\//u.test(path) ||
        /[\p{C}\p{Z}]/u.test(path.replaceAll(" ", "")) || path !== path.trim())
      return "Start with /, ~/ or $CODEX_HOME/ and remove control characters or trailing spaces.";
  }
  if (new Set(folders).size !== folders.length) return "That folder is already listed.";
  if (new TextEncoder().encode(JSON.stringify(folders)).length > 8192) return "Shorten the folder list to 8 KiB.";
}

function valid(settings) {
  return typeof settings?.enabled === "boolean" && ["/", "$"].includes(settings.prefix) &&
    !folderError(settings.folders) && Object.keys(settings).length === 3;
}

function read() {
  try {
    const raw = localStorage.getItem(key);
    // Reload needs a fresh settings object even before the first save.
    const settings = raw === null ? { ...defaults } : JSON.parse(raw);
    if (valid(settings)) return { raw, settings };
  } catch { /* Keep unreadable data intact. */ }
  return { blocked: "Saved settings are unavailable or unsupported. Autocomplete is paused. No changes saved." };
}

export function skillQuery({ text, start: caret }) {
  if (!Number.isInteger(caret) || caret < 0 || caret > text.length) return null;
  const match = text.slice(Math.max(0, caret - 160), caret).match(/(?:^|[\s([{])\/([\w-]*)$/u);
  if (!match) return null;
  const query = match[1], start = caret - query.length - 1;
  if (start && !/[\s([{]/u.test(text[start - 1])) return null;
  return { start, end: caret, query };
}

export function suggestions(skills, query, prefix) {
  const needle = query.toLowerCase();
  const groups = [[], [], [], [], []];
  for (const skill of skills) {
    const name = skill.name.toLowerCase();
    const rank = name === needle ? 0 : name.startsWith(needle) ? 1 :
      name.split(/[-_.:]/).some(word => word.startsWith(needle)) ? 2 :
      name.includes(needle) ? 3 : skill.description.toLowerCase().includes(needle) ? 4 : -1;
    if (rank >= 0) groups[rank].push(skill);
  }
  return groups.flat().slice(0, 50).map(({ name, description, source }) => {
    const summary = description.length > 80 ? description.slice(0, 79) + "…" : description;
    const root = source.length > 32 ? "…" + source.slice(-31) : source;
    return { id: name, label: name, detail: [summary, root].filter(Boolean).join(" · "),
      edit: { text: prefix + name } };
  });
}

function listing(output) {
  const result = JSON.parse(output);
  if (!Array.isArray(result?.skills) || result.skills.length > 512 ||
      (result.truncated !== undefined && typeof result.truncated !== "boolean")) throw Error();
  const skills = result.skills.filter(({ name, description, source }) => {
    if (![name, description, source].every(value => typeof value === "string")) throw Error();
    // A text edit must never introduce whitespace, markup or a second command.
    return /^[\p{L}\p{N}_][\p{L}\p{N}_:.-]{0,158}$/u.test(name);
  });
  return { skills, truncated: result.truncated, time: Date.now() };
}

export function apply(ctx) {
  const React = ctx.react, h = React.createElement;
  const listeners = new Set();
  let state = read(), pending, disposed = false;
  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
  function update(next) {
    state = next;
    listeners.forEach(listener => listener());
  }
  function reset() {
    if (disposed) return;
    pending = undefined;
    update(read());
  }
  function save(changes) {
    const current = read();
    if (disposed || current.blocked || current.raw !== state.raw) {
      reset();
      return false;
    }
    const settings = { ...current.settings, ...changes };
    if (!valid(settings)) return false;
    try {
      localStorage.setItem(key, JSON.stringify(settings));
    } catch {
      update({ ...state, warning: "Could not save settings on this device." });
      return false;
    }
    reset();
    return true;
  }
  function fresh(snapshot) {
    return snapshot.time !== undefined && Date.now() - snapshot.time < 60000;
  }
  function scan() {
    if (disposed || !state.settings?.enabled || pending || state.error || fresh(state)) return;
    const { folders } = state.settings;
    const task = Promise.resolve().then(() => {
      if (pending === task) return ctx.host.runCommand("scan-skills", JSON.stringify(folders));
    }).then(listing).catch(() => ({
      error: "Could not scan skills. Check Python 3 and folder permissions, then retry.",
    })).then(result => {
      if (pending !== task) return;
      pending = undefined;
      update({ ...state, ...result, loading: false });
    });
    pending = task;
    update({ ...state, loading: true });
  }
  function refresh() {
    reset();
    scan();
  }
  function useListing(query) {
    const snapshot = React.useSyncExternalStore(subscribe, () => state);
    React.useEffect(() => { scan(); }, [snapshot.settings, query]);
    return snapshot;
  }

  ctx.effect(() => {
    const off = ctx.reflect.get("shortcuts")?.onReload?.(reset);
    function changed(event) {
      if (event.key === null || event.key === key) reset();
    }
    window.addEventListener("storage", changed);
    return () => {
      disposed = true;
      pending = undefined;
      off?.();
      window.removeEventListener("storage", changed);
      listeners.clear();
    };
  });

  function Completion({ query, publish }) {
    const snapshot = useListing(query.query);
    const { settings, skills, error } = snapshot;
    // Buzz checks the supplement before the first passive scan effect runs.
    const holdAutoSelect = !error && (snapshot.loading || !fresh(snapshot));
    React.useLayoutEffect(() => {
      if (!settings?.enabled || disposed) return;
      const items = suggestions(skills ?? [], query.query, settings.prefix);
      if (!items.length && !error && !holdAutoSelect) return;
      return publish(error ? { items, status: error, retry: refresh } : { items, holdAutoSelect }) || undefined;
    }, [settings, skills, error, holdAutoSelect, query.query, publish]);
    return null;
  }
  const provider = {
    id: "skills", title: "Local skills", order: 10,
    match: observation => !disposed && state.settings?.enabled ? skillQuery(observation) : null,
    component: Completion,
  };
  if (ctx.conversation.registerCompletionSupplement) ctx.conversation.registerCompletionSupplement(provider);
  else ctx.conversation.registerCompletion(provider);

  function Settings() {
    const { settings, blocked, warning, skills, error, time, truncated, loading } = useListing();
    const [draft, setDraft] = React.useState("");
    if (blocked) return h("p", { role: "alert" }, blocked);
    const ui = ctx.reflect.get("ui");
    const { enabled, prefix, folders } = settings;
    const next = [...folders, draft];
    const invalid = folderError(next);
    function move(index, offset) {
      const list = folders.slice();
      list.splice(index + offset, 0, ...list.splice(index, 1));
      save({ folders: list });
    }
    const button = (text, onClick, disabled = false, label = text) =>
      h(ui?.Button ?? "button", { type: "button", onClick, disabled, "aria-label": label }, text);
    const toggle = checked => save({ enabled: checked });
    const label = "Suggest local skills after /";
    const status = !enabled ? "Autocomplete is off." : error || (skills ?
      skills.length + (truncated ? "+" : "") + (skills.length === 1 ? " skill" : " skills") +
        " · Last scan " + new Date(time).toLocaleTimeString() : "Scanning skills…");
    return h("section", { className: "skill-autocomplete" },
      h("style", null, styles),
      warning && h("div", { role: "alert" }, warning),
      h("div", null,
        ui?.Switch ? h(ui.Switch, { label, checked: enabled, onCheckedChange: toggle }) :
          h("label", null, h("input", { type: "checkbox", checked: enabled,
            onChange: event => toggle(event.target.checked) }), label),
        h("label", null, "Insert as ", h("select", { value: prefix,
          onChange: event => save({ prefix: event.target.value }) },
        ...["/", "$"].map(value => h("option", { key: value, value }, value + "skill-name"))))),
      h("strong", null, "Skill folders"),
      h("small", null, "The first folder with a matching name wins."),
      ...folders.map((path, i) => h("div", { key: path },
        h("code", null, path),
        button("↑", () => move(i, -1), !i, "Move up " + path),
        button("↓", () => move(i, 1), i === folders.length - 1, "Move down " + path),
        button("Remove", () => save({ folders: folders.filter(item => item !== path) }), false, "Remove " + path))),
      h("div", null,
        h("input", { type: "text", value: draft, "aria-label": "New skill folder",
          placeholder: "~/.local/skills", "aria-invalid": !!draft && !!invalid,
          onChange: event => setDraft(event.target.value) }),
        button("Add", () => { if (save({ folders: next })) setDraft(""); }, !!invalid),
        button("Reset folders", () => save({ folders: defaults.folders }))),
      draft && invalid && h("small", { role: "alert" }, invalid),
      h("div", null, h("span", { role: "status" }, status),
        button("Refresh now", refresh, !enabled || loading)),
      skills?.length > 0 && h("details", null, h("summary", null, "Preview skills"),
        ...skills.map(skill => h("p", { key: skill.name },
          h("b", null, prefix + skill.name), " ", skill.description.slice(0, 160)))));
  }
  ctx.settingsCards.register({ id: "skill-autocomplete", title: "Skill Autocomplete", group: "App", component: Settings });
}

const styles = `
.skill-autocomplete{display:grid;gap:8px;color:var(--text-standard,inherit);overflow-wrap:anywhere}
.skill-autocomplete>div{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.skill-autocomplete>div:first-of-type{justify-content:space-between}
.skill-autocomplete code,.skill-autocomplete span[role=status],.skill-autocomplete input[type=text]{flex:1 1 12em;min-width:0}
.skill-autocomplete :is(button,input,select):not(:where([data-buzz-ui], [data-buzz-ui] *)){
  font:inherit;color:inherit;background:var(--fill-subtle,transparent);
  border:1px solid var(--border-standard,currentColor);padding:5px 8px;border-radius:6px}
.skill-autocomplete :disabled:not(:where([data-buzz-ui], [data-buzz-ui] *)){opacity:.55}
.skill-autocomplete :is(summary,button:enabled):not(:where([data-buzz-ui], [data-buzz-ui] *)){cursor:pointer}
.skill-autocomplete [role=alert]{color:var(--text-danger,inherit)}
.skill-autocomplete details{max-height:15em;overflow:auto}
`;
