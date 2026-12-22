package httpapi

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/playercard"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

const cardOverlayRendererFlag = "--cliphub-render-overlay"

func TestMain(m *testing.M) {
	if release := os.Getenv(blockingFFmpegEnv); release != "" {
		blockUntilReleased(release)
	}
	if i := slices.Index(os.Args, cardOverlayRendererFlag); i >= 0 && i+1 < len(os.Args) {
		if err := fakeHTTPAPIOverlayRender(os.Args[i+1]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func fakeHTTPAPIOverlayRender(requestPath string) error {
	raw, err := os.ReadFile(requestPath)
	if err != nil {
		return err
	}
	var req struct {
		HTMLPath   string `json:"html_path"`
		OutputPath string `json:"output_path"`
		Width      int    `json:"width"`
		Height     int    `json:"height"`
	}
	if err := json.Unmarshal(raw, &req); err != nil {
		return err
	}
	if _, err := os.Stat(req.HTMLPath); err != nil {
		return err
	}
	var body bytes.Buffer
	if err := png.Encode(&body, image.NewNRGBA(image.Rect(0, 0, req.Width, req.Height))); err != nil {
		return err
	}
	return os.WriteFile(req.OutputPath, body.Bytes(), 0o600)
}

const cardPlayer = "76561198000000001"

func playerCardJob(t *testing.T, repo *fakeRepo, files *fakeStorage, multi bool) job.Job {
	t.Helper()
	j := job.Job{ID: uuid.New(), TargetSteamID: cardPlayer, Status: job.StatusParsed}
	if multi {
		j.MultiPOV = &job.MultiPOV{SteamIDs: []string{cardPlayer, "76561198000000002"}}
	}
	repo.jobs[j.ID] = j
	roster, err := json.Marshal(parser.RosterResult{
		Players: []parser.PlayerStat{{SteamID64: cardPlayer, Name: "donk", Team: "CT", Kills: 24, Deaths: 10, Rounds: 20, ADR: 112.4, KAST: 80, HSPct: 54}},
		Match:   parser.MatchInfo{Map: "de_mirage", ScoreCT: 13, ScoreT: 7, ClanNameCT: "Spirit"},
	})
	if err != nil {
		t.Fatal(err)
	}
	files.puts[artifacts.RosterKey(j.ID)] = roster
	return j
}

type cardInfo struct {
	Templates []struct{ ID string } `json:"templates"`
	Available bool                  `json:"available"`
	Reason    string                `json:"reason"`
	Player    struct {
		SteamID64 string `json:"steamid64"`
		Name      string `json:"name"`
		Image     string `json:"image"`
	} `json:"player"`
}

func cardRequest(t *testing.T, router http.Handler, method, path string, body []byte, contentType string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	rw := httptest.NewRecorder()
	router.ServeHTTP(rw, req)
	return rw
}

func readCardInfo(t *testing.T, router http.Handler, j job.Job) cardInfo {
	t.Helper()
	rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+j.ID.String()+"/player-card", nil, "")
	if rw.Code != http.StatusOK {
		t.Fatalf("player card info: %d %s", rw.Code, rw.Body)
	}
	var info cardInfo
	if err := json.Unmarshal(rw.Body.Bytes(), &info); err != nil {
		t.Fatal(err)
	}
	return info
}

func imageForm(t *testing.T, data []byte) ([]byte, string) {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreateFormFile("image", "player.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = part.Write(data)
	_ = form.Close()
	return body.Bytes(), form.FormDataContentType()
}

func TestPlayerCardImageIsRememberedForThePlayer(t *testing.T) {
	repo, files := newFakeRepo(), newFakeStorage()
	router := Routes(NewHandlers(repo, files, &fakeQueue{}))
	first, second := playerCardJob(t, repo, files, false), playerCardJob(t, repo, files, false)

	info := readCardInfo(t, router, first)
	if !info.Available || len(info.Templates) != len(playercard.Templates) || info.Player.Name != "donk" || info.Player.SteamID64 != cardPlayer || info.Player.Image != "" {
		t.Fatalf("info before an upload: %+v", info)
	}
	imagePath := "/api/jobs/" + first.ID.String() + "/player-card/image"
	body, contentType := imageForm(t, []byte("not an image"))
	if rw := cardRequest(t, router, http.MethodPost, imagePath, body, contentType); rw.Code != http.StatusBadRequest {
		t.Fatalf("non-image upload = %d %s", rw.Code, rw.Body)
	}
	var portrait bytes.Buffer
	if err := png.Encode(&portrait, image.NewNRGBA(image.Rect(0, 0, 40, 40))); err != nil {
		t.Fatal(err)
	}
	body, contentType = imageForm(t, portrait.Bytes())
	req := httptest.NewRequest(http.MethodPost, imagePath, bytes.NewReader(body))
	req.Header.Set("Content-Type", contentType)
	if !isMultipartUpload(req) {
		t.Fatal("the player image bypasses the upload limiter")
	}
	if rw := cardRequest(t, router, http.MethodPost, imagePath, body, contentType); rw.Code != http.StatusOK {
		t.Fatalf("upload = %d %s", rw.Code, rw.Body)
	}
	if got := readCardInfo(t, router, second).Player.Image; got != "upload" {
		t.Fatalf("another match of the same player shows image %q, want the upload", got)
	}

	for _, template := range []string{"carta", "ficha", "mvp", "resumen"} {
		rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+second.ID.String()+"/player-card/preview?template="+template, nil, "")
		if rw.Code != http.StatusOK || rw.Header().Get("Content-Type") != "image/svg+xml" || rw.Header().Get("Content-Security-Policy") == "" {
			t.Fatalf("%s preview = %d %s", template, rw.Code, rw.Header())
		}
		decoder := xml.NewDecoder(strings.NewReader(rw.Body.String()))
		for {
			if _, err := decoder.Token(); errors.Is(err, io.EOF) {
				break
			} else if err != nil {
				t.Fatalf("%s preview is not an image the browser can parse: %v", template, err)
			}
		}
		for _, want := range []string{"donk", "data:image/png;base64,"} {
			if !strings.Contains(rw.Body.String(), want) {
				t.Errorf("%s preview does not show %q", template, want)
			}
		}
	}
	if rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+second.ID.String()+"/player-card/preview?template=fifa", nil, ""); rw.Code != http.StatusBadRequest {
		t.Fatalf("unknown template preview = %d", rw.Code)
	}

	if rw := cardRequest(t, router, http.MethodDelete, imagePath, nil, ""); rw.Code != http.StatusNoContent {
		t.Fatalf("remove = %d %s", rw.Code, rw.Body)
	}
	if got := readCardInfo(t, router, second).Player.Image; got != "" {
		t.Fatalf("image after removal = %q, want the initials", got)
	}
}

func TestPlayerCardsAreOffForAMultiPlayerShort(t *testing.T) {
	repo, files := newFakeRepo(), newFakeStorage()
	router := Routes(NewHandlers(repo, files, &fakeQueue{}))
	j := playerCardJob(t, repo, files, true)
	info := readCardInfo(t, router, j)
	if info.Available || info.Reason == "" || len(info.Templates) != len(playercard.Templates) {
		t.Fatalf("multi-player info: %+v", info)
	}
	body, contentType := imageForm(t, []byte("x"))
	if rw := cardRequest(t, router, http.MethodPost, "/api/jobs/"+j.ID.String()+"/player-card/image", body, contentType); rw.Code != http.StatusConflict {
		t.Fatalf("multi-player upload = %d, want 409", rw.Code)
	}
}

// Opening the card panel asks for the card info and the three previews at once; the player is gathered
// once for all of them, and a new image shows on the next read.
func TestPlayerCardPanelGathersThePlayerOnce(t *testing.T) {
	repo, files := newFakeRepo(), newFakeStorage()
	router := Routes(NewHandlers(repo, files, &fakeQueue{}))
	j := playerCardJob(t, repo, files, false)
	base := "/api/jobs/" + j.ID.String() + "/player-card"
	var wg sync.WaitGroup
	for _, path := range []string{base, base + "/preview?template=carta", base + "/preview?template=ficha", base + "/preview?template=mvp"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if rw := cardRequest(t, router, http.MethodGet, path, nil, ""); rw.Code != http.StatusOK {
				t.Errorf("%s = %d %s", path, rw.Code, rw.Body)
			}
		}()
	}
	wg.Wait()
	if got := files.openCount(artifacts.RosterKey(j.ID)); got != 1 {
		t.Fatalf("the panel read the roster %d times, want once", got)
	}
	var portrait bytes.Buffer
	if err := png.Encode(&portrait, image.NewNRGBA(image.Rect(0, 0, 40, 40))); err != nil {
		t.Fatal(err)
	}
	body, contentType := imageForm(t, portrait.Bytes())
	if rw := cardRequest(t, router, http.MethodPost, base+"/image", body, contentType); rw.Code != http.StatusOK {
		t.Fatalf("upload = %d %s", rw.Code, rw.Body)
	}
	if got := readCardInfo(t, router, j).Player.Image; got != "upload" {
		t.Fatalf("image after an upload = %q, want the upload", got)
	}
}

