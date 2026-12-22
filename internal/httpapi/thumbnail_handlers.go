package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
)

var coverPreviewSem = make(chan struct{}, 3)

type coverCandidateResponse struct {
	Index       int     `json:"index"`
	Tick        int     `json:"tick"`
	TimeSeconds float64 `json:"time_seconds"`
	Weapon      string  `json:"weapon,omitempty"`
	Victim      string  `json:"victim,omitempty"`
	Headshot    bool    `json:"headshot,omitempty"`
	Wallbang    bool    `json:"wallbang,omitempty"`
	ClutchVs    int     `json:"clutch_vs,omitempty"`
	ClutchWon   bool    `json:"clutch_won,omitempty"`
}

type coverCandidatesResponse struct {
	JobID               uuid.UUID                `json:"job_id"`
	Variant             string                   `json:"variant"`
	Name                string                   `json:"name"`
	HasCover            bool                     `json:"has_cover"`
	SelectedIndex       *int                     `json:"selected_index,omitempty"`
	SelectedTimeSeconds *float64                 `json:"selected_time_seconds,omitempty"`
	CoverUpdatedAt      string                   `json:"cover_updated_at,omitempty"`
	Candidates          []coverCandidateResponse `json:"candidates"`
}

type selectRenderCoverRequest struct {
	Name        string   `json:"name"`
	KillIndex   *int     `json:"kill_index,omitempty"`
	TimeSeconds *float64 `json:"time_seconds,omitempty"`
}

func (h *Handlers) resolveFFmpeg() string {
	if strings.TrimSpace(h.streamFFmpeg) != "" {
		return strings.TrimSpace(h.streamFFmpeg)
	}
	return h.fullDemoFFmpeg()
}

func (h *Handlers) resolveRevisionSnapshot(w http.ResponseWriter, r *http.Request) (uuid.UUID, string, renderVariantSnapshot, bool) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return uuid.Nil, "", renderVariantSnapshot{}, false
	}
	variant := chi.URLParam(r, "variant")
	loadout, err := renderplan.LoadoutForVariant(variant)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return uuid.Nil, "", renderVariantSnapshot{}, false
	}
	current, err := h.currentRenderVariantSnapshot(j.ID, variant)
	if err != nil {
		internalError(w, "read render state for cover", err)
		return uuid.Nil, "", renderVariantSnapshot{}, false
	}
	revisionParam := strings.TrimSpace(r.URL.Query().Get("revision"))
	if revisionParam == "" {
		return j.ID, variant, current, true
	}
	revisionID, err := uuid.Parse(revisionParam)
	if err != nil || revisionID == uuid.Nil {
		writeError(w, http.StatusBadRequest, "invalid render revision id")
		return uuid.Nil, "", renderVariantSnapshot{}, false
	}
	revState, err := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID:      j.ID,
		Loadout:    loadout,
		Status:     renderplan.RenderVariantStatusReady,
		RevisionID: revisionID,
	})
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return uuid.Nil, "", renderVariantSnapshot{}, false
	}
	if current.state != nil && current.state.ArtifactPrefix == revState.ArtifactPrefix {
		return j.ID, variant, current, true
	}
	return j.ID, variant, renderVariantSnapshot{jobID: j.ID, variant: variant, state: &revState}, true
}

func (h *Handlers) resolveCoverTarget(w http.ResponseWriter, r *http.Request) (uuid.UUID, string, string, renderVariantSnapshot, bool) {
	id, variant, snapshot, ok := h.resolveRevisionSnapshot(w, r)
	if !ok {
		return uuid.Nil, "", "", renderVariantSnapshot{}, false
	}
	name := chi.URLParam(r, "name")
	if _, err := renderplan.NewRenderVariantArtifactRef(id, variant, renderplan.RenderVariantArtifactCover, name); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return uuid.Nil, "", "", renderVariantSnapshot{}, false
	}
	return id, variant, name, snapshot, true
}

