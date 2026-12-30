package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
	"github.com/rechedev9/cliphub/internal/demozstd"
	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/steamresolve"
)

const (
	autopilotFirstWait        = 15 * time.Second
	autopilotMaxSteamSeed     = 10
	autopilotMaxFaceitMatches = 5
	faceitDemoNotInDownloads  = "faceit_demo_not_in_downloads"
)

type AutopilotRepository interface {
	UpsertDiscovered(ctx context.Context, match autopilot.Match) (autopilot.Match, bool, error)
	GetAutopilotMatch(ctx context.Context, id uuid.UUID) (autopilot.Match, error)
	ListAutopilotMatches(ctx context.Context, filter autopilot.ListFilter) ([]autopilot.Match, error)
	UpdateAutopilotMatch(ctx context.Context, id uuid.UUID, patch autopilot.Patch) (autopilot.Match, error)
}

func WithAutopilot(repo AutopilotRepository, settings *autopilot.SettingsStore) Option {
	return func(h *Handlers) {
		h.autopilotRepo = repo
		h.autopilotSettings = settings
	}
}

func (h *Handlers) autopilotReady(w http.ResponseWriter) bool {
	if h.autopilotRepo == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "autopilot is not available")
		return false
	}
	return true
}

func (h *Handlers) StartAutopilot(ctx context.Context) {
	if h.autopilotRepo == nil {
		return
	}
	wake := make(chan struct{}, 1)
	h.autopilotWake = wake
	go h.runAutopilotLoop(ctx, wake)
}

func (h *Handlers) wakeAutopilot() {
	if h.autopilotWake == nil {
		return
	}
	select {
	case h.autopilotWake <- struct{}{}:
	default:
	}
}

func (h *Handlers) runAutopilotLoop(ctx context.Context, wake <-chan struct{}) {
	wait := autopilotFirstWait
	for {
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-wake:
			timer.Stop()
		case <-timer.C:
		}
		settings := h.loadAutopilotSettings()
		wait = time.Duration(settings.ScanIntervalMinutes) * time.Minute
		if !settings.Enabled {
			continue
		}
		if res, err := h.scanAutopilot(ctx); err != nil && ctx.Err() == nil {
			log.Printf("httpapi: autopilot scan: %v", err)
		} else if res.NewCount > 0 {
			log.Printf("httpapi: autopilot discovered %d new matches", res.NewCount)
		}
	}
}

func (h *Handlers) loadAutopilotSettings() autopilot.Settings {
	if h.autopilotSettings == nil {
		return autopilot.DefaultSettings()
	}
	settings, err := h.autopilotSettings.Load()
	if err != nil {
		return autopilot.DefaultSettings()
	}
	return settings
}

type autopilotMatchView struct {
	autopilot.Match
	JobStatus        string           `json:"job_status,omitempty"`
	JobFailureReason string           `json:"job_failure_reason,omitempty"`
	ProposedMoments  []moments.Moment `json:"proposed_moments,omitempty"`
}

func (h *Handlers) ListAutopilotMatches(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	q := r.URL.Query()
	filter := autopilot.ListFilter{
		Status: strings.TrimSpace(q.Get("status")),
	}
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 || parsed > autopilot.MaxListLimit {
			writeError(w, http.StatusBadRequest, "limit must be an integer between 1 and 200")
			return
		}
		filter.Limit = parsed
	}
	rows, err := h.autopilotRepo.ListAutopilotMatches(r.Context(), filter)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	items := make([]autopilotMatchView, 0, len(rows))
	for _, m := range rows {
		items = append(items, h.buildAutopilotMatchView(r.Context(), m))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"matches":  items,
		"settings": h.loadAutopilotSettings(),
	})
}

func (h *Handlers) buildAutopilotMatchView(ctx context.Context, m autopilot.Match) autopilotMatchView {
	view := autopilotMatchView{Match: m}
	if m.JobID == nil || h.repo == nil {
		return view
	}
	j, err := h.repo.Get(ctx, *m.JobID)
	if err != nil {
		return view
	}
	view.JobStatus = j.Status.String()
	view.JobFailureReason = j.FailureReason
	if j.KillPlan == nil {
		return view
	}
	if j.KillPlan.Demo.Map != "" && m.Map == "" {
		mapName := j.KillPlan.Demo.Map
		if updated, err := h.autopilotRepo.UpdateAutopilotMatch(ctx, m.ID, autopilot.Patch{Map: &mapName}); err == nil {
			view.Match = updated
		}
	}
	opts, err := (moments.BatchOptions{}).Normalize()
	if err != nil {
		return view
	}
	ranked, err := h.applyPersonalRanking(ctx, j.ID, moments.Rank(*j.KillPlan))
	if err != nil {
		return view
	}
	picked := moments.PickBatch(ranked, opts)
	view.ProposedMoments = picked
	if m.ProposedSegmentsJSON == "" || m.ProposedSegmentsJSON == "[]" {
		segIDs := make([]string, 0, len(picked))
		for _, p := range picked {
			segIDs = append(segIDs, p.SegmentID)
		}
		if raw, err := json.Marshal(segIDs); err == nil {
			encoded := string(raw)
			if updated, err := h.autopilotRepo.UpdateAutopilotMatch(ctx, m.ID, autopilot.Patch{ProposedSegmentsJSON: &encoded}); err == nil {
				view.Match = updated
			}
		}
	}
	return view
}

