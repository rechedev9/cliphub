package playercard

import (
	"bytes"
	"context"
	"image"
	"image/png"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/htmlstill"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

func ptr[T any](v T) *T { return &v }

func fullCard() Card {
	return Card{
		SteamID64: "76561198000000001", Name: "<b>donk</b>", Team: "Spirit", Role: "entry", Map: "de_mirage",
		Result: &Result{Own: 13, Rival: 7}, Rounds: 20, Kills: 24, Deaths: 10,
		Rating: ptr(1.62), ADR: ptr(112.4), KAST: ptr(80.0), HSPct: ptr(54.2), OpeningKills: ptr(6), UtilityDamage: ptr(214),
		BestRound: &BestRound{Round: 14, Delta: 0.34, Kind: "kill"},
		FACEIT:    &FACEIT{Level: 10, ELO: 3120},
	}
}

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewNRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// visibleText strips the markup so assertions read what the card shows, in order.
func visibleText(page []byte) string {
	body := string(page)
	body = body[strings.Index(body, "<body"):]
	text := regexp.MustCompile(`<[^>]*>`).ReplaceAllString(body, " ")
	return strings.Join(strings.Fields(text), " ")
}

func render(t *testing.T, template string, card Card, img []byte) (string, string) {
	t.Helper()
	page, err := HTML(Page{Template: template, Card: card, Image: img})
	if err != nil {
		t.Fatal(err)
	}
	html := string(page)
	if strings.Contains(html, "<canvas") || strings.Contains(html, "http://") || strings.Contains(html, "https://") {
		t.Fatalf("%s reaches the network or draws on a canvas", template)
	}
	return html, visibleText(page)
}

func TestCartaShowsRatingRoleAndSixStatsOfTheMatch(t *testing.T) {
	html, text := render(t, "carta", fullCard(), pngBytes(t))
	want := "1.62 RATING CLIPHUB ENTRY &lt;b&gt;donk&lt;/b&gt; Spirit NIVEL 10 3120 ELO K/D 2.40 ADR 112.4 KAST 80% HS 54% ENTRADAS 6 UTILIDAD 214"
	if text != want {
		t.Fatalf("carta reads\n%q\nwant\n%q", text, want)
	}
	if !strings.Contains(html, `src="data:image/png;base64,`) {
		t.Fatal("carta lost the player's image")
	}
}

func TestFichaShowsThePhotoNameTeamAndThreeFigures(t *testing.T) {
	_, text := render(t, "ficha", fullCard(), pngBytes(t))
	if want := "&lt;b&gt;donk&lt;/b&gt; Spirit ENTRY NIVEL 10 3120 ELO RATING CLIPHUB 1.62 K/D 2.40 ADR 112.4"; text != want {
		t.Fatalf("ficha reads\n%q\nwant\n%q", text, want)
	}
}

func TestMVPShowsTheResultAndTheBestFigure(t *testing.T) {
	_, text := render(t, "mvp", fullCard(), pngBytes(t))
	// Six entries in 20 rounds is three times the reference rate, the largest lead of the card.
	if want := "MVP VICTORIA 13-7 MIRAGE &lt;b&gt;donk&lt;/b&gt; Spirit NIVEL 10 3120 ELO 6 ENTRADAS"; text != want {
		t.Fatalf("mvp reads\n%q\nwant\n%q", text, want)
	}
}

func TestCardsWithoutFACEITLeaveTheBadgeOut(t *testing.T) {
	card := fullCard()
	card.FACEIT = nil
	for _, id := range []string{"carta", "ficha", "mvp"} {
		if _, text := render(t, id, card, pngBytes(t)); strings.Contains(text, "NIVEL") || strings.Contains(text, "ELO") {
			t.Fatalf("%s shows a FACEIT badge without FACEIT data: %q", id, text)
		}
	}
}

func TestCardsWithoutImageShowTheInitials(t *testing.T) {
	card := fullCard()
	card.Name = "Fallen Angel"
	for _, id := range []string{"carta", "ficha", "mvp"} {
		html, text := render(t, id, card, nil)
		if strings.Contains(html, "<img") || !strings.Contains(text, "FA") {
			t.Fatalf("%s without image should show the initials FA: %q", id, text)
		}
	}
	if _, text := render(t, "carta", card, []byte("not an image")); !strings.Contains(text, "FA") {
		t.Fatal("an unreadable image should fall back to the initials")
	}
}

func TestCardsLeaveOutTheFiguresTheDemoLacks(t *testing.T) {
	card := Card{Name: "solo", Kills: 3, Deaths: 0, Result: &Result{Own: 9, Rival: 13}}
	_, carta := render(t, "carta", card, nil)
	if want := "SO solo K/D 3.00"; carta != want {
		t.Fatalf("carta reads %q, want %q", carta, want)
	}
	_, mvp := render(t, "mvp", card, nil)
	if want := "MVP DERROTA 9-13 SO solo 3.00 K/D"; mvp != want {
		t.Fatalf("mvp reads %q, want %q", mvp, want)
	}
}

func TestUnknownTemplateIsRefused(t *testing.T) {
	if _, err := HTML(Page{Template: "fifa", Card: fullCard()}); err == nil {
		t.Fatal("rendered a template the catalog does not have")
	}
}

func TestEnglishCardsLeaveNoSpanishText(t *testing.T) {
	want := map[string]string{
		"carta": "1.62 CLIPHUB RATING ENTRY &lt;b&gt;donk&lt;/b&gt; Spirit LEVEL 10 3120 ELO K/D 2.40 ADR 112.4 KAST 80% HS 54% ENTRIES 6 UTILITY 214",
		"ficha": "&lt;b&gt;donk&lt;/b&gt; Spirit ENTRY LEVEL 10 3120 ELO CLIPHUB RATING 1.62 K/D 2.40 ADR 112.4",
		"mvp":   "MVP WIN 13-7 MIRAGE &lt;b&gt;donk&lt;/b&gt; Spirit LEVEL 10 3120 ELO 6 ENTRIES",
	}
	for id, text := range want {
		page, err := HTML(Page{Template: id, Card: fullCard(), Image: pngBytes(t), Language: overlaylang.English})
		if err != nil {
			t.Fatal(err)
		}
		if got := visibleText(page); got != text {
			t.Errorf("%s reads\n%q\nwant\n%q", id, got, text)
		}
		if !strings.Contains(string(page), `<html lang="en">`) {
			t.Errorf("%s page is not marked English", id)
		}
	}
	support := fullCard()
	support.Role, support.Result = "support", &Result{Own: 12, Rival: 12}
	for id, want := range map[string]string{"ficha": "SUPPORT", "mvp": "DRAW 12-12"} {
		page, err := HTML(Page{Template: id, Card: support, Language: overlaylang.English})
		if err != nil {
			t.Fatal(err)
		}
		if got := visibleText(page); !strings.Contains(got, want) {
			t.Errorf("%s reads %q, want %q", id, got, want)
		}
	}
}

func TestResumenShowsMatchScoreOpeningsUtilityBestRoundAndBrandKit(t *testing.T) {
	logo := pngBytes(t)
	page, err := HTML(Page{
		Template: "resumen",
		Card:     fullCard(),
		Image:    pngBytes(t),
		Brand:    &Brand{ChannelName: "MiCanalCS", Logo: logo},
	})
	if err != nil {
		t.Fatal(err)
	}
	html := string(page)
	text := visibleText(page)
	want := "VICTORIA 13-7 MIRAGE &lt;b&gt;donk&lt;/b&gt; Spirit ENTRY NIVEL 10 3120 ELO 1.62 RATING CLIPHUB K/D 2.40 ADR 112.4 KAST 80% HS 54% ENTRADAS 6 UTILIDAD 214 MEJOR RONDA R14 (&#43;34%) MiCanalCS SocialPro Studio"
	if text != want {
		t.Fatalf("resumen reads\n%q\nwant\n%q", text, want)
	}
	if !strings.Contains(html, `class="brand-logo"`) {
		t.Fatal("resumen lost brand kit logo")
	}
	enPage, err := HTML(Page{
		Template: "resumen",
		Card:     fullCard(),
		Language: overlaylang.English,
		Size:     htmlstill.SocialPortrait,
	})
	if err != nil {
		t.Fatal(err)
	}
	enHTML := string(enPage)
	if !strings.Contains(enHTML, "width:1080px;height:1350px") || !strings.Contains(enHTML, `class="size-social-4x5"`) {
		t.Fatal("resumen did not render 1080x1350 social-4x5 frame")
	}
	enText := visibleText(enPage)
	for _, token := range []string{"WIN 13-7", "ENTRIES 6", "UTILITY 214", "BEST ROUND R14 (&#43;34%)", "SocialPro Studio"} {
		if !strings.Contains(enText, token) {
			t.Errorf("english resumen missing %q in %q", token, enText)
		}
	}
	squarePage, err := HTML(Page{Template: "resumen", Card: fullCard(), Size: htmlstill.Square})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(squarePage), "width:1080px;height:1080px") || !strings.Contains(string(squarePage), `class="size-square"`) {
		t.Fatal("resumen did not render 1080x1080 square frame")
	}
}

