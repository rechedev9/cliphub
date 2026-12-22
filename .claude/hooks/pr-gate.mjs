import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const historyChanges = new Set(["commit", "merge", "rebase", "cherry-pick", "revert", "reset", "pull", "checkout", "switch", "am"]);
const wrappers = /^([A-Za-z_]\w*=.*|\$|if|while|then|do|else|!|\{|time|env|command|exec|nohup|timeout|\d+[smh]?)$/;

function statements(command, continuation) {
  const result = [[]];
  const script = command.replace(continuation, " ").replace(/<<-?[ \t]*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\t*\2(?=\r?\n|$)/g, "$3");
  const pieces = script.match(/(?<![^\s;|&()])#[^\n]*|"(?:\\.|[^"\\])*"|'[^']*'|&&|\|\||[;|&()\n`]|[^\s;|&()"'`]+|\s+|./g) ?? [];
  let word = "";
  const endWord = () => {
    if (word) result.at(-1).push(word);
    word = "";
  };
  for (const piece of pieces) {
    if (/^(&&|\|\||[;|&()\n`])$/.test(piece)) {
      endWord();
      result.push([]);
    } else if (/^(\s+$|#)/.test(piece)) {
      endWord();
    } else {
      word += /^(".*"|'.*')$/s.test(piece) ? piece.slice(1, -1) : piece;
    }
  }
  endWord();
  return result;
}

function flagValue(words, names) {
  for (const [index, word] of words.entries()) {
    for (const name of names) {
      if (word === name) return words[index + 1];
      if (word.startsWith(`${name}=`)) return word.slice(name.length + 1);
    }
  }
  return undefined;
}

function apiCreation(words) {
  if (!words.some((word) => /^\/?repos\/[^/]+\/[^/]+\/pulls$/.test(word))) return undefined;
  const attached = words.find((word) => /^-X./.test(word))?.slice(2);
  const method = (attached ?? flagValue(words, ["-X", "--method"]))?.replace(/^=/, "").toUpperCase();
  const sendsFields = words.some((word) => /^(-f|-F|--field|--raw-field|--input)/.test(word));
  if (method ? method !== "POST" : !sendsFields) return undefined;
  return { head: words.find((word) => word.startsWith("head="))?.slice(5) };
}

function creationIn(words) {
  const start = words.findIndex((word) => !wrappers.test(word));
  if (start < 0 || !/(^|[/\\])gh(\.exe)?$/.test(words[start])) return undefined;
  const args = words.slice(start + 1).filter((word, index, all) => !/^(-R|--repo)/.test(word) && !/^(-R|--repo)$/.test(all[index - 1]));
  const [group, action] = args;
  if (group === "api") return apiCreation(args);
  if (group !== "pr" || !["create", "new"].includes(action)) return undefined;
  return { head: flagValue(args, ["-H", "--head"]) };
}

function localPath(path) {
  return process.platform === "win32" ? path.replace(/^\/([a-zA-Z])\//, "$1:/") : path;
}

function findCreation({ tool_name: tool, tool_input: input, cwd }) {
  if (tool.endsWith("__create_pull_request")) return { dir: cwd, head: input.head };
  let dir = cwd;
  let changesHistory = false;
  const continuation = tool === "PowerShell" ? /`\r?\n/g : /\\\r?\n/g;
  for (const words of statements(input.command ?? "", continuation)) {
    if (words[0] === "cd" && words[1]) dir = resolve(dir, localPath(words[1]));
    if (words[0] === "git" && words.some((word) => historyChanges.has(word))) changesHistory = true;
    const creation = creationIn(words);
    if (creation) return { ...creation, dir, changesHistory };
  }
  return undefined;
}

function isCleanCatchUp(git, commit, ours, theirs) {
  try {
    git("merge-base", "--is-ancestor", theirs, "origin/main");
    if (git("merge-tree", "--write-tree", ours, theirs) !== git("rev-parse", `${commit}^{tree}`)) return false;
    const base = git("merge-base", ours, theirs);
    const changed = (side) => git("diff", "--name-only", "--no-renames", base, side).split("\n").filter(Boolean);
    const own = new Set(changed(ours));
    return !changed(theirs).some((file) => own.has(file));
  } catch {
    return false;
  }
}

function sameChange(git, commit) {
  const commits = [commit];
  for (;;) {
    const [current, ours, theirs, extra] = git("rev-list", "--parents", "-n", "1", commits.at(-1)).split(" ");
    if (!theirs || extra || !isCleanCatchUp(git, current, ours, theirs)) return commits;
    commits.push(ours);
  }
}

function problems({ dir, head, changesHistory }) {
  if (changesHistory) return ["The same command changes commits. Run that first, then open the pull request on its own."];
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const record = (name) => {
    try {
      return readFileSync(resolve(dir, git("rev-parse", "--git-path", name)), "utf8").trim();
    } catch {
      return "none";
    }
  };
  const ref = head?.split(":").at(-1) || "HEAD";
  let commit;
  try {
    commit = git("rev-parse", "--verify", `${ref}^{commit}`);
  } catch {
    return [`Cannot read ${ref} in ${dir}. Run cd into the checkout of the branch in its own call, then open the pull request.`];
  }
  const found = [];
  try {
    const branch = ref === "HEAD" ? git("rev-parse", "--abbrev-ref", "HEAD") : ref;
    const remote = git("rev-parse", "--verify", `refs/remotes/origin/${branch}`);
    if (git("rev-list", "--count", `${commit}..${remote}`) !== "0") found.push(`origin/${branch} has commits that ${ref} lacks. Bring them in and review them first.`);
  } catch {}
  const commits = sameChange(git, commit);
  const tree = git("rev-parse", `${commit}^{tree}`);
  const verified = record("verify-tree");
  if (!commits.some((each) => git("rev-parse", `${each}^{tree}`) === verified)) found.push(`/verify has not passed on this tree (${ref} is ${tree}, verified ${verified}). Invoke the verify skill.`);
  const reviewed = record("review-head");
  if (!commits.includes(reviewed)) found.push(`/code-review has not covered this commit (${ref} is ${commit}, reviewed ${reviewed}). Follow "Pull request review" in AGENTS.md.`);
  return found;
}

const call = process.argv.includes("--check")
  ? { tool_name: "Bash", cwd: process.cwd(), tool_input: { command: "gh pr create" } }
  : JSON.parse(readFileSync(0, "utf8"));
const creation = findCreation(call);
const found = creation ? problems(creation) : [];
if (found.length > 0) {
  process.stderr.write(`pr-gate: the pull request is not ready to open.\n${found.map((line) => `- ${line}`).join("\n")}\n`);
  process.exit(2);
}