func (h *Handlers) GetAutopilotSettings(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	writeJSON(w, http.StatusOK, h.loadAutopilotSettings())
}

func (h *Handlers) PutAutopilotSettings(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	if h.autopilotSettings == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "autopilot settings store is not configured")
		return
	}
	var req autopilot.Settings
	if err := decodeSingleJSONBody(w, r, &req, false); err != nil {
		writeError(w, http.StatusBadRequest, "invalid autopilot settings JSON")
		return
	}
	saved, err := h.autopilotSettings.Save(req)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	h.wakeAutopilot()
	h.publishEvent(events.TopicAutopilot, "settings", "")
	writeJSON(w, http.StatusOK, saved)
}

type autopilotScanResult struct {
	NewCount  int                  `json:"new_count"`
	ScannedAt time.Time            `json:"scanned_at"`
	Warnings  []string             `json:"warnings,omitempty"`
	Matches   []autopilotMatchView `json:"matches"`
}

func (h *Handlers) ScanAutopilotMatches(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	res, err := h.scanAutopilot(r.Context())
	if err != nil {
		internalError(w, "scan autopilot matches", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handlers) scanAutopilot(ctx context.Context) (autopilotScanResult, error) {
	now := time.Now().UTC()
	out := autopilotScanResult{ScannedAt: now}
	newCount, steamWarning, err := h.scanSteamAutopilot(ctx)
	if err != nil {
		return out, err
	}
	out.NewCount += newCount
	if steamWarning != "" {
		out.Warnings = append(out.Warnings, steamWarning)
	}
	faceitNew, faceitWarning, err := h.scanFaceitAutopilot(ctx, now)
	if err != nil {
		return out, err
	}
	out.NewCount += faceitNew
	if faceitWarning != "" {
		out.Warnings = append(out.Warnings, faceitWarning)
	}
	rows, err := h.autopilotRepo.ListAutopilotMatches(ctx, autopilot.ListFilter{})
	if err != nil {
		return out, err
	}
	out.Matches = make([]autopilotMatchView, 0, len(rows))
	for _, m := range rows {
		out.Matches = append(out.Matches, h.buildAutopilotMatchView(ctx, m))
	}
	if out.NewCount > 0 {
		h.publishEvent(events.TopicAutopilot, "discovered", "")
	}
	return out, nil
}

func (h *Handlers) scanSteamAutopilot(ctx context.Context) (int, string, error) {
	if h.steamAccounts == nil {
		return 0, "", nil
	}
	acc, err := h.steamAccounts.Load()
	if err != nil {
		return 0, "steam_account_unreadable", nil
	}
	if !acc.HistoryConfigured() {
		return 0, "", nil
	}
	warning := ""
	toUpsert := make([]steamresolve.StoredMatch, 0, len(acc.Matches))
	if h.steamHistory != nil && acc.KnownCode != "" {
		known, discovered, walkErr := h.steamHistory.Walk(ctx, acc, 0)
		if walkErr != nil {
			if errors.Is(walkErr, steamresolve.ErrNeedKnownCode) {
				warning = steamNeedKnownCode
			} else {
				warning = "steam_history_unavailable"
			}
		} else {
			if len(discovered) > 0 {
				merged := acc.Matches
				for i := len(discovered) - 1; i >= 0; i-- {
					merged = prependStoredMatch(merged, discovered[i])
				}
				_ = h.steamAccounts.ReplaceMatches(known, merged)
				toUpsert = append(toUpsert, discovered...)
			}
		}
	}
	limit := min(len(acc.Matches), autopilotMaxSteamSeed)
	toUpsert = append(toUpsert, acc.Matches[:limit]...)
	newCount := 0
	for _, sm := range toUpsert {
		if sm.MatchID == "" || sm.ShareCode == "" {
			continue
		}
		_, created, err := h.autopilotRepo.UpsertDiscovered(ctx, autopilot.Match{
			Source:       autopilot.SourceSteam,
			ExternalID:   sm.MatchID,
			ShareCode:    sm.ShareCode,
			PlayedAt:     sm.DiscoveredAt,
			DiscoveredAt: sm.DiscoveredAt,
		})
		if err != nil {
			return newCount, warning, err
		}
		if created {
			newCount++
		}
	}
	return newCount, warning, nil
}

func (h *Handlers) scanFaceitAutopilot(ctx context.Context, now time.Time) (int, string, error) {
	if h.faceit == nil || h.faceitFollows == nil {
		return 0, "", nil
	}
	players, err := h.faceitFollows.List()
	if err != nil {
		return 0, "faceit_follows_unreadable", nil
	}
	newCount := 0
	warning := ""
	for _, player := range players {
		recent, err := h.faceit.RecentMatches(ctx, player.ID, autopilotMaxFaceitMatches)
		if err != nil {
			warning = "faceit_unavailable"
			continue
		}
		for _, m := range recent {
			playedAt := m.FinishedAt
			if playedAt.IsZero() {
				playedAt = m.StartedAt
			}
			if playedAt.IsZero() {
				playedAt = now
			}
			mapName := ""
			if m.Stats != nil {
				mapName = m.Stats.Map
			}
			_, created, err := h.autopilotRepo.UpsertDiscovered(ctx, autopilot.Match{
				Source:        autopilot.SourceFaceit,
				ExternalID:    m.ID,
				PlayerName:    player.Nickname,
				Map:           mapName,
				PlayedAt:      playedAt,
				FaceitRoomURL: m.RoomURL,
				DiscoveredAt:  now,
			})
			if err != nil {
				return newCount, warning, err
			}
			if created {
				newCount++
			}
		}
	}
	return newCount, warning, nil
}

func (h *Handlers) DismissAutopilotMatch(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid autopilot match id")
		return
	}
	status := autopilot.StatusDismissed
	updated, err := h.autopilotRepo.UpdateAutopilotMatch(r.Context(), id, autopilot.Patch{Status: &status})
	if errors.Is(err, autopilot.ErrNotFound) {
		writeError(w, http.StatusNotFound, "autopilot match not found")
		return
	}
	if err != nil {
		internalError(w, "dismiss autopilot match", err)
		return
	}
	writeJSON(w, http.StatusOK, h.buildAutopilotMatchView(r.Context(), updated))
}

func (h *Handlers) ImportAutopilotMatch(w http.ResponseWriter, r *http.Request) {
	if !h.autopilotReady(w) {
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid autopilot match id")
		return
	}
	match, err := h.autopilotRepo.GetAutopilotMatch(r.Context(), id)
	if errors.Is(err, autopilot.ErrNotFound) {
		writeError(w, http.StatusNotFound, "autopilot match not found")
		return
	}
	if err != nil {
		internalError(w, "get autopilot match", err)
		return
	}
	if match.Status == autopilot.StatusImported && match.JobID != nil {
		view := h.buildAutopilotMatchView(r.Context(), match)
		writeJSON(w, http.StatusOK, map[string]any{
			"id":     match.JobID.String(),
			"status": view.JobStatus,
			"job_id": match.JobID.String(),
			"match":  view,
		})
		return
	}
	var req struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Guard    string `json:"guard"`
		DemoPath string `json:"demo_path"`
	}
	if r.Body != nil && r.ContentLength != 0 {
		if err := decodeSingleJSONBody(w, r, &req, false); err != nil && !errors.Is(err, io.EOF) {
			writeError(w, http.StatusBadRequest, "invalid autopilot import JSON")
			return
		}
	}

	switch match.Source {
	case autopilot.SourceSteam:
		h.importAutopilotSteam(w, r, match, steamresolve.Session{
			Username: strings.TrimSpace(req.Username),
			Password: strings.TrimSpace(req.Password),
			Guard:    strings.TrimSpace(req.Guard),
		})
	case autopilot.SourceFaceit:
		h.importAutopilotFaceit(w, r, match, strings.TrimSpace(req.DemoPath))
	default:
		writeError(w, http.StatusBadRequest, "unsupported autopilot match source")
	}
}

