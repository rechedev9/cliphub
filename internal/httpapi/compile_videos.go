package httpapi

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/renderplan"
)

const (
	maxCompileVideoSegments = 20
	codeCompileUnavailable  = "compile_videos_unavailable"
	codeCompileInvalid      = "invalid_request"
)

type VideoCompiler interface {
	Compile(ctx context.Context, in editor.CompileVideosInput, outPath string) (editor.CompileVideosResult, error)
}

type CompileVideosDeps struct {
	Compiler VideoCompiler
	Dir      string
}

func WithCompileVideos(deps CompileVideosDeps) Option {
	return func(h *Handlers) {
		if deps.Compiler != nil && deps.Dir != "" {
			h.compileVideos = &deps
		}
	}
}

type compileVideosRequest struct {
	Title    string                  `json:"title,omitempty"`
	Segments []compileVideoSegmentIn `json:"segments"`
}

type compileVideoSegmentIn struct {
	JobID   string `json:"job_id"`
	Variant string `json:"variant"`
	Name    string `json:"name,omitempty"`
	Title   string `json:"title,omitempty"`
}

type compileVideosResponse struct {
	VideoID         string  `json:"video_id"`
	DownloadURL     string  `json:"download_url"`
	Bytes           int64   `json:"bytes"`
	Segments        int     `json:"segments"`
	DurationSeconds float64 `json:"duration_seconds"`
}

func (h *Handlers) StartCompileVideoSweep(ctx context.Context) {
	if h.compileVideos == nil {
		return
	}
	dir := h.compileVideos.Dir
	sweepReplayVideos(dir, time.Now())
	go func() {
		tick := time.NewTicker(replayVideoSweep)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-tick.C:
				sweepReplayVideos(dir, now)
			}
		}
	}()
}

func (h *Handlers) CompileVideos(w http.ResponseWriter, r *http.Request) {
	if h.compileVideos == nil {
		writeCodedError(w, http.StatusServiceUnavailable, codeCompileUnavailable, "compiling review videos requires FFmpeg, which this Studio did not start with")
		return
	}
	var req compileVideosRequest
	if err := decodeSingleJSONBody(w, r, &req, false); err != nil {
		writeCodedError(w, http.StatusBadRequest, codeCompileInvalid, "body must be a JSON object with segments")
		return
	}
	if len(req.Segments) < 2 || len(req.Segments) > maxCompileVideoSegments {
		writeCodedError(w, http.StatusBadRequest, codeCompileInvalid, "segments must contain between 2 and 20 videos")
		return
	}

	tempDir, err := os.MkdirTemp("", "cliphub-compile-src-")
	if err != nil {
		internalError(w, "compile videos temp dir", err)
		return
	}
	defer os.RemoveAll(tempDir)

	segments := make([]editor.CompileVideoSegment, 0, len(req.Segments))
	for i, seg := range req.Segments {
		localPath, ok := h.resolveCompileSegmentPath(w, r.Context(), seg, tempDir, i)
		if !ok {
			return
		}
		segments = append(segments, editor.CompileVideoSegment{
			Path:  localPath,
			Title: trimReplayText(seg.Title, 160),
		})
	}

	if err := os.MkdirAll(h.compileVideos.Dir, 0o750); err != nil {
		internalError(w, "compile videos dir", err)
		return
	}
	videoID := uuid.New()
	outPath := filepath.Join(h.compileVideos.Dir, videoID.String()+".mp4")
	res, err := h.compileVideos.Compiler.Compile(r.Context(), editor.CompileVideosInput{
		Title:    trimReplayText(req.Title, 160),
		Segments: segments,
	}, outPath)
	if err != nil {
		_ = os.Remove(outPath)
		internalError(w, "compile videos", err)
		return
	}

	writeJSON(w, http.StatusOK, compileVideosResponse{
		VideoID:         videoID.String(),
		DownloadURL:     "/api/videos/compiled/" + videoID.String(),
		Bytes:           res.Bytes,
		Segments:        res.Segments,
		DurationSeconds: res.DurationSeconds,
	})
}

func (h *Handlers) resolveCompileSegmentPath(w http.ResponseWriter, ctx context.Context, seg compileVideoSegmentIn, tempDir string, index int) (string, bool) {
	jobID, err := uuid.Parse(strings.TrimSpace(seg.JobID))
	if err != nil || jobID == uuid.Nil {
		writeCodedError(w, http.StatusBadRequest, codeCompileInvalid, "each segment requires a valid job_id")
		return "", false
	}
	if _, err := h.repo.GetMeta(ctx, jobID); err != nil {
		writeError(w, http.StatusNotFound, "segment job not found")
		return "", false
	}
	variant := strings.TrimSpace(seg.Variant)
	if _, err := renderplan.LoadoutForVariant(variant); err != nil {
		writeCodedError(w, http.StatusBadRequest, codeCompileInvalid, err.Error())
		return "", false
	}
	snapshot, err := h.currentRenderVariantSnapshot(jobID, variant)
	if err != nil {
		internalError(w, "read render state for compile", err)
		return "", false
	}
	name := strings.TrimSpace(seg.Name)
	if name == "" {
		result, _, ok := h.loadRenderResultFromSnapshot(w, snapshot)
		if !ok {
			return "", false
		}
		if len(result.Shorts) == 0 {
			writeError(w, http.StatusNotFound, "rendered video not found")
			return "", false
		}
		name = result.Shorts[0].SegmentID
	}
	ref, err := snapshot.artifactRef(renderplan.RenderVariantArtifactVideo, name)
	if err != nil {
		writeError(w, http.StatusNotFound, "rendered video not found")
		return "", false
	}
	if resolver, ok := h.storage.(interface{ ResolvePath(string) (string, error) }); ok {
		if path, err := resolver.ResolvePath(ref.Key); err == nil {
			if _, statErr := os.Stat(path); statErr == nil {
				return path, true
			}
		}
	}
	rc, err := h.storage.Open(ref.Key)
	if err != nil {
		writeError(w, http.StatusNotFound, "rendered video artifact not found")
		return "", false
	}
	defer rc.Close()
	localPath := filepath.Join(tempDir, uuid.NewString()+".mp4")
	f, err := os.OpenFile(localPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		internalError(w, "materialize compile segment", err)
		return "", false
	}
	_, copyErr := io.Copy(f, rc)
	closeErr := f.Close()
	if copyErr != nil || closeErr != nil {
		internalError(w, "copy compile segment", copyErr)
		return "", false
	}
	_ = index
	return localPath, true
}

func (h *Handlers) GetCompiledVideo(w http.ResponseWriter, r *http.Request) {
	if h.compileVideos == nil {
		writeError(w, http.StatusNotFound, "compiled video not found")
		return
	}
	id, err := uuid.Parse(chi.URLParam(r, "video"))
	if err != nil || id == uuid.Nil {
		writeError(w, http.StatusBadRequest, "invalid compiled video id")
		return
	}
	path := filepath.Join(h.compileVideos.Dir, id.String()+".mp4")
	f, err := os.Open(path)
	if err != nil {
		writeError(w, http.StatusNotFound, "compiled video not found")
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		writeError(w, http.StatusNotFound, "compiled video not found")
		return
	}
	w.Header().Set("Content-Type", "video/mp4")
	w.Header().Set("Content-Disposition", `attachment; filename="review-compilado.mp4"`)
	http.ServeContent(w, r, "review-compilado.mp4", info.ModTime(), f)
}
