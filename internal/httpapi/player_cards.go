package httpapi

import (
	"context"
	"encoding/base64"
	"fmt"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/faceit"
	"github.com/rechedev9/cliphub/internal/htmlstill"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/playercard"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

const playerCardMissingStats = "Faltan las estadísticas del jugador en esta partida."

type playerCardInfo struct {
	Templates []playercard.Template `json:"templates"`
	Available bool                  `json:"available"`
	Reason    string                `json:"reason,omitempty"`
	Player    *playerCardPlayer     `json:"player,omitempty"`
}

type playerCardPlayer struct {
	SteamID64 string `json:"steamid64"`
	Name      string `json:"name"`
	// Image is where the card's image comes from: "upload", "faceit" or empty for the initials.
	Image string `json:"image"`
}

func (h *Handlers) playerCardSources() playercard.Sources {
	src := playercard.Sources{Files: h.storage, Avatar: func(ctx context.Context, url string) ([]byte, error) {
		return faceit.FetchAvatar(ctx, http.DefaultClient, url)
	}}
	if h.faceit != nil {
		src.FACEIT = h.faceit
	}
	if h.libraryRepo != nil {
		src.Library = h.libraryRepo
	}
	return src
}

// playerCardFacts gathers the job's player once for the card info and the previews of its panel.
func (h *Handlers) playerCardFacts(ctx context.Context, j job.Job) (playercard.Facts, error) {
	key := playerCardKey{job: j.ID, steamID: playercard.Target(j)}
	return h.playerCards.facts(ctx, key, func(ctx context.Context) (playercard.Facts, error) {
		return playercard.Gather(ctx, h.playerCardSources(), key.job, key.steamID)
	})
}

// GetPlayerCard handles GET /api/jobs/{id}/player-card: the card catalog and the player a
// one-player Short of the job shows, or why its Shorts cannot carry a card.
func (h *Handlers) GetPlayerCard(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	info := playerCardInfo{Templates: playercard.Templates, Reason: playercard.Unavailable(j)}
	if info.Reason == "" {
		facts, err := h.playerCardFacts(r.Context(), j)
		if err != nil {
			log.Printf("httpapi: player card of job %s: %v", j.ID, err)
			info.Reason = playerCardMissingStats
		} else {
			info.Available = true
			info.Player = &playerCardPlayer{SteamID64: facts.Card.SteamID64, Name: facts.Card.Name, Image: facts.ImageSource}
		}
	}
	writeJSON(w, http.StatusOK, info)
}

func (h *Handlers) playerCardBrand(ctx context.Context) *playercard.Brand {
	if h.brandKit == nil {
		return nil
	}
	kit, err := h.brandKit.GetBrandKit(ctx)
	if err != nil {
		return nil
	}
	return playercard.LoadBrand(ctx, h.storage, kit)
}

func (h *Handlers) studioCardMark() string {
	if h.brandKit == nil {
		return "ClipHub"
	}
	return "SocialPro Studio"
}

type playerCardRenderParams struct {
	template string
	sizeName string
	size     htmlstill.Size
	language overlaylang.Language
}

func parsePlayerCardRenderParams(r *http.Request, defaultTemplate string) (playerCardRenderParams, string) {
	q := r.URL.Query()
	template := strings.TrimSpace(q.Get("template"))
	if template == "" {
		template = defaultTemplate
	}
	if _, ok := playercard.Lookup(template); !ok {
		return playerCardRenderParams{}, "template must be a player card id from the catalog"
	}
	sizeName, size, err := playercard.ParseSize(q.Get("size"))
	if err != nil {
		return playerCardRenderParams{}, err.Error()
	}
	language, err := overlaylang.Parse(q.Get("language"))
	if err != nil {
		return playerCardRenderParams{}, err.Error()
	}
	return playerCardRenderParams{template: template, sizeName: sizeName, size: size, language: language}, ""
}

// GetPlayerCardPreview handles GET /api/jobs/{id}/player-card/preview?template=&language=: the job's
// card in that template and language as an SVG of the renderer's own page.
func (h *Handlers) GetPlayerCardPreview(w http.ResponseWriter, r *http.Request) {
	params, msg := parsePlayerCardRenderParams(r, "")
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	j, ok := h.cardJob(w, r)
	if !ok {
		return
	}
	facts, err := h.playerCardFacts(r.Context(), j)
	if err != nil {
		log.Printf("httpapi: player card preview of job %s: %v", j.ID, err)
		writeError(w, http.StatusConflict, playerCardMissingStats)
		return
	}
	page, err := playercard.HTML(playercard.Page{
		Template: params.template,
		Card:     facts.Card,
		Image:    facts.Image,
		Language: params.language,
		Size:     params.size,
		Brand:    h.playerCardBrand(r.Context()),
	})
	if err != nil {
		internalError(w, "player card preview", err)
		return
	}
	svg, err := htmlstill.PreviewSVG(page, params.size)
	if err != nil {
		internalError(w, "player card preview", err)
		return
	}
	w.Header().Set("Content-Type", "image/svg+xml")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:")
	_, _ = w.Write(svg)
}

func (h *Handlers) GetPlayerCardPNG(w http.ResponseWriter, r *http.Request) {
	params, msg := parsePlayerCardRenderParams(r, "resumen")
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	j, ok := h.cardJob(w, r)
	if !ok {
		return
	}
	facts, err := h.playerCardFacts(r.Context(), j)
	if err != nil {
		log.Printf("httpapi: player card png of job %s: %v", j.ID, err)
		writeError(w, http.StatusConflict, playerCardMissingStats)
		return
	}
	h.renderPlayerCardPNG(w, playercard.Page{
		Template: params.template,
		Card:     facts.Card,
		Image:    facts.Image,
		Language: params.language,
		Size:     params.size,
		Brand:    h.playerCardBrand(r.Context()),
	}, params.template, params.sizeName)
}

func (h *Handlers) renderPlayerCardPNG(w http.ResponseWriter, page playercard.Page, template, sizeName string) {
	html, err := playercard.HTML(page)
	if err != nil {
		internalError(w, "player card png", err)
		return
	}
	dir, err := os.MkdirTemp("", "cliphub-card-png-*")
	if err != nil {
		internalError(w, "player card png", err)
		return
	}
	defer os.RemoveAll(dir)
	outPath := filepath.Join(dir, "card.png")
	if err := htmlstill.Render(html, outPath, page.Size); err != nil {
		if strings.Contains(err.Error(), "ZV_OVERLAY_RENDERER_PATH") {
			writeCodedError(w, http.StatusServiceUnavailable, "overlay_renderer_unavailable", err.Error())
			return
		}
		internalError(w, "player card png", err)
		return
	}
	data, err := os.ReadFile(outPath)
	if err != nil {
		internalError(w, "player card png", err)
		return
	}
	filename := fmt.Sprintf("tarjeta-%s-%s.png", template, sizeName)
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`"`)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}

