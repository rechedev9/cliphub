package workers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/tasks"
	"github.com/rechedev9/cliphub/internal/vodfetch"
)

// StreamAcquireRepository is the subset of the stream job repository the
// AcquireWorker needs.
type StreamAcquireRepository interface {
	Get(ctx context.Context, id uuid.UUID) (streamclips.Job, error)
	UpdateStatus(ctx context.Context, id uuid.UUID, s streamclips.Status, failureReason string) error
	SetAcquired(ctx context.Context, id uuid.UUID, probe streamclips.SourceProbe, sha256, discoveredTitle string) error
}

type acquiredSourceMetadata struct {
	Title string `json:"title,omitempty"`
}

// AcquireWorkerConfig configures the "stream:acquire" worker.
type AcquireWorkerConfig struct {
	WorkDir     string
	YtdlpPath   string
	FFmpegPath  string
	FFprobePath string
	Timeout     string
	MaxBytes    int64
	// Progress receives live download progress for the API; nil drops it.
	Progress *streamclips.AcquireProgress
}

// AcquireWorker handles the "stream:acquire" Asynq task: it downloads a
// stream job's source_url with yt-dlp, probes the result, and moves the job
// to "ready". It never retries automatically (the task is enqueued with
// asynq.MaxRetry(0)): a failed download is an expensive, often user-fixable
// problem (wrong URL, private clip), so it is left failed for the user to
// retry explicitly rather than Asynq retrying blindly.
type AcquireWorker struct {
	repo    StreamAcquireRepository
	storage storage.Storage
	cfg     AcquireWorkerConfig
	fetcher vodfetch.Fetcher
	prober  streamclips.Prober
	runner  commandRunner
	events  events.Publisher
}

func NewAcquireWorker(repo StreamAcquireRepository, store storage.Storage, cfg AcquireWorkerConfig) *AcquireWorker {
	return &AcquireWorker{
		repo:    repo,
		storage: store,
		cfg:     cfg,
		fetcher: vodfetch.Fetcher{BinaryPath: cfg.YtdlpPath, FFmpegPath: cfg.FFmpegPath, MaxBytes: cfg.MaxBytes},
		prober:  streamclips.FFprobeProber{Path: cfg.FFprobePath},
		runner:  execCommandRunner{},
	}
}

func (w *AcquireWorker) HandleStreamAcquire(ctx context.Context, t *asynq.Task) error {
	var payload tasks.StreamAcquirePayload
	if err := json.Unmarshal(t.Payload(), &payload); err != nil {
		return fmt.Errorf("decode payload: %w", err)
	}
	j, err := w.repo.Get(ctx, payload.JobID)
	if err != nil {
		return fmt.Errorf("load stream job %s: %w", payload.JobID, err)
	}
	if err := w.acquire(ctx, j); err != nil {
		markStreamFailed(w.repo, j.ID, friendlyAcquireReason(err))
		recordStreamAcquireFailure(j.ID, err)
		logWorkerError(j.ID, tasks.TypeStreamAcquire, err)
		return err
	}
	logWorkerArtifacts(j.ID, tasks.TypeStreamAcquire, []string{j.SourcePath})
	return nil
}

