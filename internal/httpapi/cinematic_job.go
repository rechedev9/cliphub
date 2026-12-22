package httpapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematicjob"
	"github.com/rechedev9/cliphub/internal/generateintent"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/tasks"
)

type cinematicStartRequest struct {
	Round     int    `json:"round"`
	SongID    string `json:"song_id"`
	Intensity string `json:"intensity"`
	Cards     *bool  `json:"cards"`
	Counter   bool   `json:"counter"`

	Preview *cinematicjob.Stretch `json:"preview"`
}

func (r cinematicStartRequest) options() (cinematic.Options, error) {
	opts := cinematic.Options{Round: r.Round, SongID: r.SongID, Intensity: cinematic.IntensityMedium, Cards: r.Cards == nil || *r.Cards, Counter: r.Counter}
	if r.Intensity != "" {
		opts.Intensity = cinematic.Intensity(r.Intensity)
	}
	if r.Round < 0 || !opts.Intensity.Valid() {
		return opts, errors.New("round must be a positive number and intensity suave, media or fuerte")
	}
	return opts, nil
}

func (h *Handlers) requireCinematicIdle(id uuid.UUID) error {
	doc, err := cinematicjob.Read(h.storage, id)
	if err != nil {
		return err
	}
	if doc.Run.Active() {
		return fmt.Errorf("%w: the Cinemática is %s", errGenerateRenderActive, doc.Run.Status)
	}
	return nil
}

func (h *Handlers) GetCinematic(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	doc, err := cinematicjob.Read(h.storage, j.ID)
	if err != nil {
		internalError(w, "read the Cinemática state", err)
		return
	}
	writeJSON(w, http.StatusOK, publicCinematic(doc))
}

type cinematicDocument struct {
	cinematicjob.Document
	Recorded []int `json:"recorded"`
}

func publicCinematic(doc cinematicjob.Document) cinematicDocument {
	out := cinematicDocument{Document: doc, Recorded: doc.Recorded()}
	out.Pasadas = nil
	if out.Preview != nil {
		preview := *out.Preview
		preview.Key = ""
		out.Preview = &preview
	}
	return out
}

func (h *Handlers) cinematicRecorded(id uuid.UUID, pasadas []cinematic.Pasada) (bool, error) {
	for _, pasada := range pasadas {
		stored, err := cinematicjob.PasadaPath(id, pasada)
		if err != nil {
			return false, err
		}
		exists, err := h.storage.Exists(stored)
		if err != nil || !exists {
			return false, err
		}
	}
	return true, nil
}

func (h *Handlers) GetCinematicPreview(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	doc, err := cinematicjob.Read(h.storage, j.ID)
	if err != nil {
		internalError(w, "read the Cinemática state", err)
		return
	}
	if doc.Preview == nil {
		writeError(w, http.StatusNotFound, "there is no preview")
		return
	}
	h.streamStorageKey(w, r, "video/mp4", doc.Preview.Key)
}

type cinematicListItem struct {
	JobID uuid.UUID `json:"job_id"`
	cinematicjob.Video
}

type jobStatusLister interface {
	ListByStatus(ctx context.Context, status job.Status) ([]job.Job, error)
}

type cinematicRunningItem struct {
	JobID  uuid.UUID `json:"job_id"`
	Status string    `json:"status"`
}

