// Simulated composer and Settings shell. The plugin owns matching, ranking and preferences.
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { apply } from "../plugins/skill-autocomplete/plugin.js";

const h = React.createElement;
const skills = [
  ["brief", "Outline the next issue"],
  ["copy-edit", "Check spelling and tone"],
  ["draft", "Turn field notes into a first draft"],
  ["fact-check", "Check claims against sources"],
  ["photo-edit", "Prepare images for print"],
].map(([name, description]) => ({ name, description, source: "~/.studio/skills" }));

document.body.innerHTML = '<main><header><b># &nbsp; field-journal</b><button id="settings">Settings</button></header>' +
  '<article><strong>Autumn edition</strong><p>The sunflower story is ready for a final pass.</p></article>' +
  '<section id="composer"><div id="publisher"></div><div id="popup"></div>' +
  '<textarea aria-label="Message" placeholder="Write a message" rows="2"></textarea>' +
  '<footer>Type / for local skills</footer></section><aside hidden><h2>Skill Autocomplete</h2><div id="card"></div></aside></main>';
const style = document.createElement("style");
style.textContent = `
*{box-sizing:border-box}
body{margin:0;background:#eef0ed;color:#202925;font:18px/1.45 system-ui;display:grid;min-height:100vh;place-items:center}
main{width:min(840px,96vw);background:#fff;border:1px solid #d3dbd5;border-radius:18px;box-shadow:0 12px 40px #2135290c}
header,footer,#popup button{display:flex;align-items:center;justify-content:space-between}
header{padding:20px 30px;border-bottom:1px solid #e7ebe7;font-size:21px}
button,textarea,select,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;border-radius:8px;padding:6px 12px;font-size:15px}
article{padding:30px;height:390px}p{margin:6px 0}
aside{padding:20px;font-size:15px}
#composer{position:relative;margin:0 24px 24px;border-radius:14px;border:2px solid #26664e}
textarea{width:100%;padding:18px;resize:none;border:0;outline:none;background:none;font-size:23px}
footer,#popup strong{font-size:15px;color:#52635c;padding:10px 18px}
#popup:empty{display:none}
#popup{position:absolute;bottom:calc(100% + 10px);left:0;right:0;background:white;padding:10px;border:1px solid #ccd5cf;border-radius:14px;box-shadow:0 10px 30px #2135291a}
#popup strong{display:block}
#popup button{width:100%;background:transparent;font-size:18px;padding:10px 16px;gap:10px;text-align:left}
#popup button:first-of-type,#popup button:hover{background:#dff2e6;color:#124d33}
#popup small{color:#495e54}
`.trim();
document.head.append(style);

const editor = document.querySelector("textarea"), popup = document.querySelector("#popup");
const publisher = createRoot(document.querySelector("#publisher"));
const card = createRoot(document.querySelector("#card"));
const host = window.fixture = {
  publications: [], calls: [], reloads: new Set(), skills, fail: false,
  scan: async () => host.fail ? null : JSON.stringify({ skills: host.skills }),
};
let provider, settings, active, cleanup;
function register(value) { provider = value; }
function reload(listener) {
  host.reloads.add(listener);
  return () => host.reloads.delete(listener);
}
function activate(fallback = false) {
  apply({
    react: React,
    conversation: fallback ? { registerCompletion: register } : {
      registerCompletionSupplement: register,
      registerCompletion() { throw Error("Expected a supplement"); },
    },
    settingsCards: { register(value) { settings = value; } },
    host: { runCommand(id, input) {
      host.calls.push([id, JSON.parse(input)]);
      return host.scan();
    } },
    reflect: { get: name => !fallback && name === "shortcuts" ? { onReload: reload } : undefined },
    effect: effect => { cleanup = effect(); },
  });
}
function unload() {
  flushSync(() => { publisher.render(null); card.render(null); });
  cleanup();
  provider = settings = undefined;
}
function accept(row, query) {
  editor.setRangeText(row.edit.text + " ", query.start, query.end, "end");
  editor.focus();
  render();
}
function render() {
  const query = provider?.match({ text: editor.value, start: editor.selectionStart });
  if (!query) return publisher.render(null);
  function publish(result) {
    host.publications.push(result);
    active = { result, query };
    const nodes = [];
    if (result.status) {
      const message = document.createElement("p");
      message.textContent = result.status;
      nodes.push(message);
    }
    const title = document.createElement("strong");
    title.textContent = provider.title;
    if (result.items.length) nodes.push(title);
    for (const row of result.items) {
      const button = document.createElement("button"), detail = document.createElement("small");
      button.textContent = row.label;
      detail.textContent = row.detail;
      button.append(detail);
      button.onclick = () => accept(row, query);
      nodes.push(button);
    }
    if (result.retry) {
      const retry = document.createElement("button");
      retry.textContent = "Retry";
      retry.onclick = result.retry;
      nodes.push(retry);
    }
    popup.replaceChildren(...nodes);
    return () => {
      if (active?.result === result) { active = undefined; popup.replaceChildren(); }
    };
  }
  publisher.render(h(provider.component, { key: editor.value, query, publish }));
}
editor.oninput = render;
editor.onkeydown = event => {
  if (!active || !["Enter", "Tab"].includes(event.key)) return;
  event.preventDefault();
  const { result, query } = active;
  if (result.items.length) accept(result.items[0], query);
  else result.retry?.();
};
document.querySelector("#settings").onclick = event => {
  const aside = document.querySelector("aside");
  aside.hidden = !aside.hidden;
  document.querySelector("article").hidden = document.querySelector("#composer").hidden = !aside.hidden;
  event.target.textContent = aside.hidden ? "Settings" : "Back";
  card.render(aside.hidden ? null : h(settings.component));
};
Object.assign(host, { activate, unload, render, reload: () => host.reloads.forEach(listener => listener()) });
activate();
