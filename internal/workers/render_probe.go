package workers

import (
	"context"
	"os"
	"sync"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/recording"
)

func renderProbeIsCurrent(short editor.ShortResult, path string) bool {
	a := short.OutputArtifact
	if a.Path != short.Output || a.ProbeError != "" || a.VideoStreams != 1 || a.Width <= 0 || a.Height <= 0 || a.Codec == "" || a.FrameRate == "" || a.DurationSeconds <= 0 || a.SizeBytes <= 0 {
		return false
	}
	source, err := os.Stat(a.Path)
	if err != nil || !source.Mode().IsRegular() || source.Size() != a.SizeBytes {
		return false
	}
	if path == a.Path && short.PublishPath == "" {
		return true
	}
	b := short.PublishArtifact
	if b.Path != path || b.ProbeError != "" || b.SizeBytes != a.SizeBytes || b.VideoStreams != 1 || b.Codec != a.Codec || b.DurationSeconds != a.DurationSeconds || b.Width != a.Width || b.Height != a.Height || b.FrameRate != a.FrameRate {
		return false
	}
	dest, err := os.Stat(path)
	return err == nil && os.SameFile(source, dest)
}

func probeRenderResult(ctx context.Context, runner commandRunner, ffprobePath string, result *editor.Result) error {
	var (
		wg       sync.WaitGroup
		mu       sync.Mutex
		firstErr error
	)
	sem := make(chan struct{}, probeConcurrency)
	for i := range result.Shorts {
		short := &result.Shorts[i]
		path := short.PublishPath
		role := "publish"
		if path == "" {
			path = short.Output
			role = "short"
		}
		if path == "" || renderProbeIsCurrent(*short, path) {
			continue
		}
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			artifact, err := probeVideoArtifact(ctx, runner, ffprobePath, short.SegmentID, role, path)
			if err != nil {
				artifact = recording.RecordingArtifact{
					SegmentID:  short.SegmentID,
					Role:       role,
					Type:       "video",
					Path:       path,
					ProbeError: err.Error(),
				}
				mu.Lock()
				if firstErr == nil {
					firstErr = err
				}
				mu.Unlock()
			}
			if role == "publish" {
				short.PublishArtifact = artifact
			} else {
				short.OutputArtifact = artifact
			}
		}()
	}
	wg.Wait()
	return firstErr
}

func probeVideoArtifact(ctx context.Context, runner commandRunner, ffprobePath, segmentID, role, path string) (recording.RecordingArtifact, error) {
	out, err := runner.Run(ctx, ffprobePath,
		"-v", "error",
		"-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,duration,nb_frames,channels,sample_rate:format=duration,size",
		"-of", "json",
		path,
	)
	artifact := recording.RecordingArtifact{
		SegmentID: segmentID,
		Role:      role,
		Type:      "video",
		Path:      path,
	}
	if stat, statErr := os.Stat(path); statErr == nil {
		artifact.SizeBytes = stat.Size()
	}
	if err != nil {
		artifact.ProbeError = err.Error()
		return artifact, err
	}
	if err := recording.ApplyProbeOutput(&artifact, out); err != nil {
		artifact.ProbeError = err.Error()
		return artifact, err
	}
	return artifact, nil
}
