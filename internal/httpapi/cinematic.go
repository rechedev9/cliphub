package httpapi

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/rhythm"
)

type musicLibrary struct {
	dir    string
	mu     sync.Mutex
	tracks map[string]analysedTrack
}

type analysedTrack struct {
	size     int64
	modified time.Time
	track    *cinematic.Track
}

func (m *musicLibrary) track(ctx context.Context, path, ffmpeg string) (*cinematic.Track, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if known, ok := m.tracks[path]; ok && known.size == info.Size() && known.modified.Equal(info.ModTime()) {
		return known.track, nil
	}
	analysis, err := rhythm.AnalyzeFile(ctx, rhythm.Config{InputPath: path, FFmpegPath: ffmpeg, MinBPM: 90, MaxBPM: 180, MaxBeats: 1024, MaxOnsets: 128})
	if err != nil {
		return nil, err
	}
	track := cinematicTrack(analysis)
	if m.tracks == nil {
		m.tracks = map[string]analysedTrack{}
	}
	m.tracks[path] = analysedTrack{size: info.Size(), modified: info.ModTime(), track: track}
	return track, nil
}

func cinematicTrack(analysis rhythm.Analysis) *cinematic.Track {
	track := &cinematic.Track{DurationSeconds: analysis.DurationSeconds, BeatPeriodSeconds: analysis.Grid.PeriodSeconds, BeatTimesSeconds: analysis.Grid.BeatSeconds}
	for _, onset := range analysis.StrongOnsets {
		track.Onsets = append(track.Onsets, cinematic.Onset{TimeSeconds: onset.TimeSeconds, Strength: onset.Strength})
	}
	return track
}

func cinematicAvailable(w http.ResponseWriter) bool {
	if os.Getenv(cinematic.PreviewEnv) == "1" {
		return true
	}
	writeCodedError(w, http.StatusNotFound, "cinematic_unavailable", "the Cinemática is not available in this version")
	return false
}

func (h *Handlers) GetCinematicPlan(w http.ResponseWriter, r *http.Request) {
	if !cinematicAvailable(w) {
		return
	}
	opts, err := parseCinematicOptions(r)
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
	writeJSON(w, http.StatusOK, proposed.proposal)
}

type proposedCinematic struct {
	proposal cinematic.Proposal
	external *cinematic.External
	music    string
}

func (h *Handlers) proposeCinematic(ctx context.Context, w http.ResponseWriter, j job.Job, opts cinematic.Options) (proposedCinematic, bool) {
	var out proposedCinematic
	if j.KillPlan == nil {
		writeCodedError(w, http.StatusConflict, "cinematic_not_ready", "the demo is not analysed yet")
		return out, false
	}
	if j.IsMultiPOV() {
		writeCodedError(w, http.StatusBadRequest, "cinematic_one_player", "a Cinemática films one player")
		return out, false
	}
	facts, found, err := recapplan.LoadFacts(h.storage, j.ID)
	if err != nil {
		internalError(w, "load round facts for the cinematic plan", err)
		return out, false
	}
	if !found {
		writeCodedError(w, http.StatusConflict, "cinematic_reanalyse", "analyse the demo again to plan a Cinemática")
		return out, false
	}
	out.proposal.Rounds = cinematic.Rounds(facts, *j.KillPlan)
	if len(out.proposal.Rounds) == 0 {
		writeCodedError(w, http.StatusConflict, "cinematic_no_bajas", cinematic.ErrNoBajas.Error())
		return out, false
	}
	if opts.Round == 0 {
		opts.Round = cinematic.BestRound(out.proposal.Rounds)
	}
	in, err := cinematic.InputFor(facts, *j.KillPlan, opts)
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, "cinematic_round", err.Error())
		return out, false
	}
	if opts.SongID != "" {
		out.music = h.resolveSongFile(opts.SongID)
		if out.music == "" {
			writeCodedError(w, http.StatusBadRequest, "cinematic_song", "unknown song")
			return out, false
		}
		if in.Track, err = h.music.track(ctx, out.music, h.resolveFFmpeg()); err != nil {
			internalError(w, "analyse the cinematic track", err)
			return out, false
		}
	}
	out.proposal.Plan, out.external, err = h.cinematicPlan(ctx, j, in)
	if errors.Is(err, cinematic.ErrNoBajas) {
		writeCodedError(w, http.StatusBadRequest, "cinematic_round", err.Error())
		return out, false
	}
	if err != nil {
		internalError(w, "build the cinematic plan", err)
		return out, false
	}
	return out, true
}

func parseCinematicOptions(r *http.Request) (cinematic.Options, error) {
	q := r.URL.Query()
	opts := cinematic.Options{SongID: q.Get("song_id"), Intensity: cinematic.IntensityMedium, Cards: true}
	if raw := q.Get("round"); raw != "" {
		round, err := strconv.Atoi(raw)
		if err != nil || round < 1 {
			return opts, errors.New("round must be a positive number")
		}
		opts.Round = round
	}
	if raw := q.Get("intensity"); raw != "" {
		opts.Intensity = cinematic.Intensity(raw)
		if !opts.Intensity.Valid() {
			return opts, errors.New("intensity must be suave, media or fuerte")
		}
	}
	for key, dst := range map[string]*bool{"cards": &opts.Cards, "counter": &opts.Counter} {
		raw := q.Get(key)
		if raw == "" {
			continue
		}
		value, err := strconv.ParseBool(raw)
		if err != nil {
			return opts, errors.New(key + " must be true or false")
		}
		*dst = value
	}
	return opts, nil
}
