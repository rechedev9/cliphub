package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/community"
)

func doWithAuth(t *testing.T, h http.Handler, method, path, token string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var reader *bytes.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		reader = bytes.NewReader(b)
	} else {
		reader = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reader)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestCuratedHUDThemesSeedIsIdempotentAndFilterable(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "community.db")
	s1, err := openStore(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_ = s1.Close()
	s2, err := openStore(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s2.Close() })
	h := newAPI(s2).routes()

	rec := do(t, h, http.MethodGet, "/v1/hud-themes", nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /v1/hud-themes = %d %s", rec.Code, rec.Body)
	}
	var gallery community.HUDThemeGalleryResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &gallery); err != nil {
		t.Fatal(err)
	}
	if gallery.Total != len(curatedHUDThemeSeeds) || len(gallery.Themes) != len(curatedHUDThemeSeeds) {
		t.Fatalf("curated themes = %d, want %d", len(gallery.Themes), len(curatedHUDThemeSeeds))
	}

	filtered := do(t, h, http.MethodGet, "/v1/hud-themes?base=arena", nil)
	if filtered.Code != http.StatusOK {
		t.Fatalf("GET /v1/hud-themes?base=arena = %d", filtered.Code)
	}
	var arenaOnly community.HUDThemeGalleryResponse
	if err := json.Unmarshal(filtered.Body.Bytes(), &arenaOnly); err != nil {
		t.Fatal(err)
	}
	if arenaOnly.Total != 1 || arenaOnly.Themes[0].Base != "arena" {
		t.Fatalf("filtered arena = %+v", arenaOnly)
	}

	if bad := do(t, h, http.MethodGet, "/v1/hud-themes?base=unknown", nil); bad.Code != http.StatusBadRequest {
		t.Fatalf("unknown base = %d, want 400", bad.Code)
	}
}

