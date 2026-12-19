import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const START = String.raw`(?:^|[;&|({\n]|\$\()\s*(?:\w+=\S*\s+)*(?:&\s*)?`;
const FLAGS = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*`;
const MERGE = new RegExp(`${START}gh(?:\\.exe)?${FLAGS}\\s+pr${FLAGS}\\s+merge\\b`, "g");
const API_MERGE = new RegExp(`${START}gh(?:\\.exe)?\\s+api\\b[^\\n]*(?:/pulls/[^/\\s]+/merge\\b|mergePullRequest)`);

function block(reason) {
  process.stderr.write(`pr-merge-gate: ${reason} See "Pull request review" in AGENTS.md.\n`);
  process.exit(2);
}

function reviewedCommit(cwd) {
  try {
    const path = execFileSync("git", ["rev-parse", "--git-path", "pr-review"], { cwd, encoding: "utf8" }).trim();
    return readFileSync(resolve(cwd, path), "utf8").trim();
  } catch {
    return "";
  }
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const command = String(input.tool_input?.command ?? "");
  if (API_MERGE.test(command)) block("merge with gh pr merge, not through the API.");
  const merges = command.match(MERGE) ?? [];
  if (merges.length > 0) {
    const reviewed = reviewedCommit(input.cwd ?? process.cwd());
    const pinned = [...command.matchAll(/--match-head-commit[=\s]+["']?([0-9a-f]{40})\b/g)].map((match) => match[1]);
    if (!/^[0-9a-f]{40}$/.test(reviewed)) block("no PR review is recorded in this checkout.");
    if (pinned.length !== merges.length || pinned.some((sha) => sha !== reviewed)) {
      block(`pass --match-head-commit ${reviewed}, the reviewed commit, to each merge.`);
    }
  }
} catch (error) {
  block(`could not check the command (${error instanceof Error ? error.message : error}).`);
}