func (h *Handlers) ListCinematicVideos(w http.ResponseWriter, r *http.Request) {
	videos := []cinematicListItem{}
	running := []cinematicRunningItem{}
	if os.Getenv(cinematic.PreviewEnv) != "1" {
		writeJSON(w, http.StatusOK, map[string]any{"videos": videos, "jobs": running})
		return
	}
	lister, ok := h.repo.(jobStatusLister)
	if !ok {
		writeError(w, http.StatusNotImplemented, "this library cannot list its jobs by status")
		return
	}
	for status := job.StatusQueued; status <= job.StatusReviewRequired; status++ {
		jobs, err := lister.ListByStatus(r.Context(), status)
		if err != nil {
			internalError(w, "list jobs for the Cinemática videos", err)
			return
		}
		for _, j := range jobs {
			doc, err := cinematicjob.Read(h.storage, j.ID)
			if err != nil {
				log.Printf("httpapi: read the Cinemática state of job %s: %v", j.ID, err)
				continue
			}
			for _, video := range doc.Videos {
				videos = append(videos, cinematicListItem{JobID: j.ID, Video: video})
			}
			if work := cinematicWork(doc.Run); work != "" {
				running = append(running, cinematicRunningItem{JobID: j.ID, Status: work})
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"videos": videos, "jobs": running})
}

func cinematicWork(run *cinematicjob.Run) string {
	if !run.Active() {
		return ""
	}
	if run.Preview {
		return job.StatusComposing.String()
	}
	switch run.Phase {
	case cinematicjob.PhaseEditing, cinematicjob.PhaseMixing, cinematicjob.PhaseValidating:
		return job.StatusComposing.String()
	default:
		return job.StatusRecording.String()
	}
}

func (h *Handlers) StartCinematic(w http.ResponseWriter, r *http.Request) {
	if !cinematicAvailable(w) || !h.requireRecordEnabled(w) {
		return
	}
	if !h.capabilities.RenderEnabled {
		writeError(w, http.StatusConflict, "rendering is not configured on this machine")
		return
	}
	var req cinematicStartRequest
	if r.Body != nil {
		if err := decodeRenderJSONBody(w, r, &req, true); err != nil && !errors.Is(err, io.EOF) {
			writeCodedError(w, http.StatusBadRequest, "invalid_cinematic_options", "invalid Cinemática request JSON")
			return
		}
	}
	opts, err := req.options()
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, "invalid_cinematic_options", err.Error())
		return
	}
	j, ok := h.loadJob(w, r)
	if !ok {
		return
	}
	proposed, ok := h.proposeCinematic(r.Context(), w, j, opts)
	if !ok {
		return
	}
	if proposed.external == nil {
		writeCodedError(w, http.StatusConflict, "cinematic_cameras_unchecked", "the demo could not be read, so the cameras are unchecked and nothing is recorded")
		return
	}
	plan := proposed.proposal.Plan
	request := cinematicjob.Request{Plan: plan, Pasadas: cinematic.Pasadas(plan, *proposed.external, j.KillPlan.Target.SteamID64), Music: proposed.music, Preview: req.Preview}
	if req.Preview != nil {
		if !req.Preview.Valid(plan) {
			writeCodedError(w, http.StatusBadRequest, "cinematic_preview", "a preview covers up to 15 s of the video")
			return
		}
		recorded, err := h.cinematicRecorded(j.ID, request.Pasadas)
		if err != nil {
			internalError(w, "read the recorded pasadas", err)
			return
		}
		if !recorded {
			writeCodedError(w, http.StatusConflict, "cinematic_not_recorded", "a preview needs the recording of this round; make the Cinemática first")
			return
		}
	}
	run := cinematicjob.Run{ID: uuid.New(), Preview: req.Preview != nil, Status: cinematicjob.StatusQueued, Phase: cinematicjob.PhaseWaiting, Options: plan.Options, UpdatedAt: time.Now().UTC()}
	task, err := tasks.NewCinematicTask(tasks.CinematicPayload{JobID: j.ID, RunID: run.ID, Request: request})
	if err != nil {
		internalError(w, "build the Cinemática task", err)
		return
	}
	busy := errors.New("a Cinemática is already in progress")
	var doc cinematicjob.Document
	err = h.generateIntents.WhileIdle(j.ID, func() error {
		if _, err := h.repo.GetMeta(r.Context(), j.ID); err != nil {
			return err
		}
		var err error
		doc, err = cinematicjob.Update(h.storage, j.ID, func(doc *cinematicjob.Document) error {
			if doc.Run.Active() {
				return busy
			}
			doc.Run = &run
			return nil
		})
		return err
	})
	if errors.Is(err, generateintent.ErrActiveRun) {
		writeCodedError(w, http.StatusConflict, generateWorkActive, "this demo is already recording a video; wait for it to finish")
		return
	}
	if errors.Is(err, busy) {
		writeCodedError(w, http.StatusConflict, "cinematic_busy", busy.Error())
		return
	}
	if err != nil {
		internalError(w, "write the Cinemática state", err)
		return
	}
	if _, err := h.queue.Enqueue(task); err != nil {
		if _, failErr := cinematicjob.FailActive(h.storage, j.ID, "the queue did not accept the Cinemática"); failErr != nil {
			err = errors.Join(err, failErr)
		}
		internalError(w, "enqueue the Cinemática", err)
		return
	}
	writeJSON(w, http.StatusAccepted, publicCinematic(doc))
}