func (h *Handlers) materializeStorageInput(key, ext string) (string, func(), error) {
	if resolver, ok := h.storage.(interface{ ResolvePath(string) (string, error) }); ok {
		exists, err := h.storage.Exists(key)
		if err != nil {
			return "", nil, err
		}
		if !exists {
			return "", nil, os.ErrNotExist
		}
		localPath, err := resolver.ResolvePath(key)
		if err != nil {
			return "", nil, err
		}
		return localPath, func() {}, nil
	}
	rc, err := h.storage.Open(key)
	if err != nil {
		return "", nil, err
	}
	defer rc.Close()
	tmp, err := os.CreateTemp("", "cliphub-storage-*"+ext)
	if err != nil {
		return "", nil, err
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	if _, err := io.Copy(tmp, rc); err != nil {
		_ = tmp.Close()
		cleanup()
		return "", nil, err
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return "", nil, err
	}
	return tmpPath, cleanup, nil
}

func (h *Handlers) loadSnapshotEditManifest(snapshot renderVariantSnapshot) (editor.Manifest, bool, error) {
	manifestKey := ""
	if snapshot.state != nil && snapshot.state.EditManifestKey != "" {
		manifestKey = snapshot.state.EditManifestKey
	} else {
		resultRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactResult, "")
		if err != nil {
			return editor.Manifest{}, false, err
		}
		manifestKey = path.Join(path.Dir(resultRef.Key), "edit-manifest.json")
	}
	rc, err := h.storage.Open(manifestKey)
	if err != nil {
		if storage.IsNotExist(err) {
			return editor.Manifest{}, false, nil
		}
		return editor.Manifest{}, false, err
	}
	defer rc.Close()
	var manifest editor.Manifest
	if err := json.NewDecoder(rc).Decode(&manifest); err != nil {
		return editor.Manifest{}, false, err
	}
	return manifest, true, nil
}

func findShortEditByName(manifest editor.Manifest, name string) (editor.ShortEdit, bool) {
	for _, short := range manifest.Shorts {
		if short.SegmentID == name {
			return short, true
		}
	}
	return editor.ShortEdit{}, false
}

func safeAttachmentStem(name string) string {
	var b strings.Builder
	for _, r := range name {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('-')
		}
	}
	stem := strings.Trim(b.String(), "-")
	if stem == "" {
		return "cliphub"
	}
	return stem
}

func (h *Handlers) defaultCoverTimeForVideo(snapshot renderVariantSnapshot, name string) float64 {
	if snapshot.state != nil {
		if sel, ok := snapshot.state.SelectedCovers[name]; ok {
			return sel.TimeSeconds
		}
	}
	if manifest, ok, err := h.loadSnapshotEditManifest(snapshot); err == nil && ok {
		if short, found := findShortEditByName(manifest, name); found {
			if short.CoverTimeSeconds > 0 {
				return short.CoverTimeSeconds
			}
			if len(short.Kills) > 0 {
				return editor.CandidateTimeSeconds(short, short.Kills[0])
			}
			if short.DurationSeconds > 0 {
				return math.Round(short.DurationSeconds*0.35*1000) / 1000
			}
		}
	}
	resultRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactResult, "")
	if err == nil {
		if rc, err := h.storage.Open(resultRef.Key); err == nil {
			defer rc.Close()
			var result editor.Result
			if json.NewDecoder(rc).Decode(&result) == nil {
				for _, short := range result.Shorts {
					if short.SegmentID == name {
						if short.CoverTimeSeconds > 0 {
							return short.CoverTimeSeconds
						}
						if short.DurationSeconds > 0 {
							return math.Round(short.DurationSeconds*0.35*1000) / 1000
						}
					}
				}
			}
		}
	}
	return 0
}

func cleanMapLabel(raw string) string {
	cleaned := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(raw), "de_"))
	return strings.ToUpper(cleaned)
}