type libraryPlayerCardOption struct {
	SteamID64 string  `json:"steamid64"`
	Name      string  `json:"name"`
	Team      string  `json:"team,omitempty"`
	Kills     int     `json:"kills"`
	Deaths    int     `json:"deaths"`
	ADR       float64 `json:"adr"`
	Rating    float64 `json:"rating"`
}

type libraryCardBrand struct {
	ChannelName string `json:"channel_name,omitempty"`
	LogoData    string `json:"logo_data,omitempty"`
}

type libraryPlayerCardResponse struct {
	MatchID    uuid.UUID                 `json:"match_id"`
	Template   string                    `json:"template"`
	Size       string                    `json:"size"`
	Templates  []playercard.Template     `json:"templates"`
	Card       playercard.Card           `json:"card"`
	Players    []libraryPlayerCardOption `json:"players"`
	Image      string                    `json:"image"`
	ImageData  string                    `json:"image_data,omitempty"`
	Brand      *libraryCardBrand         `json:"brand,omitempty"`
	StudioMark string                    `json:"studio_mark"`
	SVG        string                    `json:"svg"`
}

func (h *Handlers) loadLibraryPlayerCardInput(w http.ResponseWriter, r *http.Request) (library.Match, tacticalplan.Document, []libraryPlayerCardOption, string, bool) {
	m, ok := h.loadLibraryMatch(w, r)
	if !ok {
		return library.Match{}, tacticalplan.Document{}, nil, "", false
	}
	doc, err := h.readLibraryDocument(m.DemoID)
	if err != nil {
		if storage.IsNotExist(err) {
			writeCodedError(w, http.StatusConflict, codeTacticalNotReady, "tactical analysis is not ready")
			return library.Match{}, tacticalplan.Document{}, nil, "", false
		}
		internalError(w, "read tactical document", err)
		return library.Match{}, tacticalplan.Document{}, nil, "", false
	}
	players := libraryMatchPlayerOptions(m, doc)
	if len(players) == 0 {
		writeError(w, http.StatusConflict, playerCardMissingStats)
		return library.Match{}, tacticalplan.Document{}, nil, "", false
	}
	steamID := strings.TrimSpace(r.URL.Query().Get("steamid"))
	if steamID == "" {
		steamID = players[0].SteamID64
	} else {
		if !validSteamID(steamID) {
			writeError(w, http.StatusBadRequest, "steamid must be a 64-bit unsigned integer")
			return library.Match{}, tacticalplan.Document{}, nil, "", false
		}
		found := false
		for _, p := range players {
			if p.SteamID64 == steamID {
				found = true
				break
			}
		}
		if !found {
			writeError(w, http.StatusNotFound, "player is not in this match")
			return library.Match{}, tacticalplan.Document{}, nil, "", false
		}
	}
	return m, doc, players, steamID, true
}

