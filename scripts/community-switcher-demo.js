import "../tests/community-fixture.js";
import { createElement as h } from "react";

data.memberships.length = 4;
const read = { dm:0, solo:0, thread:0, mention:0, channel:0 };
retain(1, { ...read, channel:1 });
retain(3, { ...read, mention:1 });
retain(0, { ...read, channel:2 });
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
const ns = "http://www.w3.org/2000/svg";
const cursor = pointer.appendChild(document.createElementNS(ns, "svg"));
cursor.setAttribute("width","24");
cursor.setAttribute("height","29");
const path = cursor.appendChild(document.createElementNS(ns, "path"));
path.setAttribute("stroke","white");
path.setAttribute("stroke-width","2");
path.setAttribute("fill","#14171c");
path.setAttribute("d","M2 2L2 24L8 18L13 28L18 25L13 16L22 16Z");
window.frameAt = i => {
  const progress = Math.min(1, i / 56);
  const ease = progress * progress * (3 - 2 * progress);
  const row = document.querySelectorAll(".csw-tiles button")[2].getBoundingClientRect();
  pointer.style.left = (410 + (row.left + 24 - 410) * ease) + "px";
  pointer.style.top = (410 + (row.top + 15 - 410) * ease) + "px";
  pointer.hidden = i > 62;
  hint.textContent = i < 60 ? "Dots show unread communities" : i < 120 ? "Click an icon to switch"
    : i < 180 ? "⌘3   Switch by number" : i < 270 ? "⌘⇧D   Find a community"
    : i < 330 ? "Enter   Open Sandbox" : "⌘Y   Return to Loomhouse";
  if (i === 75 || i === 280) retained.get(data.selected).session.relayActivity.set({ status:"ready", totals:read });
  if ([176, 328].includes(i)) document.querySelector("output")?.remove();
};