func TestPlayerCardPNGExportSupportsSocialSizesAndRendererErrors(t *testing.T) {
	repo, files := newFakeRepo(), newFakeStorage()
	router := Routes(NewHandlers(repo, files, &fakeQueue{}))
	j := playerCardJob(t, repo, files, false)

	t.Setenv("ZV_OVERLAY_RENDERER_PATH", "")
	if rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+j.ID.String()+"/player-card/png", nil, ""); rw.Code != http.StatusServiceUnavailable {
		t.Fatalf("without renderer = %d %s, want 503", rw.Code, rw.Body)
	}

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", self)
	t.Setenv("ZV_OVERLAY_RENDERER_APP", "")

	for size, want := range map[string][2]int{
		"portrait":   {1080, 1920},
		"social-4x5": {1080, 1350},
		"square":     {1080, 1080},
	} {
		rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+j.ID.String()+"/player-card/png?template=resumen&size="+size+"&language=en", nil, "")
		if rw.Code != http.StatusOK || rw.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("%s png = %d %s", size, rw.Code, rw.Body)
		}
		cfg, err := png.DecodeConfig(bytes.NewReader(rw.Body.Bytes()))
		if err != nil {
			t.Fatalf("%s decode png: %v", size, err)
		}
		if cfg.Width != want[0] || cfg.Height != want[1] {
			t.Fatalf("%s dimensions = %dx%d, want %dx%d", size, cfg.Width, cfg.Height, want[0], want[1])
		}
	}

	if rw := cardRequest(t, router, http.MethodGet, "/api/jobs/"+j.ID.String()+"/player-card/png?size=wide", nil, ""); rw.Code != http.StatusBadRequest {
		t.Fatalf("bad size = %d, want 400", rw.Code)
	}
}

