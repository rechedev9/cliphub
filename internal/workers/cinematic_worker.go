package workers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/cinematicrender"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tasks"
)

const (
	cinematicSourceSlack = 0.25
	cinematicVideoSlack  = 0.2
	cinematicAudioSlack  = 0.25
)

var errPasadaAudio = errors.New("the captured sound does not match the picture")

type CinematicWorker struct {
	repo    StatusRepository
	storage storage.Storage
	capture RecordWorkerConfig
	render  RenderWorkerConfig
	runner  commandRunner
}

func NewCinematicWorker(repo StatusRepository, store storage.Storage, capture RecordWorkerConfig, render RenderWorkerConfig) *CinematicWorker {
	return &CinematicWorker{repo: repo, storage: store, capture: capture.withDefaults(), render: render.withDefaults(), runner: execCommandRunner{}}
}

type cinematicRun struct {
	worker  *CinematicWorker
	payload tasks.CinematicPayload
	job     job.Job
	workDir string
}

func (w *CinematicWorker) HandleCinematic(ctx context.Context, t *asynq.Task) (err error) {
	var payload tasks.CinematicPayload
	if err := json.Unmarshal(t.Payload(), &payload); err != nil {
		return fmt.Errorf("decode payload: %w", err)
	}
	defer func() {
		if errors.Is(err, cinematicjob.ErrSuperseded) {
			err = nil
		}
		if err == nil {
			return
		}
		logWorkerError(payload.JobID, tasks.TypeCinematic, err)
		_, stateErr := cinematicjob.UpdateRun(w.storage, payload.JobID, payload.RunID, func(doc *cinematicjob.Document) {
			doc.Run.Status, doc.Run.Phase, doc.Run.Error = cinematicjob.StatusFailed, "", err.Error()
		})
		if stateErr != nil && !errors.Is(stateErr, cinematicjob.ErrSuperseded) {
			logWorkerError(payload.JobID, "write failed Cinemática state", stateErr)
		}
	}()
	if err := payload.Request.Validate(); err != nil {
		return err
	}
	j, err := w.repo.Get(ctx, payload.JobID)
	if err != nil {
		return fmt.Errorf("load job %s: %w", payload.JobID, err)
	}
	if j.KillPlan == nil {
		return fmt.Errorf("job %s has no kill plan", j.ID)
	}
	workDir, cleanup, err := prepareStageDir(w.capture.WorkDir, j.ID, cinematicjob.Variant)
	if err != nil {
		return err
	}
	defer cleanup()
	run := cinematicRun{worker: w, payload: payload, job: j, workDir: workDir}
	return run.execute(ctx)
}

func (r cinematicRun) phase(phase string) error {
	_, err := cinematicjob.UpdateRun(r.worker.storage, r.job.ID, r.payload.RunID, func(doc *cinematicjob.Document) {
		doc.Run.Status, doc.Run.Phase = cinematicjob.StatusRunning, phase
	})
	return err
}

func (r cinematicRun) execute(ctx context.Context) error {
	request := r.payload.Request
	files := r.worker.storage
	keys := make([]string, len(request.Pasadas))
	for i, pasada := range request.Pasadas {
		key, err := cinematicjob.PasadaKey(pasada)
		if err != nil {
			return err
		}
		keys[i] = key
	}
	renderKey, err := cinematicjob.RenderKey(request.Plan, keys)
	if err != nil {
		return err
	}
	round := request.Plan.Options.Round
	if request.Preview != nil {
		return r.preview(ctx, renderKey)
	}
	ready, err := r.videoReady(round, renderKey)
	if err != nil {
		return err
	}
	if ready {
		_, err := cinematicjob.UpdateRun(files, r.job.ID, r.payload.RunID, func(doc *cinematicjob.Document) {
			doc.Run.Status, doc.Run.Phase = cinematicjob.StatusReady, ""
		})
		return err
	}
	sources := map[cinematic.PasadaKind]string{}
	for _, pasada := range request.Pasadas {
		source, err := r.pasada(ctx, pasada)
		if err != nil {
			return err
		}
		sources[pasada.Kind] = source
	}
	out, err := r.edit(ctx, sources)
	if err != nil {
		return err
	}
	if err := r.phase(cinematicjob.PhaseValidating); err != nil {
		return err
	}
	seconds, err := r.validateVideo(ctx, out)
	if err != nil {
		return err
	}
	video := cinematicjob.Video{
		Round: round, Options: request.Plan.Options, Player: request.Plan.Player, Map: request.Plan.Map,
		Seconds: seconds, RenderKey: renderKey, CreatedAt: time.Now().UTC(),
	}
	file, err := os.Open(out)
	if err != nil {
		return err
	}
	defer file.Close()
	if err := r.phase(cinematicjob.PhaseValidating); err != nil {
		return err
	}
	stored := cinematicjob.VideoKey(r.job.ID, round, renderKey)
	if err := files.Put(stored, file); err != nil {
		return fmt.Errorf("store the Cinemática: %w", err)
	}
	replaced := ""
	_, err = cinematicjob.UpdateRun(files, r.job.ID, r.payload.RunID, func(doc *cinematicjob.Document) {
		if previous, ok := doc.Video(round); ok {
			replaced = cinematicjob.VideoKey(r.job.ID, round, previous.RenderKey)
		}
		doc.Publish(video)
		doc.Run.Status, doc.Run.Phase = cinematicjob.StatusReady, ""
	})
	if err != nil {
		replaced = stored
	}
	if deleter, ok := files.(renderRevisionDeleter); ok && replaced != "" && (err != nil || replaced != stored) {
		if deleteErr := deleter.DeleteTree(replaced); deleteErr != nil {
			log.Printf("worker job=%s task=%s delete replaced video: %v", r.job.ID, tasks.TypeCinematic, deleteErr)
		}
	}
	return err
}

