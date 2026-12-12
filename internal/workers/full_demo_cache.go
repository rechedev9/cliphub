package workers

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path"
	"path/filepath"
	"reflect"
	"sort"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
)

func fullDemoCachedArtifacts(ctx context.Context, store storage.Storage, state renderplan.RenderVariantState, short editor.ShortResult) ([]string, bool, error) {
	if short.FullDemo == nil || !renderplan.SameFullDemoRequest(state.FullDemo, &short.FullDemo.Approved) {
		return nil, false, nil
	}
	ref, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactVideo, short.SegmentID)
	if err != nil {
		return nil, false, err
	}
	if err := mediaassets.VerifyContent(ctx, store, ref.Key, short.FullDemo.Delivery.ContentSHA256, 64<<30); err != nil {
		return nil, false, ctx.Err()
	}
	return fullDemoCachedDocuments(store, short, ref.Key)
}

func fullDemoCachedDocuments(store storage.Storage, short editor.ShortResult, videoKey string) ([]string, bool, error) {
	prefix := path.Dir(path.Dir(videoKey))
	var keys []string
	for name, expected := range editor.FullDemoDocumentFiles(*short.FullDemo) {
		key := path.Join(prefix, name)
		reader, err := store.Open(key)
		if err != nil {
			if storage.IsNotExist(err) {
				return nil, false, nil
			}
			return nil, false, err
		}
		body, readErr := io.ReadAll(io.LimitReader(reader, (4<<20)+1))
		closeErr := reader.Close()
		if readErr != nil {
			return nil, false, readErr
		}
		if closeErr != nil {
			return nil, false, closeErr
		}
		if len(body) > 4<<20 {
			return nil, false, nil
		}
		want, err := json.Marshal(expected)
		if err != nil {
			return nil, false, err
		}
		var actualValue, expectedValue any
		if json.Unmarshal(body, &actualValue) != nil {
			return nil, false, nil
		}
		if err := json.Unmarshal(want, &expectedValue); err != nil {
			return nil, false, err
		}
		if !reflect.DeepEqual(actualValue, expectedValue) {
			return nil, false, nil
		}
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys, true, nil
}

func (w *RenderWorker) previousFullDemo(j job.Job, snapshot recapplan.Snapshot, dir string) *editor.FullDemoPrevious {
	state, exists, err := w.readRenderVariantState(j.ID, editor.PresetGameplayPOV60)
	if err != nil || !exists || state == nil || state.RenderResultKey == "" || !renderplan.SameFullDemoRequest(state.FullDemo, &snapshot) {
		return nil
	}
	r, err := w.storage.Open(state.RenderResultKey)
	if err != nil {
		return nil
	}
	defer r.Close()
	var result editor.Result
	if json.NewDecoder(io.LimitReader(r, 32<<20)).Decode(&result) != nil || len(result.Shorts) != 1 || renderplan.ValidateRenderVariantRunResult(result) != nil {
		return nil
	}
	short := result.Shorts[0]
	if short.FullDemo == nil || short.FullDemo.Effective.Input.DemoSHA256 != snapshot.Document.Input.DemoSHA256 {
		return nil
	}
	ref, err := renderplan.NewRenderVariantArtifactRefForState(*state, renderplan.RenderVariantArtifactVideo, short.SegmentID)
	if err != nil {
		return nil
	}
	if _, ok, err := fullDemoCachedDocuments(w.storage, short, ref.Key); err != nil || !ok {
		return nil
	}
	prior := &editor.FullDemoPrevious{Tracks: short.FullDemo.TrackLevels}
	if short.Performance != nil && short.Performance.FullDemoTiming != nil {
		for _, stage := range short.Performance.FullDemoTiming.Stages {
			switch stage.Stage {
			case "items", "assembly":
				prior.VideoMS += stage.WallMS
			case "items_audio", "audio_assembly", "audio_candidate_encode", "audio_candidate_analysis", "final_audio_analysis":
				prior.AudioMS += stage.WallMS
			}
		}
	}
	delivery := short.FullDemo.Delivery
	if resolver, ok := w.storage.(storagePathResolver); ok && recapplan.ValidHash(delivery.VideoFingerprint) {
		path := filepath.Join(dir, "previous-delivery.mp4")
		if src, err := resolver.ResolvePath(ref.Key); err == nil && os.Link(src, path) == nil {
			prior.Path, prior.SHA256, prior.VideoFingerprint = path, delivery.ContentSHA256, delivery.VideoFingerprint
		}
	}
	return prior
}
