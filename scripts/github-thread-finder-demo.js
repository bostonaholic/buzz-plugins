import "../tests/github-thread-finder-fixture.js";
import { apply } from "../plugins/github-thread-finder/plugin.js";

const d = window.data;
apply(d.ctx);
document.body.insertAdjacentHTML(
  "afterbegin",
  `<style>
body{margin:0;font:18px/1.55 system-ui;color:#20242b;background:#f6f7f9;--text-subtle:#515c6c;--border-focus:#275fc4;--border-standard:#d7dce2;--fill-subtle:#edf3ff}
header{padding:16px 28px;background:white;border-bottom:1px solid #ddd;display:flex;justify-content:space-between}
article{padding:54px;max-width:510px}article p{padding-bottom:20px;border-bottom:1px solid #ddd}
#launch{border:1px solid #ccd3dd;border-radius:8px;font:inherit;background:#fff;padding:4px 16px}
main:not(:empty){position:absolute;right:28px;top:74px;background:white;border:1px solid #ccd3dd;border-radius:12px;padding:12px;box-shadow:0 8px 28px #18253918}
main:before{content:"GitHub Threads";font-weight:600;margin-left:10px}main:empty{display:none}
#cursor{position:fixed;pointer-events:none;z-index:5;filter:drop-shadow(1px 2px 2px #0004)}
mark{background:#dceaff;padding:3px}
</style><header><b>#launch</b><button id="launch">GitHub Threads</button></header>
<article><h2>Launch review</h2><p><b>Alex</b><br>Ready for launch review?<br>https://github.com/acme/rocket/pull/123</p><p><b>Mina</b><br>Flight controls are ready for a final look.</p></article>
<svg id="cursor" width="22" height="28"><path d="M1 1L2 24L8 18L13 27L17 25L12 16L21 16Z" fill="#15181d" stroke="white" stroke-width="1.6"/></svg>`,
);
document.querySelector("#launch").onclick = d.toolbar;
const cursor = document.querySelector("#cursor");
let x = 510,
  y = 320;
const steps = [
  [70, "#launch"],
  [147, "Paste"],
  [190, null],
  [315, "summary"],
  [371, "Launch checklist"],
  [493, "#launch"],
];
window.frameAt = async (ms) => {
  const frame = Math.round((ms * 30) / 1000);
  const step = steps.find(([at]) => frame <= at && frame > at - 30);
  if (step) {
    const [at, key] = step;
    const el =
      key &&
      (document.querySelector(key.startsWith("#") || key === "summary" ? key : "nosuch") ||
        [...document.querySelectorAll("button")].find((b) => b.textContent.includes(key)));
    if (key && !el) throw Error("Missing " + key);
    if (el && frame === at - 29) el.scrollIntoView({ block: "nearest" });
    const rect = el?.getBoundingClientRect();
    x += ((rect ? rect.x + rect.width / 2 : 610) - x) / (at - frame + 1);
    y += ((rect ? rect.y + rect.height / 2 : 360) - y) / (at - frame + 1);
    if (frame === at && el) el.click();
  }
  cursor.style.left = x + "px";
  cursor.style.top = y + "px";
  if (
    frame === 240 &&
    [...document.querySelectorAll("li strong")].map((e) => e.textContent).join() !== "#launch,#design"
  )
    throw Error("Ranking");
  if (frame === 380) {
    const target = d.opens[0];
    if (target?.messageId !== d.id(3) || target.threadRootId !== d.id(1) || !d.closed)
      throw Error("Wrong jump");
    document.querySelector("article").innerHTML =
      "<h2>Thread · Launch review</h2><p>Alex<br>Ready for launch review?</p><p>Alex<br>I checked the release notes.</p><p>Mina<br><mark>Launch checklist is ready for review.</mark></p>";
  }
  if (frame === 535 && !document.querySelector("main").textContent.includes("Recentacme/rocket #123"))
    throw Error("Missing recent");
};