func (r cinematicRun) preview(ctx context.Context, renderKey string) error {
	files := r.worker.storage
	request := r.payload.Request
	round, stretch := request.Plan.Options.Round, *request.Preview
	stored, err := cinematicjob.PreviewPath(r.job.ID, round, renderKey, stretch)
	if err != nil {
		return err
	}
	exists, err := files.Exists(stored)
	if err != nil {
		return err
	}
	if !exists {
		sources := map[cinematic.PasadaKind]string{}
		for _, pasada := range request.Pasadas {
			recorded, err := cinematicjob.PasadaPath(r.job.ID, pasada)
			if err != nil {
				return err
			}
			local := filepath.Join(r.workDir, pasada.ID()+".mp4")
			if err := materializeStorageFile(files, recorded, local); err != nil {
				return fmt.Errorf("read the stored %s pasada: %w", pasada.Kind, err)
			}
			sources[pasada.Kind] = local
		}
		out, err := r.edit(ctx, sources)
		if err != nil {
			return err
		}
		file, err := os.Open(out)
		if err != nil {
			return err
		}
		defer file.Close()
		if err := files.Put(stored, file); err != nil {
			return fmt.Errorf("store the preview: %w", err)
		}
	}
	replaced := ""
	_, err = cinematicjob.UpdateRun(files, r.job.ID, r.payload.RunID, func(doc *cinematicjob.Document) {
		if doc.Preview != nil && doc.Preview.Key != stored {
			replaced = doc.Preview.Key
		}
		doc.Preview = &cinematicjob.Preview{Round: round, Key: stored, Stretch: stretch, CreatedAt: time.Now().UTC()}
		doc.Run.Status, doc.Run.Phase = cinematicjob.StatusReady, ""
	})
	if err != nil {
		replaced = stored
		if doc, readErr := cinematicjob.Read(files, r.job.ID); readErr != nil || (doc.Preview != nil && doc.Preview.Key == stored) {
			replaced = ""
		}
	}
	if deleter, ok := files.(renderRevisionDeleter); ok && replaced != "" {
		if deleteErr := deleter.DeleteTree(replaced); deleteErr != nil {
			log.Printf("worker job=%s task=%s delete replaced preview: %v", r.job.ID, tasks.TypeCinematic, deleteErr)
		}
	}
	return err
}

func (r cinematicRun) videoReady(round int, renderKey string) (bool, error) {
	doc, err := cinematicjob.Read(r.worker.storage, r.job.ID)
	if err != nil {
		return false, err
	}
	video, ok := doc.Video(round)
	if !ok || video.RenderKey != renderKey {
		return false, nil
	}
	return r.worker.storage.Exists(cinematicjob.VideoKey(r.job.ID, round, renderKey))
}

