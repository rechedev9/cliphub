package main

import (
	"bytes"
	"image"
	"image/png"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

func TestHorizontalDraftNamesThePlayerCardsItLeavesOut(t *testing.T) {
	draft := decodeDraft(t, map[string]any{"preset": "gameplay-pov-60", "segment_ids": []string{"seg-001"}, "dropped": []string{"player_cards"},
		"edit": map[string]any{"format": "landscape-16x9", "killEffect": "clean", "transition": "cut"}})
	if out := describeHorizontalDraft("job-1", draft); !strings.Contains(out.Summary, "Cartas de jugador") {
		t.Fatalf("summary %q does not name the player cards", out.Summary)
	}
}

func TestShortOptionsCarryThePlayerCardSlots(t *testing.T) {
	edit, err := resolveEdit(shortChoices{playerCardChoices: playerCardChoices{OpeningCard: " Carta ", EndCard: "mvp", CoverCard: "ficha"}})
	if err != nil {
		t.Fatal(err)
	}
	if edit.OpeningCard != "carta" || edit.EndCard != "mvp" || edit.CoverCard != "ficha" || edit.StatsCard {
		t.Fatalf("slots: %+v", edit)
	}
	summary := describeShortRequest(tuiclient.GenerateRequest{Edit: edit})
	if !strings.Contains(summary, "cartas de jugador: apertura Carta, tarjeta final MVP, portada Ficha") {
		t.Fatalf("the approval summary hides the cards: %s", summary)
	}
	if plain, _ := resolveEdit(shortChoices{}); plain.OpeningCard != "" || plain.EndCard != "" || plain.CoverCard != "" {
		t.Fatalf("a Short has no card by default: %+v", plain)
	}
}

func TestShortOptionsRefuseAPlayerCardOutOfPlace(t *testing.T) {
	on, off := true, false
	for name, c := range map[string]shortChoices{
		"unknown template":    {playerCardChoices: playerCardChoices{OpeningCard: "fifa"}},
		"landscape":           {Format: "landscape-16x9", playerCardChoices: playerCardChoices{EndCard: "carta"}},
		"two closing cards":   {StatsCard: &on, playerCardChoices: playerCardChoices{EndCard: "mvp"}},
		"cover without cover": {Cover: &off, playerCardChoices: playerCardChoices{CoverCard: "ficha"}},
	} {
		if _, err := resolveEdit(c); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
}

func TestExportAndLibraryPlayerCardTools(t *testing.T) {
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, image.NewNRGBA(image.Rect(0, 0, 1080, 1350))); err != nil {
		t.Fatal(err)
	}
	rec := &recorder{seen: map[string]string{}}
	mux := http.NewServeMux()
	matchID := "11111111-1111-4111-8111-111111111111"
	jobID := "22222222-2222-4222-8222-222222222222"
	rec.handle(mux, "GET /api/library/matches/{id}/player-card", `{
		"match_id":"`+matchID+`",
		"template":"resumen",
		"size":"social-4x5",
		"card":{"steamid64":"76561198000000001","name":"donk","map":"de_mirage","kills":24,"deaths":10,"rating":1.62,"best_round":{"round":14,"delta":0.34}},
		"players":[{"steamid64":"76561198000000001","name":"donk","kills":24,"deaths":10,"adr":112.4,"rating":1.62}],
		"image":"initials",
		"studio_mark":"SocialPro Studio"
	}`)
	queries := map[string]string{}
	mux.HandleFunc("GET /api/jobs/{id}/player-card/png", func(w http.ResponseWriter, r *http.Request) {
		queries["job_png"] = r.URL.RawQuery
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(pngBuf.Bytes())
	})
	mux.HandleFunc("GET /api/library/matches/{id}/player-card/png", func(w http.ResponseWriter, r *http.Request) {
		queries["match_png"] = r.URL.RawQuery
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(pngBuf.Bytes())
	})
	cs := serveTools(t, mux, func(server *mcp.Server, s *studio) { registerPlayerCardTools(server, s) })

	var libOut libraryPlayerCardOut
	callTool(t, cs, "get_library_player_card", map[string]any{"match_id": matchID, "size": "social-4x5"}, &libOut)
	if libOut.Card.Name != "donk" || !strings.Contains(libOut.Summary, "mejor ronda R14") {
		t.Fatalf("unexpected library card output: %+v", libOut)
	}
	if q := rec.get("GET /api/library/matches/{id}/player-card"); !strings.Contains(q, "size=social-4x5") || !strings.Contains(q, "template=resumen") {
		t.Fatalf("unexpected library card query: %s", q)
	}

	dir := t.TempDir()
	jobOutPath := filepath.Join(dir, "job-card.png")
	var jobExport exportPlayerCardOut
	callTool(t, cs, "export_player_card", map[string]any{"job_id": jobID, "size": "social-4x5", "path": jobOutPath}, &jobExport)
	if jobExport.Width != 1080 || jobExport.Height != 1350 || jobExport.Bytes != pngBuf.Len() {
		t.Fatalf("unexpected job export: %+v", jobExport)
	}
	if data, err := os.ReadFile(jobOutPath); err != nil || !bytes.Equal(data, pngBuf.Bytes()) {
		t.Fatalf("written PNG mismatch: %v", err)
	}

	matchOutPath := filepath.Join(dir, "match-card.png")
	var matchExport exportPlayerCardOut
	callTool(t, cs, "export_player_card", map[string]any{"match_id": matchID, "steamid": "76561198000000001", "size": "square", "language": "en", "path": matchOutPath}, &matchExport)
	if matchExport.Width != 1080 || matchExport.Height != 1080 {
		t.Fatalf("unexpected match export: %+v", matchExport)
	}
	if q := queries["match_png"]; !strings.Contains(q, "steamid=76561198000000001") || !strings.Contains(q, "language=en") || !strings.Contains(q, "size=square") {
		t.Fatalf("unexpected match png query: %s", q)
	}
}
