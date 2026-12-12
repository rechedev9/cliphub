package workers

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/recording"
)

func TestReuseEditorProbeOnlyForIdenticalPublication(t *testing.T) {
	dir := t.TempDir()
	source, published := filepath.Join(dir, "source.mp4"), filepath.Join(dir, "publish.mp4")
	if err := os.WriteFile(source, []byte("file"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(source, published); err != nil {
		t.Fatal(err)
	}
	a := recording.RecordingArtifact{SegmentID: "s", Type: "video", Role: "short", Path: source, SizeBytes: 4}
	if err := recording.ApplyProbeOutput(&a, []byte(`{"streams":[{"codec_type":"audio","codec_name":"aac","channels":2,"sample_rate":"48000","duration":"1.0"},{"codec_type":"video","codec_name":"h264","duration":"1.0","width":1080,"height":1920,"r_frame_rate":"60/1"}]}`)); err != nil {
		t.Fatal(err)
	}
	if a.Codec != "h264" || a.AudioStreams != 1 || a.AudioCodec != "aac" || a.Channels != 2 || a.SampleRate != 48000 || a.AudioDurationSeconds != 1 {
		t.Fatal(a)
	}
	s := editor.ShortResult{SegmentID: "s", Output: source, PublishPath: published, OutputArtifact: a, PublishArtifact: a}
	s.PublishArtifact.Path, s.PublishArtifact.Role = published, "publish"
	result := editor.Result{Shorts: []editor.ShortResult{s}}
	if err := probeRenderResult(context.Background(), nil, "ffprobe", &result); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(published); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(published, []byte("copy"), 0600); err != nil {
		t.Fatal(err)
	}
	if renderProbeIsCurrent(s, published) {
		t.Fatal("unverified copy accepted")
	}
}