func TestParseSizeValidatesSupportedViewports(t *testing.T) {
	for raw, want := range map[string]htmlstill.Size{
		"":           htmlstill.Portrait,
		"portrait":   htmlstill.Portrait,
		"social-4x5": htmlstill.SocialPortrait,
		"square":     htmlstill.Square,
	} {
		_, got, err := ParseSize(raw)
		if err != nil || got != want {
			t.Fatalf("ParseSize(%q) = %+v, %v; want %+v", raw, got, err, want)
		}
	}
	if _, _, err := ParseSize("landscape"); err == nil {
		t.Fatal("ParseSize accepted unsupported size")
	}
}

func TestGatherLibraryBuildsCardWithoutAJob(t *testing.T) {
	steamID := "76561198000000001"
	rivalID := "76561198000000002"
	actorSlot := uint8(0)
	targetSlot := uint8(1)
	match := library.Match{
		ID:       uuid.New(),
		DemoID:   uuid.New(),
		Map:      "de_inferno",
		PlayedAt: time.Now(),
		Teams: []library.MatchTeam{
			{Key: "ct-start", StartSide: "CT", ClanName: "Vitality", Score: 13},
			{Key: "t-start", StartSide: "T", ClanName: "MOUZ", Score: 9},
		},
	}
	doc := tacticalplan.Document{
		Demo:           tacticalplan.Demo{Map: "de_inferno", MaxRounds: 24},
		UtilityEffects: true,
		Players: []tacticalplan.Player{
			{Slot: 0, SteamID64: steamID, Name: "ZywOo", TeamKey: "ct-start", StartSide: tacticalplan.SideCT},
			{Slot: 1, SteamID64: rivalID, Name: "torzsi", TeamKey: "t-start", StartSide: tacticalplan.SideT},
		},
		Rounds: []tacticalplan.Round{
			{
				Number: 1,
				Winner: tacticalplan.SideCT,
				Players: []tacticalplan.PlayerRound{
					{Slot: 0, Side: tacticalplan.SideCT, Kills: 2, Deaths: 0, Assists: 1, Damage: 180, Survived: true, OpeningKill: true},
					{Slot: 1, Side: tacticalplan.SideT, Kills: 0, Deaths: 1, OpeningDeath: true},
				},
				Events: []tacticalplan.Event{
					{Tick: 100, Kind: tacticalplan.EventKill, ActorSlot: &actorSlot, TargetSlot: &targetSlot, Headshot: true},
					{Tick: 120, Kind: tacticalplan.EventKill, ActorSlot: &actorSlot, TargetSlot: &targetSlot, Headshot: false},
					{Tick: 140, Kind: tacticalplan.EventHE, ActorSlot: &actorSlot, Effect: &tacticalplan.UtilityEffect{EnemyDamage: 48}},
				},
			},
		},
	}
	facts, err := GatherLibrary(context.Background(), Sources{}, match, doc, steamID)
	if err != nil {
		t.Fatal(err)
	}
	c := facts.Card
	if c.Name != "ZywOo" || c.Team != "Vitality" || c.Map != "de_inferno" {
		t.Fatalf("unexpected identity: %+v", c)
	}
	if c.Result == nil || c.Result.Own != 13 || c.Result.Rival != 9 {
		t.Fatalf("unexpected result: %+v", c.Result)
	}
	if c.OpeningKills == nil || *c.OpeningKills != 1 {
		t.Fatalf("unexpected openings: %v", c.OpeningKills)
	}
	if c.UtilityDamage == nil || *c.UtilityDamage != 48 {
		t.Fatalf("unexpected utility damage: %v", c.UtilityDamage)
	}
	if c.HSPct == nil || *c.HSPct != 50 {
		t.Fatalf("unexpected HS%%: %v", c.HSPct)
	}
	if c.BestRound == nil || c.BestRound.Round != 1 || c.BestRound.Delta <= 0 {
		t.Fatalf("unexpected best round: %+v", c.BestRound)
	}
}
