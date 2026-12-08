package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
	"github.com/rechedev9/cliphub/internal/faceit"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/steamgc"
	"github.com/rechedev9/cliphub/internal/steamresolve"
	"github.com/rechedev9/cliphub/internal/store"
)

func TestAutopilotScanDismissImportAndProposedShorts(t *testing.T) {
	t.Setenv("ZV_STEAM_USERNAME", "")
	t.Setenv("ZV_STEAM_PASSWORD", "")
	t.Setenv("ZV_STEAM_GUARD", "")

	faceitServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/players/player-1/history":
			_, _ = w.Write([]byte(`{"items":[{"match_id":"1-abcd1111-2222","finished_at":1767315600,"teams":{"faction1":{"players":[{"player_id":"player-1"}]}},"results":{"winner":"faction1","score":{"faction1":13,"faction2":7}}}]}`))
		case "/players/player-1/games/cs2/stats":
			_, _ = w.Write([]byte(`{"items":[{"stats":{"Match Id":"1-abcd1111-2222","Map":"de_mirage","Result":"1","Kills":"24","Deaths":"12","Assists":"5","ADR":"98"}}]}`))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(faceitServer.Close)

	valveServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(demoMagic)
		_, _ = io.WriteString(w, "payload")
	}))
	t.Cleanup(valveServer.Close)

	faceitClient, err := faceit.New(faceit.Options{APIKey: "test-key", BaseURL: faceitServer.URL, HTTPClient: faceitServer.Client()})
	if err != nil {
		t.Fatal(err)
	}
	followStore, err := faceit.NewFollowStore(filepath.Join(t.TempDir(), "followed.json"), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := followStore.Follow(faceit.Player{
		ID:         "player-1",
		Nickname:   "s1mple",
		SteamID64:  "76561198000000001",
		ProfileURL: "https://www.faceit.com/en/players/s1mple",
	}); err != nil {
		t.Fatal(err)
	}

	steamAccStore, err := steamresolve.NewAccountStore(filepath.Join(t.TempDir(), "steam.json"), time.Now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := steamAccStore.Save(steamresolve.Account{
		SteamID:   "76561198000000009",
		AuthCode:  "AAAA-AAAAA-AAAA",
		APIKey:    "1234567890abcdef",
		KnownCode: "CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK",
		Matches: []steamresolve.StoredMatch{
			{
				ShareCode:    "CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK",
				MatchID:      "3230642215713767580",
				DiscoveredAt: time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC),
			},
		},
	}); err != nil {
		t.Fatal(err)
	}

	apSettings, err := autopilot.NewSettingsStore(filepath.Join(t.TempDir(), "autopilot-settings.json"))
	if err != nil {
		t.Fatal(err)
	}
	downloadsDir := t.TempDir()
	jobRepo := newFakeRepo()
	apRepo := store.NewMemoryAutopilotRepository()

	h := NewHandlers(
		jobRepo,
		newFakeStorage(),
		&fakeQueue{},
		WithFaceit(faceitClient, followStore),
		WithSteamAccount(steamAccStore, nil, steamresolve.NewFetcher(redirectingValveClient(t, valveServer.URL))),
		WithSteamTransportFactory(func(session steamresolve.Session) steamresolve.Transport {
			return stubGC{matches: []steamgc.Match{{
				MatchID: 3230642215713767580,
				DemoURL: "http://replay1.valve.net/730/demo.dem",
			}}}
		}),
		WithAutopilot(apRepo, apSettings),
	)
	h.autopilotDownloadsDir = downloadsDir
	router := Routes(h)

	settingsRW := httptest.NewRecorder()
	router.ServeHTTP(settingsRW, httptest.NewRequest(http.MethodPut, "/api/autopilot/settings", strings.NewReader(`{"enabled":false,"scan_interval_minutes":20}`)))
	if settingsRW.Code != http.StatusOK {
		t.Fatalf("PUT settings status = %d: %s", settingsRW.Code, settingsRW.Body.String())
	}

	scanRW := httptest.NewRecorder()
	router.ServeHTTP(scanRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/scan", nil))
	if scanRW.Code != http.StatusOK {
		t.Fatalf("POST scan status = %d: %s", scanRW.Code, scanRW.Body.String())
	}
	var scanBody struct {
		NewCount int                  `json:"new_count"`
		Matches  []autopilotMatchView `json:"matches"`
	}
	if err := json.Unmarshal(scanRW.Body.Bytes(), &scanBody); err != nil {
		t.Fatal(err)
	}
	if scanBody.NewCount != 2 || len(scanBody.Matches) != 2 {
		t.Fatalf("scanBody = %+v", scanBody)
	}

	var steamID, faceitID string
	for _, m := range scanBody.Matches {
		if m.Source == autopilot.SourceSteam {
			steamID = m.ID.String()
		}
		if m.Source == autopilot.SourceFaceit {
			faceitID = m.ID.String()
		}
	}
	if steamID == "" || faceitID == "" {
		t.Fatalf("expected both steam and faceit matches, got %+v", scanBody.Matches)
	}

	noCredsRW := httptest.NewRecorder()
	router.ServeHTTP(noCredsRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/matches/"+steamID+"/import", strings.NewReader(`{}`)))
	if noCredsRW.Code != http.StatusConflict || !strings.Contains(noCredsRW.Body.String(), steamCredentialsRequired) {
		t.Fatalf("steam import without creds = %d %s", noCredsRW.Code, noCredsRW.Body.String())
	}

	steamImportRW := httptest.NewRecorder()
	router.ServeHTTP(steamImportRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/matches/"+steamID+"/import", strings.NewReader(`{"username":"u","password":"p","guard":"12345"}`)))
	if steamImportRW.Code != http.StatusCreated {
		t.Fatalf("steam import with creds = %d %s", steamImportRW.Code, steamImportRW.Body.String())
	}

	missingFaceitRW := httptest.NewRecorder()
	router.ServeHTTP(missingFaceitRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/matches/"+faceitID+"/import", nil))
	if missingFaceitRW.Code != http.StatusConflict || !strings.Contains(missingFaceitRW.Body.String(), faceitDemoNotInDownloads) || !strings.Contains(missingFaceitRW.Body.String(), "faceit.com") {
		t.Fatalf("faceit import without file = %d %s", missingFaceitRW.Code, missingFaceitRW.Body.String())
	}

	demoFile := filepath.Join(downloadsDir, "1-abcd1111-2222-de_mirage.dem")
	if err := os.WriteFile(demoFile, append(append([]byte{}, demoMagic...), []byte("payload")...), 0o600); err != nil {
		t.Fatal(err)
	}
	faceitImportRW := httptest.NewRecorder()
	router.ServeHTTP(faceitImportRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/matches/"+faceitID+"/import", nil))
	if faceitImportRW.Code != http.StatusCreated {
		t.Fatalf("faceit import with file = %d %s", faceitImportRW.Code, faceitImportRW.Body.String())
	}
	var faceitRes struct {
		JobID string             `json:"job_id"`
		Match autopilotMatchView `json:"match"`
	}
	if err := json.Unmarshal(faceitImportRW.Body.Bytes(), &faceitRes); err != nil {
		t.Fatal(err)
	}
	parsedJobID, err := uuid.Parse(faceitRes.JobID)
	if err != nil {
		t.Fatal(err)
	}

	j, err := jobRepo.Get(context.Background(), parsedJobID)
	if err != nil {
		t.Fatal(err)
	}
	if j.TargetSteamID != "76561198000000001" {
		t.Fatalf("faceit job TargetSteamID = %q, want 76561198000000001", j.TargetSteamID)
	}
	plan := killplan.NewPlan()
	plan.Demo.Map = "de_mirage"
	plan.Demo.Tickrate = 64
	plan.Segments = []killplan.Segment{
		{
			ID:        "seg-1",
			Round:     5,
			TickStart: 1000,
			TickEnd:   1600,
			Kills:     batchKills(3),
		},
	}
	j.KillPlan = &plan
	j.Status = job.StatusParsed
	jobRepo.jobs[parsedJobID] = j

	listRW := httptest.NewRecorder()
	router.ServeHTTP(listRW, httptest.NewRequest(http.MethodGet, "/api/autopilot/matches", nil))
	if listRW.Code != http.StatusOK {
		t.Fatalf("GET matches status = %d: %s", listRW.Code, listRW.Body.String())
	}
	var listBody struct {
		Matches []autopilotMatchView `json:"matches"`
	}
	if err := json.Unmarshal(listRW.Body.Bytes(), &listBody); err != nil {
		t.Fatal(err)
	}
	var foundFaceit *autopilotMatchView
	for i := range listBody.Matches {
		if listBody.Matches[i].ID.String() == faceitID {
			foundFaceit = &listBody.Matches[i]
		}
	}
	if foundFaceit == nil || foundFaceit.JobStatus != job.StatusParsed.String() || len(foundFaceit.ProposedMoments) != 1 {
		t.Fatalf("parsed faceit match view = %+v", foundFaceit)
	}

	dismissRW := httptest.NewRecorder()
	router.ServeHTTP(dismissRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/matches/"+steamID+"/dismiss", nil))
	if dismissRW.Code != http.StatusOK {
		t.Fatalf("dismiss status = %d: %s", dismissRW.Code, dismissRW.Body.String())
	}
	reScanRW := httptest.NewRecorder()
	router.ServeHTTP(reScanRW, httptest.NewRequest(http.MethodPost, "/api/autopilot/scan", nil))
	if reScanRW.Code != http.StatusOK {
		t.Fatalf("re-scan status = %d: %s", reScanRW.Code, reScanRW.Body.String())
	}
	var reScanBody struct {
		NewCount int                  `json:"new_count"`
		Matches  []autopilotMatchView `json:"matches"`
	}
	if err := json.Unmarshal(reScanRW.Body.Bytes(), &reScanBody); err != nil {
		t.Fatal(err)
	}
	if reScanBody.NewCount != 0 {
		t.Fatalf("expected 0 new matches on re-scan, got %d", reScanBody.NewCount)
	}
	for _, m := range reScanBody.Matches {
		if m.ID.String() == steamID && m.Status != autopilot.StatusDismissed {
			t.Fatalf("dismissed match reverted to %q", m.Status)
		}
	}
}