func (h *Handlers) defaultEditorialThumbnailTitle(snapshot renderVariantSnapshot, name string) string {
	resultRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactResult, "")
	if err == nil {
		if rc, err := h.storage.Open(resultRef.Key); err == nil {
			defer rc.Close()
			var result editor.Result
			if json.NewDecoder(rc).Decode(&result) == nil {
				for _, short := range result.Shorts {
					if short.SegmentID == name && strings.TrimSpace(short.Headline) != "" {
						return strings.TrimSpace(short.Headline)
					}
				}
			}
		}
	}
	if manifest, ok, err := h.loadSnapshotEditManifest(snapshot); err == nil && ok {
		if short, found := findShortEditByName(manifest, name); found {
			mapLabel := cleanMapLabel(short.Map)
			for _, k := range short.Kills {
				if k.ClutchVs > 0 && k.ClutchResult == killplan.ClutchWon {
					if mapLabel != "" {
						return fmt.Sprintf("CLUTCH 1V%d EN %s", k.ClutchVs, mapLabel)
					}
					return fmt.Sprintf("CLUTCH 1V%d", k.ClutchVs)
				}
			}
			if short.KillCount >= 5 {
				if mapLabel != "" {
					return fmt.Sprintf("ACE EN %s", mapLabel)
				}
				return "ACE"
			}
			if short.KillCount > 0 && mapLabel != "" {
				if strings.TrimSpace(short.Player) != "" {
					return fmt.Sprintf("%s · %dK EN %s", strings.TrimSpace(short.Player), short.KillCount, mapLabel)
				}
				return fmt.Sprintf("%dK EN %s", short.KillCount, mapLabel)
			}
			if strings.TrimSpace(short.Player) != "" && mapLabel != "" {
				return fmt.Sprintf("%s EN %s", strings.TrimSpace(short.Player), mapLabel)
			}
			if strings.TrimSpace(short.Player) != "" {
				return strings.TrimSpace(short.Player)
			}
		}
	}
	return "CS2 HIGHLIGHT"
}

func (h *Handlers) exportBaseThumbnailJPEG(ctx context.Context, ffmpegPath string, snapshot renderVariantSnapshot, name string) ([]byte, int, string, error) {
	coverRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactCover, name)
	if err != nil {
		return nil, http.StatusInternalServerError, "resolve render cover", err
	}
	coverExists, err := h.storage.Exists(coverRef.Key)
	if err != nil {
		return nil, http.StatusInternalServerError, "check render cover", err
	}
	if coverExists {
		coverPath, cleanup, err := h.materializeStorageInput(coverRef.Key, ".jpg")
		if err != nil {
			return nil, http.StatusInternalServerError, "open render cover", err
		}
		defer cleanup()
		jpegBytes, err := editor.ExportYouTubeThumbnailJPEG(ctx, ffmpegPath, coverPath, false, 0)
		if err != nil {
			return nil, http.StatusInternalServerError, "export youtube thumbnail", err
		}
		return jpegBytes, 0, "", nil
	}
	videoRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, name)
	if err != nil {
		return nil, http.StatusInternalServerError, "resolve render video", err
	}
	videoPath, cleanup, err := h.materializeStorageInput(videoRef.Key, ".mp4")
	if err != nil {
		if storage.IsNotExist(err) || os.IsNotExist(err) {
			return nil, http.StatusNotFound, "render artifact not found", err
		}
		return nil, http.StatusInternalServerError, "open render video", err
	}
	defer cleanup()
	atSeconds := h.defaultCoverTimeForVideo(snapshot, name)
	jpegBytes, err := editor.ExportYouTubeThumbnailJPEG(ctx, ffmpegPath, videoPath, true, atSeconds)
	if err != nil {
		return nil, http.StatusInternalServerError, "export youtube thumbnail from video", err
	}
	return jpegBytes, 0, "", nil
}