func (w *AcquireWorker) acquire(ctx context.Context, j streamclips.Job) error {
	if j.SourceURL == "" {
		return fmt.Errorf("stream job %s has no source url", j.ID)
	}
	cfg := w.cfg

	workDir, cleanup, err := prepareStageDir(cfg.WorkDir, j.ID, "stream-acquire")
	if err != nil {
		return err
	}
	defer cleanup()

	destPath := filepath.Join(workDir, "source.mp4")
	sourceKey := streamclips.SourceKey(j.ID)
	metadataKey := streamclips.SourceMetadataKey(j.ID)

	// Idempotent: a retried/redriven acquire skips the download when the
	// durable source artifact already exists and just re-probes it.
	exists, err := w.storage.Exists(sourceKey)
	if err != nil {
		return fmt.Errorf("check stream source artifact: %w", err)
	}
	discoveredTitle := ""
	if exists {
		logWorkerSkip(j.ID, tasks.TypeStreamAcquire, []string{sourceKey})
		if err := copyStorageToFile(w.storage, sourceKey, destPath); err != nil {
			return fmt.Errorf("materialize existing stream source: %w", err)
		}
		metadataExists, err := w.storage.Exists(metadataKey)
		if err != nil {
			return fmt.Errorf("check stream source metadata: %w", err)
		}
		if metadataExists {
			var metadata acquiredSourceMetadata
			if err := readStoredJSON(w.storage, metadataKey, &metadata); err != nil {
				return fmt.Errorf("read stream source metadata: %w", err)
			}
			discoveredTitle = metadata.Title
		}
	} else {
		runCtx, cancel, err := cfg.downloadContext(ctx)
		if err != nil {
			return err
		}
		defer cancel()
		fetcher := w.fetcher
		throttle := newProgressEventThrottle(time.Second)
		fetcher.OnProgress = func(p vodfetch.Progress) {
			cfg.Progress.Set(j.ID, p)
			if throttle.allow(j.ID) {
				publishWorkerEvent(w.events, events.TopicStreams, "acquire_progress", j.ID.String())
			}
		}
		defer func() {
			cfg.Progress.Clear(j.ID)
			throttle.clear(j.ID)
		}()
		result, err := fetcher.Download(runCtx, j.SourceURL, destPath)
		if err != nil {
			return err
		}
		discoveredTitle = result.Title
		// Publish metadata before the source. Once source.mp4 exists, a retry can
		// therefore recover the title even if the job-row update was interrupted.
		if err := putJSONToStorage(w.storage, metadataKey, acquiredSourceMetadata{Title: discoveredTitle}); err != nil {
			return fmt.Errorf("upload stream source metadata: %w", err)
		}
	}

	probe, remuxed, err := w.checkSource(ctx, destPath)
	if err != nil {
		if !exists && ctx.Err() == nil {
			// Keep the download, so a retry checks it again instead of downloading it twice.
			if storeErr := uploadFile(w.storage, sourceKey, destPath); storeErr != nil {
				return errors.Join(err, fmt.Errorf("keep downloaded stream source: %w", storeErr))
			}
		}
		return err
	}
	// Stored once, after the container check, so a remux never copies the source twice.
	if !exists || remuxed {
		if err := uploadFile(w.storage, sourceKey, destPath); err != nil {
			return fmt.Errorf("upload stream source: %w", err)
		}
	}
	sha, err := sha256File(destPath)
	if err != nil {
		return fmt.Errorf("hash stream source: %w", err)
	}

	if err := w.repo.SetAcquired(ctx, j.ID, probe, sha, discoveredTitle); err != nil {
		return fmt.Errorf("mark stream job acquired: %w", err)
	}
	planned, err := w.storage.Exists(streamclips.EditPlanKey(j.ID))
	if err != nil {
		return fmt.Errorf("check stream edit plan: %w", err)
	}
	if planned {
		return nil
	}
	plan := streamclips.DefaultEditPlan()
	if kind, err := vodfetch.ClassifySource(j.SourceURL); err == nil && (kind == vodfetch.SourceKickClip || kind == vodfetch.SourceKickVOD) {
		plan.StreamerBanner.Platform = streamclips.StreamerBannerPlatformKick
	}
	if err := writeStreamEditPlanArtifact(w.storage, j.ID, plan); err != nil {
		return fmt.Errorf("write default stream edit plan: %w", err)
	}
	return nil
}

// checkSource probes the source and remuxes it in place when the editor cannot play its container.
func (w *AcquireWorker) checkSource(ctx context.Context, path string) (streamclips.SourceProbe, bool, error) {
	probe, err := w.prober.Probe(ctx, path)
	if err != nil {
		return probe, false, fmt.Errorf("probe stream source: %w", err)
	}
	if !probe.NeedsRemux() {
		return probe, false, nil
	}
	if err := streamclips.RemuxToMP4(ctx, streamclips.RemuxOptions{FFmpeg: w.cfg.FFmpegPath, Input: path, Run: w.runner.Run}); err != nil {
		return probe, false, err
	}
	if probe, err = w.prober.Probe(ctx, path); err != nil {
		return probe, false, fmt.Errorf("probe remuxed stream source: %w", err)
	}
	if probe.NeedsRemux() {
		return probe, false, fmt.Errorf("%w: still %s after remux", streamclips.ErrSourceNotPlayable, probe.Container)
	}
	return probe, true, nil
}