type cinematicTaskCanceler interface {
	CancelTask(jobID uuid.UUID, taskType string) bool
}

func (h *Handlers) CancelCinematic(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	stopped := false
	if canceler, ok := h.queue.(cinematicTaskCanceler); ok {
		stopped = canceler.CancelTask(j.ID, tasks.TypeCinematic)
	}
	failed, err := cinematicjob.FailActive(h.storage, j.ID, cancelledReason)
	if err != nil {
		internalError(w, "cancel the Cinemática", err)
		return
	}
	if !stopped && !failed {
		writeCodedError(w, http.StatusConflict, "nothing_to_cancel", "no Cinemática is in progress")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"cancelled": true})
}

func cinematicRound(w http.ResponseWriter, r *http.Request) (int, bool) {
	round, err := strconv.Atoi(chi.URLParam(r, "round"))
	if err != nil || round < 1 {
		writeError(w, http.StatusBadRequest, "round must be a positive number")
		return 0, false
	}
	return round, true
}

func (h *Handlers) GetCinematicVideo(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	round, ok := cinematicRound(w, r)
	if !ok {
		return
	}
	doc, err := cinematicjob.Read(h.storage, j.ID)
	if err != nil {
		internalError(w, "read the Cinemática state", err)
		return
	}
	video, ok := doc.Video(round)
	if !ok {
		writeError(w, http.StatusNotFound, "there is no Cinemática of that round")
		return
	}
	h.streamStorageKey(w, r, "video/mp4", cinematicjob.VideoKey(j.ID, round, video.RenderKey))
}

func (h *Handlers) DeleteCinematicVideo(w http.ResponseWriter, r *http.Request) {
	j, ok := h.loadJobMeta(w, r)
	if !ok {
		return
	}
	round, ok := cinematicRound(w, r)
	if !ok {
		return
	}
	deleter, ok := h.storage.(jobArtifactDeleter)
	if !ok {
		writeError(w, http.StatusNotImplemented, "storage backend does not support delete")
		return
	}
	busy := errors.New("a Cinemática is in progress")
	missing := errors.New("there is no Cinemática of that round")
	var pasadas []string
	videoKey := ""
	_, err := cinematicjob.Update(h.storage, j.ID, func(doc *cinematicjob.Document) error {
		if doc.Run.Active() {
			return busy
		}
		video, ok := doc.Video(round)
		if !ok {
			return missing
		}
		videoKey = cinematicjob.VideoKey(j.ID, round, video.RenderKey)
		doc.Remove(round)
		if doc.Preview != nil && doc.Preview.Round == round {
			pasadas = append(pasadas, doc.Preview.Key)
			doc.Preview = nil
		}
		prefix := fmt.Sprintf("cinematic-r%02d-", round)
		for id, key := range doc.Pasadas {
			if strings.HasPrefix(id, prefix) && strings.HasPrefix(key, path.Join(cinematicjob.PasadasPrefix(j.ID), prefix)) {
				pasadas = append(pasadas, key)
				delete(doc.Pasadas, id)
			}
		}
		return nil
	})
	if errors.Is(err, busy) {
		writeCodedError(w, http.StatusConflict, "cinematic_busy", busy.Error())
		return
	}
	if errors.Is(err, missing) {
		writeError(w, http.StatusNotFound, missing.Error())
		return
	}
	if err != nil {
		internalError(w, "delete the Cinemática", err)
		return
	}
	if videoKey != "" {
		pasadas = append(pasadas, videoKey)
	}
	for _, key := range pasadas {
		if err := deleter.DeleteTree(key); err != nil {
			internalError(w, "delete the Cinemática files", err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}
