package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/hudthemes"
	"github.com/rechedev9/cliphub/internal/store"
)

func TestHUDThemesExportAndImport(t *testing.T) {
	env := newLibraryTestEnv(t)
	env.h.hudThemes = store.NewMemoryHUDThemeRepository()

	var created hudthemes.Theme
	env.json(http.MethodPost, "/api/full-demo/hud-themes", map[string]any{
		"base":       "arena",
		"name":       "Torneo Azul",
		"ct":         "42C9E8",
		"t":          "FFB32C",
		"background": "101927",
		"radius":     6,
	}, http.StatusCreated, &created)

	rw := env.do(http.MethodGet, "/api/full-demo/hud-themes/"+created.ID.String()+"/export", nil, "")
	if rw.Code != http.StatusOK {
		t.Fatalf("export = %d %s", rw.Code, rw.Body)
	}
	if disp := rw.Header().Get("Content-Disposition"); !strings.Contains(disp, "hud-theme-torneo-azul.json") {
		t.Fatalf("Content-Disposition = %q", disp)
	}
	var exported hudthemes.ExportDocument
	if err := json.Unmarshal(rw.Body.Bytes(), &exported); err != nil {
		t.Fatal(err)
	}
	if exported.SchemaVersion != hudthemes.ExportSchemaVersion || exported.Base != "arena" || exported.Name != "Torneo Azul" || exported.Radius == nil || *exported.Radius != 6 {
		t.Fatalf("exported = %+v", exported)
	}

	var imported hudthemes.Theme
	env.json(http.MethodPost, "/api/full-demo/hud-themes/import", map[string]any{
		"schema_version": "1.0",
		"base":           "prism",
		"name":           "  Importado  ",
		"ct":             "#42c9e8",
		"t":              "#ffb32c",
		"background":     "#101927",
		"radius":         4,
	}, http.StatusCreated, &imported)
	if imported.ID == created.ID || imported.Base != "prism" || imported.Name != "Importado" || imported.CT != "42C9E8" {
		t.Fatalf("imported = %+v", imported)
	}

	for _, bad := range []string{
		`{"schema_version":"2.0","base":"prism","name":"X","ct":"111111","t":"222222","background":"333333"}`,
		`{"schema_version":"1.0","base":"unknown","name":"X","ct":"111111","t":"222222","background":"333333"}`,
		`{"schema_version":"1.0","base":"prism","name":"X","ct":"11111","t":"222222","background":"333333"}`,
		`{"schema_version":"1.0","base":"prism","name":"X","ct":"111111","t":"222222","background":"333333","extra":true}`,
	} {
		if badResp := env.do(http.MethodPost, "/api/full-demo/hud-themes/import", []byte(bad), "application/json"); badResp.Code != http.StatusBadRequest {
			t.Fatalf("bad import %s = %d, want 400", bad, badResp.Code)
		}
	}

	for range hudthemes.MaxThemes - 2 {
		env.json(http.MethodPost, "/api/full-demo/hud-themes/import", exported, http.StatusCreated, nil)
	}
	if over := env.do(http.MethodPost, "/api/full-demo/hud-themes/import", rw.Body.Bytes(), "application/json"); over.Code != http.StatusConflict || !strings.Contains(over.Body.String(), "hud_theme_limit") {
		t.Fatalf("limit import = %d %s, want 409 hud_theme_limit", over.Code, over.Body)
	}
}