func (h *Handlers) GetRenderThumbnail(w http.ResponseWriter, r *http.Request) {
	templateName, err := editor.NormalizeThumbnailTemplate(r.URL.Query().Get("template"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	_, _, name, snapshot, ok := h.resolveCoverTarget(w, r)
	if !ok {
		return
	}
	ffmpegPath := h.resolveFFmpeg()
	if ffmpegPath == "" {
		writeError(w, http.StatusServiceUnavailable, "FFmpeg no está disponible")
		return
	}
	jpegBytes, errStatus, errMsg, err := h.exportBaseThumbnailJPEG(r.Context(), ffmpegPath, snapshot, name)
	if err != nil {
		if errStatus == http.StatusNotFound {
			writeError(w, http.StatusNotFound, errMsg)
			return
		}
		internalError(w, errMsg, err)
		return
	}
	cacheControl := artifactCacheRevalidate
	if templateName == editor.ThumbnailTemplateEditorial {
		title := strings.TrimSpace(r.URL.Query().Get("title"))
		if title == "" {
			title = h.defaultEditorialThumbnailTitle(snapshot, name)
		}
		brand := h.playerCardBrand(r.Context())
		jpegBytes, err = editor.RenderEditorialThumbnailJPEG(r.Context(), ffmpegPath, editor.ThumbnailTemplateInput{
			Background: jpegBytes,
			Title:      title,
			Brand:      brand,
		})
		if err != nil {
			if errors.Is(err, editor.ErrOverlayRendererUnavailable) {
				writeCodedError(w, http.StatusServiceUnavailable, "overlay_renderer_unavailable", err.Error())
				return
			}
			internalError(w, "render editorial youtube thumbnail", err)
			return
		}
		cacheControl = "private, no-store"
	}
	filename := fmt.Sprintf("%s-miniatura.jpg", safeAttachmentStem(name))
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
	w.Header().Set("Content-Length", strconv.Itoa(len(jpegBytes)))
	w.Header().Set("Cache-Control", cacheControl)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(jpegBytes)
}

func buildCoverCandidates(short editor.ShortEdit) []coverCandidateResponse {
	candidates := make([]coverCandidateResponse, 0, len(short.Kills))
	for i, kill := range short.Kills {
		candidates = append(candidates, coverCandidateResponse{
			Index:       i,
			Tick:        kill.Tick,
			TimeSeconds: editor.CandidateTimeSeconds(short, kill),
			Weapon:      kill.Weapon,
			Victim:      kill.Victim,
			Headshot:    kill.Headshot,
			Wallbang:    kill.Wallbang,
			ClutchVs:    kill.ClutchVs,
			ClutchWon:   kill.ClutchResult == killplan.ClutchWon,
		})
	}
	return candidates
}

func buildCoverCandidatesResponse(
	id uuid.UUID,
	variant, name string,
	hasCover bool,
	snapshot renderVariantSnapshot,
	short editor.ShortEdit,
	hasManifest bool,
) coverCandidatesResponse {
	candidates := []coverCandidateResponse{}
	if hasManifest {
		candidates = buildCoverCandidates(short)
	}
	resp := coverCandidatesResponse{
		JobID:      id,
		Variant:    variant,
		Name:       name,
		HasCover:   hasCover,
		Candidates: candidates,
	}
	if snapshot.state != nil {
		if sel, ok := snapshot.state.SelectedCovers[name]; ok {
			t := sel.TimeSeconds
			resp.SelectedTimeSeconds = &t
			if sel.KillIndex >= 0 && sel.KillIndex < len(candidates) {
				idx := sel.KillIndex
				resp.SelectedIndex = &idx
			}
			if !sel.UpdatedAt.IsZero() {
				resp.CoverUpdatedAt = sel.UpdatedAt.UTC().Format(time.RFC3339Nano)
			}
			return resp
		}
	}
	if hasCover && hasManifest && len(candidates) > 0 && short.CoverTimeSeconds >= 0 {
		for i, c := range candidates {
			if math.Abs(c.TimeSeconds-short.CoverTimeSeconds) <= 0.02 {
				idx := i
				t := c.TimeSeconds
				resp.SelectedIndex = &idx
				resp.SelectedTimeSeconds = &t
				break
			}
		}
	}
	return resp
}

func (h *Handlers) GetRenderCoverCandidates(w http.ResponseWriter, r *http.Request) {
	id, variant, name, snapshot, ok := h.resolveCoverTarget(w, r)
	if !ok {
		return
	}
	coverRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactCover, name)
	if err != nil {
		internalError(w, "resolve render cover", err)
		return
	}
	hasCover, err := h.storage.Exists(coverRef.Key)
	if err != nil {
		internalError(w, "check render cover", err)
		return
	}
	manifest, hasManifest, err := h.loadSnapshotEditManifest(snapshot)
	if err != nil {
		internalError(w, "read edit manifest", err)
		return
	}
	var short editor.ShortEdit
	foundShort := false
	if hasManifest {
		short, foundShort = findShortEditByName(manifest, name)
	}
	if !foundShort {
		videoRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, name)
		if err != nil {
			internalError(w, "resolve render video", err)
			return
		}
		videoExists, err := h.storage.Exists(videoRef.Key)
		if err != nil {
			internalError(w, "check render video", err)
			return
		}
		if !videoExists {
			writeError(w, http.StatusNotFound, "render artifact not found")
			return
		}
	}
	writeJSON(w, http.StatusOK, buildCoverCandidatesResponse(id, variant, name, hasCover, snapshot, short, foundShort))
}

func coverCandidatePreviewKey(coverKey string, name string, index int) string {
	coversDir := path.Dir(coverKey)
	return path.Join(coversDir, "candidates", name, fmt.Sprintf("%d.jpg", index))
}