// downloadContext bounds the download only when a timeout is set: a full VOD
// can take any time, and yt-dlp's socket timeout already ends a stalled one.
func (c AcquireWorkerConfig) downloadContext(ctx context.Context) (context.Context, context.CancelFunc, error) {
	if c.Timeout == "" {
		ctx, cancel := context.WithCancel(ctx)
		return ctx, cancel, nil
	}
	d, err := time.ParseDuration(c.Timeout)
	if err != nil {
		return nil, nil, fmt.Errorf("timeout must be a duration: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, d)
	return ctx, cancel, nil
}

// sha256File hashes a local file's contents.
func sha256File(path string) (string, error) {
	// #nosec G304 -- path is produced by the acquire worker's own stage dir.
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// writeStreamEditPlanArtifact writes the edit plan JSON artifact, mirroring
// the httpapi handler's helper of the same shape for the multipart upload
// path (see internal/httpapi/stream_handlers.go); duplicated here rather than
// exported across the package boundary since it is a two-line storage write.
func writeStreamEditPlanArtifact(store storage.Storage, id uuid.UUID, plan streamclips.EditPlan) error {
	b, err := json.MarshalIndent(plan, "", "  ")
	if err != nil {
		return err
	}
	return store.Put(streamclips.EditPlanKey(id), bytes.NewReader(append(b, '\n')))
}

// acquireFailureClass classifies an acquire failure by vodfetch's sentinel
// errors so obs/journal entries and metrics distinguish expected source and
// size failures from a generic worker error.
func acquireFailureClass(err error) string {
	switch {
	case errors.Is(err, vodfetch.ErrNotFound):
		return streamclips.AcquireCodeNotFound
	case errors.Is(err, vodfetch.ErrAuthRequired):
		return streamclips.AcquireCodeAuthRequired
	case errors.Is(err, vodfetch.ErrUnavailable):
		return streamclips.AcquireCodeUnavailable
	case errors.Is(err, vodfetch.ErrBlocked):
		return streamclips.AcquireCodeBlocked
	case errors.Is(err, vodfetch.ErrTooLarge):
		return streamclips.AcquireCodeTooLarge
	case errors.Is(err, streamclips.ErrSourceNotPlayable), errors.Is(err, vodfetch.ErrMPEGTS):
		return streamclips.AcquireCodeNotPlayable
	default:
		return streamclips.AcquireCodeError
	}
}

// friendlyAcquireReason maps an acquire failure to a short, user-facing reason
// stored as the job's failure_reason. The web UI renders that field verbatim
// in a Spanish-only interface (its own empty-value fallback is already
// Spanish), so these are display strings, not Go errors, and must never leak
// the raw yt-dlp stderr/SSL traceback the user reported seeing in the failed
// card. The full technical error is still preserved server-side in the obs
// journal and worker log (see recordStreamAcquireFailure and logWorkerError).
func friendlyAcquireReason(err error) string {
	switch {
	case errors.Is(err, vodfetch.ErrNotFound):
		return streamclips.AcquireReasonNotFound
	case errors.Is(err, vodfetch.ErrAuthRequired):
		return streamclips.AcquireReasonAuthRequired
	case errors.Is(err, vodfetch.ErrUnavailable):
		return streamclips.AcquireReasonUnavailable
	case errors.Is(err, vodfetch.ErrBlocked):
		return streamclips.AcquireReasonBlocked
	case errors.Is(err, vodfetch.ErrTooLarge):
		return streamclips.AcquireReasonTooLarge
	case errors.Is(err, streamclips.ErrSourceNotPlayable), errors.Is(err, vodfetch.ErrMPEGTS):
		return streamclips.AcquireReasonNotPlayable
	default:
		return streamclips.AcquireReasonError
	}
}

// recordStreamAcquireFailure appends a terminal acquire failure to the local
// obs journal, mirroring recordStageFailure but under the stream_acquire
// stage with a class derived from the vodfetch sentinel error so acquire
// failures are distinguishable from the rest of the "worker" stage.
func recordStreamAcquireFailure(id uuid.UUID, err error) {
	rec := obs.Default()
	if rec == nil {
		return
	}
	_ = rec.RecordError(obs.Event{
		JobID:   id.String(),
		Stage:   obs.StageStreamAcquire,
		Task:    tasks.TypeStreamAcquire,
		Class:   acquireFailureClass(err),
		Message: err.Error(),
	})
}

// readStoredJSON decodes one stored JSON artifact into out.
func readStoredJSON(store storage.Storage, key string, out any) error {
	rc, err := store.Open(key)
	if err != nil {
		return err
	}
	defer rc.Close()
	return json.NewDecoder(rc).Decode(out)
}
