package recording

import (
	"bytes"
	"context"
	"encoding/binary"
	"math"
	"math/rand/v2"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"
)

const testRate = 48000

func testSignal(seconds float64) []float64 {
	rng := rand.New(rand.NewPCG(7, 11))
	x := make([]float64, int(seconds*testRate))
	for i := range x {
		t := float64(i) / testRate
		x[i] = 0.1*math.Sin(2*math.Pi*220*t) + 0.01*(rng.Float64()-0.5)
	}
	return x
}

func insertGap(x []float64, at, seconds float64) {
	clear(x[int(at*testRate):int((at+seconds)*testRate)])
}

func insertStep(x []float64, at float64) {
	x[int(at*testRate)] += 0.4
}

func testWAV(x []float64) []byte {
	var b bytes.Buffer
	size := uint32(len(x) * 4)
	b.WriteString("RIFF")
	_ = binary.Write(&b, binary.LittleEndian, 36+size)
	b.WriteString("WAVEfmt ")
	for _, field := range []any{uint32(16), uint16(1), uint16(2), uint32(testRate), uint32(testRate * 4), uint16(4), uint16(16)} {
		_ = binary.Write(&b, binary.LittleEndian, field)
	}
	b.WriteString("data")
	_ = binary.Write(&b, binary.LittleEndian, size)
	for _, v := range x {
		s := int16(max(-1, min(v, 0.999)) * 32767)
		_ = binary.Write(&b, binary.LittleEndian, [2]int16{s, s})
	}
	return b.Bytes()
}

func assertDefects(t *testing.T, got []AudioDefect, want ...AudioDefect) {
	t.Helper()
	same := func(a, b AudioDefect) bool {
		return a.Kind == b.Kind && a.Stage == b.Stage && math.Abs(a.Seconds-b.Seconds) < 0.01
	}
	if !slices.EqualFunc(got, want, same) {
		t.Fatalf("defects = %+v, want %+v", got, want)
	}
}

func TestScanFindsInsertedGapsAndStepsAtTheirTime(t *testing.T) {
	x := testSignal(23)
	insertGap(x, 1.5, 0.012)
	insertStep(x, 4.25)
	insertGap(x, audioChunkSeconds-0.005, 0.01)
	insertGap(x, 2*audioChunkSeconds+0.999, 0.02)

	got, err := scanWAV(bytes.NewReader(testWAV(x)))
	if err != nil {
		t.Fatal(err)
	}

	assertDefects(t, got[:2],
		AudioDefect{Kind: AudioDefectGap, Seconds: 1.5},
		AudioDefect{Kind: AudioDefectClick, Seconds: 4.25})
	var times []float64
	for _, defect := range got {
		if defect.Kind == AudioDefectGap {
			times = append(times, defect.Seconds)
		}
	}
	want := []float64{1.5, 9.995, 20.999}
	if !slices.EqualFunc(times, want, func(a, b float64) bool { return math.Abs(a-b) < 0.003 }) {
		t.Fatalf("gap times = %v, want %v", times, want)
	}
}

func TestScanAcceptsGunshotsExplosionsAndRealSilence(t *testing.T) {
	rng := rand.New(rand.NewPCG(3, 5))
	x := testSignal(8)
	burst := func(at, seconds, level, decay float64) {
		for i := range int(seconds * testRate) {
			x[int(at*testRate)+i] += level * math.Exp(-float64(i)/(decay*testRate)) * (2*rng.Float64() - 1)
		}
	}
	burst(1, 0.3, 0.9, 0.05)
	burst(1.1, 0.3, 0.9, 0.05)
	burst(2, 1, 0.8, 0.3)
	for i := range testRate / 2 {
		x[3*testRate+i] *= math.Exp(-float64(i) / (0.02 * testRate))
	}
	clear(x[int(3.5*testRate) : 5*testRate])
	for i := range testRate / 2 {
		x[5*testRate+i] *= float64(i) / (testRate / 2)
	}

	got, err := scanWAV(bytes.NewReader(testWAV(x)))
	if err != nil {
		t.Fatal(err)
	}

	assertDefects(t, got)
}

