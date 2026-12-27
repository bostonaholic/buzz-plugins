import * as react from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { apply, inject } from "../plugins/ambition-scorecard/plugin.js";

const el = document.createElement("div");
document.body.append(el);
const root = createRoot(el);
const h = react.createElement;
const tools = {}, cleanups = [];
let page, settings, owner = "viewer";
const hooks = new Map();
function hook(k,fn) {
  hooks.set(k,fn);
  return () => hooks.delete(k);
}
const navigation = {onReload:fn=>hook("page",fn)};
const ctx = {
  react, effect:fn=>cleanups.push(fn()),
  communityReader:{snapshot:()=>({status:"ready",viewer:owner}),subscribe:fn=>hook("viewer",fn)},
  pages:{register:p=>{ page=p; }},
  settingsCards:{register:s=>{ settings=s; }},
  agents:{addTool:t=>{ tools[t.name]=t; },addInstructions:i=>{ window.instructions=i; }},
  shortcuts:{onReload:fn=>hook("global",fn)},
  host:{
    readFile:async path=>{
      if (window.block) await window.block;
      if (!window.files?.[path]) throw Error("Unavailable");
      return new TextEncoder().encode(window.files[path]);
    },
    writeClipboardText:async text=>{ window.copied=text; },
  },
};
if (!inject.every(k=>ctx[k])) throw Error("Missing service");
apply(ctx);
window.show = (config=false) => flushSync(()=>root.render(h(react.Fragment,null,
  h("aside",null,h(page.badge)),config?h(settings.component):h(page.component,{navigation}))));
window.call = async (name,args={},id=owner) => JSON.parse(await tools["ambition_scorecard_"+name].call({owner:id},{},args));
window.record = (data,kind="latest")=>window.call("record",{payload_json:JSON.stringify(data),kind});
window.switchViewer = id=>{ owner=id; hooks.get("viewer")(); };
window.unloadPlugin = ()=>{
  root.unmount();
  cleanups.forEach(stop=>stop());
  return hooks.size;
};
Object.assign(window,{tools,hooks,host:ctx.host});
window.show();
