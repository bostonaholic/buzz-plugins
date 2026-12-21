import "../tests/github-thread-finder-fixture.js";
import { apply } from "../plugins/github-thread-finder/plugin.js";

const d = window.data;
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
#row{background:#eaf1ff;padding:12px;border-radius:8px}
#row small{display:block;color:#455570}
#keys{position:fixed;bottom:46px;left:50%;transform:translateX(-50%);background:#212637;color:white;border-radius:10px;padding:8px 24px;font-size:22px}
#cursor{position:fixed;pointer-events:none;z-index:5;filter:drop-shadow(1px 2px 2px #0004)}
mark{background:#dceaff;padding:4px}
</style><header><b>#launch</b><span>Search Buzz　⌘K</span></header>
<article><h2>Launch review</h2><p><b>Alex</b><br>Ready for launch review?<br>https://github.com/acme/rocket/pull/123</p><p><b>Mina</b><br>Flight controls are ready for a final look.</p></article>
<div id="shade" hidden><section id="search"><input placeholder="Search Buzz"><div id="group" hidden><p></p><div id="row"><b></b><small></small></div></div></section></div>
<div id="keys" hidden></div>
<svg id="cursor" width="22" height="28"><path d="M1 1L2 24L8 18L13 27L17 25L12 16L21 16Z" fill="#15181d" stroke="white" stroke-width="1.6"/></svg>`,
);
const get = (selector) => document.querySelector(selector);
const input = get("#search input"),
  article = get("article"),
  cursor = get("#cursor");
let row;
document.addEventListener("keydown", (e) => {
  if (e.metaKey && e.key.toLowerCase() === "k") {
    e.preventDefault();
    get("#shade").hidden = false;
    input.focus();
  } else if (e.key === "Enter" && e.target === input && row) {
    e.preventDefault();
    if (!d.registration.route.validate(row.target.route.params)) throw Error("Invalid page");
    get("#shade").hidden = article.hidden = true;
    d.visit(row.target);
  }
});
input.oninput = () => {
  row = d.search(input.value);
  if (!row || row.label !== input.value || d.reads.length)
    throw Error("Expected an exact local search match");
  get("#group p").textContent = d.supplement.title;
  get("#row b").textContent = row.label;
  get("#row small").textContent = row.detail;
  get("#group").hidden = false;
};
let x = 1080,
  y = 400;
window.frameAt = (frame) => {
  const keys = get("#keys");
  keys.textContent =
    frame >= 22 && frame < 67
      ? "⌘ K"
      : frame >= 72 && frame < 108
        ? "⌘ V"
        : frame >= 148 && frame < 176
          ? "Enter"
          : "";
  keys.hidden = !keys.textContent;
  if (
    frame === 210 &&
    [...document.querySelectorAll("li strong")].map((e) => e.textContent).join() !== "#launch,#design"
  )
    throw Error("Ranking");
  for (const [at, key] of [
    [310, "summary"],
    [397, "Mina"],
  ]) {
    if (frame <= at - 30 || frame > at) continue;
    const el =
      key === "summary"
        ? get(key)
        : [...document.querySelectorAll("details button")].find((b) => b.textContent.includes(key));
    const rect = el.getBoundingClientRect();
    x += (rect.x + Math.min(80, rect.width / 2) - x) / (at - frame + 1);
    y += (rect.y + rect.height / 2 - y) / (at - frame + 1);
    if (frame === at) el.click();
  }
  cursor.style.left = x + "px";
  cursor.style.top = y + "px";
  if (frame === 399) {
    const target = d.opens[0];
    if (target?.messageId !== d.id(3) || target.threadRootId !== d.id(1) || target.channelId !== "launch")
      throw Error("Wrong jump");
    get("main").hidden = true;
    article.hidden = false;
    article.innerHTML =
      "<h2>Thread · Launch review</h2><p>Alex<br>Ready for launch review?</p><p>Alex<br>I checked the release notes.</p><p>Mina<br><mark>Launch checklist is ready for review. acme/rocket#123</mark></p>";
  }
  if (frame === 490) {
    article.hidden = true;
    get("main").hidden = false;
  }
  if (frame === 530 && !get("details[open]")) throw Error("Return to results failed");
};