func libraryMatchPlayerOptions(m library.Match, doc tacticalplan.Document) []libraryPlayerCardOption {
	teamNames := map[string]string{}
	for _, t := range m.Teams {
		name := t.TeamName
		if name == "" {
			name = t.ClanName
		}
		teamNames[t.Key] = name
	}
	playerTeams := map[string]string{}
	for _, p := range doc.Players {
		playerTeams[p.SteamID64] = teamNames[p.TeamKey]
	}
	docCopy := doc
	docCopy.DropRepeatedUtility()
	report := tacticalplan.Metrics([]tacticalplan.MetricsMatch{{MatchID: m.ID, PlayedAt: m.PlayedAt, Document: docCopy}}, tacticalplan.MetricsOptions{})
	out := make([]libraryPlayerCardOption, 0, len(report.Players))
	for _, p := range report.Players {
		if p.SteamID64 == "" {
			continue
		}
		var adr, rating float64
		if p.Rounds > 0 {
			adr = math.Round(10*float64(p.Box.Damage)/float64(p.Rounds)) / 10
			rating = math.Round(100*tacticalplan.Rating(tacticalplan.RatingLine{
				Rounds: p.Rounds, Kills: p.Kills, Deaths: p.Deaths, Assists: p.Box.Assists,
				Damage: p.Box.Damage, KASTRounds: p.Box.KASTRounds,
			})) / 100
		}
		out = append(out, libraryPlayerCardOption{
			SteamID64: p.SteamID64,
			Name:      p.Name,
			Team:      playerTeams[p.SteamID64],
			Kills:     p.Kills,
			Deaths:    p.Deaths,
			ADR:       adr,
			Rating:    rating,
		})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Rating != out[j].Rating {
			return out[i].Rating > out[j].Rating
		}
		if out[i].ADR != out[j].ADR {
			return out[i].ADR > out[j].ADR
		}
		return out[i].SteamID64 < out[j].SteamID64
	})
	return out
}

