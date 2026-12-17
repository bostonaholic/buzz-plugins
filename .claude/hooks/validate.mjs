import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");

export function guard(pre, select) {
  try {
    const event = JSON.parse(readFileSync(0, "utf8"));
    const args = select(event);
    if (!args) return;
    const result = spawnSync("/bin/sh", ["scripts/validate.sh", ...args], {
      cwd: root, encoding: "utf8", timeout: 100000, killSignal: "SIGKILL",
    });
    if (result.error) throw result.error;
    if (result.status !== 0 || !result.stdout.startsWith("Privacy and package checks passed")) {
      throw Error(result.stderr.trim() || "Validator failed to confirm success.");
    }
  } catch (error) {
    const reason = "Validation failed. See AGENTS.md and buzz-plugin-demo. " + error.message;
    if (pre) {
      console.log(JSON.stringify({ hookSpecificOutput: {
        hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason,
      } }));
    }
    console.error(reason);
    process.exitCode = 2;
  }
}