func previewDimensionsForShort(short editor.ShortEdit) (int, int) {
	if short.OutputFormat == editor.OutputFormatLandscape16x9 {
		return 480, 270
	}
	return 270, 480
}

func (h *Handlers) GetRenderCoverCandidatePreview(w http.ResponseWriter, r *http.Request) {
	_, _, name, snapshot, ok := h.resolveCoverTarget(w, r)
	if !ok {
		return
	}
	indexStr := chi.URLParam(r, "index")
	index, err := strconv.Atoi(indexStr)
	if err != nil || index < 0 {
		writeError(w, http.StatusBadRequest, "invalid candidate index")
		return
	}
	manifest, hasManifest, err := h.loadSnapshotEditManifest(snapshot)
	if err != nil {
		internalError(w, "read edit manifest", err)
		return
	}
	if !hasManifest {
		writeError(w, http.StatusNotFound, "edit manifest not found")
		return
	}
	short, foundShort := findShortEditByName(manifest, name)
	if !foundShort || index >= len(short.Kills) {
		writeError(w, http.StatusNotFound, "cover candidate not found")
		return
	}
	coverRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactCover, name)
	if err != nil {
		internalError(w, "resolve render cover", err)
		return
	}
	cacheKey := coverCandidatePreviewKey(coverRef.Key, name, index)
	if rc, err := h.storage.Open(cacheKey); err == nil {
		serveArtifactWithCache(w, r, "image/jpeg", rc, "private, max-age=3600")
		return
	}
	ffmpegPath := h.resolveFFmpeg()
	if ffmpegPath == "" {
		writeError(w, http.StatusServiceUnavailable, "FFmpeg no está disponible")
		return
	}
	select {
	case coverPreviewSem <- struct{}{}:
		defer func() { <-coverPreviewSem }()
	case <-r.Context().Done():
		return
	}
	if rc, err := h.storage.Open(cacheKey); err == nil {
		serveArtifactWithCache(w, r, "image/jpeg", rc, "private, max-age=3600")
		return
	}
	videoRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, name)
	if err != nil {
		internalError(w, "resolve render video", err)
		return
	}
	videoPath, cleanup, err := h.materializeStorageInput(videoRef.Key, ".mp4")
	if err != nil {
		if storage.IsNotExist(err) || os.IsNotExist(err) {
			writeError(w, http.StatusNotFound, "render video not found")
			return
		}
		internalError(w, "open render video", err)
		return
	}
	defer cleanup()

	atSeconds := editor.CandidateTimeSeconds(short, short.Kills[index])
	pw, ph := previewDimensionsForShort(short)
	jpegBytes, err := editor.ExtractFrameJPEG(r.Context(), ffmpegPath, videoPath, atSeconds, pw, ph, 4)
	if err != nil {
		internalError(w, "extract candidate frame", err)
		return
	}
	_ = h.storage.Put(cacheKey, bytes.NewReader(jpegBytes))
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Content-Length", strconv.Itoa(len(jpegBytes)))
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(jpegBytes)
}

