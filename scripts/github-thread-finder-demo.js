import "../tests/github-thread-finder-fixture.js";
import { apply } from "../plugins/github-thread-finder/plugin.js";

const d = window.data;
for (const e of d.messages) e.content = e.content.replace("acme/rocket#123", d.ref);
apply(d.ctx);
document.body.insertAdjacentHTML(
  "afterbegin",
  `<style>
body{margin:0;font:18px/1.5 system-ui;color:#20242b;background:#f6f7f9;--text-subtle:#515c6c;--border-focus:#275fc4;--border-standard:#d7dce2;--fill-subtle:#edf3ff}
header{background:white;border-bottom:1px solid #ddd;display:flex;justify-content:space-between;padding:18px 36px}
article{max-width:680px;margin:68px auto}article p{border-bottom:1px solid #ddd;padding-bottom:22px}
main:not(:empty){margin:32px auto;width:740px;padding:12px;background:white;border:1px solid #d7dce2;border-radius:12px}
#shade{position:fixed;inset:0;background:#10162242}
#search{width:760px;padding:20px;margin:128px auto;background:white;border-radius:18px;box-shadow:0 14px 40px #14254522}
#search input{width:100%;box-sizing:border-box;border:0;border-bottom:1px solid #ccc;padding:12px;font:22px system-ui;outline:none}
#row button{display:block;width:100%;text-align:left;border:0;border-radius:8px;font:inherit;color:inherit;background:white;padding:12px}#row button.selected{background:#eaf1ff}
#row small{display:block;color:#455570}
#keys{position:fixed;bottom:46px;left:50%;transform:translateX(-50%);background:#212637;color:white;border-radius:10px;padding:8px 24px;font-size:22px}
#cursor{position:fixed;pointer-events:none;z-index:5;filter:drop-shadow(1px 2px 2px #0004)}
mark{background:#dceaff;padding:4px}
</style><header><b>#launch</b><span>Search Buzz　⌘K</span></header>
<article><h2>Launch review</h2><p><b>Alex</b><br>Ready for launch review?<br>https://github.com/acme/rocket/pull/123</p><p><b>Mina</b><br>Flight controls are ready for a final look.</p></article>
<div id="shade" hidden><section id="search"><input placeholder="Search Buzz"><div id="group" hidden><p></p><div id="row"></div><small id="status"></small></div></section></div>
<div id="keys" hidden></div>
<svg id="cursor" width="22" height="28"><path d="M1 1L2 24L8 18L13 27L17 25L12 16L21 16Z" fill="#15181d" stroke="white" stroke-width="1.6"/></svg>`,
);
const get = (selector) => document.querySelector(selector);
const input = get("#search input"),
  article = get("article"),
  cursor = get("#cursor");
let first;
document.addEventListener("keydown", (e) => {
  if (e.metaKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    get("#shade").hidden = false;
    input.focus();
  } else if (e.key === "ArrowDown" && first) {
    e.preventDefault();
    first.className = "selected";
  } else if (e.key === "Enter" && first?.className === "selected") {
    e.preventDefault();
    first.click();
  }
});
input.oninput = () => {
  const count = d.reads.length;
  const { items, status } = d.search(input.value);
  if (items[0]?.label !== "#launch" || items[1]?.label !== "#design" || count !== d.reads.length)
    throw Error("Native rows");
  get("#group p").textContent = d.supplement.title;
  get("#status").textContent = status;
  get("#row").replaceChildren();
  for (const row of items) {
    const button = document.createElement("button");
    const label = document.createElement("b"),
      detail = document.createElement("small");
    label.textContent = row.label;
    detail.textContent = row.detail;
    button.append(label, detail);
    get("#row").append(button);
    button.onclick = () => {
      if (!d.registration.route.validate(row.target.route.params)) throw Error("Invalid destination");
      d.visit(row.target);
      const target = d.resolved.at(-1);
      if (
        target?.channelId !== "launch" ||
        target.messageId !== d.id(1) ||
        target.threadRootId !== d.id(1) ||
        get("main").childNodes.length
      )
        throw Error("Wrong thread");
      get("#shade").hidden = true;
      article.innerHTML =
        "<h2>Thread · Launch review</h2><p>Alex<br><mark>Ready for launch review?</mark><br>" +
        d.ref +
        "</p><p>Alex<br>I checked the release notes.</p><p>Mina<br>Launch checklist is ready for review.</p>";
    };
  }
  first = get("#row button");
  get("#group").hidden = false;
};
cursor.style.left = "1080px";
cursor.style.top = "420px";
window.frameAt = (frame) => {
  const keys = get("#keys");
  keys.textContent =
    frame >= 22 && frame < 67
      ? "⌘ K"
      : frame >= 72 && frame < 108
        ? "⌘ V"
        : frame >= 168 && frame < 209
          ? "↓"
          : frame >= 285 && frame < 320
            ? "Enter"
            : frame >= 445 && frame < 481
              ? "⌘ K"
              : "";
  keys.hidden = !keys.textContent;
  if (frame === 330 && !article.querySelector("mark")) throw Error("Thread missing");
  if (frame === 515 && get("#shade").hidden) throw Error("Return to native search failed");
};
