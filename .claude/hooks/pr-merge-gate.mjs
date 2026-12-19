import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const FLAGS = String.raw`(?:\s+-\S+(?:\s+[^-\s]\S*)?)*`;
const GH = String.raw`\bgh(?:\.exe)?["']?${FLAGS}\s+`;
const CLI_MERGE = new RegExp(`${GH}pr${FLAGS}\\s+merge\\b`, "gi");
const API_CALL = new RegExp(`${GH}api\\b`, "i");
const API_MERGE = /\/pulls\/[^/\s"']+\/merge\b/g;
const UNPINNED_MERGE = /\b(?:mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest)\b|\/merges\b/;
const CLI_PIN = /--match-head-commit[=\s]+["']?([0-9a-f]{40})\b/g;
const API_PIN = /\s["']?sha=["']?([0-9a-f]{40})\b/g;

function block(reason) {
  process.stderr.write(`pr-merge-gate: ${reason} See "Pull request review" in AGENTS.md.\n`);
  process.exit(2);
}

function reviewedCommits(cwd) {
  try {
    const dir = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd, encoding: "utf8" }).trim();
    return new Set(readFileSync(resolve(cwd, dir, "pr-review"), "utf8").split(/\s+/).filter(Boolean));
  } catch {
    return new Set();
  }
}

function requirePins(merges, pattern, command, reviewed) {
  if (merges === 0) return;
  const pins = [...command.matchAll(pattern)].map((match) => match[1]);
  if (pins.length !== merges) {
    block("pin each merge to its full reviewed commit: --match-head-commit <sha>, or -f sha=<sha> through the API.");
  }
  const unknown = pins.find((sha) => !reviewed.has(sha));
  if (unknown) block(`no review is recorded for ${unknown}; record it in an earlier command.`);
}

try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  if (String(input.tool_name ?? "").startsWith("mcp__")) block("merge with gh pr merge, not through an MCP tool.");
  const command = String(input.tool_input?.command ?? "").replace(/[\\`]\r?\n/g, " ");
  const callsApi = API_CALL.test(command);
  if (callsApi && UNPINNED_MERGE.test(command)) block("this API call cannot pin the reviewed commit.");
  const reviewed = reviewedCommits(input.cwd ?? process.cwd());
  requirePins((command.match(CLI_MERGE) ?? []).length, CLI_PIN, command, reviewed);
  requirePins(callsApi ? (command.match(API_MERGE) ?? []).length : 0, API_PIN, command, reviewed);
} catch (error) {
  block(`could not check the command (${error instanceof Error ? error.message : error}).`);
}