func (r cinematicRun) pasada(ctx context.Context, pasada cinematic.Pasada) (string, error) {
	files := r.worker.storage
	stored, err := cinematicjob.PasadaPath(r.job.ID, pasada)
	if err != nil {
		return "", err
	}
	local := filepath.Join(r.workDir, pasada.ID()+".mp4")
	exists, err := files.Exists(stored)
	if err != nil {
		return "", err
	}
	if exists {
		if err := materializeStorageFile(files, stored, local); err != nil {
			return "", fmt.Errorf("read the stored %s pasada: %w", pasada.Kind, err)
		}
		return local, nil
	}
	phase := cinematicjob.PhaseCapturingPOV
	if pasada.Kind == cinematic.PasadaExternal {
		phase = cinematicjob.PhaseCapturingExternal
	}
	if err := r.phase(phase); err != nil {
		return "", err
	}
	captured, err := r.capture(ctx, pasada)
	if errors.Is(err, errPasadaAudio) && ctx.Err() == nil {
		log.Printf("worker job=%s task=%s record the %s pasada again: %v", r.job.ID, tasks.TypeCinematic, pasada.Kind, err)
		if err := os.RemoveAll(filepath.Join(r.workDir, pasada.ID())); err != nil {
			return "", err
		}
		captured, err = r.capture(ctx, pasada)
	}
	if err != nil {
		return "", fmt.Errorf("record the %s pasada: %w", pasada.Kind, err)
	}
	file, err := os.Open(captured)
	if err != nil {
		return "", err
	}
	defer file.Close()
	if err := files.Put(stored, file); err != nil {
		return "", fmt.Errorf("store the %s pasada: %w", pasada.Kind, err)
	}
	replaced := ""
	_, err = cinematicjob.Update(files, r.job.ID, func(doc *cinematicjob.Document) error {
		if doc.Pasadas == nil {
			doc.Pasadas = map[string]string{}
		}
		replaced = doc.Pasadas[pasada.ID()]
		doc.Pasadas[pasada.ID()] = stored
		return nil
	})
	if err != nil {
		return "", err
	}
	if deleter, ok := files.(renderRevisionDeleter); ok && replaced != "" && replaced != stored {
		if err := deleter.DeleteTree(replaced); err != nil {
			log.Printf("worker job=%s task=%s delete replaced pasada: %v", r.job.ID, tasks.TypeCinematic, err)
		}
	}
	return captured, nil
}

func (r cinematicRun) capture(ctx context.Context, pasada cinematic.Pasada) (string, error) {
	cfg := r.worker.capture
	if err := cfg.validate(); err != nil {
		return "", err
	}
	demo := filepath.Join(r.workDir, "demo.dem")
	if _, err := os.Stat(demo); errors.Is(err, os.ErrNotExist) {
		if err := materializeStorageFile(r.worker.storage, r.job.DemoPath, demo); err != nil {
			return "", fmt.Errorf("materialize demo: %w", err)
		}
	}
	killPlanPath := filepath.Join(r.workDir, "killplan.json")
	pasadaPath := filepath.Join(r.workDir, pasada.ID()+".json")
	outDir := filepath.Join(r.workDir, pasada.ID())
	if err := writeJSONFile(killPlanPath, r.job.KillPlan); err != nil {
		return "", err
	}
	if err := writeJSONFile(pasadaPath, pasada); err != nil {
		return "", err
	}
	window := &killplan.Plan{Demo: r.job.KillPlan.Demo, Segments: []killplan.Segment{{ID: pasada.ID(), TickStart: pasada.TickStart, TickEnd: pasada.TickEnd}}}
	args := []string{
		"--killplan", killPlanPath,
		"--demo", demo,
		"--hlae", cfg.HLAEPath,
		"--cs2", cfg.CS2Path,
		"--timeout", captureTimeout(cfg.Timeout, window),
		"--pasada", pasadaPath,
		"--out", outDir,
	}
	if encoder := studioCaptureEncoder(cfg.HLAEPath, cfg.FFmpegPath); encoder != "" {
		args = append(args, "--encoder", encoder)
	}
	if cfg.FFmpegPath != "" {
		args = append(args, "--ffmpeg", cfg.FFmpegPath)
	}
	_, runErr := r.worker.runner.Run(ctx, cfg.RecorderPath, args...)
	if runErr != nil {
		restoreAfterFailedCapture(cfg.CS2Path, r.job.ID, tasks.TypeCinematic)
	}
	var result recording.RecordingResult
	readErr := readJSONFile(filepath.Join(outDir, "recording-result.json"), &result)
	if err := checkRunErrAndResult(runErr, readErr, result); err != nil {
		return "", err
	}
	return pasadaClip(result, pasada)
}

func pasadaClip(result recording.RecordingResult, pasada cinematic.Pasada) (string, error) {
	want := float64(pasada.TickEnd-pasada.TickStart) / float64(pasada.TickRate)
	for _, artifact := range result.Artifacts {
		if artifact.Role != "segment" || artifact.Type != "video" || artifact.SegmentID != pasada.ID() {
			continue
		}
		if artifact.ProbeError != "" {
			return "", errors.New(artifact.ProbeError)
		}
		if artifact.DurationSeconds > 0 && artifact.DurationSeconds < want-cinematicSourceSlack {
			return "", fmt.Errorf("the capture has %.2f s and %.2f s were asked for", artifact.DurationSeconds, want)
		}
		if pasada.Kind == cinematic.PasadaPOV && artifact.DurationSeconds > 0 && math.Abs(artifact.AudioDurationSeconds-artifact.DurationSeconds) > cinematicAudioSlack {
			return "", fmt.Errorf("%w: %.2f s of sound for %.2f s of picture", errPasadaAudio, artifact.AudioDurationSeconds, artifact.DurationSeconds)
		}
		return artifact.Path, nil
	}
	return "", errors.New("the recorder left no clip")
}

