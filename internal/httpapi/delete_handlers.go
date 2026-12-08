package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"path"
	"slices"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/timelineplan"
)

// The delete endpoints below follow DeleteJob: refuse while a worker may still
// write into the tree, remove the artifact tree first and the row last so a
// failed cleanup leaves the row as the retry handle, and answer 404 once gone.

// DeleteStreamJob handles DELETE /api/stream-jobs/{id}. The per-job lock is
// the same one the render worker takes for its claim and final commit, so a
// delete cannot interleave with a revision being published.
func (h *Handlers) DeleteStreamJob(w http.ResponseWriter, r *http.Request) {
	release := h.lockStreamJobRequest(r)
	defer release()
	j, ok := h.loadStreamJob(w, r)
	if !ok {
		return
	}
	if j.Status == streamclips.StatusAcquiring || j.Status == streamclips.StatusRendering {
		writeError(w, http.StatusConflict, fmt.Sprintf("stream job is %s; wait for it to settle before deleting", j.Status))
		return
	}
	for _, variant := range streamclips.VariantNames() {
		state, exists, err := h.readStreamRenderState(j.ID, variant)
		if err != nil {
			internalError(w, "read stream render state", err)
			return
		}
		if exists && (state.Status == streamclips.StatusQueued || state.Status == streamclips.StatusRendering) {
			writeError(w, http.StatusConflict, fmt.Sprintf("stream render %s is %s; wait for it to settle before deleting", variant, state.Status))
			return
		}
	}
	deleter, ok := h.storage.(jobArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	if err := deleter.DeleteTree(streamclips.JobPrefix(j.ID)); err != nil {
		internalError(w, "delete stream job artifacts", err)
		return
	}
	if err := h.streamRepo.Delete(r.Context(), j.ID); err != nil {
		internalError(w, "delete stream job", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) DeleteStreamVideo(w http.ResponseWriter, r *http.Request) {
	release := h.lockStreamJobRequest(r)
	defer release()
	j, ok := h.loadStreamJob(w, r)
	if !ok {
		return
	}
	variant := chi.URLParam(r, "variant")
	clipID := chi.URLParam(r, "clip_id")
	if _, err := streamclips.RenderVideoKey(j.ID, variant, clipID); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	state, exists, err := h.readStreamRenderState(j.ID, variant)
	if err != nil {
		internalError(w, "read stream render state", err)
		return
	}
	isClip := func(v streamclips.VideoEntry) bool { return v.ClipID == clipID }
	if !exists || !state.HasPublishedRender() {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	settling := state.Status == streamclips.StatusQueued || state.Status == streamclips.StatusRendering
	if !slices.ContainsFunc(state.Videos, isClip) {
		if !settling {
			h.finishCutStreamVideoDelete(w, state, clipID)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if settling {
		writeError(w, http.StatusConflict, fmt.Sprintf("stream render %s is %s; wait for it to settle before deleting", variant, state.Status))
		return
	}
	if len(state.Videos) == 1 {
		h.deleteStreamRender(w, r, j, variant)
		return
	}
	deleter, ok := h.storage.(renderArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	result, found, err := h.readPublishedStreamResult(state)
	if err != nil {
		internalError(w, "read published stream result", err)
		return
	}
	keys := state.RemoveVideo(clipID, time.Now())
	if err := h.writeStreamRenderState(state); err != nil {
		internalError(w, "write stream render state", err)
		return
	}
	if found {
		result.Clips = slices.DeleteFunc(result.Clips, isClip)
		if err := h.putStreamJSON(state.ResultKey, result); err != nil {
			internalError(w, "write published stream result", err)
			return
		}
	}
	// Files last: a failure here leaves an orphan file, never a broken render.
	for _, key := range keys {
		if err := deleter.Delete(key); err != nil {
			internalError(w, "delete stream video", err)
			return
		}
	}
	h.publishEvent(events.TopicStreams, "video_deleted", j.ID.String())
	h.publishEvent(events.TopicVideos, "deleted", j.ID.String())
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) finishCutStreamVideoDelete(w http.ResponseWriter, state streamclips.RenderState, clipID string) {
	result, found, err := h.readPublishedStreamResult(state)
	if err != nil {
		internalError(w, "read published stream result", err)
		return
	}
	isClip := func(v streamclips.VideoEntry) bool { return v.ClipID == clipID }
	i := slices.IndexFunc(result.Clips, isClip)
	if !found || i < 0 {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	key := result.Clips[i].Key
	result.Clips = slices.DeleteFunc(result.Clips, isClip)
	if err := h.putStreamJSON(state.ResultKey, result); err != nil {
		internalError(w, "write published stream result", err)
		return
	}
	deleter, ok := h.storage.(renderArtifactDeleter)
	if !ok || state.ArtifactDir == "" || path.Dir(key) != path.Join(state.ArtifactDir, "videos") {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	for _, orphan := range []string{key, path.Join(state.ArtifactDir, "shortslistosparasubir", clipID+".mp4")} {
		if err := deleter.Delete(orphan); err != nil {
			internalError(w, "delete stream video", err)
			return
		}
	}
	h.publishEvent(events.TopicStreams, "video_deleted", state.JobID.String())
	h.publishEvent(events.TopicVideos, "deleted", state.JobID.String())
	w.WriteHeader(http.StatusNoContent)
}

// deleteStreamRender removes a variant's whole render. A stream left with no
// published render of any variant goes back to ready, as before its first export.
func (h *Handlers) deleteStreamRender(w http.ResponseWriter, r *http.Request, j streamclips.Job, variant string) {
	deleter, ok := h.storage.(jobArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	prefix, err := streamclips.RenderPrefix(j.ID, variant)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := deleter.DeleteTree(prefix); err != nil {
		internalError(w, "delete stream render", err)
		return
	}
	for _, other := range streamclips.VariantNames() {
		state, exists, err := h.readStreamRenderState(j.ID, other)
		if err != nil {
			internalError(w, "read stream render state", err)
			return
		}
		if exists && state.HasPublishedRender() {
			h.publishEvent(events.TopicStreams, "render_deleted", j.ID.String())
			h.publishEvent(events.TopicVideos, "deleted", j.ID.String())
			w.WriteHeader(http.StatusNoContent)
			return
		}
	}
	if j.Status == streamclips.StatusRendered {
		if err := h.streamRepo.UpdateStatus(r.Context(), j.ID, streamclips.StatusReady, ""); err != nil {
			internalError(w, "update stream job status", err)
			return
		}
	}
	h.publishEvent(events.TopicStreams, "render_deleted", j.ID.String())
	h.publishEvent(events.TopicVideos, "deleted", j.ID.String())
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) putStreamJSON(key string, value any) error {
	b, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	return h.storage.Put(key, bytes.NewReader(append(b, '\n')))
}

// DeleteEditorProject handles DELETE /api/editor/projects/{id}. Assets stay:
// they are shared across projects and have their own endpoint.
func (h *Handlers) DeleteEditorProject(w http.ResponseWriter, r *http.Request) {
	h.editorPlanMu.Lock()
	defer h.editorPlanMu.Unlock()
	p, ok := h.loadEditorProjectOnly(w, r)
	if !ok {
		return
	}
	if p.Status == timelineplan.StatusRendering {
		writeError(w, http.StatusConflict, "project is rendering; wait for it to settle before deleting")
		return
	}
	deleter, ok := h.storage.(jobArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	if err := deleter.DeleteTree(timelineplan.ProjectPrefix(p.ID)); err != nil {
		internalError(w, "delete editor project artifacts", err)
		return
	}
	if err := h.editorProjects.Delete(r.Context(), p.ID); err != nil {
		internalError(w, "delete editor project", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// DeleteEditorAsset handles DELETE /api/editor/assets/{id}. It refuses while a
// rendering project still reads the media (ffmpeg opens it in place, so the
// tree cannot go away under it); a draft project whose timeline references
// the asset fails its next render validation with a missing-asset error,
// which is the honest outcome of deleting media. The plan lock is the one
// render admission holds, so a render cannot claim the asset between the
// check and the delete.
func (h *Handlers) DeleteEditorAsset(w http.ResponseWriter, r *http.Request) {
	h.editorPlanMu.Lock()
	defer h.editorPlanMu.Unlock()
	asset, ok := h.loadEditorAsset(w, r)
	if !ok {
		return
	}
	owner, err := h.renderingProjectUsingAsset(r.Context(), asset.ID)
	if err != nil {
		internalError(w, "list rendering editor projects", err)
		return
	}
	if owner != uuid.Nil {
		writeError(w, http.StatusConflict, fmt.Sprintf("asset is used by rendering project %s; wait for it to settle before deleting", owner))
		return
	}
	deleter, ok := h.storage.(jobArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	if err := deleter.DeleteTree(mediaassets.AssetPrefix(asset.ID)); err != nil {
		internalError(w, "delete editor asset media", err)
		return
	}
	if err := h.editorAssets.Delete(r.Context(), asset.ID); err != nil {
		internalError(w, "delete editor asset", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// renderingProjectUsingAsset returns the first project in `rendering` whose
// timeline references the asset, or uuid.Nil when no active render reads it.
func (h *Handlers) renderingProjectUsingAsset(ctx context.Context, assetID uuid.UUID) (uuid.UUID, error) {
	projects, err := h.editorProjects.ListByStatus(ctx, timelineplan.StatusRendering)
	if err != nil {
		return uuid.Nil, err
	}
	want := assetID.String()
	for _, p := range projects {
		if len(p.Plan) == 0 {
			continue
		}
		plan, err := timelineplan.Decode(p.Plan)
		if err != nil {
			return uuid.Nil, fmt.Errorf("decode plan of rendering project %s: %w", p.ID, err)
		}
		for _, track := range plan.Tracks {
			for _, item := range track.Items {
				if item.AssetID == want {
					return p.ID, nil
				}
			}
		}
	}
	return uuid.Nil, nil
}

// renderArtifactDeleter is the optional storage capability DeleteRenderVideo
// needs. Local filesystem storage implements it; a backend without delete
// support makes the endpoint report 501 rather than pretending to delete.
type renderArtifactDeleter interface {
	Delete(key string) error
}

// DeleteRenderVideo handles DELETE /api/jobs/{id}/renders/{variant}/videos/{name}:
// it removes one reel's video plus its cover and caption artifacts so the user
// can clear finished reels from the library and free disk space. Idempotent —
// deleting an already-deleted reel succeeds.
func (h *Handlers) DeleteRenderVideo(w http.ResponseWriter, r *http.Request) {
	// Metadata only: the artifacts to remove are addressed by job id, variant
	// and reel name.
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	variant := chi.URLParam(r, "variant")
	if _, err := renderplan.LoadoutForVariant(variant); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	name := chi.URLParam(r, "name")
	if _, err := renderplan.NewRenderVariantArtifactRef(
		j.ID,
		variant,
		renderplan.RenderVariantArtifactVideo,
		name,
	); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	deleter, ok := h.storage.(renderArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	snapshot, err := h.currentRenderVariantSnapshot(j.ID, variant)
	if err != nil {
		internalError(w, "read render state for video deletion", err)
		return
	}
	kinds := []renderplan.RenderVariantArtifactKind{
		renderplan.RenderVariantArtifactVideo,
		renderplan.RenderVariantArtifactCover,
		renderplan.RenderVariantArtifactCaption,
	}
	for _, kind := range kinds {
		ref, err := snapshot.artifactRef(kind, name)
		if err != nil {
			internalError(w, "resolve render artifact for video deletion", err)
			return
		}
		if err := deleter.Delete(ref.Key); err != nil {
			internalError(w, "delete render artifact", err)
			return
		}
	}
	h.publishEvent(events.TopicVideos, "deleted", j.ID.String())
	w.WriteHeader(http.StatusNoContent)
}
