import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const plugin = "plugins/message-highlights";
const pre = "pre-commit-guard";
const post = "check-plugin-demo";

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "buzz hooks "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const name of [
    ".gitignore", ".github/workflows", ".agents/skills", ".claude/hooks", ".claude/settings.json", ".claude/skills",
    ".githooks", "scripts/validate.sh", "scripts/check-zizmor.sh", "scripts/check.py", "scripts/history_check.py", "scripts/module.mjs", plugin,
    "node_modules/acorn", "node_modules/acorn-walk",
  ]) cpSync(join(root, name), join(cwd, name), { recursive: true });

  const env = { ...process.env, PATH: join(root, ".venv/bin") + ":" + process.env.PATH };
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GITHUB_REF", "GITHUB_SHA"]) delete env[key];
  function run(program, args, input = "", overrides = {}) {
    const result = spawnSync(program, args, {
      cwd, env: { ...env, ...overrides }, input, encoding: "utf8", timeout: 30000,
    });
    assert.ifError(result.error);
    return result;
  }
  function git(...args) {
    const result = run("git", args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  function hook(name, input, overrides) {
    return run(process.execPath, [".claude/hooks/" + name + ".mjs"],
      typeof input === "string" ? input : JSON.stringify({ tool_input: input }), overrides);
  }
  git("init", "-q");
  return { cwd, git, hook, run, file: name => join(cwd, plugin, name) };
}

function denied(result, pattern = /buzz-plugin-demo/) {
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stderr, pattern);
}

test("post-edit checks relative and absolute plugin paths, skips other files", t => {
  const { hook, file } = fixture(t);
  const edit = { file_path: plugin + "/plugin.js" };
  assert.equal(hook(post, edit).status, 0);
  const readme = file("README.md");
  const valid = readFileSync(readme, "utf8");
  for (const invalid of ["![broken](./demo.mp4)", "<video>", '<img src="./demo.mp4">']) {
    writeFileSync(readme, valid + "\n" + invalid);
    denied(hook(post, { file_path: readme }), /buzz-plugin-demo.*link to demo/);
  }
  writeFileSync(readme, valid);
  writeFileSync(file("demo.mp4"), "invalid");
  denied(hook(post, edit), /ftyp/);
  unlinkSync(file("demo.mp4"));
  denied(hook(post, edit), /missing demo/);
  assert.equal(hook(post, { file_path: "README.md" }).status, 0);
});

test("pre-tool validates publication commands, including quoted and chained forms", t => {
  const { hook, file } = fixture(t);
  const allowed = hook(pre, { command: "git commit -m 'demo'" });
  assert.equal(allowed.status, 0, allowed.stderr);
  unlinkSync(file("demo.mp4"));
  for (const command of [
    "git commit -m test", "git push", "gh pr create", "gh pr merge 1",
    "git status && /usr/bin/git -C . -c color.ui=false 'push' origin",
    'echo ok; env X=1 "gh" --repo example/test pr cr"ea"te',
    "false || command git co\\mmit", "(gh pr mer\\\nge 1)",
    "git 2>&1 push", "git >output push", "git --config-env key=VALUE commit", "$'git' push", "git -C 'folder name' --no-pager commit",
    "printf ok | git push", "sh -c 'git commit'", 'echo "$(gh pr merge)"',
  ]) {
    const result = hook(pre, { command });
    denied(result, /missing demo/);
    assert.equal(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision, "deny");
  }
  for (const command of ["git status && gh pr view", "git diff --cached", "git log --grep push", "echo 'git push'"]) {
    assert.equal(hook(pre, { command }).status, 0, command);
  }
});

test("hooks reject malformed input, missing tools and validator errors", t => {
  const { hook, cwd } = fixture(t);
  for (const name of [pre, post]) {
    denied(hook(name, "{"));
    denied(hook(name, {}));
  }
  denied(hook(pre, { command: "git push\necho 'unfinished" }), /Cannot parse/);
  denied(hook(post, { file_path: plugin + "/README.md" }, { PATH: "" }));
  const skill = join(cwd, ".claude/skills/buzz-plugin-demo/SKILL.md");
  const original = readFileSync(skill);
  writeFileSync(skill, "drift");
  denied(hook(pre, { command: "gh pr create" }), /byte-identical/);
  writeFileSync(skill, original);
  writeFileSync(join(cwd, "private.txt"), "user@" + "example.org");
  denied(hook(pre, { command: "git push" }), /private data/);
  writeFileSync(join(cwd, "scripts/check.py"), "");
  denied(hook(pre, { command: "git commit" }), /confirm success/);
});

test("Git checks staged and outgoing blobs independently of the working copy", t => {
  const { git, run, file } = fixture(t);
  git("add", ".", ":!.github/workflows");
  const valid = git("write-tree");
  git("rm", "--cached", plugin + "/demo.mp4");
  const missing = git("write-tree");
  assert.ok(readFileSync(file("demo.mp4")).length);
  const rejected = run(".githooks/pre-commit", []);
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /missing demo/);
  git("add", plugin + "/demo.mp4");
  const commit = run(".githooks/pre-commit", []);
  assert.equal(commit.status, 0, commit.stderr);
  const push = tree => run(".githooks/pre-push", [],
    ["refs/heads/topic", tree, "refs/heads/topic", "0".repeat(40)].join(" ") + "\n");
  const rejectedPush = push(missing);
  assert.notEqual(rejectedPush.status, 0);
  assert.match(rejectedPush.stderr, /missing demo/);
  const result = push(valid);
  assert.equal(result.status, 0, result.stderr);
  denied(run("/bin/sh", [".githooks/pre-commit"], "", { PATH: "" }), /Python.*Pillow/);
});

test("pre-commit checks the staged workflow after validating packages", t => {
  const { cwd, git, run } = fixture(t);
  const workflow = join(cwd, ".github/workflows/example.yml");
  const yaml = `name: Example
on: pull_request_target
permissions: {}
jobs:
  example:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
`;
  writeFileSync(workflow, yaml);
  git("add", ".");
  writeFileSync(workflow, yaml.replace("pull_request_target", "push"));
  const result = run(".githooks/pre-commit", []);
  assert.match(result.stdout, /^Privacy and package checks passed/);
  if (process.env.CI === "true" && result.status === 127) {
    assert.match(result.stderr, /pre-commit: zizmor not found/);
  } else {
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stdout + result.stderr, /dangerous-triggers/);
  }
});
