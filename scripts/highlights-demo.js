// Isolated Buzz-style desktop. All names, messages and artwork are fictional.
import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { apply } from "../plugins/message-highlights/plugin.js";

const $ = (q) => document.querySelector(q);
const paths = {
  pane: "M3 4h18v16H3zM10 4v16",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "M4 12h16m-7-7 7 7-7 7",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
  chat: "M4 18l-1 3 5-2a9 8 0 1 0-4-1z",
  chats: "M3 4h13v10H7l-4 3zM19 9h2v12l-4-4h-6",
  bell: "M5 17h14l-1-4V9a6 6 0 1 0-12 0v4zM10 20q2 3 4 0",
  bot: "M4 8h16v12H4zM12 8V3h-2M9 13v1m6-1v1M2 12v3m20-3v3",
  clock: "M20 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0M5 3 2 6M19 3l3 3M12 9v4h3",
  bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
  down: "M6 9l6 6 6-6",
  plus: "M5 12h14M12 5v14",
  hash: "M4 9h17M3 15h17M10 4 7 20m10-16-3 16",
  dots: "M5 12h.01m7 0h.01m7 0h.01",
  close: "M6 6l12 12M18 6 6 18",
  arrow: "M12 21V4m-7 7 7-7 7 7",
  clip: "M19 11 10 20A5.65 5.65 0 0 1 2 12l9-9a4 4 0 0 1 6 6l-9 9a2.1 2.1 0 0 1-3-3l9-9",
  face: "M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M9 10h.1M15 10h.1M9 15q3 3 6 0",
  mic: "M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 12a7 7 0 0 0 14 0M12 19v3",
  copy: "M9 9h12v12H9zM15 6V3H3v12h3",
  quote: "M5 9h5v6l-3 3M14 9h5v6l-3 3",
  reply: "M10 6 3 12l7 6v-4q8-1 11 5 0-9-11-9z",
  info: "M21 12a9 9 0 1 0-18 0 9 9 0 1 0 18 0M12 11v5m0-9v.2",
  check: "M4 12l5 5L20 6",
  reload: "M20 9A8 8 0 1 0 19 17M20 4v5h-5",
};
function icon(name, w = 18) {
  return (
    '<svg width="' +
    w +
    '" height="' +
    w +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' +
    (name === "dots" ? 3 : 1.9) +
    '" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  );
}
const people = [
  ["Nora Ellis", "#f4c495", "#6d3210"],
  ["Ivo Lane", "#b3d6c9", "#0d483d"],
  ["Lena Park", "#c5cdfb", "#283678"],
  ["Theo Moss", "#ffdad5", "#8e381f"],
];
function avatar(i, size = 34) {
  const [name, bg, fg] = people[i];
  return (
    '<span class="face" style="width:' +
    size +
    "px;height:" +
    size +
    "px;background:" +
    bg +
    ";color:" +
    fg +
    ";font-size:" +
    size * 0.38 +
    'px">' +
    name
      .split(" ")
      .map((s) => s[0])
      .join("") +
    "</span>"
  );
}
const print = `<svg width="284" height="125" viewBox="0 0 284 125" style="display:block;border-radius:12px;margin-top:8px" aria-label="Ridgeline proof">
<rect width="284" height="125" fill="#ffe6b6"/><circle cx="226" cy="43" r="24" fill="#fa6d36"/>
<path fill="#f7b062" d="M0 80 69 55 118 69 163 46 194 64 246 51 284 62V125H0Z"/>
<path fill="#be5530" d="M0 50 36 64 61 62 92 77 135 62 167 70 210 53 254 69 284 58V125H0Z"/>
<path fill="#28635a" d="M0 65 29 69 66 82 126 74 166 89 203 80 237 75 284 54V125H0Z"/>
<path fill="#113b37" d="M0 73 Q120 117 204 92L284 75V125H0Z"/>
<g fill="#113b37">${Array.from({ length: 42 }, (_, i) => '<path transform="translate(' + i * 7 + " " + (77 + Math.sin(i / 14) * 27) + ") scale(" + ((i % 7) * 0.055 + 0.14) + ')" d="M0 -60 15 -22 9 -23 20 3 -20 3 -9 -23 -15 -22Z"/>').join("")}</g>
<text x="14" y="38" fill="#113b37" font-family="Georgia" font-size="32" letter-spacing="-1.5">Ridgeline</text><text x="16" y="115" fill="#ffe6b6" font-size="9" font-weight="650" letter-spacing="1.8">FIELD JOURNAL  /  04</text></svg>`;
const channelId = "print-room",
  root = "cover";
const messages = {};
function row(id, i, min, body, extra = "", inThread = false) {
  messages[id] = {
    id,
    channelId,
    authorId: "person-" + i,
    createdAt: Date.UTC(2026, 8, 9, 10, min) / 1000,
    ...(inThread && { threadRootId: root }),
  };
  return `<div class="row" data-message-id="${id}">${avatar(i)}<div class="words"><div class="by"><strong data-row-author>${people[i][0]}</strong>10:${String(min).padStart(2, "0")} AM</div><div class="bubble" data-message-action-anchor>${body}</div>${extra}</div></div>`;
}
const composer = (title) =>
  `<footer>${title}<div>@${icon("clip")}${icon("face")}${icon("mic")}<span>Aa</span><i></i>${icon("arrow")}</div></footer>`;
const threadTitle = "Which paper should we use for the cover?";
document.head.insertAdjacentHTML(
  "beforeend",
  `<style>
*{box-sizing:border-box}
:root{color-scheme:light;--text-standard:#0f0f0f;--text-subtle:#525252;--border-standard:#e8e8e8;--fill-subtle:#f3f3f4;--lime:#beda36;--space-2:8px;--space-panel-inset:24px;font:18px system-ui}
body{margin:0;background:#eeeef0;color:var(--text-standard);font:16px/1.43 system-ui;-webkit-font-smoothing:antialiased;letter-spacing:-.012em}
button{font:inherit;color:inherit;border:none;background:none;padding:0}
[hidden]{display:none!important}
::selection,::highlight(buzz-message-highlight){background:black;color:white}
i{flex:1}
#stage{width:1280px;height:800px;overflow:hidden;transform-origin:0 0;position:relative}
.top,.search,.dock,.dock div,.seg,.seg span,.nav,.head,.face,.by,.day,.replies,footer div,.menu button,#toast,#reload,.popup,.tabs{display:flex;align-items:center}
.top{height:48px;padding:0 16px;gap:18px}
.top>svg:last-of-type{opacity:.4}
.search{position:absolute;left:50%;transform:translateX(-50%);background:white;gap:9px;border-radius:24px;font-size:14px;color:#525252;width:420px;padding:6px 14px}
.search span{font-size:12px;background:#f3f3f4;border-radius:8px;padding:1px 6px}
.dock{float:left;width:56px;flex-direction:column;height:calc(100% - 48px);padding:8px 0 12px;gap:6px}
.dock div{border-radius:10px;width:40px;height:40px;justify-content:center}
.dock div:first-child,.nav.active,.reaction{background:var(--lime)}
.shell{height:742px;margin:0 10px 0 56px;display:grid;grid-template-columns:222px 1fr;background:#fff;border-radius:22px;overflow:hidden;box-shadow:0 1px 2px #0002}
nav,.channel{border-right:1px solid var(--border-standard)}
nav{padding:14px 12px;font-size:15px}
.seg{background:#f3f3f4;border-radius:24px;padding:3px;font-size:14px;font-weight:500;margin-bottom:8px}
.seg span{flex:1;justify-content:center;border-radius:20px;height:26px}
.seg span:first-child{background:white;box-shadow:0 1px 4px #0001}
.nav{gap:8px;height:33px;border-radius:20px;padding:0 10px}
.nav .face{margin-left:-3px}
.group{margin:23px 10px 8px;display:flex;gap:7px;align-items:center;font-weight:600}
.label{color:#585858;font-size:14px;padding:9px 10px 4px}
#room{display:grid;grid-template-columns:55% 45%;height:742px}
.head{height:48px;border-bottom:1px solid var(--border-standard);font-weight:600;gap:9px;font-size:15px;padding:0 17px}
.head .face+.face{margin-left:-15px;box-shadow:0 0 0 1.5px white}
.head button{border-radius:8px;display:grid;place-items:center;width:32px;height:32px}
#more.on,.menu button.on,.bmh-button.on{background:#e7e7e8}
.stream{padding:0 21px}
.day{font-size:13px;color:var(--text-subtle);gap:11px;justify-content:center;margin:21px 5px 19px}
.day:before,.day:after{content:"";height:1px;flex:1;background:#e8e8e8}
.row{display:flex;align-items:flex-end;gap:7px;margin:0 0 19px;position:relative}
.face{font-weight:650;justify-content:center;border-radius:50%;line-height:1;flex:none;letter-spacing:-.03em}
.by{font-size:14px;gap:9px;padding-left:13px;margin-bottom:5px;color:#5b5b5b}
.by strong{font-weight:600;color:#111}
.bubble{border-radius:18px;padding:10px 14px;background:#f3f3f4;max-width:100%;width:fit-content;line-height:1.5}
.bubble b{font-weight:650}
.bubble a{color:#245c86;text-underline-offset:2px}
.channel,.thread{position:relative}
.thread .stream{padding-top:24px}
.thread .day{margin:23px 0}
.replies{gap:5px;font-size:13px;font-weight:550;margin:7px 0 0 12px}
.replies .face+.face{margin-left:-9px;box-shadow:0 0 0 1px white}
.reaction{padding:2px 8px;font-size:13px;border-radius:14px;display:inline-block;margin-top:6px}
footer{position:absolute;bottom:18px;left:20px;right:20px;border:1px solid #e0e0e2;border-radius:22px;box-shadow:0 1px 2px #0001;padding:14px 16px 10px;color:#68686a;font-size:15px}
footer div{gap:16px;margin-top:21px;color:#202021;font-weight:500}
footer svg:last-child{opacity:.5}
.menu{position:absolute;z-index:2;width:240px;padding:6px;background:white;border:1px solid #0001;box-shadow:0 8px 32px #0002,0 1px 4px #0001;border-radius:16px;font-size:15px;font-weight:480}
.menu button{width:100%;height:36px;border-radius:10px;padding:0 12px;gap:12px}
.menu hr{border:0;border-top:1px solid #e8e8e8}
.menu button b{font-weight:550}
#toast,#reload{position:absolute;z-index:3;left:50%;bottom:36px;transform:translateX(-50%);font-weight:530;font-size:15px;gap:10px;padding:13px 20px;background:#202020;color:white;border-radius:16px;box-shadow:0 3px 15px #0002}
#toast button{background:white;color:#111;padding:5px 14px;border-radius:20px;font-weight:620;margin-left:10px}
#toast button.on{background:#e5e5e6}
#reload{bottom:48%;font-size:18px}
#overlay{position:absolute;inset:0;z-index:2;background:#f3f3f4c9;backdrop-filter:blur(5px)}
.tabs{border-bottom:1px solid var(--border-standard);height:48px;font-size:15px;padding:0 20px;gap:22px}
.tabs b{display:flex;align-items:center;gap:7px;padding:6px 14px;font-weight:570;background:#f2f2f3;border-radius:16px}
main{height:694px;padding:20px 0}
#panel{min-width:0}
#pointer{position:absolute;z-index:10;pointer-events:none;filter:drop-shadow(0 1px 2px #0005);transform-origin:2px 2px}
#pointer.ibeam svg:first-child,#pointer:not(.ibeam) svg:last-child{display:none}
</style>`,
);
document.body.innerHTML = `<div id="stage">
<div class="top">${icon("pane")}${icon("back")}${icon("next")}<div class="search">${icon("search", 16)}Search<i></i><span>⌘ K</span></div></div>
<div class="dock">${["chats", "clock", "bot", "bolt"].map((k) => "<div>" + icon(k, 21) + "</div>").join("")}<i></i>${avatar(3, 30)}</div>
<div class="shell"><nav><div class="seg"><span>All</span><span>Solo</span><span>Team</span></div>
<div class="nav">${icon("bell")} Activity</div>
<div class="group">Solo ${icon("down", 14)}</div>
<div class="label">Chats</div>
${["Cover ideas", "Photo credits"].map((t) => '<div class="nav">' + icon("chat", 16) + t + "</div>").join("")}
<div class="group">Team ${icon("down", 14)}</div>
<div class="label">Channels</div>
${["general", "editorial", "print-room", "photography", "field-notes"].map((t) => '<div class="nav ' + (t === channelId ? "active" : "") + '">' + icon("hash", 16) + t + "</div>").join("")}
<div class="label" style="margin-top:16px">Direct messages</div>
${[0, 1, 2].map((i) => '<div class="nav">' + avatar(i, 23) + people[i][0] + "</div>").join("")}</nav>
<div id="room"><div class="channel"><div class="head">${avatar(0, 22) + avatar(1, 22) + avatar(2, 22)}print-room<i></i><button id="more">${icon("dots", 20)}</button></div>
<div class="stream" data-message-scroller data-channel-timeline="print-room">
<div class="day">Today</div>
${row("proof", 0, 12, "The new cover proof is in." + print)}
${row("photos", 1, 14, 'We have a slot at the printer.<br><span id="first">Send <b>final photos</b> to the <a href="#">print desk</a> by noon.</span>')}
${row(root, 2, 16, threadTitle, '<div class="replies">' + avatar(1, 20) + avatar(0, 20) + " 3 replies</div>")}
</div>${composer("Message #print-room")}</div>
<div class="thread" data-thread-history-frame><div class="head">Thread<i></i>${icon("dots")}${icon("close")}</div>
<div class="stream" data-message-scroller>
${row(root, 2, 16, threadTitle)}
<div class="day">3 replies</div>
${row("feel", 1, 17, "I liked the texture of the last issue.", "", true)}
${row("paper", 0, 18, 'Agreed. Let’s keep the same finish.<br><span id="second">Use <b>uncoated stock</b> for the cover.</span><br><span class="reaction">👍 2</span>', "", true)}
${row("confirm", 2, 20, "Perfect. I’ll call the printer.", "", true)}
</div>${composer("Reply in thread")}</div></div>
<div id="panel" hidden><div class="tabs"># print-room <b></b><i></i>${icon("plus")}</div><main></main></div>
</div>
<aside></aside><div id="toast" hidden></div>
<div id="overlay" hidden><div id="reload">${icon("reload", 22)}Reloading Persistent Highlights…</div></div>
<div id="pointer"><svg width="24" height="32" viewBox="0 0 24 32"><path d="M2 2V26L8 20L13 30L18 28L13 18H22Z" fill="#151515" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg><svg width="14" height="28"><path d="M2 3Q7 2 7 6Q7 2 12 3M7 6V22M2 25Q7 26 7 22Q7 26 12 25" stroke="white" stroke-width="4" fill="none"/><path d="M2 3Q7 2 7 6Q7 2 12 3M7 6V22M2 25Q7 26 7 22Q7 26 12 25" stroke="black" stroke-width="2" fill="none"/></svg></div>
</div>`;
const stage = $("#stage"),
  pointer = $("#pointer"),
  thread = $(".thread"),
  room = $("#room"),
  panel = $("#panel");
const scale = Math.min(innerWidth / 1280, innerHeight / 800);
stage.style.transform = "scale(" + scale + ")";
document.body.style.overflow = "hidden";
const session = {
  observe() {
    return { snapshot: () => ({ events: [] }), subscribe: () => () => {}, dispose() {} };
  },
};
const relay = { status: "ready", scope: "studio", origin: "https://example.org", viewer: "reader", session };
const actions = [],
  app = createRoot($("main")),
  menuRoot = createRoot($("aside"));
let registered,
  cleanup,
  jump,
  now = 0,
  noticeTime = -Infinity;
const h = React.createElement;
function toast({ message, action }) {
  const el = $("#toast");
  el.hidden = false;
  el.innerHTML = icon("check") + "<span></span>";
  el.querySelector("span").textContent = message;
  if (action) {
    const button = document.createElement("button");
    button.textContent = action.label;
    button.onclick = action.onClick;
    el.append(button);
  }
  noticeTime = now;
  return () => (el.hidden = true);
}
const ui = {
  toast,
  Tabs: ({ items, value, onValueChange }) =>
    h(
      "div",
      { className: "seg" },
      ...items.map((item) =>
        h(
          "button",
          {
            key: item.value,
            id: item.value,
            onClick: () => onValueChange(item.value),
            style: {
              fontWeight: item.value === value ? 620 : 460,
              padding: "6px 14px",
              borderRadius: 20,
              background: item.value === value ? "white" : "transparent",
              fontSize: 15,
              boxShadow: item.value === value ? "0 1px 4px #0002" : "",
            },
          },
          item.label,
        ),
      ),
    ),
};
const ctx = {
  react: React,
  agents: { addTool() {}, addInstructions() {} },
  relay: { snapshot: () => relay, subscribe: () => () => {} },
  reflect: { get: () => ui },
  panels: {
    register(p) {
      registered = p;
    },
  },
  conversation: {
    registerMessageAction(a) {
      actions.push(a);
    },
  },
  effect(setup) {
    cleanup = setup();
  },
  navigation: {
    open(t) {
      jump = t;
      return { status: "opened" };
    },
  },
};
function ensure(test, what) {
  if (!test) throw Error(what + " at " + now);
}
const registry = "bostonaholic-message-highlights";
const quotes = [$("#first").textContent, $("#second").textContent];
function verify(n) {
  const texts = Array.from(CSS.highlights.get(registry) || [], (r) => r.toString());
  ensure(
    texts.length === n && quotes.slice(0, n).every((q) => texts.includes(q)),
    "Wrong paint " + JSON.stringify(texts),
  );
}
function showPanel() {
  $(".tabs b").innerHTML = renderToStaticMarkup(h(registered.tabIcon)) + registered.title + "　×";
  ensure($(".tabs b svg"), "Missing tab icon");
  room.hidden = true;
  panel.hidden = false;
  flushSync(() =>
    app.render(
      h(registered.component, {
        channelContext: {
          channelId,
          channelName: channelId,
          scope: relay.scope,
          viewer: relay.viewer,
          threadId: root,
        },
        close() {
          panel.hidden = true;
          room.hidden = false;
        },
      }),
    ),
  );
}
function menu(x, y, items, run) {
  const el = document.createElement("div");
  el.className = "menu";
  el.setAttribute("role", "menu");
  el.style.left = x + "px";
  el.style.top = y + "px";
  for (const item of items) {
    if (!item) {
      el.append(document.createElement("hr"));
      continue;
    }
    const [name, label, action] = item;
    const b = document.createElement("button");
    const glyph = typeof name === "string" ? icon(name) : renderToStaticMarkup(h(name));
    b.innerHTML = glyph + "<span>" + label + "</span>";
    ensure(b.querySelector("svg"), "Missing icon for " + label);
    if (action) {
      b.id = "choice";
      b.onclick = () => {
        run();
        el.remove();
        $("#more").className = "";
        CSS.highlights.delete("buzz-message-highlight");
      };
    }
    el.append(b);
  }
  stage.append(el);
}
$("#more").onclick = () => {
  $("#more").className = "on";
  menu(
    563,
    92,
    [
      ["info", "View channel details"],
      ["info", "View pins"],
      ["info", registered.channelMenu.label, true],
      null,
      ["bell", "Notifications"],
      ["copy", "Copy channel link"],
    ],
    showPanel,
  );
};
function context(selector) {
  const el = $(selector),
    message = messages[el.closest("[data-message-id]").dataset.messageId];
  const s = getSelection();
  ensure(s.toString() === el.textContent, "Selection mismatch");
  el.dispatchEvent(new MouseEvent("contextmenu", { button: 2, bubbles: true }));
  const action = actions.find((a) => a.matches(message, session));
  ensure(action?.title === "Highlight selection", "Missing action");
  CSS.highlights.set("buzz-message-highlight", new Highlight(s.getRangeAt(0).cloneRange()));
  s.removeAllRanges();
  const rect = el.getBoundingClientRect();
  menu(
    Math.min(1025, rect.right / scale - 75),
    rect.bottom / scale + 7,
    [
      ["copy", "Copy highlight"],
      ["quote", "Quote highlight"],
      null,
      [action.icon, action.title, true],
      null,
      ["reply", "Reply in thread"],
      ["copy", "Copy link"],
    ],
    () => {
      ensure(action.matches(message, session), "No longer eligible");
      flushSync(() => menuRoot.render(h(action.component, { message, session, close() {} })));
      flushSync(() => menuRoot.render(null));
    },
  );
}
apply(ctx);
const afterPaint = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
const clamp = (x) => Math.min(1, Math.max(0, x));
function ease(x) {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
}
function position(el, x = 0.5) {
  const rect = el.getBoundingClientRect();
  return [(rect.left + x * rect.width) / scale, (rect.top + 0.5 * rect.height) / scale];
}
function drag(selector, fraction) {
  const node = $(selector),
    walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let offset = Math.round(node.textContent.length * fraction),
    last = walk.nextNode();
  const first = last;
  while (offset > last.length) {
    offset -= last.length;
    last = walk.nextNode();
  }
  getSelection().setBaseAndExtent(first, 0, last, offset);
}
const ticks = [];
let point = [467, 481],
  previous = -1;
function move(start, end, target, bend = 0, beam = false, dragText = "") {
  let from, to;
  ticks.push({
    start,
    end,
    step: (f) => {
      if (!from) {
        from = point;
        to =
          typeof target === "function"
            ? target()
            : typeof target === "string"
              ? position($(target), target === "#more" ? 0.55 : 0.81)
              : target;
      }
      const u = dragText ? f * 0.44 + ease(f) * 0.56 : ease(f);
      point = to.map((x, i) => from[i] + (x - from[i]) * u + (i ? bend * Math.sin(u * Math.PI) : 0));
      pointer.classList.toggle("ibeam", beam === true || (beam === "enter" && f > 0.88));
      if (dragText) drag(dragText, u);
    },
  });
}
const clicks = [];
function event(start, step) {
  ticks.push({ start, end: start, step });
}
function click(t, selector, after) {
  clicks.push(t);
  event(t, async () => {
    const el = $(selector);
    ensure(el, "Missing " + selector);
    el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    flushSync(() => el.click());
    await afterPaint();
    after?.();
  });
}
function mark(start, id, count) {
  move(start, start + 560, () => position($(id), 0), -14, "enter");
  move(start + 700, start + 1680, () => position($(id), 1), 0, true, id);
  clicks.push(start + 1950);
  event(start + 1950, () => {
    context(id);
    pointer.className = "";
  });
  move(start + 2070, start + 2490, () => position($("#choice"), 0.8), -4);
  click(start + 2870, "#choice", () => verify(count));
}
mark(200, "#first", 1);
move(3260, 3550, [739, 507], -9);
mark(3880, "#second", 2);
move(6990, 7390, [1196, 591], -9);
event(7850, () => {
  $("#overlay").hidden = false;
  verify(2);
  cleanup();
  actions.length = 0;
  verify(0);
});
event(8820, async () => {
  apply(ctx);
  await afterPaint();
  verify(2);
});
event(9040, () => ($("#overlay").hidden = true));
move(9760, 10450, "#more", -66);
click(10620, "#more");
move(10730, 11090, () => position($("#choice"), 0.8), 7);
function list(n) {
  ensure(document.querySelectorAll(".bmh li").length === n, "Wrong filter");
}
click(11480, "#choice", () => list(2));
move(12280, 12820, "#thread", -18);
click(13040, "#thread", () => {
  list(1);
  ensure($(".bmh blockquote").textContent === quotes[1], "Thread quote");
});
move(13640, 13960, "#all", -4);
click(14160, "#all", () => list(2));
const remove = ".bmh li:last-child .bmh-remove button";
move(14750, 15300, remove, 16);
click(15550, remove, () => list(1));
move(16160, 16790, "#toast button", 40);
click(17000, "#toast button", () => {
  list(2);
  verify(2);
});
const open = ".bmh li:first-child button";
move(18000, 18700, open, -18);
click(19060, open, () => {
  ensure(
    jump?.messageId === "paper" && jump.channelId === channelId && jump.threadRootId === root && !room.hidden,
    "Wrong jump",
  );
  verify(2);
});
move(19250, 19940, [1176, 457], 42);
event(20200, () => ($("#toast").hidden = true));
window.frameAt = async (ms) => {
  ensure(ms >= previous, "Time must increase");
  for (const tick of ticks) {
    if (tick.start > ms) break;
    if (previous >= tick.end) continue;
    now = Math.min(ms, tick.end);
    await tick.step(tick.end === tick.start ? 1 : (now - tick.start) / (tick.end - tick.start));
  }
  now = previous = ms;
  const [x, py] = point,
    y = py + 8 * ease((ms - 12280) / 500),
    beam = pointer.classList.contains("ibeam");
  const dip = clicks.reduce((d, t) => Math.max(d, 1 - ease(Math.abs(t - now) / 120)), 0);
  pointer.style.left = x - (beam ? 7 : 2) + "px";
  pointer.style.top = y - (beam ? 14 : 2) + "px";
  pointer.style.transform = "scale(" + (1 - dip * 0.14) + ")";
  pointer.style.opacity = 1 - ease((ms - 7550) / 260) + ease((ms - 9480) / 260);
  const hovered = document.elementFromPoint(x * scale, y * scale)?.closest("button");
  document.querySelectorAll("button.on").forEach((b) => b.classList.remove("on"));
  hovered?.classList.add("on");
  if ($(".menu") && !$("#panel").hidden) throw Error("Unclosed menu");
  if (!$("#toast").hidden) {
    const a = ms - noticeTime,
      fade = $("#toast button") ? 1 : ease((2100 - a) / 220);
    $("#toast").style.opacity = ease(a / 160) * fade;
    $("#toast").style.bottom = 36 - 10 * (1 - ease(a / 160)) + "px";
  }
  if (!$("#overlay").hidden) {
    $("#overlay").style.opacity = ease((ms - 7850) / 140) * ease((9040 - ms) / 205);
    $("#reload svg").style.transform = "rotate(" + (ms - 7850) * 0.4 + "deg)";
  }
  if (ms >= 19060) {
    const glow = (1 - ease((ms - 19700) / 1500)) * 0.29;
    $('[data-message-id="paper"] .bubble').style.background =
      "color-mix(in srgb,#f8c640 " + glow * 100 + "%,#f3f3f4)";
  }
};
