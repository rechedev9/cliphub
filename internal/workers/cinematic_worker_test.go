package workers

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tasks"
)

type oneJobRepo struct{ job job.Job }

func (r oneJobRepo) Get(context.Context, uuid.UUID) (job.Job, error)     { return r.job, nil }
func (r oneJobRepo) GetMeta(context.Context, uuid.UUID) (job.Job, error) { return r.job, nil }
func (r oneJobRepo) UpdateStatus(context.Context, uuid.UUID, job.Status, string) error {
	return nil
}

type cinematicTools struct {
	calls    []string
	editArgs [][]string
	failEdit func(args []string) error
	failKind cinematic.PasadaKind
	onRecord func()

	badSoundTakes int
}

func argAfter(args []string, flag string) string {
	i := slices.Index(args, flag)
	if i < 0 {
		return ""
	}
	return args[i+1]
}

func (c *cinematicTools) Run(_ context.Context, exe string, args ...string) ([]byte, error) {
	switch exe {
	case "recorder":
		var pasada cinematic.Pasada
		if err := readJSONFile(argAfter(args, "--pasada"), &pasada); err != nil {
			return nil, err
		}
		c.calls = append(c.calls, "record "+string(pasada.Kind))
		if c.onRecord != nil {
			c.onRecord()
		}
		if pasada.Kind == c.failKind {
			return nil, errors.New("CS2 closed")
		}
		out := argAfter(args, "--out")
		if err := os.MkdirAll(out, 0o750); err != nil {
			return nil, err
		}
		clip := filepath.Join(out, "clip.mp4")
		if err := os.WriteFile(clip, []byte("clip"), 0o600); err != nil {
			return nil, err
		}
		seconds := float64(pasada.TickEnd-pasada.TickStart) / float64(pasada.TickRate)
		sound := seconds
		if c.badSoundTakes > 0 && pasada.Kind == cinematic.PasadaPOV {
			c.badSoundTakes--
			sound += 5
		}
		return nil, writeJSONFile(filepath.Join(out, "recording-result.json"), recording.RecordingResult{Artifacts: []recording.RecordingArtifact{
			{Role: "segment", Type: "video", SegmentID: pasada.ID(), Path: clip, DurationSeconds: seconds, AudioDurationSeconds: sound},
		}})
	case "editor":
		c.calls = append(c.calls, "edit")
		c.editArgs = append(c.editArgs, slices.Clone(args))
		if c.failEdit != nil {
			if err := c.failEdit(args); err != nil {
				return nil, err
			}
		}
		return nil, os.WriteFile(argAfter(args, "--out"), []byte("video"), 0o600)
	default:
		return []byte("video,20.000000\naudio,20.000000\n"), nil
	}
}

func cinematicRequest() cinematicjob.Request {
	pov := cinematic.Pasada{
		Version: cinematic.PasadaVersion, Kind: cinematic.PasadaPOV, DemoSHA256: "demo", SteamID64: "76561198000000000",
		Round: 3, TickRate: 64, TickStart: 640, TickEnd: 1920, LiveEndTick: 1919, FPS: cinematic.CaptureFPS,
	}
	outside := pov
	outside.Kind, outside.SampleTicks = cinematic.PasadaExternal, cinematic.SampleTicks
	outside.Shots = []cinematic.Shot{{TickStart: 640, TickEnd: 640 + cinematic.SampleTicks, FOV: 55, Samples: []cinematic.CameraSample{{}, {}}}}
	return cinematicjob.Request{
		Plan:    cinematic.Plan{Options: cinematic.Options{Round: 3, Intensity: cinematic.IntensityMedium}, OutputFPS: 60, TotalFrames: 1200},
		Pasadas: []cinematic.Pasada{pov, outside},
	}
}

type cinematicHarness struct {
	t      *testing.T
	files  *storage.Local
	tools  *cinematicTools
	worker *CinematicWorker
	jobID  uuid.UUID
}

