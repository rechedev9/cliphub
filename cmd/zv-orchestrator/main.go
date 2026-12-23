package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/data/lineups"
	"github.com/rechedev9/cliphub/internal/allowproto"
	"github.com/rechedev9/cliphub/internal/autopilot"
	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/faceit"
	"github.com/rechedev9/cliphub/internal/generateintent"
	"github.com/rechedev9/cliphub/internal/httpapi"
	"github.com/rechedev9/cliphub/internal/importedvideos"
	"github.com/rechedev9/cliphub/internal/lineups"
	"github.com/rechedev9/cliphub/internal/obs"
	"github.com/rechedev9/cliphub/internal/practice"
	"github.com/rechedev9/cliphub/internal/reconcile"
	"github.com/rechedev9/cliphub/internal/recording"
	"github.com/rechedev9/cliphub/internal/steamclient"
	"github.com/rechedev9/cliphub/internal/steamresolve"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/syncclient"
	"github.com/rechedev9/cliphub/internal/tasks"
	"github.com/rechedev9/cliphub/internal/terminalstate"
	"github.com/rechedev9/cliphub/internal/workers"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
	"github.com/rechedev9/cliphub/internal/youtubetrends"
)

const gracefulShutdownTimeout = 10 * time.Second

const streamAcquireRecoveryDisabledReason = "interrupted: stream acquisition cannot resume because the acquisition worker is disabled"

func main() {
	if err := run(); err != nil {
		log.Printf("fatal: %v", err)
		os.Exit(1)
	}
}

