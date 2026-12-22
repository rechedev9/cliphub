package main

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

var systemTempGoCalls = map[string]int{
	"cmd/zv-mcp/replay_gif.go":                 1,
	"internal/customhud/preview.go":            1,
	"internal/demooverlay/render.go":           3,
	"internal/editor/ffmpeg.go":                1,
	"internal/editor/thumbnail.go":             2,
	"internal/editor/thumbnail_template.go":    1,
	"internal/httpapi/compile_videos.go":       1,
	"internal/httpapi/editor_handlers.go":      1,
	"internal/httpapi/library_share.go":        1,
	"internal/httpapi/library_share_import.go": 1,
	"internal/httpapi/player_cards.go":         1,
	"internal/httpapi/stream_handlers.go":      1,
	"internal/httpapi/stream_summary.go":       1,
	"internal/httpapi/thumbnail_handlers.go":   1,
	"internal/keydropbanner/keydropbanner.go":  1,
	"internal/mediafont/hud.go":                1,
	"internal/mediafont/mediafont.go":          1,
	"internal/teamvoice/parakeet.go":           1,
	"internal/teamvoice/reference.go":          1,
	"internal/voicecomms/storage.go":           1,
	"internal/voicecomms/teamspeak.go":         1,
	"internal/workers/media_worker.go":         1,
	"internal/workers/parser_worker.go":        1,
}

var systemTempScriptCalls = map[string]int{
	"desktop/src/data-folder-access.ts": 1,
	"desktop/src/report-pdf-window.ts":  1,
}

var scriptTempCall = regexp.MustCompile(`\btmpdir\(|getPath\(['"]temp['"]\)`)

const systemTempAdvice = `the system temp folder is Studio's data folder only inside zv-orchestrator and the processes it starts.
If the new call runs there, or writes a small file, record it here; otherwise pass a directory under ZV_DATA_DIR.`

func TestSystemTempCallSites(t *testing.T) {
	root := repoRoot(t)
	got := map[string]int{}
	for _, rel := range gitGoFiles(t, goFileListing{}) {
		if !(strings.HasPrefix(rel, "cmd/") || strings.HasPrefix(rel, "internal/")) || strings.HasSuffix(rel, "_test.go") || strings.Contains(rel, "testdata/") {
			continue
		}
		file, err := parser.ParseFile(token.NewFileSet(), filepath.Join(root, filepath.FromSlash(rel)), nil, 0)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			t.Fatalf("parse %s: %v", rel, err)
		}
		if n := countSystemTempCalls(file); n > 0 {
			got[rel] = n
		}
	}
	if !maps.Equal(got, systemTempGoCalls) {
		t.Errorf("Go system temp calls = %v\nwant %v\n%s", got, systemTempGoCalls, systemTempAdvice)
	}

	scripts := map[string]int{}
	for _, dir := range []string{"desktop/src", "web/app", "web/components", "web/lib"} {
		err := filepath.WalkDir(filepath.Join(root, filepath.FromSlash(dir)), func(path string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() || strings.Contains(entry.Name(), ".test.") {
				return err
			}
			if ext := filepath.Ext(path); ext != ".ts" && ext != ".tsx" {
				return nil
			}
			data, err := os.ReadFile(path)
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			if n := len(scriptTempCall.FindAll(data, -1)); n > 0 {
				scripts[filepath.ToSlash(rel)] = n
			}
			return nil
		})
		if err != nil {
			t.Fatalf("scan %s: %v", dir, err)
		}
	}
	if !maps.Equal(scripts, systemTempScriptCalls) {
		t.Errorf("script system temp calls = %v\nwant %v\n%s", scripts, systemTempScriptCalls, systemTempAdvice)
	}
}

func countSystemTempCalls(file *ast.File) int {
	count := 0
	ast.Inspect(file, func(node ast.Node) bool {
		call, ok := node.(*ast.CallExpr)
		if !ok {
			return true
		}
		selector, ok := call.Fun.(*ast.SelectorExpr)
		if !ok {
			return true
		}
		pkg, ok := selector.X.(*ast.Ident)
		if !ok || pkg.Name != "os" {
			return true
		}
		switch selector.Sel.Name {
		case "TempDir":
			count++
		case "CreateTemp", "MkdirTemp":
			if len(call.Args) > 0 {
				if dir, ok := call.Args[0].(*ast.BasicLit); ok && dir.Value == `""` {
					count++
				}
			}
		}
		return true
	})
	return count
}
