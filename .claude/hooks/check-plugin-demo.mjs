import { realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { guard, root } from "./validate.mjs";

guard(false, ({ cwd = root, tool_input }) => {
  const path = tool_input?.file_path;
  if (typeof path !== "string" || !path.trim()) throw Error("Expected tool_input.file_path");
  const file = resolve(cwd, path);
  // macOS can report the same file under both /var and /private/var.
  let local = relative(root, file);
  if (local.startsWith(".." + sep)) local = relative(root, realpathSync(file));
  const [dir, slug, ...rest] = local.split(sep);
  if (dir !== "plugins") return;
  if (!slug || !rest.length) throw Error("Expected plugins/<slug>/<file>");
  return ["--demo", slug];
});