func run() error {
	holderJobErr := joinHolderJobFromEnvironment()
	cfg, err := loadConfig()
	if err != nil {
		return fmt.Errorf("config: %w", err)
	}
	if err := clearLegacyCaptionCredentialsEnvironment(); err != nil {
		return fmt.Errorf("config: clear legacy caption credential from process environment: %w", err)
	}
	if err := clearSubprocessCredentialEnvironment(); err != nil {
		return fmt.Errorf("config: clear subprocess credentials from process environment: %w", err)
	}
	// Auto-detect HLAE/CS2/recorder/editor/ffmpeg on the host so capture and
	// rendering work without the user setting env vars; explicit env still wins.
	// Best-effort, never fatal.
	cfg, captureSource := detectCaptureTools(cfg)
	for _, name := range []string{"ZV_RECORDER_PATH", "ZV_HLAE_PATH", "ZV_CS2_PATH", "ZV_EDITOR_PATH", "ZV_FFMPEG_PATH", "ZV_FFPROBE_PATH"} {
		if captureSource[name] == "detected" {
			log.Printf("capture: auto-detected %s", name)
		}
	}
	log.Printf("capture: record worker enabled=%v", cfg.recordWorkerEnabled())
	log.Printf("capture: render worker enabled=%v", cfg.renderWorkerEnabled())
	if missing := cfg.missingRecordConfig(); len(missing) > 0 {
		log.Printf("capture: record worker disabled, missing after auto-detection: %v", missing)
	}
	if missing := cfg.missingRecordTools(); len(missing) > 0 {
		log.Printf("capture: configured record tool path(s) not found on disk: %v", missing)
	}

	dataLease, err := acquireDataDirLease(cfg.DataDir)
	if err != nil {
		return fmt.Errorf("data directory lease: %w", err)
	}
	defer func() {
		if err := dataLease.Close(); err != nil {
			log.Printf("shutdown: %v", err)
		}
	}()

	if err := useDataTempDir(cfg.DataDir); err != nil {
		return fmt.Errorf("temporary directory: %w", err)
	}

	crashes, crashLogErr := openCrashLog(cfg.DataDir)
	if crashLogErr != nil {
		log.Printf("startup: crash log: %v", crashLogErr)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	files, err := storage.NewLocal(cfg.DataDir)
	if err != nil {
		return fmt.Errorf("storage: %w", err)
	}
	if n, err := httpapi.PruneBundledMapPictures(cfg.DataDir); err != nil || n > 0 {
		log.Printf("game cache: removed %d old map pictures (%v)", n, err)
	}
	removeRetiredWhisper(cfg.DataDir)
	observability, err := obs.InitializeDefault()
	if err != nil {
		return fmt.Errorf("observability: %w", err)
	}
	recordHolderJobFailure(observability, holderJobErr)
	generateIntents := generateintent.New(files)
	youtubeTrends, err := youtubetrends.New(youtubetrends.Options{APIKey: cfg.FirecrawlAPIKey})
	if err != nil {
		return fmt.Errorf("youtube trends client: %w", err)
	}
	log.Printf("publish assistant: firecrawl trends enabled=%v", cfg.firecrawlEnabled())
	log.Printf("faceit: data api enabled=%v", cfg.faceitEnabled())

	var faceitClient *faceit.Client
	if cfg.faceitEnabled() {
		faceitClient, err = faceit.New(faceit.Options{APIKey: cfg.FaceitAPIKey})
		if err != nil {
			return fmt.Errorf("faceit client: %w", err)
		}
	}
	faceitFollows, err := faceit.NewFollowStore(filepath.Join(cfg.DataDir, "faceit", "followed.json"), time.Now)
	if err != nil {
		return fmt.Errorf("faceit follow store: %w", err)
	}
	faceitRankings, err := faceit.NewRankingStore(filepath.Join(cfg.DataDir, "faceit", "rankings"), time.Now)
	if err != nil {
		return fmt.Errorf("faceit ranking store: %w", err)
	}
	steamAccounts, err := steamresolve.NewAccountStore(filepath.Join(cfg.DataDir, "steam", "account.json"), time.Now)
	if err != nil {
		return fmt.Errorf("steam account store: %w", err)
	}
	autopilotSettings, err := autopilot.NewSettingsStore(filepath.Join(cfg.DataDir, "autopilot", "settings.json"))
	if err != nil {
		return fmt.Errorf("autopilot settings store: %w", err)
	}
	_ = allowproto.Loaded
	steamFactory := func(session steamresolve.Session) steamresolve.Transport {
		return steamclient.New(session)
	}
	var steamResolver *steamresolve.Service
	if session := steamresolve.SessionFromEnv(); session.Complete() {
		steamResolver = steamresolve.NewService(steamFactory(session))
	} else {
		steamResolver = steamresolve.NewService(nil)
	}

	var repos *store.Repositories
	switch {
	case cfg.DatabaseURL == databaseURLMemory:
		repos = store.NewMemory()
		log.Printf("jobs: using in-memory repository (state resets on restart)")
	case cfg.DatabaseURL == databaseURLSQLite || strings.HasPrefix(cfg.DatabaseURL, databaseURLSQLite+":"):
		path := sqlitePath(cfg.DatabaseURL, cfg.DataDir)
		repos, err = store.OpenSQLite(path)
		if err != nil {
			return err
		}
		log.Printf("jobs: using sqlite repository at %s", path)
	default:
		return fmt.Errorf("unsupported ZV_DATABASE_URL %q: cliphub desktop only supports %q or %q", cfg.DatabaseURL, databaseURLMemory, databaseURLSQLite)
	}
	defer func() { _ = repos.Close() }()
	eventBroker := events.NewBroker()
	var repo store.JobRepository = terminalstate.NewJobs(repos.Jobs, 200*time.Millisecond)
	repo = wrapJobRepository(repo, eventBroker)
	terminalFiles := terminalstate.NewFiles(200 * time.Millisecond)
	streamRepo := wrapStreamJobRepository(repos.Streams, eventBroker)
	libraryRepo := wrapLibraryRepository(repos.Library, eventBroker)
	publicationsRepo := wrapPublicationRepository(repos.Publications, eventBroker)
	autopilotRepo := wrapAutopilotRepository(repos.Autopilot, eventBroker)
	editorAssets := repos.EditorAssets
	editorProjects := repos.EditorProjects

	if err := seedCaptureLabFromEnvironment(ctx, cfg, repo, files); err != nil {
		return fmt.Errorf("capture lab seed: %w", err)
	}

	// Reconcile durable state whose process-local work vanished with the previous
	// desktop process. Run every sweep before serving traffic so clients never
	// observe an active state with no queue owner capable of advancing it.
	if err := recording.RestoreCaptureSettings(cfg.CS2Path); err != nil {
		log.Printf("startup: restore the CS2 settings of an interrupted capture: %v", err)
	}
	reconciled, err := reconcile.InterruptedWork(ctx, repo, streamRepo, editorProjects, files, observability)
	if err != nil {
		return fmt.Errorf("startup reconciliation: %w", err)
	}
	if reconciled.Total() > 0 {
		log.Printf(
			"startup: reconciled interrupted work (demo_jobs=%d demo_renders=%d generate_runs=%d stream_jobs=%d stream_renders=%d stream_acquisitions=%d editor_renders=%d)",
			reconciled.DemoJobs,
			reconciled.DemoRenders,
			reconciled.GenerateRuns,
			reconciled.StreamJobs,
			reconciled.StreamRenderStates,
			len(reconciled.StreamAcquisitions),
			reconciled.EditorRenders,
		)
	}
	// HTTP plan mutations and stream render workers share this per-job
	// coordinator. It closes the Ready->Rendering claim and final pointer-commit
	// races without serializing unrelated stream jobs.
	streamJobLocks := streamclips.NewJobLocks()
	streamRenderProgress := streamclips.NewRenderProgressBoard()
	acquireProgress := streamclips.NewAcquireProgress()

	taskHandlers := map[string]taskHandler{}
	parserWorker := workers.NewParserWorker(repo, files)
	taskHandlers[tasks.TypeParseDemo] = parserWorker.HandleParseDemo
	taskHandlers[tasks.TypeScanRoster] = parserWorker.HandleScanRoster
	tacticalWorker := workers.NewTacticalWorker(repo, files)
	tacticalWorker.UseEvents(eventBroker)
	taskHandlers[tasks.TypeAnalyzeTactical] = tacticalWorker.HandleAnalyzeTactical
	libraryWorker := workers.NewLibraryWorker(libraryRepo, files)
	if crashLogErr == nil {
		libraryWorker.UseBoot(crashes.boot, crashes.crashed)
	}
	if faceitClient != nil {
		libraryWorker.UseFaceitDates(faceitClient)
	}
	taskHandlers[tasks.TypeAnalyzeLibraryDemo] = libraryWorker.HandleAnalyzeLibraryDemo
	var recordWorker *workers.RecordWorker
	if cfg.recordWorkerEnabled() {
		recordWorker = workers.NewRecordWorker(repo, files, workers.RecordWorkerConfig{
			WorkDir:      cfg.MediaWorkDir,
			RecorderPath: cfg.RecorderPath,
			HLAEPath:     cfg.HLAEPath,
			CS2Path:      cfg.CS2Path,
			FFmpegPath:   recordFFmpegPath(cfg, captureSource),
			Timeout:      cfg.RecordTimeout,
			HUDMode:      cfg.RecordHUD,
		})
		recordWorker.UseEvents(eventBroker)
		taskHandlers[tasks.TypeRecordDemo] = recordWorker.HandleRecordDemo
		log.Printf("worker: record enabled")
	}
	if cfg.composeWorkerEnabled() {
		composeWorker := workers.NewComposeWorker(repo, files, workers.ComposeWorkerConfig{
			WorkDir:      cfg.MediaWorkDir,
			ComposerPath: cfg.ComposerPath,
			FFmpegPath:   cfg.FFmpegPath,
			Timeout:      cfg.ComposeTimeout,
		})
		taskHandlers[tasks.TypeComposeFinal] = composeWorker.HandleComposeFinal
		log.Printf("worker: compose enabled")
	}
	var labBundles httpapi.LabBundlePreparer
	var renderWorker *workers.RenderWorker
	if cfg.renderWorkerEnabled() {
		renderWorker = workers.NewRenderWorker(repo, files, workers.RenderWorkerConfig{
			WorkDir:     cfg.MediaWorkDir,
			EditorPath:  cfg.EditorPath,
			FFmpegPath:  cfg.FFmpegPath,
			FFprobePath: cfg.FFprobePath,
			Timeout:     cfg.RenderTimeout,
			MusicDir:    cfg.MusicDir,
			Faceit:      faceitClient,
			Library:     libraryRepo,

			KeepFullDemoCaptures: cfg.KeepDemoCaptures,
		})
		renderWorker.UseGenerateIntentStore(generateIntents)
		renderWorker.UseTerminalFiles(terminalFiles)
		renderWorker.UseEvents(eventBroker)
		taskHandlers[tasks.TypeRenderVariant] = renderWorker.HandleRenderVariant
		labBundles = renderWorker
		log.Printf("worker: render enabled")
	}
	if recordWorker != nil && renderWorker != nil {
		cinematicWorker := workers.NewCinematicWorker(repo, files, workers.RecordWorkerConfig{
			WorkDir:      cfg.MediaWorkDir,
			RecorderPath: cfg.RecorderPath,
			HLAEPath:     cfg.HLAEPath,
			CS2Path:      cfg.CS2Path,
			FFmpegPath:   recordFFmpegPath(cfg, captureSource),
			Timeout:      cfg.RecordTimeout,
		}, workers.RenderWorkerConfig{
			WorkDir:     cfg.MediaWorkDir,
			EditorPath:  cfg.EditorPath,
			FFmpegPath:  cfg.FFmpegPath,
			FFprobePath: cfg.FFprobePath,
			Timeout:     cfg.RenderTimeout,
		})
		taskHandlers[tasks.TypeCinematic] = cinematicWorker.HandleCinematic
	}
	var streamWorker *workers.StreamRenderWorker
	if cfg.streamRenderWorkerEnabled() && streamRepo != nil {
		streamWorker = workers.NewStreamRenderWorker(streamRepo, files, workers.StreamRenderWorkerConfig{
			WorkDir:    cfg.MediaWorkDir,
			FFmpegPath: cfg.FFmpegPath,
			Timeout:    cfg.RenderTimeout,
			JobLocks:   streamJobLocks,
			MusicDir:   cfg.MusicDir,
			Progress:   streamRenderProgress,
			// Studio only ever enqueues bound tasks, so an unbound one is a
			// stale or forged render and must never commit the canonical pointer.
			RequireImmutableEditPlanIntent: true,
		})
		streamWorker.UseEvents(eventBroker)
		taskHandlers[tasks.TypeRenderStreamClip] = streamWorker.HandleRenderStreamClip
		log.Printf("worker: stream render enabled")
	}
	streamAcquireEnabled := cfg.streamAcquireWorkerEnabled()
	if streamAcquireEnabled && streamRepo != nil {
		acquireWorker := workers.NewAcquireWorker(streamRepo, files, workers.AcquireWorkerConfig{
			WorkDir:     cfg.MediaWorkDir,
			YtdlpPath:   cfg.YtdlpPath,
			FFmpegPath:  cfg.FFmpegPath,
			FFprobePath: cfg.FFprobePath,
			Progress:    acquireProgress,
		})
		acquireWorker.UseEvents(eventBroker)
		taskHandlers[tasks.TypeStreamAcquire] = acquireWorker.HandleStreamAcquire
		log.Printf("worker: stream acquire enabled")
	}
	if cfg.streamRenderWorkerEnabled() && editorProjects != nil && editorAssets != nil {
		timelineWorker := workers.NewTimelineRenderWorker(editorProjects, files, workers.TimelineRenderWorkerConfig{
			WorkDir:     cfg.MediaWorkDir,
			FFmpegPath:  cfg.FFmpegPath,
			Timeout:     cfg.RenderTimeout,
			MusicDir:    cfg.MusicDir,
			AssetLookup: editorAssets,
		})
		taskHandlers[tasks.TypeRenderTimeline] = timelineWorker.HandleRenderTimeline
		log.Printf("worker: timeline render enabled")
	}

	var queue httpapi.Enqueuer
	inline := newInlineQueue(taskHandlers, cfg.WorkerConcurrency).withObservability(observability)
	queue = inline
	// Wire the chaining queue before processing starts so the record worker
	// never handles a task with a half-set enqueuer.
	if recordWorker != nil {
		recordWorker.UseGenerateIntentStore(generateIntents)
		recordWorker.UseEnqueuer(queue)
		recordWorker.UseTerminalFiles(terminalFiles)
	}
	parserWorker.UseEnqueuer(queue)
	// Shorts older Studios downloaded from the retired cloud stay listed; this
	// also deletes the cloud client store and its device token.
	var imported httpapi.ImportedVideos
	if store, err := importedvideos.Open(cfg.DataDir); err != nil {
		log.Printf("imported videos: %v", err)
	} else {
		imported = store
	}
	// The stratbook compares a round's smokes with the bundled lineup catalog.
	lineupCatalog, err := lineups.LoadFS(lineupdata.Files)
	if err != nil {
		log.Printf("lineup catalog: %v", err)
	}
	youtubeOAuth, err := youtubeoauth.NewService(youtubeoauth.Options{
		StorePath:       filepath.Join(cfg.DataDir, "youtube-oauth.json"),
		EnvClientID:     os.Getenv(youtubeoauth.ClientIDEnvVar),
		EnvClientSecret: os.Getenv(youtubeoauth.ClientSecretEnvVar),
	})
	if err != nil {
		return fmt.Errorf("youtube oauth: %w", err)
	}
	handlerOpts := []httpapi.Option{
		httpapi.WithEventBroker(eventBroker),
		httpapi.WithMutationToken(cfg.MutationToken),
		httpapi.WithObservability(observability),
		httpapi.WithRequireReadAuth(true),
		httpapi.WithTerminalFiles(terminalFiles),
		// Remote binds are rejected. A per-IP limiter on loopback would give
		// every local process the same 127.0.0.1 bucket and let unauthenticated
		// traffic starve the authenticated desktop session.
		httpapi.WithRateLimit(0, 0),
		httpapi.WithUploadConcurrency(2),
		httpapi.WithStreamRepository(streamRepo),
		httpapi.WithEditorRepositories(editorAssets, editorProjects),
		httpapi.WithStreamJobLocks(streamJobLocks),
		httpapi.WithStreamRenderProgress(streamRenderProgress),
		httpapi.WithStreamAcquireProgress(acquireProgress),
		httpapi.WithStreamProber(streamclips.FFprobeProber{Path: cfg.FFprobePath}),
		httpapi.WithStreamFFmpeg(cfg.FFmpegPath),
		httpapi.WithMusicDir(cfg.MusicDir),
		httpapi.WithLabBundles(labBundles, filepath.Join(cfg.DataDir, "lab")),
		httpapi.WithCapabilities(withActivity(cfg.captureCapabilities(captureSource), inline.Busy)),
		httpapi.WithKeepFullDemoCaptures(cfg.KeepDemoCaptures),
		httpapi.WithGenerateIntentStore(generateIntents),
		httpapi.WithPublishAssistantTrends(youtubeTrends),
		httpapi.WithFaceit(faceitClient, faceitFollows),
		httpapi.WithFaceitRankings(faceitRankings),
		httpapi.WithSteamResolver(steamResolver),
		httpapi.WithSteamTransportFactory(steamFactory),
		httpapi.WithSteamAccount(steamAccounts, steamresolve.NewHistoryClient(nil), steamresolve.NewFetcher(nil)),
		httpapi.WithImportedVideos(imported),
		httpapi.WithLibrary(libraryRepo),
		httpapi.WithHUDThemes(repos.HUDThemes),
		httpapi.WithBrandKit(repos.BrandKit),
		httpapi.WithChannelStyle(repos.ChannelStyle),
		httpapi.WithPublications(publicationsRepo),
		httpapi.WithYouTubeOAuth(youtubeOAuth),
		httpapi.WithPlayFeedback(repos.PlayFeedback),
		httpapi.WithAutopilot(autopilotRepo, autopilotSettings),
		httpapi.WithLineupCatalog(lineupCatalog),
		httpapi.WithPractice(practice.SteamGame{CS2Path: cfg.CS2Path}),
		httpapi.WithCommunity(httpapi.OpenCommunity(cfg.DataDir, os.Getenv("ZV_COMMUNITY_URL"))),
		httpapi.WithFeedback(httpapi.FeedbackDeps{ProfileDir: filepath.Dir(filepath.Clean(cfg.DataDir)), StudioVersion: os.Getenv("ZV_STUDIO_VERSION")}),
		httpapi.WithVoice(voiceDeps(cfg)),
		httpapi.WithReplayVideo(replayVideoDeps(cfg)),
		httpapi.WithCompileVideos(compileVideosDeps(cfg)),
	}
	if recordWorker != nil {
		handlerOpts = append(handlerOpts, httpapi.WithCaptureCheck(recordWorker))
	}
	if repos.DB() != nil {
		handlerOpts = append(handlerOpts, httpapi.WithSyncLog(store.NewSyncLog(repos.DB())))
		device, _ := os.Hostname()
		voiceFiles, err := storage.NewLocal(filepath.Join(cfg.DataDir, "voice"))
		if err != nil {
			return fmt.Errorf("clipmind sync voice folder: %w", err)
		}
		clipmind, err := syncclient.New(syncclient.Config{
			StatePath:  filepath.Join(cfg.DataDir, "clipmind-sync.json"),
			DB:         repos.DB(),
			Library:    libraryRepo,
			Files:      files,
			VoiceFiles: voiceFiles,
			DeviceName: "ClipHub Studio en " + device,
		})
		if err != nil {
			return fmt.Errorf("clipmind sync: %w", err)
		}
		handlerOpts = append(handlerOpts, httpapi.WithClipMindSync(clipmind))
		// The account's changes arrive on their own; Ajustes can also sync on demand.
		go clipmind.Run(ctx, 2*time.Minute)
	}
	handlers := httpapi.NewHandlers(repo, files, queue, handlerOpts...)
	// Settle every legacy render state once so Studio polls read durable
	// state instead of migrating it on the request path. Reuses the job
	// listing reconciliation already took, statuses included, so the jobs the
	// sweeps just failed are settled here too. Best-effort: a corrupt document
	// is logged and left for the per-request safety net.
	if migrated, err := handlers.MaterializeRenderVariantStates(ctx, reconciled.DemoJobSnapshot); err != nil {
		log.Printf("startup: materialize render states (migrated=%d): %v", migrated, err)
	} else if migrated > 0 {
		log.Printf("startup: materialized %d legacy render states", migrated)
	}
	// The followed players' ELOs are refreshed from FACEIT once per start, in
	// the background; list reads never call FACEIT.
	handlers.StartFaceitRosterRefresh()
	handlers.StartCommunity(ctx)
	handlers.StartVoice(ctx)
	if renderWorker != nil {
		renderWorker.UseSubtitles(handlers)
	}
	if streamWorker != nil {
		streamWorker.UseSubtitles(handlers)
	}
	handlers.StartPatternDetection(ctx)
	handlers.StartReplayVideoSweep(ctx)
	handlers.StartCompileVideoSweep(ctx)
	handlers.StartAutopilot(ctx)
	srv := newOrchestratorHTTPServer(cfg.HTTPAddr, httpapi.Routes(handlers))
	httpRuntime, err := prepareHTTPServer(srv)
	if err != nil {
		return fmt.Errorf("http: %w", err)
	}

	// The address is reserved now, so workers cannot start behind a server that
	// already failed to bind.
	workerCtx, cancelWorkers := context.WithCancel(context.Background())
	defer cancelWorkers()
	inline.Start(workerCtx)
	if err := recoverStreamAcquisitions(
		ctx,
		reconciled.StreamAcquisitions,
		streamAcquireEnabled,
		streamRepo,
		inline,
		observability,
	); err != nil {
		return err
	}
	if streamRepo != nil {
		go repairStreamSources(workerCtx, workers.StreamSourceRepairConfig{
			Repo:       streamRepo,
			Storage:    files,
			Prober:     streamclips.FFprobeProber{Path: cfg.FFprobePath},
			FFmpegPath: cfg.FFmpegPath,
			Locks:      streamJobLocks,
		})
	}
	if resumed, err := handlers.ResumeLibraryScans(ctx); err != nil {
		log.Printf("startup: resume library scans (resumed=%d): %v", resumed, err)
	} else if resumed > 0 {
		log.Printf("startup: resumed %d library scans", resumed)
	}
	if faceitClient != nil && libraryRepo != nil {
		go reconcileFaceitMatchDates(workerCtx, libraryRepo, faceitClient)
	}
	log.Printf("queue: inline mode enabled (concurrency=%d)", cfg.WorkerConcurrency)
	httpRuntime.Start()
	log.Printf("http: listening on %s", httpRuntime.Addr())

	serveErr := waitAndCancelOnHTTPFailure(ctx, stop, httpRuntime)
	if serveErr != nil {
		log.Printf("shutdown: http server failed, draining: %v", serveErr)
	} else {
		log.Print("shutdown: received signal, draining")
	}

	// Stop accepting mutations before canceling workers. Any request already in
	// flight can finish its atomic admission while the queue is still live;
	// shutdown then compensates accepted work that remains pending.
	eventBroker.Close()
	httpShutdownCtx, cancelHTTPShutdown := context.WithTimeout(context.Background(), gracefulShutdownTimeout)
	if err := httpRuntime.Shutdown(httpShutdownCtx); err != nil {
		log.Printf("shutdown: HTTP drain failed: %v", err)
	}
	cancelHTTPShutdown()

	cancelWorkers()
	queueShutdownCtx, cancelQueueShutdown := context.WithTimeout(context.Background(), gracefulShutdownTimeout)
	if err := inline.Shutdown(queueShutdownCtx); err != nil {
		log.Printf("shutdown: queue drain failed: %v", err)
	}
	cancelQueueShutdown()
	log.Print("shutdown: done")
	if serveErr != nil {
		return fmt.Errorf("http: %w", serveErr)
	}
	return nil
}

func recoverStreamAcquisitions(
	ctx context.Context,
	ids []uuid.UUID,
	workerEnabled bool,
	repo store.StreamJobRepository,
	queue *inlineQueue,
	rec *obs.Recorder,
) error {
	if !workerEnabled {
		for _, id := range ids {
			if err := repo.UpdateStatus(ctx, id, streamclips.StatusFailed, streamAcquireRecoveryDisabledReason); err != nil {
				return fmt.Errorf("fail unrecoverable stream acquisition %s: %w", id, err)
			}
			if rec != nil {
				_ = rec.RecordError(obs.Event{
					JobID:   id.String(),
					Stage:   obs.StageStreamAcquire,
					Task:    tasks.TypeStreamAcquire,
					Class:   obs.ClassInterrupted,
					Message: streamAcquireRecoveryDisabledReason,
				})
			}
		}
		return nil
	}
	for _, id := range ids {
		task, taskErr := tasks.NewStreamAcquireTask(id)
		if taskErr != nil {
			return fmt.Errorf("build recovered stream acquisition %s: %w", id, taskErr)
		}
		if _, enqueueErr := queue.Enqueue(task, asynq.MaxRetry(0)); enqueueErr != nil {
			return fmt.Errorf("enqueue recovered stream acquisition %s: %w", id, enqueueErr)
		}
	}
	return nil
}

// repairStreamSources remuxes the MPEG-TS sources older Studios stored, in the background.
func repairStreamSources(ctx context.Context, cfg workers.StreamSourceRepairConfig) {
	repaired, err := workers.RepairStreamSources(ctx, cfg)
	if err != nil {
		log.Printf("startup: repair stream sources (remuxed=%d): %v", repaired, err)
	} else if repaired > 0 {
		log.Printf("startup: remuxed %d stream sources to MP4", repaired)
	}
}

// reconcileFaceitMatchDates dates the FACEIT matches an older Studio left on their import day.
func reconcileFaceitMatchDates(ctx context.Context, repo workers.FaceitDateRepository, dates workers.FaceitMatchDates) {
	dated, err := workers.ReconcileFaceitMatchDates(ctx, repo, dates)
	if err != nil {
		log.Printf("startup: date FACEIT matches (dated=%d): %v", dated, err)
	} else if dated > 0 {
		log.Printf("startup: dated %d FACEIT matches by their FACEIT start", dated)
	}
}