func imageDataURL(data []byte) string {
	if len(data) == 0 || len(data) > (10<<20) {
		return ""
	}
	mime := http.DetectContentType(data)
	if mime != "image/png" && mime != "image/jpeg" && mime != "image/webp" && mime != "image/gif" {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func (h *Handlers) GetLibraryMatchPlayerCard(w http.ResponseWriter, r *http.Request) {
	params, msg := parsePlayerCardRenderParams(r, "resumen")
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	m, doc, players, steamID, ok := h.loadLibraryPlayerCardInput(w, r)
	if !ok {
		return
	}
	facts, err := playercard.GatherLibrary(r.Context(), h.playerCardSources(), m, doc, steamID)
	if err != nil {
		log.Printf("httpapi: library player card of match %s: %v", m.ID, err)
		writeError(w, http.StatusConflict, playerCardMissingStats)
		return
	}
	brand := h.playerCardBrand(r.Context())
	mark := h.studioCardMark()
	html, err := playercard.HTML(playercard.Page{
		Template:   params.template,
		Card:       facts.Card,
		Image:      facts.Image,
		Language:   params.language,
		Size:       params.size,
		Brand:      brand,
		StudioMark: mark,
	})
	if err != nil {
		internalError(w, "library player card", err)
		return
	}
	svg, err := htmlstill.PreviewSVG(html, params.size)
	if err != nil {
		internalError(w, "library player card", err)
		return
	}
	resp := libraryPlayerCardResponse{
		MatchID:    m.ID,
		Template:   params.template,
		Size:       params.sizeName,
		Templates:  playercard.Templates,
		Card:       facts.Card,
		Players:    players,
		Image:      facts.ImageSource,
		ImageData:  imageDataURL(facts.Image),
		StudioMark: mark,
		SVG:        string(svg),
	}
	if brand != nil {
		resp.Brand = &libraryCardBrand{
			ChannelName: brand.ChannelName,
			LogoData:    imageDataURL(brand.Logo),
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handlers) GetLibraryMatchPlayerCardPNG(w http.ResponseWriter, r *http.Request) {
	params, msg := parsePlayerCardRenderParams(r, "resumen")
	if msg != "" {
		writeError(w, http.StatusBadRequest, msg)
		return
	}
	m, doc, _, steamID, ok := h.loadLibraryPlayerCardInput(w, r)
	if !ok {
		return
	}
	facts, err := playercard.GatherLibrary(r.Context(), h.playerCardSources(), m, doc, steamID)
	if err != nil {
		log.Printf("httpapi: library player card png of match %s: %v", m.ID, err)
		writeError(w, http.StatusConflict, playerCardMissingStats)
		return
	}
	h.renderPlayerCardPNG(w, playercard.Page{
		Template:   params.template,
		Card:       facts.Card,
		Image:      facts.Image,
		Language:   params.language,
		Size:       params.size,
		Brand:      h.playerCardBrand(r.Context()),
		StudioMark: h.studioCardMark(),
	}, params.template, params.sizeName)
}

// SetPlayerCardImage handles POST /api/jobs/{id}/player-card/image: a PNG or JPEG that every card
// of the job's player shows from now on, in this match and the next ones.
func (h *Handlers) SetPlayerCardImage(w http.ResponseWriter, r *http.Request) {
	j, ok := h.cardJob(w, r)
	if !ok {
		return
	}
	asset, ok := h.storeUploadedImage(w, r)
	if !ok {
		return
	}
	if err := playercard.SaveImage(h.storage, playercard.Target(j), playercard.ImageRef{ID: asset.ID.String(), SHA256: asset.SHA256}); err != nil {
		internalError(w, "save player image", err)
		return
	}
	h.playerCards.forget(playercard.Target(j))
	writeJSON(w, http.StatusOK, map[string]string{"image": playercard.ImageUpload})
}

// DeletePlayerCardImage handles DELETE /api/jobs/{id}/player-card/image: the cards go back to the
// FACEIT avatar or the initials.
func (h *Handlers) DeletePlayerCardImage(w http.ResponseWriter, r *http.Request) {
	j, ok := h.cardJob(w, r)
	if !ok {
		return
	}
	if err := playercard.SaveImage(h.storage, playercard.Target(j), playercard.ImageRef{}); err != nil {
		internalError(w, "remove player image", err)
		return
	}
	h.playerCards.forget(playercard.Target(j))
	w.WriteHeader(http.StatusNoContent)
}

// cardJob loads a job whose Shorts can carry a player card; 409 with the reason otherwise.
func (h *Handlers) cardJob(w http.ResponseWriter, r *http.Request) (job.Job, bool) {
	j, ok := h.loadJob(w, r)
	if !ok {
		return job.Job{}, false
	}
	if reason := playercard.Unavailable(j); reason != "" {
		writeError(w, http.StatusConflict, reason)
		return job.Job{}, false
	}
	return j, true
}
