package community

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestClientHUDThemesListAndSubmit(t *testing.T) {
	rateLimited := false
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1/hud-themes":
			if r.URL.Query().Get("base") != "arena" || r.URL.Query().Get("q") != "Hielo" || r.URL.Query().Get("page") != "2" {
				t.Errorf("unexpected query: %s", r.URL.RawQuery)
			}
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(HUDThemeGalleryResponse{
				Themes: []CommunityHUDTheme{{
					ID: "00000000-0000-4000-8000-000000000101", Slug: "hielo-nordico", Base: "arena", Name: "Hielo Nórdico",
					CT: "7EE8FA", T: "FF7A59", Background: "0D1724", Status: HUDThemeStatusCurated, CreatedAt: "2026-12-01T00:00:00Z",
				}},
				Total: 1, Page: 2, Pages: 2,
			})
		case r.Method == http.MethodPost && r.URL.Path == "/v1/hud-themes":
			if rateLimited {
				w.WriteHeader(http.StatusTooManyRequests)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(CommunityHUDTheme{
				ID: "11111111-1111-4111-8111-111111111111", Slug: "test-11111111", Base: "prism", Name: "Test",
				CT: "112233", T: "445566", Background: "000000", Status: HUDThemeStatusPending, CreatedAt: "2026-12-01T00:00:00Z",
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	c, err := NewClient(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	res, err := c.ListHUDThemes(context.Background(), "arena", "Hielo", 2, 12)
	if err != nil || len(res.Themes) != 1 || res.Themes[0].Slug != "hielo-nordico" {
		t.Fatalf("ListHUDThemes = %+v, %v", res, err)
	}
	sub, err := CleanHUDThemeSubmission(HUDThemeSubmission{
		Base: "prism", Name: "  Test ", Author: " A\x20", CT: "#112233", T: "445566", Background: "000000",
	}, func(id string) bool { return id == "prism" })
	if err != nil {
		t.Fatal(err)
	}
	created, err := c.SubmitHUDTheme(context.Background(), sub)
	if err != nil || created.Status != HUDThemeStatusPending {
		t.Fatalf("SubmitHUDTheme = %+v, %v", created, err)
	}

	rateLimited = true
	if _, err := c.SubmitHUDTheme(context.Background(), sub); !errors.Is(err, ErrHUDRateLimited) {
		t.Fatalf("rate limit err = %v, want ErrHUDRateLimited", err)
	}
}
