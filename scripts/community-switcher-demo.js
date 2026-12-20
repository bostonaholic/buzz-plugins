import "../tests/community-fixture.js";
import { createElement as h } from "react";

data.memberships.length = 4;
Object.defineProperty(navigator, "platform", { value:"MacIntel" });
const style = document.createElement("style");
style.textContent = `
main{left:280px;top:116px;width:680px}
main h1{font-size:36px;margin:8px 0 36px;letter-spacing:-1px}
main p{margin:8px 0 32px;line-height:1.6;color:var(--text-subtle)}
main small{font-weight:600;color:var(--text-subtle)}
aside:after{content:"#   general";padding:8px}
#pointer{position:fixed;pointer-events:none;filter:drop-shadow(0 1px 2px #0004)}
#hint{position:fixed;bottom:116px;left:50%;transform:translateX(-50%);font-size:22px;font-weight:500}
`;
document.head.append(style);
const projects = {
  Northstar:["Launch notes","The new trail maps are ready for review.","Check the route names before Friday."],
  Fieldwork:["Field notes","We marked three new observation points by the river.","Bring the updated survey sheets on Saturday."],
  Loomhouse:["Studio schedule","The weaving workshop starts at ten.","Four looms are available for practice."],
  Sandbox:["Experiments","Try the new color samples.","Share your favorites in the design channel."],
};
window.demo = ({active}) => {
  const [title, first, second] = projects[active];
  return h("main", null, h("small", null, active + "    /    # general"), h("h1", null, title),
    h("strong", null, "Alex"), h("p", null, first), h("strong", null, "Robin"), h("p", null, second));
};
const hint = document.body.appendChild(document.createElement("div"));
hint.id = "hint";
const pointer = document.body.appendChild(document.createElement("div"));
pointer.id = "pointer";
pointer.innerHTML = '<svg width="24" height="29" viewBox="0 0 24 29"><path stroke="white" stroke-width="2" fill="#14171c" d="M2 2L2 24L8 18L13 28L18 25L13 16L22 16Z"/></svg>';
window.frameAt = i => {
  const progress = Math.min(1, i / 46);
  const ease = progress * progress * (3 - 2 * progress);
  const row = document.querySelectorAll("aside button")[2].getBoundingClientRect();
  pointer.style.left = (410 + (row.left + 72 - 410) * ease) + "px";
  pointer.style.top = (410 + (row.top + 15 - 410) * ease) + "px";
  pointer.hidden = i > 92;
  hint.textContent = i < 48 ? "See each community’s shortcut" : i < 110 ? "Click a name to switch"
    : i < 170 ? "⌘3   Switch by number" : i < 260 ? "⌘⇧D   Find a community"
    : i < 320 ? "Enter   Open Sandbox" : "⌘Y   Return to Loomhouse";
  if ([165, 318].includes(i)) document.querySelector("output")?.remove();
};