func (h *Handlers) importAutopilotSteam(w http.ResponseWriter, r *http.Request, match autopilot.Match, reqSession steamresolve.Session) {
	session := h.steamSession(reqSession)
	if !session.Complete() {
		writeCodedError(w, http.StatusConflict, steamCredentialsRequired, "Steam login is required to download this demo")
		return
	}
	created, matchID, ok := h.importSteamShareCode(w, r.Context(), match.ShareCode, session)
	if !ok {
		return
	}
	status := autopilot.StatusImported
	updated, err := h.autopilotRepo.UpdateAutopilotMatch(r.Context(), match.ID, autopilot.Patch{
		Status: &status,
		JobID:  &created.ID,
	})
	if err != nil {
		internalError(w, "update autopilot match after steam import", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":      created.ID,
		"status":  created.Status,
		"job_id":  created.ID,
		"matchId": matchID,
		"match":   h.buildAutopilotMatchView(r.Context(), updated),
	})
}

func (h *Handlers) importAutopilotFaceit(w http.ResponseWriter, r *http.Request, match autopilot.Match, demoPath string) {
	resolvedPath := demoPath
	if resolvedPath != "" {
		if !autopilot.IsValidDemoPath(resolvedPath) {
			writeError(w, http.StatusBadRequest, "demo_path must be an existing .dem or .dem.zst file")
			return
		}
	} else {
		found, ok := autopilot.FindFaceitDemoInDownloads(h.resolvedAutopilotDownloadsDir(), match.ExternalID, match.PlayedAt)
		if !ok {
			writeFaceitDemoNotInDownloads(w, match.FaceitRoomURL)
			return
		}
		resolvedPath = found
	}
	created, ok := h.importFaceitDemoFile(w, r, resolvedPath, match.PlayerName)
	if !ok {
		return
	}
	status := autopilot.StatusImported
	updated, err := h.autopilotRepo.UpdateAutopilotMatch(r.Context(), match.ID, autopilot.Patch{
		Status: &status,
		JobID:  &created.ID,
	})
	if err != nil {
		internalError(w, "update autopilot match after faceit import", err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":     created.ID,
		"status": created.Status,
		"job_id": created.ID,
		"match":  h.buildAutopilotMatchView(r.Context(), updated),
	})
}

