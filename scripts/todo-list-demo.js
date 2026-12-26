import "../tests/todo-fixture.js";
import { apply } from "../plugins/todo-list/plugin.js";

document.body.innerHTML = `
<style>
body {margin:0; background:#f3f4f6; color:#20252b; font:16px system-ui;
  --text-subtle:#485668; --border-standard:#dde1e5; --fill-subtle:#f6f8fa}
article {width:840px; margin:130px auto; background:white; border:1px solid #ddd; border-radius:18px;
  overflow:hidden; box-shadow:0 12px 38px #1e293b10; min-height:480px; zoom:1.15}
nav {display:flex; gap:12px; background:#fafafa; padding:16px 32px; border-bottom:1px solid #ddd}
nav button {font:500 15px system-ui; border:none; border-radius:8px; background:transparent; padding:8px 16px}
nav button[aria-current] {color:#135344; background:#e0efe9}
aside {padding:34px 88px}
p {margin:6px 0 14px}
small {color:#17634f}
section.btl .ui-card {border:1px solid #dde1e5; border-radius:12px; overflow:hidden}
input {accent-color:#17634f}
aside div {position:relative; margin-bottom:24px; padding:12px; border-left:3px solid transparent}
aside div.selected {background:#f1f7f5; border-color:#17634f}
aside button {position:absolute; right:12px; top:12px; font:500 15px system-ui; border:1px solid #dde1e5;
  border-radius:8px; padding:6px 12px; background:white; color:inherit}
aside #action {top:50px; padding:12px 20px; box-shadow:0 3px 14px #18202a18}
body > svg {position:fixed;z-index:1100;pointer-events:none;filter:drop-shadow(0 2px 2px #0003)}
</style>
<article><nav><button># studio</button><button>To-Do List <span data-badge></span></button></nav>
<aside><div><b>Studio agent</b><p>Please review the proof.</p><small></small></div>
<div hidden><b>Studio agent</b><p>Approve release notes</p>
<button id="menu" aria-label="Message menu">•••</button><button id="action" hidden></button></div></aside>
<main hidden></main></article>
<svg width="25" height="32"><path d="M2 2L3 26L9 20L14 30L19 28L14 18L23 17Z" fill="#18202a" stroke="white" stroke-width="2"/></svg>`;
const $ = selector => document.querySelector(selector);
const tab = $("nav button:last-child"), cursor = $("svg");
function showList(show) {
  $("main").hidden = !show;
  $("aside").hidden = show;
  tab.toggleAttribute("aria-current", show);
  $("nav button").toggleAttribute("aria-current", !show);
}
tab.onclick = () => showList(true);
ctx.navigation.open = async target => {
  if (target.messageId !== first || target.channelId !== room) throw Error("Incorrect target");
  showList(false);
  $("aside div").className = "selected";
  return { status: "opened" };
};
showList(false);
apply(ctx);
if (window.titleAgent) {
  chat();
  activateAgent();
  $("aside div:last-child p").textContent = "Could you approve the release notes before we publish?";
}
const [action] = window.actions;
const message = { ...messages.get(second).target, content: $("aside div:last-child p").textContent };
$("#menu").onclick = () => {
  if (!action.matches(message, relay.session)) throw Error("Missing message action");
  $("#action").textContent = action.title;
  $("#action").hidden = false;
};
$("#action").onclick = () => {
  $("#action").hidden = true;
  showAction(message);
};
let x = 900, y = 570;
function move(target, remaining) {
  const rect = target.getBoundingClientRect();
  x += (rect.x + rect.width / 2 - x) / remaining;
  y += (rect.y + rect.height / 2 - y) / remaining;
}
window.frameAt = async frame => {
  if (frame === 25) {
    const item = await add("Review proof", first);
    if (item.status !== "added") throw Error("Agent add failed");
    $("small").textContent = "Added to To-Do List · " + item.title;
  }
  if (frame === 45) $("aside div:last-child").hidden = false;
  if (frame === 140 && window.titleAgent) {
    if (wakes.length !== 1 || wakes[0].wake.channel !== "dm" ||
        $('[role="dialog"] input').placeholder !== "Asking Scout…") throw Error("Missing title request");
    await suggest("Approve release notes");
  }
  if (frame === 155 && window.titleAgent && $('[role="dialog"] input').value !== "Approve release notes")
    throw Error("Missing agent suggestion");
  if (frame === 130 && !window.titleAgent && $('[role="dialog"] input').value !== message.content) throw Error("Wrong suggestion");
  if (frame === 170 && ($('[role="dialog"]') || action.matches(message, relay.session))) throw Error("Owner add failed");
  const actions = [[80, $("#menu")], [115, $("#action")], [165, $('button[type="submit"]')],
    [205, tab], [260, $("li:last-child")], [320, tab], [370, $("li:last-child input")],
    [450, $(".btl-toggle")], [540, $(".btl-toggle")]];
  if (window.titleAgent) actions.push([630, $('li button:first-of-type')], [720, $('button[type="submit"]')]);
  for (const [end, target] of actions) {
    if (frame >= end - 32 && frame <= end) move(target, end - frame + 1);
    if (frame === end) document.elementFromPoint(x, y).click();
  }
  if ([40, 180, 400].includes(frame) && $("[data-badge]").textContent !== (frame === 180 ? "2" : "1"))
    throw Error("Unexpected undone count");
  if (frame === 265 && $("aside").hidden) throw Error("Navigation failed");
  if (frame > 375 && frame < 405) { x -= 4; y += 3; }
  if ((frame > 455 && frame < 490) || (frame > 545 && frame < 580)) { x += 5; y += 2; }
  if (frame > 722 && frame < 750) { x += 4; y += 2; }
  if (frame === 770 && (wakes.length !== 1 || $('[role="dialog"]') || $(".btl-toggle").ariaExpanded !== "false" ||
      $("li a").textContent !== "Approve release notes by noon" || (await list())[0].title !== "Approve release notes by noon"))
    throw Error("Manual edit failed or requested another suggestion");
  cursor.style.left = x + "px";
  cursor.style.top = y + "px";
  if (frame === 393 && ($(".btl-toggle") || $(".btl-done") || !$("li:last-child input").checked))
    throw Error("Completed row moved too soon");
  if (frame === 490 && ($(".btl-toggle").ariaExpanded !== "true" || !$(".btl-done input").checked ||
      $(".btl-done a").textContent !== "Review proof" || document.querySelectorAll("li .btl-link").length !== 2))
    throw Error("Missing completed item");
  if ([410, 599].includes(frame) && ($(".btl-toggle").ariaExpanded !== "false" || $(".btl-done") ||
      !$(".btl-toggle").textContent.endsWith("Done (1)") || $("li input").checked ||
      $('ul[aria-label="To-do"] a').textContent !== "Approve release notes" ||
      document.querySelectorAll("li .btl-link").length !== 1 || !(await list())[1].completed ||
      $("[data-badge]").textContent !== "1"))
    throw Error("Unexpected collapsed list");
};
