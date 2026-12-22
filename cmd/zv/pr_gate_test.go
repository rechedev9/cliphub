package main

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestPullRequestGate(t *testing.T) {
	node, err := exec.LookPath("node")
	if err != nil {
		t.Skip("node is not installed")
	}
	hook := filepath.Join(repoRoot(t), ".claude", "hooks", "pr-gate.mjs")
	dir := t.TempDir()
	git := func(args ...string) string {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=none", "-c", "commit.gpgsign=false"}, args...)...)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	blocked := func(tool, command string) bool {
		t.Helper()
		input, err := json.Marshal(map[string]any{"tool_name": tool, "cwd": dir, "tool_input": map[string]string{"command": command}})
		if err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(node, hook)
		cmd.Stdin = strings.NewReader(string(input))
		out, err := cmd.CombinedOutput()
		var exit *exec.ExitError
		if errors.As(err, &exit) && exit.ExitCode() == 2 {
			return true
		}
		if err != nil {
			t.Fatalf("hook: %v\n%s", err, out)
		}
		return false
	}
	record := func(name, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, ".git", name), []byte(value+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git("init", "-q")
	git("commit", "-q", "--allow-empty", "-m", "one")

	opens := []string{
		"gh pr create --fill",
		"git push -u origin x && gh pr create -t t -b b",
		"url=$(gh pr new --fill)",
		"gh api repos/o/r/pulls -f title=t -f head=HEAD -f base=main",
		"gh api -X POST /repos/o/r/pulls --input body.json",
		"gh api \\\n  repos/o/r/pulls -F draft=true",
		"echo ok # don't forget\ngh pr create -t 'x'",
		"url=\"$(gh pr create --fill)\"",
		"gh api https://api.github.com/repos/o/r/pulls -f title=t",
		"git log --oneline --grep revert && gh pr create",
		"cat <<'EOF' > b\nit's done\nEOF\ngh pr create -F 'b'",
		"if gh pr create --fill; then echo ok; fi",
		"timeout 60 env GH_TOKEN=x gh -R o/r pr create",
		"gh pr -R o/r create",
		"& \"C:\\Program Files\\GitHub CLI\\gh.exe\" pr create",
	}
	others := []string{
		"gh pr view 1",
		"echo 'gh pr create'",
		"git commit -m \"block gh pr create\"",
		"gh api repos/o/r/pulls",
		"gh api -X GET repos/o/r/pulls -f state=open",
		"gh api repos/o/r/pulls/1/comments -f body=hi",
		"gh api -XGET repos/o/r/pulls -f state=open",
		"cat <<EOF\ngh pr create\nEOF",
	}
	for _, command := range opens {
		if !blocked("Bash", command) {
			t.Errorf("allowed without verify or review: %q", command)
		}
	}
	if !blocked("mcp__github__create_pull_request", "") {
		t.Error("allowed the MCP tool without verify or review")
	}
	for _, command := range others {
		if blocked("Bash", command) {
			t.Errorf("blocked a command that opens no pull request: %q", command)
		}
	}

	record("verify-tree", git("rev-parse", "HEAD^{tree}"))
	if !blocked("Bash", "gh pr create") {
		t.Error("allowed without a review")
	}
	record("review-head", git("rev-parse", "HEAD"))
	for _, command := range opens {
		if blocked("Bash", command) {
			t.Errorf("blocked a verified and reviewed commit: %q", command)
		}
	}
	check := func() error {
		cmd := exec.Command(node, hook, "--check")
		cmd.Dir = dir
		return cmd.Run()
	}
	if err := check(); err != nil {
		t.Errorf("--check failed on a verified and reviewed commit: %v", err)
	}
	if !blocked("Bash", "gh pr create -Hmissing") {
		t.Error("allowed an attached -H naming a branch that was never reviewed")
	}
	if !blocked("Bash", "GIT_EDITOR=true git merge x && gh pr create") {
		t.Error("allowed a wrapped merge before it opens the pull request")
	}
	if !blocked("Bash", "git commit -am two && gh pr create") {
		t.Error("allowed a command that commits before it opens the pull request")
	}
	if !blocked("Bash", "git checkout other && gh pr create") {
		t.Error("allowed a command that switches branch before it opens the pull request")
	}
	branch := git("rev-parse", "--abbrev-ref", "HEAD")
	ahead := git("commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "ahead")
	git("update-ref", "refs/remotes/origin/"+branch, ahead)
	if !blocked("Bash", "gh pr create") {
		t.Error("allowed a remote branch with commits that were never reviewed")
	}
	git("update-ref", "refs/remotes/origin/"+branch, git("commit-tree", "HEAD^{tree}", "-m", "stale"))
	if !blocked("Bash", "gh pr create") {
		t.Error("allowed a pull request from a remote branch that is not at the checked commit")
	}
	git("update-ref", "-d", "refs/remotes/origin/"+branch)
	mainMoves := func(file string) {
		t.Helper()
		branch := git("rev-parse", "--abbrev-ref", "HEAD")
		from := "HEAD~0"
		if cmd := exec.Command("git", "-C", dir, "rev-parse", "-q", "--verify", "refs/remotes/origin/main"); cmd.Run() == nil {
			from = "origin/main"
		}
		git("checkout", "-q", "--detach", from)
		if err := os.WriteFile(filepath.Join(dir, file), []byte("main\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		git("add", file)
		git("commit", "-q", "-m", "main "+file)
		git("update-ref", "refs/remotes/origin/main", "HEAD")
		git("checkout", "-q", branch)
		git("merge", "-q", "--no-ff", "--no-edit", "-X", "ours", "origin/main")
	}
	git("update-ref", "refs/remotes/origin/main", "HEAD")
	if err := os.WriteFile(filepath.Join(dir, "own"), []byte("branch\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	git("add", "own")
	git("commit", "-q", "-m", "own")
	record("verify-tree", git("rev-parse", "HEAD^{tree}"))
	record("review-head", git("rev-parse", "HEAD"))
	mainMoves("other")
	mainMoves("another")
	if blocked("Bash", "gh pr create") {
		t.Error("blocked after clean merges of main that touch none of the files of the branch")
	}
	mainMoves("own")
	if !blocked("Bash", "gh pr create") {
		t.Error("allowed a merge of main that changes a file of the branch")
	}
	git("commit", "-q", "--allow-empty", "-m", "two")
	if !blocked("Bash", "gh pr create") {
		t.Error("allowed a commit made after the review")
	}
	if check() == nil {
		t.Error("--check passed on a commit made after the review")
	}
}
