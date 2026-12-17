import { spawnSync } from "node:child_process";
import { guard } from "./validate.mjs";

// Check syntax without executing the command. Unclosed quotes or a bad
// trailing line must not hide a publication command on an earlier line.
function needsValidation(command) {
  if (typeof command !== "string" || !command.trim() || command.includes("\0")) {
    throw Error("Expected tool_input.command");
  }
  const syntax = spawnSync("bash", ["--noprofile", "--norc", "-n"], {
    input: command, env: { PATH: process.env.PATH }, timeout: 3000,
  });
  if (syntax.status !== 0) throw Error("Cannot parse Bash input. Fix syntax or run the command separately.");

  // Keep quoted arguments intact, join split words (g'it' pu"sh") and
  // separate pipelines, subshells and chained commands. Check nested shell
  // text conservatively without evaluating substitutions or variables.
  const normalized = command.replace(/\\\n/g, "");
  const flat = normalized.replace(/[\\'"`$]/g, "");
  if (/(?:[<>]|\$['"]|\$\(|`|\b(?:eval|bash|sh|zsh|xargs)\b)/.test(command) &&
      /\b(?:git|gh)\b/.test(flat) && /\b(?:commit|push|create|merge)\b/.test(flat)) return true;

  let quote = "", word = "", tool = "", pr = false;
  let optionValue = false;
  function finish() {
    if (!word) return false;
    const value = word;
    word = "";
    if (optionValue) { optionValue = false; return false; }
    if (tool && /[$`]/.test(value)) return true;
    if ((tool === "git" && ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"].includes(value)) ||
        (tool === "gh" && ["-R", "--repo", "--hostname"].includes(value))) {
      optionValue = true;
      return false;
    }
    if (tool === "git" && ["commit", "push"].includes(value)) return true;
    if (tool === "gh" && pr && ["create", "merge"].includes(value)) return true;
    if (tool === "gh" && value === "pr") pr = true;
    else if (tool && !value.startsWith("-")) { tool = ""; pr = false; }
    if (/(^|\/)(git|gh)$/.test(value)) {
      tool = value.split("/").pop();
      pr = false;
    }
    return false;
  }
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === "\\" && quote !== "'") word += normalized[++i] ?? "";
    else if (quote) {
      if (ch === quote) quote = "";
      else word += ch;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (/\s|[;&|()<>]/.test(ch)) {
      if (finish()) return true;
      if (/[;&|()\n]/.test(ch)) { tool = ""; pr = false; optionValue = false; }
    } else word += ch;
  }
  if (quote) throw Error("Ambiguous shell quoting. Run the command separately.");
  return finish();
}

guard(true, ({ tool_input }) => needsValidation(tool_input?.command) ? [] : null);