func TestLibraryMatchPlayerCardBuildsCardWithoutAJob(t *testing.T) {
	files := newFakeStorage()
	lib := store.NewMemoryLibraryRepository()
	demoID := uuid.New()
	playerID := "76561198000000011"
	rivalID := "76561198000000012"
	actorSlot := uint8(0)
	targetSlot := uint8(1)
	demo := library.Demo{
		ID:       demoID,
		SHA256:   strings.Repeat("a", 64),
		FileName: "match.dem",
		Source:   library.SourceFaceit,
		State:    library.ParseReady,
	}
	if _, err := lib.CreateDemo(t.Context(), &demo); err != nil {
		t.Fatal(err)
	}
	doc := tacticalplan.Document{
		Demo:           tacticalplan.Demo{Map: "de_mirage", MaxRounds: 24},
		UtilityEffects: true,
		Teams: []tacticalplan.Team{
			{Key: "ct-start", Name: "Team A", StartSide: tacticalplan.SideCT, Slots: []uint8{0}, SteamIDs: []string{playerID}},
			{Key: "t-start", Name: "Team B", StartSide: tacticalplan.SideT, Slots: []uint8{1}, SteamIDs: []string{rivalID}},
		},
		Players: []tacticalplan.Player{
			{Slot: 0, SteamID64: playerID, Name: "m0NESY", TeamKey: "ct-start", StartSide: tacticalplan.SideCT},
			{Slot: 1, SteamID64: rivalID, Name: "ropz", TeamKey: "t-start", StartSide: tacticalplan.SideT},
		},
		Rounds: []tacticalplan.Round{
			{
				Number: 1,
				Winner: tacticalplan.SideCT,
				Players: []tacticalplan.PlayerRound{
					{Slot: 0, Side: tacticalplan.SideCT, Kills: 2, Deaths: 0, Damage: 160, Survived: true, OpeningKill: true},
					{Slot: 1, Side: tacticalplan.SideT, Kills: 0, Deaths: 1, OpeningDeath: true},
				},
				Events: []tacticalplan.Event{
					{Tick: 100, Kind: tacticalplan.EventKill, ActorSlot: &actorSlot, TargetSlot: &targetSlot, Headshot: true},
					{Tick: 120, Kind: tacticalplan.EventHE, ActorSlot: &actorSlot, Effect: &tacticalplan.UtilityEffect{EnemyDamage: 65}},
				},
			},
		},
	}
	match, err := lib.SaveAnalysis(t.Context(), library.AnalysisFromDocument(demoID, doc))
	if err != nil {
		t.Fatal(err)
	}
	rawDoc, err := json.Marshal(doc)
	if err != nil {
		t.Fatal(err)
	}
	files.puts[artifacts.LibraryTacticalIndexKey(demoID)] = rawDoc

	router := Routes(NewHandlers(newFakeRepo(), files, &fakeQueue{}, WithLibrary(lib)))
	rw := cardRequest(t, router, http.MethodGet, "/api/library/matches/"+match.ID.String()+"/player-card?size=social-4x5", nil, "")
	if rw.Code != http.StatusOK {
		t.Fatalf("library player card = %d %s", rw.Code, rw.Body)
	}
	var got struct {
		Template   string                `json:"template"`
		Size       string                `json:"size"`
		StudioMark string                `json:"studio_mark"`
		Card       playercard.Card       `json:"card"`
		Players    []libraryPlayerCardOption `json:"players"`
		SVG        string                `json:"svg"`
	}
	if err := json.Unmarshal(rw.Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if got.Template != "resumen" || got.Size != "social-4x5" || got.StudioMark != "ClipHub" {
		t.Fatalf("unexpected metadata: %+v", got)
	}
	if got.Card.SteamID64 != playerID || len(got.Players) != 2 || got.Card.BestRound == nil || got.Card.BestRound.Round != 1 {
		t.Fatalf("unexpected card/players: %+v %+v", got.Card, got.Players)
	}
	if !strings.Contains(got.SVG, "m0NESY") {
		t.Fatal("SVG preview does not contain player name")
	}

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", self)
	t.Setenv("ZV_OVERLAY_RENDERER_APP", "")
	pngRW := cardRequest(t, router, http.MethodGet, "/api/library/matches/"+match.ID.String()+"/player-card/png?steamid="+rivalID+"&size=square", nil, "")
	if pngRW.Code != http.StatusOK || pngRW.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("library png = %d %s", pngRW.Code, pngRW.Body)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(pngRW.Body.Bytes()))
	if err != nil || cfg.Width != 1080 || cfg.Height != 1080 {
		t.Fatalf("library png dimensions = %+v, %v", cfg, err)
	}
}
