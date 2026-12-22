package httpapi

import (
	"encoding/json"
	"errors"
	"mime"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

const codeDemoTimesUnavailable = "demo_times_unavailable"

func (h *Handlers) GetRenderDemoTimes(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	variant, name := chi.URLParam(r, "variant"), chi.URLParam(r, "name")
	if _, err := renderplan.LoadoutForVariant(variant); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, err := renderplan.NewRenderVariantArtifactRef(j.ID, variant, renderplan.RenderVariantArtifactVideo, name); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	var result editor.Result
	var videoKey string
	if revision := r.URL.Query().Get("revision"); revision != "" {
		revisionID, err := uuid.Parse(revision)
		if err != nil || revisionID == uuid.Nil {
			writeError(w, http.StatusBadRequest, "invalid render revision id")
			return
		}
		ref, err := renderplan.NewRenderVariantRevisionArtifactRef(j.ID, variant, revisionID, renderplan.RenderVariantArtifactResult, "")
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		rc, err := h.storage.Open(ref.Key)
		if err != nil {
			writeError(w, http.StatusNotFound, "render revision not found")
			return
		}
		defer rc.Close()
		video, err := renderplan.NewRenderVariantRevisionArtifactRef(j.ID, variant, revisionID, renderplan.RenderVariantArtifactVideo, name)
		if err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		videoKey = video.Key
		if err := json.NewDecoder(rc).Decode(&result); err != nil {
			internalError(w, "decode render result", err)
			return
		}
	} else {
		snapshot, err := h.currentRenderVariantSnapshot(j.ID, variant)
		if err != nil {
			internalError(w, "read render state for demo times", err)
			return
		}
		current, _, ok := h.loadRenderResultFromSnapshot(w, snapshot)
		if !ok {
			return
		}
		result = current
		video, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, name)
		if err != nil {
			internalError(w, "resolve current render video for demo times", err)
			return
		}
		videoKey = video.Key
		if snapshot.state != nil && snapshot.state.Status != renderplan.RenderVariantStatusReady &&
			snapshot.state.Status != renderplan.RenderVariantStatusReview {
			writeError(w, http.StatusConflict, "render is not ready")
			return
		}
	}
	video, err := h.storage.Open(videoKey)
	if err != nil {
		writeError(w, http.StatusNotFound, "render video not found")
		return
	}
	if err := video.Close(); err != nil {
		internalError(w, "close render video", err)
		return
	}
	if result.Error != "" {
		writeError(w, http.StatusConflict, "render is not ready")
		return
	}
	var fallback editor.DemoFacts
	if j.KillPlan != nil {
		fallback = editor.DemoFactsFromKillPlan(*j.KillPlan)
	}
	for _, short := range result.Shorts {
		if short.SegmentID != name {
			continue
		}
		times, err := editor.BuildDemoTimes(short, fallback)
		if errors.Is(err, editor.ErrNoDemoTimes) {
			writeCodedError(w, http.StatusConflict, codeDemoTimesUnavailable, err.Error())
			return
		}
		if err != nil {
			internalError(w, "build demo times", err)
			return
		}
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name + "-demo-times.json"}))
		writeJSON(w, http.StatusOK, times)
		return
	}
	writeError(w, http.StatusNotFound, "rendered video not found")
}
