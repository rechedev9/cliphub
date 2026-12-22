package httpapi

import (
	"encoding/json"
	"path"
	"strings"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/storage"
)

// captureProgressView reports how far a capturing or composing job has advanced.
// It is attached to the job GET response only while it can be computed.
type captureProgressView struct {
	Stage       string `json:"stage,omitempty"`
	Done        int    `json:"done"`
	Total       int    `json:"total"`
	Percent     int    `json:"percent"`
	ShortsDone  int    `json:"shorts_done,omitempty"`
	ShortsTotal int    `json:"shorts_total,omitempty"`
}

// captureProgress derives capture progress for a recording job from durable
// state alone, so the web poll can render a real percent without a side channel.
// Progress is scoped to the in-flight reel: the record worker persists the
// ordered segment ids it will capture (the capture-selection artifact), so total
// is that reel's segment count and done counts only the reel's completed clips,
// ignoring stale clips a previous reel of the same job left behind. When no
// selection artifact exists (an older job recorded before this was added), it
// falls back to the whole kill plan and counts every clip under the segments dir.
//
// It reports ok=false - so the caller omits progress and the card keeps its
// existing rendering - whenever progress is not meaningful: the job is not
// capturing, neither a current capture selection nor a kill plan is available,
// the storage backend cannot list a directory, or no completed segment exists
// yet (the segments dir is still absent/empty).
// A segment mid-write is briefly counted or missed; the poll tolerates that.
func captureProgress(store storage.Storage, j job.Job) (captureProgressView, bool) {
	return jobProgress(store, j)
}

func jobProgress(store storage.Storage, j job.Job) (captureProgressView, bool) {
	if j.Status == job.StatusRecording {
		total := 0
		if j.KillPlan != nil {
			total = len(j.KillPlan.Segments)
		}
		return captureProgressWithTotal(store, j.ID, j.Status, total)
	}
	return renderProgressDocument(store, j.ID)
}

func captureProgressWithTotal(store storage.Storage, id uuid.UUID, status job.Status, fallbackTotal int) (captureProgressView, bool) {
	if status != job.StatusRecording {
		return captureProgressView{}, false
	}
	if progress, ok := captureProgressDocument(store, id); ok {
		return progress, true
	}
	// Resolve the segments directory from the same key builder the recorder
	// writes through, so the two never drift on the on-disk layout.
	ref, err := artifacts.SegmentClipKey(id, artifactNamePlaceholder)
	if err != nil {
		return captureProgressView{}, false
	}
	files, ok := listArtifactDir(store, ref)
	if !ok {
		return captureProgressView{}, false
	}

	selection, hasSelection, err := readCaptureSelection(store, id)
	if err != nil {
		return captureProgressView{}, false
	}

	total := 0
	done := 0
	if hasSelection {
		total = len(selection)
		inSelection := make(map[string]bool, len(selection))
		for _, id := range selection {
			inSelection[id] = true
		}
		for _, f := range files {
			if strings.EqualFold(path.Ext(f), ".mp4") && inSelection[strings.TrimSuffix(f, path.Ext(f))] {
				done++
			}
		}
	} else {
		if fallbackTotal == 0 {
			return captureProgressView{}, false
		}
		total = fallbackTotal
		for _, f := range files {
			if strings.EqualFold(path.Ext(f), ".mp4") {
				done++
			}
		}
	}
	if total == 0 || done == 0 {
		return captureProgressView{}, false
	}
	if done > total {
		done = total
	}
	return captureProgressView{Done: done, Total: total, Percent: recording.CaptureWorkPercent(total, done, nil, 0)}, true
}

func captureProgressDocument(store storage.Storage, id uuid.UUID) (captureProgressView, bool) {
	rc, err := store.Open(artifacts.CaptureProgressKey(id))
	if err != nil {
		return captureProgressView{}, false
	}
	defer rc.Close()
	var progress recording.CaptureProgress
	if err := json.NewDecoder(rc).Decode(&progress); err != nil || progress.Validate() != nil {
		return captureProgressView{}, false
	}
	return captureProgressView{
		Done:    len(progress.CompletedSegmentIDs),
		Total:   len(progress.SegmentIDs),
		Percent: documentPercent(progress),
	}, true
}

func documentPercent(p recording.CaptureProgress) int {
	if p.Percent > 0 || len(p.CompletedSegmentIDs) == 0 {
		if p.Percent < 0 {
			return 0
		}
		if p.Percent > 100 {
			return 100
		}
		return p.Percent
	}
	return recording.CaptureWorkPercent(len(p.SegmentIDs), len(p.CompletedSegmentIDs), nil, 0)
}

func renderProgressDocument(store storage.Storage, id uuid.UUID) (captureProgressView, bool) {
	rc, err := store.Open(artifacts.RenderProgressKey(id))
	if err != nil {
		return captureProgressView{}, false
	}
	defer rc.Close()
	var progress editor.EditorProgress
	if err := json.NewDecoder(rc).Decode(&progress); err != nil || progress.Validate() != nil {
		return captureProgressView{}, false
	}
	if progress.Percent <= 0 {
		return captureProgressView{}, false
	}
	pct := progress.Percent
	if pct > 100 {
		pct = 100
	}
	return captureProgressView{Done: pct, Total: 100, Percent: pct, Stage: progress.Stage, ShortsDone: progress.ShortsDone, ShortsTotal: progress.ShortsTotal}, true
}

// readCaptureSelection reads the ordered segment ids the in-flight record run
// will capture. A missing artifact (an older job) is not an error: hasSelection
// is false and the caller falls back to the whole kill plan.
func readCaptureSelection(store storage.Storage, id uuid.UUID) (ids []string, hasSelection bool, err error) {
	rc, err := store.Open(artifacts.CaptureSelectionKey(id))
	if err != nil {
		if storage.IsNotExist(err) {
			return nil, false, nil
		}
		return nil, false, err
	}
	defer rc.Close()
	if err := json.NewDecoder(rc).Decode(&ids); err != nil {
		return nil, false, err
	}
	return ids, true, nil
}

func readRecordingWarnings(store storage.Storage, id uuid.UUID, status job.Status) []string {
	if store == nil {
		return nil
	}
	switch status {
	case job.StatusRecorded, job.StatusComposing, job.StatusComposed, job.StatusReviewRequired, job.StatusDone, job.StatusFailed:
	default:
		return nil
	}
	rc, err := store.Open(recording.ResultArtifactKey(id))
	if err != nil {
		return nil
	}
	defer rc.Close()
	var doc struct {
		Warnings []string `json:"warnings"`
	}
	if err := json.NewDecoder(rc).Decode(&doc); err != nil || len(doc.Warnings) == 0 {
		return nil
	}
	return doc.Warnings
}