func newCinematicHarness(t *testing.T) cinematicHarness {
	t.Helper()
	files, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	j := job.Job{ID: uuid.New(), DemoPath: "demos/a.dem", KillPlan: &killplan.Plan{}}
	if err := files.Put(j.DemoPath, strings.NewReader("demo")); err != nil {
		t.Fatal(err)
	}
	tools := &cinematicTools{}
	worker := NewCinematicWorker(oneJobRepo{j}, files,
		RecordWorkerConfig{WorkDir: t.TempDir(), RecorderPath: "recorder", HLAEPath: "hlae", CS2Path: "cs2"},
		RenderWorkerConfig{WorkDir: t.TempDir(), EditorPath: "editor"})
	worker.runner = tools
	return cinematicHarness{t: t, files: files, tools: tools, worker: worker, jobID: j.ID}
}

func (h cinematicHarness) start(request cinematicjob.Request) error {
	h.t.Helper()
	run := uuid.New()
	if _, err := cinematicjob.Update(h.files, h.jobID, func(doc *cinematicjob.Document) error {
		doc.Run = &cinematicjob.Run{ID: run, Status: cinematicjob.StatusQueued}
		return nil
	}); err != nil {
		h.t.Fatal(err)
	}
	task, err := tasks.NewCinematicTask(tasks.CinematicPayload{JobID: h.jobID, RunID: run, Request: request})
	if err != nil {
		h.t.Fatal(err)
	}
	return h.worker.HandleCinematic(context.Background(), task)
}

func (h cinematicHarness) state() string {
	h.t.Helper()
	doc, err := cinematicjob.Read(h.files, h.jobID)
	if err != nil {
		h.t.Fatal(err)
	}
	raw, err := json.Marshal(struct {
		Status string
		Videos int
	}{doc.Run.Status, len(doc.Videos)})
	if err != nil {
		h.t.Fatal(err)
	}
	return string(raw)
}

func (h cinematicHarness) wantCalls(want ...string) {
	h.t.Helper()
	if !slices.Equal(h.tools.calls, want) {
		h.t.Fatalf("calls = %q, want %q", h.tools.calls, want)
	}
	h.tools.calls = nil
}

func TestCinematicReusesPasadas(t *testing.T) {
	h := newCinematicHarness(t)
	request := cinematicRequest()
	if err := h.start(request); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("record pov", "record external", "edit")
	if err := h.start(request); err != nil {
		t.Fatal(err)
	}
	h.wantCalls()
	request.Plan.Options.Intensity = cinematic.IntensityStrong
	if err := h.start(request); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("edit")
	if got := h.state(); got != `{"Status":"ready","Videos":1}` {
		t.Fatalf("state = %s", got)
	}
}

func TestCinematicRecordsATakeWithShiftedSoundAgain(t *testing.T) {
	h := newCinematicHarness(t)
	h.tools.badSoundTakes = 1
	if err := h.start(cinematicRequest()); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("record pov", "record pov", "record external", "edit")

	h = newCinematicHarness(t)
	h.tools.badSoundTakes = 2
	if err := h.start(cinematicRequest()); err == nil {
		t.Fatal("a take with shifted sound twice reported success")
	}
	h.wantCalls("record pov", "record pov")

	want := float64(cinematicRequest().Pasadas[1].TickEnd-cinematicRequest().Pasadas[1].TickStart) / 64
	external := cinematicRequest().Pasadas[1]
	result := recording.RecordingResult{Artifacts: []recording.RecordingArtifact{
		{Role: "segment", Type: "video", SegmentID: external.ID(), Path: "clip.mp4", DurationSeconds: want, AudioDurationSeconds: want + 5},
	}}
	if _, err := pasadaClip(result, external); err != nil {
		t.Fatalf("the unused sound of an external take was refused: %v", err)
	}
}

func TestCinematicRetryKeepsTheValidPasada(t *testing.T) {
	h := newCinematicHarness(t)
	h.tools.failKind = cinematic.PasadaExternal
	if err := h.start(cinematicRequest()); err == nil {
		t.Fatal("a failed capture reported success")
	}
	h.wantCalls("record pov", "record external")
	if got := h.state(); got != `{"Status":"failed","Videos":0}` {
		t.Fatalf("state = %s", got)
	}
	h.tools.failKind = ""
	if err := h.start(cinematicRequest()); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("record external", "edit")
}