func (h *Handlers) SelectRenderCover(w http.ResponseWriter, r *http.Request) {
	jobID, variant, requested, ok := h.resolveRevisionSnapshot(w, r)
	if !ok {
		return
	}
	var req selectRenderCoverRequest
	if err := decodeSingleJSONBody(w, r, &req, true); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON request body")
		return
	}
	if _, err := renderplan.NewRenderVariantArtifactRef(jobID, variant, renderplan.RenderVariantArtifactCover, req.Name); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.KillIndex == nil && req.TimeSeconds == nil {
		writeError(w, http.StatusBadRequest, "kill_index or time_seconds is required")
		return
	}
	ffmpegPath := h.resolveFFmpeg()
	if ffmpegPath == "" {
		writeError(w, http.StatusServiceUnavailable, "FFmpeg no está disponible")
		return
	}

	state, exists, err := h.readOrMaterializeRenderVariantState(jobID, variant)
	if err != nil {
		internalError(w, "read render state for cover selection", err)
		return
	}
	if !exists || state == nil {
		writeError(w, http.StatusNotFound, "render variant not found")
		return
	}
	if state.Status != renderplan.RenderVariantStatusReady && state.Status != renderplan.RenderVariantStatusReview {
		writeCodedError(w, http.StatusConflict, "render_not_ready", "render variant is not ready")
		return
	}

	snapshot := renderVariantSnapshot{jobID: jobID, variant: variant, state: state}
	manifest, hasManifest, err := h.loadSnapshotEditManifest(snapshot)
	if err != nil {
		internalError(w, "read edit manifest", err)
		return
	}
	var short editor.ShortEdit
	foundShort := false
	if hasManifest {
		short, foundShort = findShortEditByName(manifest, req.Name)
	}

	killIndex := -1
	var atSeconds float64
	if req.KillIndex != nil {
		if !foundShort {
			writeError(w, http.StatusNotFound, "edit manifest short not found")
			return
		}
		idx := *req.KillIndex
		if idx < 0 || idx >= len(short.Kills) {
			writeError(w, http.StatusBadRequest, "kill_index out of range")
			return
		}
		killIndex = idx
		atSeconds = editor.CandidateTimeSeconds(short, short.Kills[idx])
	} else {
		t := *req.TimeSeconds
		if math.IsNaN(t) || math.IsInf(t, 0) || t < 0 || (foundShort && short.DurationSeconds > 0 && t > short.DurationSeconds) {
			writeError(w, http.StatusBadRequest, "time_seconds out of range")
			return
		}
		atSeconds = math.Round(t*1000) / 1000
	}

	videoRef, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, req.Name)
	if err != nil {
		internalError(w, "resolve render video", err)
		return
	}
	videoPath, cleanup, err := h.materializeStorageInput(videoRef.Key, ".mp4")
	if err != nil {
		if storage.IsNotExist(err) || os.IsNotExist(err) {
			writeError(w, http.StatusNotFound, "render video not found")
			return
		}
		internalError(w, "open render video", err)
		return
	}
	defer cleanup()

	jpegBytes, err := editor.ExtractFrameJPEG(r.Context(), ffmpegPath, videoPath, atSeconds, 0, 0, 2)
	if err != nil {
		internalError(w, "extract selected cover frame", err)
		return
	}

	h.renderStateMu.Lock()
	lockedState, lockedExists, _, lockErr := h.readOrMaterializeRenderVariantStateLocked(jobID, variant, nil)
	if lockErr != nil {
		h.renderStateMu.Unlock()
		internalError(w, "reload render state for cover selection", lockErr)
		return
	}
	if !lockedExists || lockedState == nil {
		h.renderStateMu.Unlock()
		writeError(w, http.StatusNotFound, "render variant not found")
		return
	}
	if lockedState.Status != renderplan.RenderVariantStatusReady && lockedState.Status != renderplan.RenderVariantStatusReview {
		h.renderStateMu.Unlock()
		writeCodedError(w, http.StatusConflict, "render_not_ready", "render variant is not ready")
		return
	}
	if r.URL.Query().Get("revision") != "" && requested.state != nil && requested.state.ArtifactPrefix != lockedState.ArtifactPrefix {
		h.renderStateMu.Unlock()
		writeCodedError(w, http.StatusConflict, "version_superseded", "Este vídeo es una versión anterior y su miniatura no se puede cambiar.")
		return
	}
	lockedSnapshot := renderVariantSnapshot{jobID: jobID, variant: variant, state: lockedState}
	coverRef, err := lockedSnapshot.artifactRef(renderplan.RenderVariantArtifactCover, req.Name)
	if err != nil {
		h.renderStateMu.Unlock()
		internalError(w, "resolve render cover", err)
		return
	}
	if err := h.storage.Put(coverRef.Key, bytes.NewReader(jpegBytes)); err != nil {
		h.renderStateMu.Unlock()
		internalError(w, "store selected cover", err)
		return
	}
	now := time.Now().UTC()
	if lockedState.SelectedCovers == nil {
		lockedState.SelectedCovers = map[string]renderplan.SelectedCover{}
	}
	lockedState.SelectedCovers[req.Name] = renderplan.SelectedCover{
		KillIndex:   killIndex,
		TimeSeconds: atSeconds,
		UpdatedAt:   now,
	}
	lockedState.UpdatedAt = now
	if err := h.writeRenderVariantState(*lockedState); err != nil {
		h.renderStateMu.Unlock()
		internalError(w, "persist selected cover state", err)
		return
	}
	h.renderStateMu.Unlock()

	resp := buildCoverCandidatesResponse(jobID, variant, req.Name, true, lockedSnapshot, short, foundShort)
	writeJSON(w, http.StatusOK, resp)
}
