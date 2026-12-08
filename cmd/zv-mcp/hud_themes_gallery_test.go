package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func TestHUDThemeExportImportGalleryAndShareTools(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/full-demo/hud-themes", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"max":10,"themes":[{"id":"` + userThemeID + `","base":"prism","name":"Mío","ct":"112233","t":"445566","background":"000000","radius":4,"created_at":"2026-11-01T00:00:00Z","updated_at":"2026-11-01T00:00:00Z"}]}`))
	})
	mux.HandleFunc("GET /api/full-demo/hud-themes/{id}/export", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("id") != userThemeID {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"schema_version":"1.0","base":"prism","name":"Mío","ct":"112233","t":"445566","background":"000000","radius":4}`))
	})
	mux.HandleFunc("POST /api/full-demo/hud-themes/import", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"` + userThemeID + `","base":"prism","name":"Importado","ct":"112233","t":"445566","background":"000000","radius":4,"created_at":"2026-11-01T00:00:00Z","updated_at":"2026-11-01T00:00:00Z"}`))
	})
	mux.HandleFunc("GET /api/full-demo/hud-themes/gallery", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("base") != "arena" {
			http.Error(w, "missing base", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","themes":[{"id":"00000000-0000-4000-8000-000000000101","slug":"hielo-nordico","base":"arena","name":"Hielo\u0000 Nórdico","author":"ClipHub","description":"Frío","ct":"7EE8FA","t":"FF7A59","background":"0D1724","radius":4,"status":"curated","created_at":"2026-12-01T00:00:00Z"}],"total":1,"page":1,"pages":1}`))
	})
	mux.HandleFunc("POST /api/full-demo/hud-themes/{id}/share", func(w http.ResponseWriter, r *http.Request) {
		if r.PathValue("id") != userThemeID {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte(`{"id":"11111111-1111-4111-8111-111111111111","slug":"mio-11111111","base":"prism","name":"Mío","author":"Reche","description":"Estilo propio","ct":"112233","t":"445566","background":"000000","radius":4,"status":"pending","created_at":"2026-12-01T00:00:00Z"}`))
	})

	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) {
		registerHUDThemeTools(server, s)
	})

	exportPath := filepath.Join(t.TempDir(), "theme.json")
	var exported exportHUDThemeOut
	callTool(t, cs, "export_hud_theme", map[string]any{"id": userThemeID, "path": exportPath}, &exported)
	if exported.Theme.Base != "prism" || exported.Theme.SchemaVersion != "1.0" || exported.Path != exportPath {
		t.Fatalf("exported = %+v", exported)
	}
	if _, err := os.Stat(exportPath); err != nil {
		t.Fatalf("exported file missing: %v", err)
	}

	var importedFromJSON userHUDThemeOut
	callTool(t, cs, "import_hud_theme", map[string]any{"json": exported.JSON}, &importedFromJSON)
	if importedFromJSON.Name != "Importado" || importedFromJSON.Base != "prism" {
		t.Fatalf("importedFromJSON = %+v", importedFromJSON)
	}

	var importedFromFile userHUDThemeOut
	callTool(t, cs, "import_hud_theme", map[string]any{"path": exportPath}, &importedFromFile)
	if importedFromFile.Name != "Importado" {
		t.Fatalf("importedFromFile = %+v", importedFromFile)
	}

	toolFails(t, cs, "import_hud_theme", map[string]any{"path": exportPath, "json": exported.JSON}, "not both")

	var gallery listHUDGalleryOut
	callTool(t, cs, "list_hud_gallery", map[string]any{"base": "arena"}, &gallery)
	if gallery.Status != "ok" || len(gallery.Themes) != 1 || gallery.Themes[0].Name != "Hielo Nórdico" {
		t.Fatalf("gallery = %+v", gallery)
	}

	var pending shareHUDThemeOut
	callTool(t, cs, "share_hud_theme", map[string]any{"id": userThemeID, "author": "Reche", "description": "Estilo propio"}, &pending)
	if !pending.NeedsApproval || pending.ApprovalCode == "" || !strings.Contains(pending.Summary, "moderación") {
		t.Fatalf("pending approval = %+v", pending)
	}

	var shared shareHUDThemeOut
	callTool(t, cs, "share_hud_theme", map[string]any{
		"id":          userThemeID,
		"author":      "Reche",
		"description": "Estilo propio",
		"approve":     pending.ApprovalCode,
	}, &shared)
	if shared.Submitted == nil || shared.Submitted.Status != "pending" || !strings.Contains(shared.Note, "moderación") {
		t.Fatalf("shared = %+v", shared)
	}
}
