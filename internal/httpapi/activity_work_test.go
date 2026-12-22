package httpapi

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/teamvoice"
	"github.com/rechedev9/cliphub/internal/voicecomms"
	"github.com/rechedev9/cliphub/internal/voiceplugin"
)

const blockingFFmpegEnv = "ZV_TEST_BLOCKING_FFMPEG"

func blockUntilReleased(release string) {
	for range 3000 {
		if _, err := os.Stat(release); err == nil {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	os.Exit(1)
}

func waitIdle(t *testing.T, activity *Activity) {
	t.Helper()
	for deadline := time.Now().Add(20 * time.Second); len(activity.busy()) != 0; {
		if time.Now().After(deadline) {
			t.Fatalf("still busy: %v", activity.busy())
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func TestStreamScanAndSummaryCountAsBusyWhileTheyRun(t *testing.T) {
	for _, tc := range []struct{ route, kind string }{{"plays", "scan"}, {"summary", "render"}} {
		t.Run(tc.route, func(t *testing.T) {
			files, err := storage.NewLocal(t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			id := uuid.New()
			repo := newFakeStreamRepo()
			if err := repo.Create(context.Background(), &streamclips.Job{ID: id, Status: streamclips.StatusReady, SourcePath: streamclips.SourceKey(id), Probe: streamclips.SourceProbe{DurationSeconds: 5}}); err != nil {
				t.Fatal(err)
			}
			scan := `{"status":"done","plays":[{"id":"a","start_seconds":1,"end_seconds":2}]}`
			if err := files.Put(streamclips.PlaysKey(id), strings.NewReader(scan)); err != nil {
				t.Fatal(err)
			}
			release := filepath.Join(t.TempDir(), "release")
			t.Setenv(blockingFFmpegEnv, release)
			activity := NewActivity(nil)
			h := NewHandlers(newFakeRepo(), files, &fakeQueue{}, WithStreamRepository(repo), WithStreamFFmpeg(os.Args[0]), WithCapabilities(Capabilities{Activity: activity}))
			env := libraryTestEnv{t: t, h: h, router: Routes(h)}

			env.json(http.MethodPost, "/api/stream-jobs/"+id.String()+"/"+tc.route, nil, http.StatusAccepted, nil)

			if got := activity.busy(); !slices.Equal(got, []string{tc.kind}) {
				t.Errorf("busy = %v, want %v", got, tc.kind)
			}
			if err := os.WriteFile(release, nil, 0o600); err != nil {
				t.Fatal(err)
			}
			waitIdle(t, activity)
		})
	}
}

type heldDemoVoice struct {
	fakeDemoVoice
	release chan struct{}
}

func (f *heldDemoVoice) ExtractDemoVoice(ctx context.Context, job DemoVoiceJob) ([]voicecomms.Track, error) {
	<-f.release
	return f.fakeDemoVoice.ExtractDemoVoice(ctx, job)
}

func TestDemoVoiceAndTranscriptionCountAsBusyWhileTheyRun(t *testing.T) {
	repo := store.NewMemoryLibraryRepository()
	files := localFakeStorage{fakeStorage: newFakeStorage(), root: t.TempDir()}
	extractor := &heldDemoVoice{release: make(chan struct{})}
	transcriber := &fakeTranscriber{state: teamvoice.TranscriberInstalled, gate: make(chan struct{})}
	activity := NewActivity(nil)
	h := NewHandlers(newFakeRepo(), files, &fakeQueue{}, WithLibrary(repo), WithCapabilities(Capabilities{Activity: activity}),
		WithVoice(VoiceDeps{Dir: t.TempDir(), Media: fakeVoiceMedia{}, Transcriber: transcriber, DemoVoice: extractor}))
	env := voiceTestEnv{libraryTestEnv: libraryTestEnv{t: t, repo: repo, storage: files.fakeStorage, h: h, router: Routes(h)}}
	m := env.seedLibraryMatch("busy-voice", "Alpha", "Bravo")
	base := "/api/library/matches/" + m.ID.String() + "/voice"
	d, err := repo.GetDemo(context.Background(), m.DemoID)
	if err != nil {
		t.Fatal(err)
	}
	demoPath, _ := files.ResolvePath(d.Path)
	if err := os.MkdirAll(filepath.Dir(demoPath), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(demoPath, []byte("demo"), 0o600); err != nil {
		t.Fatal(err)
	}

	env.json(http.MethodPost, base+"/demo", nil, http.StatusAccepted, nil)
	if got := activity.busy(); !slices.Equal(got, []string{"voice"}) {
		t.Errorf("busy while extracting = %v, want voice", got)
	}
	close(extractor.release)
	waitIdle(t, activity)

	if res := env.upload(base, map[string]string{"ts3.wav": "mono recording"}); res.StatusCode != http.StatusOK {
		t.Fatalf("import = %d", res.StatusCode)
	}
	env.json(http.MethodPost, base+"/transcribe", nil, http.StatusAccepted, nil)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	h.StartVoice(ctx)
	for deadline := time.Now().Add(5 * time.Second); !slices.Equal(activity.busy(), []string{"transcription"}); {
		if time.Now().After(deadline) {
			t.Fatalf("busy while transcribing = %v, want transcription", activity.busy())
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(transcriber.gate)
	waitIdle(t, activity)
}

func TestAnUnfinishedTeamSpeakRecordingCountsAsBusy(t *testing.T) {
	plugin := voiceplugin.Dir(t.TempDir())
	h := NewHandlers(newFakeRepo(), newFakeStorage(), &fakeQueue{}, WithVoice(VoiceDeps{Dir: t.TempDir(), Plugin: VoicePluginDeps{Dir: plugin}}))
	recording, err := plugin.Recording("20260102-030405-abcd")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(recording, 0o750); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		state string
		want  []string
	}{{voiceplugin.StateRecording, []string{"voice_recording"}}, {voiceplugin.StateComplete, []string{}}} {
		body := `{"format":1,"state":"` + tc.state + `","sample_rate":48000,"started_at_ms":1,"tracks":[]}`
		if err := os.WriteFile(filepath.Join(recording, "manifest.json"), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := h.busyKinds(); !slices.Equal(got, tc.want) {
			t.Errorf("busy with a %s recording = %v, want %v", tc.state, got, tc.want)
		}
	}
}