func TestCheckCaptureAudioNamesTheFirstStage(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	dir := t.TempDir()
	write := func(name string, x []float64) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, testWAV(x), 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	hlae := testSignal(3)
	insertGap(hlae, 1, 0.012)
	muxed := slices.Clone(hlae)
	insertGap(muxed, 2, 0.012)
	artifacts := []RecordingArtifact{
		{SegmentID: "seg-001", TakeID: "take0000", Role: "raw", Type: "audio", Path: write("audio.wav", hlae)},
		{SegmentID: "seg-001", TakeID: "take0000", Role: "segment", Type: "video", Path: write("seg-001.wav", muxed), SizeBytes: 1},
	}

	if failures := CheckCaptureAudio(context.Background(), ffmpeg, artifacts); len(failures) != 0 {
		t.Fatalf("failures = %v", failures)
	}

	assertDefects(t, artifacts[1].AudioDefects,
		AudioDefect{Kind: AudioDefectGap, Seconds: 1, Stage: AudioStageHLAE},
		AudioDefect{Kind: AudioDefectGap, Seconds: 2, Stage: AudioStageSegment})
	result := RecordingResult{Artifacts: artifacts, Warnings: []string{"raw take count = 1, want 2", AudioDefectPrefix + "stale"}}
	RefreshAudioWarnings(&result)
	want := []string{
		"raw take count = 1, want 2",
		"audio defect: gap at 1.000s in take take0000 of segment seg-001, first seen in HLAE audio",
		"audio defect: gap at 2.000s in take take0000 of segment seg-001, first seen in muxed segment",
	}
	if !slices.Equal(result.Warnings, want) {
		t.Fatalf("warnings = %q, want %q", result.Warnings, want)
	}
}

func TestCheckCaptureAudioComparesASharedClipWithTheTakeThatMadeIt(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	dir := t.TempDir()
	take := func(id string, gapAt float64) []RecordingArtifact {
		x := testSignal(3)
		insertGap(x, gapAt, 0.012)
		if err := os.MkdirAll(filepath.Join(dir, id), 0o750); err != nil {
			t.Fatal(err)
		}
		audio, video := filepath.Join(dir, id, "audio.wav"), filepath.Join(dir, id, "video.mp4")
		if err := os.WriteFile(audio, testWAV(x), 0o600); err != nil {
			t.Fatal(err)
		}
		if out, err := exec.Command(ffmpeg, "-v", "error", "-f", "lavfi", "-i", "color=s=64x64:r=10:d=3", "-c:v", "mpeg4", video).CombinedOutput(); err != nil {
			t.Fatalf("make take video: %v: %s", err, out)
		}
		return []RecordingArtifact{
			{SegmentID: "seg-001", TakeID: id, Role: "raw", Type: "video", Path: video},
			{SegmentID: "seg-001", TakeID: id, Role: "raw", Type: "audio", Path: audio},
		}
	}
	raw := slices.Concat(take("take0001", 2), take("take0000", 1))
	plan := RecordingPlan{OutputDir: dir, Segments: []RecordingSegment{{ID: "seg-001"}}}
	artifacts := append(raw, MuxSegmentClips(context.Background(), plan, raw, ffmpeg, "")...)

	if failures := CheckCaptureAudio(context.Background(), ffmpeg, artifacts); len(failures) != 0 {
		t.Fatalf("failures = %v", failures)
	}

	want := []string{"audio defect: gap at 1.000s in take take0000 of segment seg-001, first seen in HLAE audio"}
	if got := AudioDefectWarnings(artifacts); !slices.Equal(got, want) {
		t.Fatalf("warnings = %q, want %q", got, want)
	}
}