func TestCinematicCancelledRunPublishesNothing(t *testing.T) {
	h := newCinematicHarness(t)
	h.tools.onRecord = func() {
		if _, err := cinematicjob.FailActive(h.files, h.jobID, "cancelled"); err != nil {
			t.Fatal(err)
		}
	}
	if err := h.start(cinematicRequest()); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("record pov")
	if got := h.state(); got != `{"Status":"failed","Videos":0}` {
		t.Fatalf("state = %s", got)
	}
}

func TestCinematicPassesOnlyTheNVENCEncoder(t *testing.T) {
	for _, tc := range []struct {
		name    string
		encoder string
		want    string
	}{
		{name: "NVENC", encoder: recording.EncoderNVENC, want: recording.EncoderNVENC},
		{name: "AMF keeps libx264", encoder: recording.EncoderAMF},
		{name: "software keeps libx264", encoder: ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setStudioRenderEncoderForTest(t, tc.encoder)
			h := newCinematicHarness(t)
			if err := h.start(cinematicRequest()); err != nil {
				t.Fatal(err)
			}
			h.wantCalls("record pov", "record external", "edit")
			args := h.tools.editArgs[0]
			if tc.want == "" {
				if slices.Contains(args, "--encoder") {
					t.Fatalf("render passed --encoder: %v", args)
				}
				return
			}
			if got := argAfter(args, "--encoder"); got != tc.want {
				t.Fatalf("--encoder = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestCinematicFallsBackToLibx264WhenTheHardwareEncoderFails(t *testing.T) {
	setStudioRenderEncoderForTest(t, recording.EncoderNVENC)
	h := newCinematicHarness(t)
	tries := 0
	h.tools.failEdit = func(args []string) error {
		tries++
		if tries > 1 {
			return nil
		}
		if got := argAfter(args, "--encoder"); got != recording.EncoderNVENC {
			t.Fatalf("first edit --encoder = %q, want %q", got, recording.EncoderNVENC)
		}
		return errors.New("exit status 1: [h264_nvenc @ 0x1] OpenEncodeSessionEx failed: out of memory")
	}
	if err := h.start(cinematicRequest()); err != nil {
		t.Fatalf("render with hardware fallback = %v, want success", err)
	}
	h.wantCalls("record pov", "record external", "edit", "edit")
	if slices.Contains(h.tools.editArgs[1], "--encoder") {
		t.Fatalf("fallback edit kept the hardware encoder: %v", h.tools.editArgs[1])
	}
	if got := h.state(); got != `{"Status":"ready","Videos":1}` {
		t.Fatalf("state = %s", got)
	}
}

func TestCinematicDoesNotRetryAnUnrelatedEditFailure(t *testing.T) {
	setStudioRenderEncoderForTest(t, recording.EncoderNVENC)
	h := newCinematicHarness(t)
	h.tools.failEdit = func([]string) error {
		return errors.New("[h264_nvenc @ 0x1] Loaded NVENC API version\nError muxing a packet: No space left on device")
	}
	if err := h.start(cinematicRequest()); err == nil {
		t.Fatal("a failed edit reported success")
	}
	h.wantCalls("record pov", "record external", "edit")
	if got := h.state(); got != `{"Status":"failed","Videos":0}` {
		t.Fatalf("state = %s", got)
	}
}

func TestCinematicPreviewNeedsARecordingAndRecordsNothing(t *testing.T) {
	h := newCinematicHarness(t)
	preview := cinematicRequest()
	preview.Preview = &cinematicjob.Stretch{FirstFrame: 0, EndFrame: 360}
	if err := h.start(preview); err == nil {
		t.Fatal("a preview without a recording reported success")
	}
	h.wantCalls()
	if err := h.start(cinematicRequest()); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("record pov", "record external", "edit")
	if err := h.start(preview); err != nil {
		t.Fatal(err)
	}
	h.wantCalls("edit")
	if got := h.state(); got != `{"Status":"ready","Videos":1}` {
		t.Fatalf("state = %s", got)
	}
}