func TestHUDThemesGalleryAndShare(t *testing.T) {
	env := newLibraryTestEnv(t)
	env.h.hudThemes = store.NewMemoryHUDThemeRepository()

	var created hudthemes.Theme
	env.json(http.MethodPost, "/api/full-demo/hud-themes", map[string]any{
		"base":       "apex",
		"name":       "Mi Apex",
		"ct":         "112233",
		"t":          "445566",
		"background": "000000",
	}, http.StatusCreated, &created)

	var disabled hudThemeGalleryBody
	env.json(http.MethodGet, "/api/full-demo/hud-themes/gallery", nil, http.StatusOK, &disabled)
	if disabled.Status != hudGalleryDisabled || len(disabled.Themes) != 0 {
		t.Fatalf("disabled gallery = %+v", disabled)
	}
	if rw := env.do(http.MethodPost, "/api/full-demo/hud-themes/"+created.ID.String()+"/share", nil, ""); rw.Code != http.StatusServiceUnavailable || !strings.Contains(rw.Body.String(), codeCommunityOff) {
		t.Fatalf("disabled share = %d %s, want 503 community_disabled", rw.Code, rw.Body)
	}

	var gotBase, gotQuery string
	rateLimitNext := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/hud-themes":
			gotBase = r.URL.Query().Get("base")
			gotQuery = r.URL.Query().Get("q")
			writeJSON(w, http.StatusOK, community.HUDThemeGalleryResponse{
				Themes: []community.CommunityHUDTheme{{
					ID: "00000000-0000-4000-8000-000000000101", Slug: "hielo-nordico", Base: "arena", Name: "Hielo Nórdico",
					Author: "ClipHub", Description: "Azul glacial", CT: "7EE8FA", T: "FF7A59", Background: "0D1724", Status: community.HUDThemeStatusCurated,
				}},
				Total: 1, Page: 1, Pages: 1,
			})
		case r.Method == http.MethodPost && r.URL.Path == "/v1/hud-themes":
			if rateLimitNext {
				writeError(w, http.StatusTooManyRequests, "too many requests")
				return
			}
			var sub community.HUDThemeSubmission
			if err := json.NewDecoder(r.Body).Decode(&sub); err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			writeJSON(w, http.StatusCreated, community.CommunityHUDTheme{
				ID: "11111111-1111-4111-8111-111111111111", Slug: "mi-apex-11111111", Base: sub.Base, Name: sub.Name,
				Author: sub.Author, Description: sub.Description, CT: sub.CT, T: sub.T, Background: sub.Background, Status: community.HUDThemeStatusPending,
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	client, err := community.NewClient(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	env.h.references.community.Client = client

	var gallery hudThemeGalleryBody
	env.json(http.MethodGet, "/api/full-demo/hud-themes/gallery?base=arena&q=Hielo", nil, http.StatusOK, &gallery)
	if gallery.Status != hudGalleryOK || gotBase != "arena" || gotQuery != "Hielo" || len(gallery.Themes) != 1 {
		t.Fatalf("gallery = %+v (base=%q q=%q)", gallery, gotBase, gotQuery)
	}

	var shared community.CommunityHUDTheme
	env.json(http.MethodPost, "/api/full-demo/hud-themes/"+created.ID.String()+"/share", map[string]any{
		"author":      "Tester",
		"description": "Tema limpio",
	}, http.StatusCreated, &shared)
	if shared.Status != community.HUDThemeStatusPending || shared.Author != "Tester" || shared.Name != "Mi Apex" {
		t.Fatalf("shared = %+v", shared)
	}

	rateLimitNext = true
	if rw := env.do(http.MethodPost, "/api/full-demo/hud-themes/"+created.ID.String()+"/share", nil, ""); rw.Code != http.StatusTooManyRequests {
		t.Fatalf("rate limited share = %d, want 429", rw.Code)
	}

	srv.Close()
	var unavailable hudThemeGalleryBody
	env.json(http.MethodGet, "/api/full-demo/hud-themes/gallery", nil, http.StatusOK, &unavailable)
	if unavailable.Status != hudGalleryUnavailable || len(unavailable.Themes) != 0 {
		t.Fatalf("unavailable gallery = %+v", unavailable)
	}
	if rw := env.do(http.MethodPost, "/api/full-demo/hud-themes/"+created.ID.String()+"/share", nil, ""); rw.Code != http.StatusBadGateway {
		t.Fatalf("unavailable share = %d, want 502", rw.Code)
	}
}
