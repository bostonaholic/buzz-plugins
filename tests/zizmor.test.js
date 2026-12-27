import { execFileSync } from "node:child_process";
import { test } from "node:test";

const repo = new URL("../", import.meta.url);

test("zizmor audits workflows and actions", () => {
  execFileSync("scripts/check-zizmor.sh", { cwd: repo, stdio: "inherit" });
});

test("zizmor checks the staged workflow even when fixed on disk", (t) => {
  try {
    execFileSync("scripts/test-zizmor.sh", { cwd: repo, stdio: "inherit" });
  } catch (error) {
    if (error.status === 77 && process.env.CI === "true") {
      t.skip("zizmor runs in the dedicated CI job");
      return;
    }
    throw error;
  }
});