func TestDropMusicDefectsKeepsTheOnesTheMusicDoesNotExplain(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	track := testSignal(1)
	insertGap(track, 0.9, 0.1)
	path := filepath.Join(t.TempDir(), "track.wav")
	if err := os.WriteFile(path, testWAV(track), 0o600); err != nil {
		t.Fatal(err)
	}
	gap := func(start, end float64) AudioDefect {
		return AudioDefect{Kind: AudioDefectGap, Seconds: start, EndSeconds: end}
	}
	click := AudioDefect{Kind: AudioDefectClick, Seconds: 0.95, EndSeconds: 0.95}
	fault := gap(1.5, 1.52)
	for _, tc := range []struct {
		name   string
		filter string
		found  []AudioDefect
		want   []AudioDefect
	}{
		{"every loop of the track", "", []AudioDefect{gap(0.9, 1), click, fault, gap(1.9, 2), gap(2.9, 3)}, []AudioDefect{click, fault}},
		{"a track that starts later", "atrim=start=0.5,asetpts=PTS-STARTPTS", []AudioDefect{gap(0.4, 0.5), gap(0.9, 1), gap(1.4, 1.5)}, []AudioDefect{gap(0.9, 1)}},
		{"a drop before the kill", "volume='if(between(t,1.4,1.7),0,1)':eval=frame", []AudioDefect{gap(1.43, 1.68)}, []AudioDefect{}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := DropMusicDefects(context.Background(), ffmpeg, MusicBed{Path: path, Filter: tc.filter}, tc.found)
			if err != nil {
				t.Fatal(err)
			}
			if !slices.Equal(got, tc.want) {
				t.Fatalf("kept = %+v, want %+v", got, tc.want)
			}
		})
	}
}

func TestScanAcceptsAudioThatIsCutAtTheEndOfTheFile(t *testing.T) {
	x := testSignal(3)
	x[len(x)-1] = 0.6
	padded := append(slices.Clone(x), make([]float64, 512)...)
	for _, signal := range [][]float64{x, padded} {
		got, err := scanWAV(bytes.NewReader(testWAV(signal)))
		if err != nil {
			t.Fatal(err)
		}
		assertDefects(t, got)
	}
}

func TestDropMusicDefectsDropsTheClicksOfTheTrack(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	track := testSignal(2)
	insertStep(track, 0.5)
	path := filepath.Join(t.TempDir(), "track.wav")
	if err := os.WriteFile(path, testWAV(track), 0o600); err != nil {
		t.Fatal(err)
	}
	click := func(at float64) AudioDefect {
		return AudioDefect{Kind: AudioDefectClick, Seconds: at, EndSeconds: at}
	}
	got, err := DropMusicDefects(context.Background(), ffmpeg, MusicBed{Path: path}, []AudioDefect{click(0.5), click(1.3), click(2.5)})
	if err != nil {
		t.Fatal(err)
	}
	assertDefects(t, got, click(1.3))
}

func TestCheckCaptureAudioTellsUncheckedFromClean(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not found")
	}
	dir := t.TempDir()
	x := testSignal(3)
	insertGap(x, 1, 0.012)
	clip := filepath.Join(dir, "seg-001.wav")
	if err := os.WriteFile(clip, testWAV(x), 0o600); err != nil {
		t.Fatal(err)
	}
	artifacts := []RecordingArtifact{
		{SegmentID: "seg-001", TakeID: "take0000", Role: "raw", Type: "audio", Path: filepath.Join(dir, "missing.wav")},
		{SegmentID: "seg-001", TakeID: "take0000", Role: "segment", Type: "video", Path: clip, SizeBytes: 1},
		{SegmentID: "seg-002", TakeID: "take0001", Role: "segment", Type: "video", Path: filepath.Join(dir, "missing.mp4"), SizeBytes: 1},
	}
	if failures := CheckCaptureAudio(context.Background(), ffmpeg, artifacts); len(failures) != 2 {
		t.Fatalf("failures = %q, want one for the WAV and one for the clip", failures)
	}
	assertDefects(t, artifacts[1].AudioDefects, AudioDefect{Kind: AudioDefectGap, Seconds: 1, Stage: audioStageSegmentOnly})
	if !artifacts[1].AudioChecked || artifacts[2].AudioChecked {
		t.Fatalf("checked = %v, %v, want true, false", artifacts[1].AudioChecked, artifacts[2].AudioChecked)
	}
}