func TestHUDThemeSubmissionModerationAndAuthFlow(t *testing.T) {
	a, h := testAPI(t)

	if rec := doWithAuth(t, h, http.MethodGet, "/v1/hud-themes/pending", "any", nil); rec.Code != http.StatusServiceUnavailable {
		t.Fatalf("unconfigured admin token = %d, want 503", rec.Code)
	}

	a.adminToken = "super-secret-community-moderation-token"

	for _, bad := range []map[string]any{
		{"base": "unknown", "name": "Mal", "ct": "112233", "t": "445566", "background": "000000"},
		{"base": "arena", "name": "", "ct": "112233", "t": "445566", "background": "000000"},
		{"base": "arena", "name": "Mal", "ct": "zzzzzz", "t": "445566", "background": "000000"},
		{"base": "arena", "name": "Mal", "ct": "112233", "t": "445566", "background": "000000", "radius": 20},
		{"base": "arena", "name": "Extra", "ct": "112233", "t": "445566", "background": "000000", "status": "approved"},
	} {
		if rec := do(t, h, http.MethodPost, "/v1/hud-themes", bad); rec.Code != http.StatusBadRequest {
			t.Fatalf("invalid submission %+v = %d, want 400", bad, rec.Code)
		}
	}

	subRec := do(t, h, http.MethodPost, "/v1/hud-themes", map[string]any{
		"base":        "prism",
		"name":        "  Solaris Pro  ",
		"author":      "Tester",
		"description": "Paleta cálida para directos.",
		"ct":          "#38bdf8",
		"t":           "#f59e0b",
		"background":  "#0f172a",
		"radius":      6,
	})
	if subRec.Code != http.StatusCreated {
		t.Fatalf("submit = %d %s", subRec.Code, subRec.Body)
	}
	var submitted community.CommunityHUDTheme
	if err := json.Unmarshal(subRec.Body.Bytes(), &submitted); err != nil {
		t.Fatal(err)
	}
	if submitted.Status != community.HUDThemeStatusPending || submitted.Name != "Solaris Pro" || submitted.CT != "38BDF8" {
		t.Fatalf("submitted = %+v", submitted)
	}

	pubRec := do(t, h, http.MethodGet, "/v1/hud-themes?q=Solaris", nil)
	var pubGallery community.HUDThemeGalleryResponse
	if err := json.Unmarshal(pubRec.Body.Bytes(), &pubGallery); err != nil {
		t.Fatal(err)
	}
	if pubGallery.Total != 0 {
		t.Fatalf("pending theme leaked into public gallery: %+v", pubGallery)
	}

	if rec := do(t, h, http.MethodGet, "/v1/hud-themes/pending", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("pending without auth = %d, want 401", rec.Code)
	}
	if rec := doWithAuth(t, h, http.MethodGet, "/v1/hud-themes/pending", "wrong-token", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("pending with wrong token = %d, want 401", rec.Code)
	}
	if rec := doWithAuth(t, h, http.MethodPost, "/v1/hud-themes/"+submitted.ID+"/moderate", "wrong-token", map[string]string{"action": "approve"}); rec.Code != http.StatusUnauthorized {
		t.Fatalf("moderate with wrong token = %d, want 401", rec.Code)
	}

	pendRec := doWithAuth(t, h, http.MethodGet, "/v1/hud-themes/pending", a.adminToken, nil)
	if pendRec.Code != http.StatusOK {
		t.Fatalf("pending = %d %s", pendRec.Code, pendRec.Body)
	}
	var pendGallery community.HUDThemeGalleryResponse
	if err := json.Unmarshal(pendRec.Body.Bytes(), &pendGallery); err != nil {
		t.Fatal(err)
	}
	if pendGallery.Total != 1 || pendGallery.Themes[0].ID != submitted.ID {
		t.Fatalf("pending list = %+v", pendGallery)
	}

	approveRec := doWithAuth(t, h, http.MethodPost, "/v1/hud-themes/"+submitted.ID+"/moderate", a.adminToken, map[string]string{"action": "approve"})
	if approveRec.Code != http.StatusOK {
		t.Fatalf("approve = %d %s", approveRec.Code, approveRec.Body)
	}
	var approved community.CommunityHUDTheme
	if err := json.Unmarshal(approveRec.Body.Bytes(), &approved); err != nil {
		t.Fatal(err)
	}
	if approved.Status != community.HUDThemeStatusApproved || approved.ApprovedAt == "" {
		t.Fatalf("approved = %+v", approved)
	}

	pubAfterApprove := do(t, h, http.MethodGet, "/v1/hud-themes?q=Solaris", nil)
	if err := json.Unmarshal(pubAfterApprove.Body.Bytes(), &pubGallery); err != nil {
		t.Fatal(err)
	}
	if pubGallery.Total != 1 || pubGallery.Themes[0].ID != submitted.ID {
		t.Fatalf("approved theme missing from public gallery: %+v", pubGallery)
	}

	rejectSubRec := do(t, h, http.MethodPost, "/v1/hud-themes", map[string]any{
		"base":       "arena",
		"name":       "Rechazado",
		"ct":         "111111",
		"t":          "222222",
		"background": "333333",
	})
	if rejectSubRec.Code != http.StatusCreated {
		t.Fatalf("second submit = %d %s", rejectSubRec.Code, rejectSubRec.Body)
	}
	var toReject community.CommunityHUDTheme
	if err := json.Unmarshal(rejectSubRec.Body.Bytes(), &toReject); err != nil {
		t.Fatal(err)
	}

	rejectRec := doWithAuth(t, h, http.MethodPost, "/v1/hud-themes/"+toReject.ID+"/moderate", a.adminToken, map[string]string{"action": "reject"})
	if rejectRec.Code != http.StatusOK {
		t.Fatalf("reject = %d %s", rejectRec.Code, rejectRec.Body)
	}

	pubAfterReject := do(t, h, http.MethodGet, "/v1/hud-themes?q=Rechazado", nil)
	if err := json.Unmarshal(pubAfterReject.Body.Bytes(), &pubGallery); err != nil {
		t.Fatal(err)
	}
	if pubGallery.Total != 0 {
		t.Fatalf("rejected theme leaked into public gallery: %+v", pubGallery)
	}

	pendAfterMod := doWithAuth(t, h, http.MethodGet, "/v1/hud-themes/pending", a.adminToken, nil)
	if err := json.Unmarshal(pendAfterMod.Body.Bytes(), &pendGallery); err != nil {
		t.Fatal(err)
	}
	if pendGallery.Total != 0 {
		t.Fatalf("pending list not empty after moderation: %+v", pendGallery)
	}

	a.hudLimiter.seen = map[string]*ipWindow{}
	for range hudSubmissionsPerHour {
		if rec := do(t, h, http.MethodPost, "/v1/hud-themes", map[string]any{
			"base": "arena", "name": "Burst", "ct": "111111", "t": "222222", "background": "333333",
		}); rec.Code != http.StatusCreated {
			t.Fatalf("burst submit = %d", rec.Code)
		}
	}
	if limited := do(t, h, http.MethodPost, "/v1/hud-themes", map[string]any{
		"base": "arena", "name": "Over", "ct": "111111", "t": "222222", "background": "333333",
	}); limited.Code != http.StatusTooManyRequests {
		t.Fatalf("rate limit = %d, want 429", limited.Code)
	}

	oversized := map[string]any{
		"base":        "arena",
		"name":        "Big",
		"description": strings.Repeat("x", community.MaxHUDThemeSubmitBytes),
		"ct":          "111111",
		"t":           "222222",
		"background":  "333333",
	}
	a.hudLimiter.seen = map[string]*ipWindow{}
	if rec := do(t, h, http.MethodPost, "/v1/hud-themes", oversized); rec.Code != http.StatusBadRequest {
		t.Fatalf("oversized body = %d, want 400", rec.Code)
	}
}