type cinematicStages struct{ run cinematicRun }

func (s cinematicStages) Write(p []byte) (int, error) {
	if bytes.Contains(p, []byte(cinematicrender.StageMixing)) {
		if err := s.run.phase(cinematicjob.PhaseMixing); err != nil && !errors.Is(err, cinematicjob.ErrSuperseded) {
			log.Printf("worker job=%s task=%s write mixing phase: %v", s.run.job.ID, tasks.TypeCinematic, err)
		}
	}
	return len(p), nil
}

type progressRunner interface {
	RunProgress(ctx context.Context, exe string, progress io.Writer, args ...string) ([]byte, error)
}

func (r cinematicRun) edit(ctx context.Context, sources map[cinematic.PasadaKind]string) (string, error) {
	cfg := r.worker.render
	if err := cfg.validate(); err != nil {
		return "", err
	}
	if err := r.phase(cinematicjob.PhaseEditing); err != nil {
		return "", err
	}
	planPath := filepath.Join(r.workDir, "plan.json")
	out := filepath.Join(r.workDir, "video.mp4")
	if err := writeJSONFile(planPath, r.payload.Request.Plan); err != nil {
		return "", err
	}
	argsFor := func(encoder string) []string {
		args := []string{"cinematic", "--plan", planPath, "--pov", sources[cinematic.PasadaPOV], "--out", out}
		if external := sources[cinematic.PasadaExternal]; external != "" {
			args = append(args, "--external", external)
		}
		if music := r.payload.Request.Music; music != "" {
			args = append(args, "--music", music)
		}
		if cfg.FFmpegPath != "" {
			args = append(args, "--ffmpeg", cfg.FFmpegPath)
		}
		if cfg.FFprobePath != "" {
			args = append(args, "--ffprobe", cfg.FFprobePath)
		}
		if stretch := r.payload.Request.Preview; stretch != nil {
			args = append(args, "--preview-from", strconv.Itoa(stretch.FirstFrame), "--preview-to", strconv.Itoa(stretch.EndFrame))
		}
		if encoder != "" {
			args = append(args, "--encoder", encoder)
		}
		return args
	}
	runCtx, cancel := context.WithTimeout(ctx, cfg.timeoutDuration())
	defer cancel()
	run := func(args []string) error {
		if runner, ok := r.worker.runner.(progressRunner); ok {
			_, err := runner.RunProgress(runCtx, cfg.EditorPath, cinematicStages{r}, args...)
			return err
		}
		_, err := r.worker.runner.Run(runCtx, cfg.EditorPath, args...)
		return err
	}
	encoder := studioRenderVideoEncoder(cfg.FFmpegPath)
	if encoder != recording.EncoderNVENC {
		encoder = ""
	}
	err := run(argsFor(encoder))
	if err != nil && encoder != "" && ctx.Err() == nil && runCtx.Err() == nil && hardwareEncoderUnavailable(err) {
		log.Printf("worker job=%s task=%s render the Cinemática with libx264: %v", r.job.ID, tasks.TypeCinematic, err)
		err = run(argsFor(""))
	}
	if err != nil {
		return "", fmt.Errorf("edit the Cinemática: %w", err)
	}
	return out, nil
}

func (r cinematicRun) validateVideo(ctx context.Context, video string) (float64, error) {
	ffprobe := r.worker.render.FFprobePath
	if ffprobe == "" {
		ffprobe = "ffprobe"
	}
	output, err := r.worker.runner.Run(ctx, ffprobe, "-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0", video)
	if err != nil {
		return 0, fmt.Errorf("probe the Cinemática: %w", err)
	}
	return checkCinematicStreams(string(output), r.payload.Request.Plan)
}

func checkCinematicStreams(probe string, plan cinematic.Plan) (float64, error) {
	seconds, audio := 0.0, false
	for line := range strings.Lines(probe) {
		kind, duration, _ := strings.Cut(strings.TrimSpace(line), ",")
		switch kind {
		case "video":
			value, err := strconv.ParseFloat(strings.TrimSuffix(duration, ","), 64)
			if err != nil {
				return 0, errors.New("the Cinemática has no video duration")
			}
			seconds = value
		case "audio":
			audio = true
		}
	}
	want := float64(plan.TotalFrames) / float64(plan.OutputFPS)
	if math.Abs(seconds-want) > cinematicVideoSlack {
		return 0, fmt.Errorf("the Cinemática lasts %.2f s and the plan %.2f s", seconds, want)
	}
	if !audio {
		return 0, errors.New("the Cinemática has no audio")
	}
	return seconds, nil
}