func writeFaceitDemoNotInDownloads(w http.ResponseWriter, roomURL string) {
	writeJSON(w, http.StatusConflict, map[string]string{
		"code":     faceitDemoNotInDownloads,
		"error":    "No se encontró la demo en Descargas. Descárgala desde la sala de FACEIT e inténtalo de nuevo.",
		"room_url": roomURL,
	})
}

func (h *Handlers) importFaceitDemoFile(w http.ResponseWriter, r *http.Request, resolvedPath, playerName string) (*job.Job, bool) {
	file, err := os.Open(resolvedPath)
	if err != nil {
		internalError(w, "open faceit demo", err)
		return nil, false
	}
	defer file.Close()

	opened, fileName, err := demozstd.Open(file, sanitizeDemoFileName(filepath.Base(resolvedPath)), maxDemoBytes)
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, codeUnreadableDemo, "could not read demo file")
		return nil, false
	}
	defer opened.Close()

	var header [8]byte
	n, err := io.ReadFull(opened, header[:])
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		log.Printf("httpapi: read faceit demo header: %v", err)
		writeCodedError(w, http.StatusBadRequest, codeUnreadableDemo, "could not read demo file")
		return nil, false
	}
	if rejectDemoHeader(w, header[:n], "faceit") {
		return nil, false
	}
	demo := io.MultiReader(bytes.NewReader(header[:n]), opened)

	targetSteamID := h.faceitAutopilotTargetSteamID(playerName)
	created, err := h.persistAndEnqueueDemo(r.Context(), demo, fileName, targetSteamID, "", rules.Default())
	if errors.Is(err, demozstd.ErrTooLarge) {
		writeDemoTooLarge(w)
		return nil, false
	}
	if errors.Is(err, parser.ErrTruncatedDemo) {
		writeCodedError(w, http.StatusBadRequest, codeTruncatedDemo, "demo file is an incomplete CS2 demo")
		return nil, false
	}
	if err != nil {
		internalError(w, "admit faceit demo", err)
		return nil, false
	}
	h.recordFunnel("funnel.demo_imported")
	return created, true
}

func (h *Handlers) resolvedAutopilotDownloadsDir() string {
	if h.autopilotDownloadsDir != "" {
		return h.autopilotDownloadsDir
	}
	return autopilot.DefaultDownloadsDir()
}

func (h *Handlers) faceitAutopilotTargetSteamID(playerName string) string {
	if h.faceitFollows == nil || strings.TrimSpace(playerName) == "" {
		return ""
	}
	players, err := h.faceitFollows.List()
	if err != nil {
		return ""
	}
	for _, p := range players {
		if strings.EqualFold(p.Nickname, playerName) && p.SteamID64 != "" {
			return p.SteamID64
		}
	}
	return ""
}
