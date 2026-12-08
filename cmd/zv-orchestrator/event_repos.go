package main

import (
	"context"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
	"github.com/rechedev9/cliphub/internal/events"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/library"
	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/store"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

type eventJobRepository struct {
	store.JobRepository
	pub events.Publisher
}

func wrapJobRepository(inner store.JobRepository, pub events.Publisher) store.JobRepository {
	if inner == nil || pub == nil {
		return inner
	}
	return &eventJobRepository{JobRepository: inner, pub: pub}
}

func (r *eventJobRepository) Create(ctx context.Context, j *job.Job) error {
	if err := r.JobRepository.Create(ctx, j); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicJobs, Action: "created", ID: j.ID.String()})
	return nil
}

func (r *eventJobRepository) UpdateStatus(ctx context.Context, id uuid.UUID, s job.Status, reason string) error {
	if err := r.JobRepository.UpdateStatus(ctx, id, s, reason); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicJobs, Action: s.String(), ID: id.String()})
	return nil
}

func (r *eventJobRepository) SetParseInputs(ctx context.Context, id uuid.UUID, in job.ParseInputs) error {
	if err := r.JobRepository.SetParseInputs(ctx, id, in); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicJobs, Action: "parsing", ID: id.String()})
	return nil
}

func (r *eventJobRepository) SetKillPlan(ctx context.Context, id uuid.UUID, plan killplan.Plan) error {
	if err := r.JobRepository.SetKillPlan(ctx, id, plan); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicJobs, Action: "kill_plan", ID: id.String()})
	return nil
}

func (r *eventJobRepository) Delete(ctx context.Context, id uuid.UUID) error {
	if err := r.JobRepository.Delete(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicJobs, Action: "deleted", ID: id.String()})
	return nil
}

type eventStreamJobRepository struct {
	store.StreamJobRepository
	pub events.Publisher
}

func wrapStreamJobRepository(inner store.StreamJobRepository, pub events.Publisher) store.StreamJobRepository {
	if inner == nil || pub == nil {
		return inner
	}
	return &eventStreamJobRepository{StreamJobRepository: inner, pub: pub}
}

func (r *eventStreamJobRepository) Create(ctx context.Context, j *streamclips.Job) error {
	if err := r.StreamJobRepository.Create(ctx, j); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicStreams, Action: "created", ID: j.ID.String()})
	return nil
}

func (r *eventStreamJobRepository) UpdateStatus(ctx context.Context, id uuid.UUID, s streamclips.Status, reason string) error {
	if err := r.StreamJobRepository.UpdateStatus(ctx, id, s, reason); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicStreams, Action: string(s), ID: id.String()})
	if s == streamclips.StatusRendered || s == streamclips.StatusReady {
		r.pub.Publish(events.Event{Topic: events.TopicVideos, Action: string(s), ID: id.String()})
	}
	return nil
}

func (r *eventStreamJobRepository) SetEditPlan(ctx context.Context, id uuid.UUID, plan streamclips.EditPlan) error {
	if err := r.StreamJobRepository.SetEditPlan(ctx, id, plan); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicStreams, Action: "edit_plan", ID: id.String()})
	return nil
}

func (r *eventStreamJobRepository) SetAcquired(ctx context.Context, id uuid.UUID, probe streamclips.SourceProbe, sha256, discoveredTitle string) error {
	if err := r.StreamJobRepository.SetAcquired(ctx, id, probe, sha256, discoveredTitle); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicStreams, Action: "ready", ID: id.String()})
	return nil
}

func (r *eventStreamJobRepository) Delete(ctx context.Context, id uuid.UUID) error {
	if err := r.StreamJobRepository.Delete(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicStreams, Action: "deleted", ID: id.String()})
	r.pub.Publish(events.Event{Topic: events.TopicVideos, Action: "deleted", ID: id.String()})
	return nil
}

type eventLibraryRepository struct {
	store.LibraryRepository
	pub events.Publisher
}

func wrapLibraryRepository(inner store.LibraryRepository, pub events.Publisher) store.LibraryRepository {
	if inner == nil || pub == nil {
		return inner
	}
	return &eventLibraryRepository{LibraryRepository: inner, pub: pub}
}

func (r *eventLibraryRepository) CreateDemo(ctx context.Context, d *library.Demo) (bool, error) {
	created, err := r.LibraryRepository.CreateDemo(ctx, d)
	if err != nil {
		return false, err
	}
	if created {
		r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_created", ID: d.ID.String()})
	}
	return created, nil
}

func (r *eventLibraryRepository) UpdateDemo(ctx context.Context, id uuid.UUID, patch library.DemoPatch) (library.Demo, error) {
	updated, err := r.LibraryRepository.UpdateDemo(ctx, id, patch)
	if err != nil {
		return library.Demo{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_updated", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) SetDemoState(ctx context.Context, id uuid.UUID, state library.ParseState, errorCode, message string) error {
	if err := r.LibraryRepository.SetDemoState(ctx, id, state, errorCode, message); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_" + string(state), ID: id.String()})
	return nil
}

func (r *eventLibraryRepository) AttachDemoFile(ctx context.Context, id uuid.UUID, file library.DemoFile) (library.Demo, error) {
	updated, err := r.LibraryRepository.AttachDemoFile(ctx, id, file)
	if err != nil {
		return library.Demo{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_file", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) DeleteDemo(ctx context.Context, id uuid.UUID) error {
	if err := r.LibraryRepository.DeleteDemo(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_deleted", ID: id.String()})
	return nil
}

func (r *eventLibraryRepository) LinkDemoJob(ctx context.Context, demoID, jobID uuid.UUID) error {
	if err := r.LibraryRepository.LinkDemoJob(ctx, demoID, jobID); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "demo_job_linked", ID: demoID.String()})
	return nil
}

func (r *eventLibraryRepository) SaveAnalysis(ctx context.Context, analysis library.Analysis) (library.Match, error) {
	match, err := r.LibraryRepository.SaveAnalysis(ctx, analysis)
	if err != nil {
		return library.Match{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "analysis_saved", ID: match.ID.String()})
	return match, nil
}

func (r *eventLibraryRepository) UpdateMatch(ctx context.Context, id uuid.UUID, patch library.MatchPatch) (library.Match, error) {
	match, err := r.LibraryRepository.UpdateMatch(ctx, id, patch)
	if err != nil {
		return library.Match{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "match_updated", ID: id.String()})
	return match, nil
}

func (r *eventLibraryRepository) AssignMatchTeam(ctx context.Context, assignment library.TeamAssignment) (library.Match, error) {
	match, err := r.LibraryRepository.AssignMatchTeam(ctx, assignment)
	if err != nil {
		return library.Match{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "match_team", ID: assignment.MatchID.String()})
	return match, nil
}

func (r *eventLibraryRepository) CreateTeam(ctx context.Context, t *library.Team) error {
	if err := r.LibraryRepository.CreateTeam(ctx, t); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "team_created", ID: t.ID.String()})
	return nil
}

func (r *eventLibraryRepository) UpdateTeam(ctx context.Context, id uuid.UUID, patch library.TeamPatch) (library.Team, error) {
	team, err := r.LibraryRepository.UpdateTeam(ctx, id, patch)
	if err != nil {
		return library.Team{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "team_updated", ID: id.String()})
	return team, nil
}

func (r *eventLibraryRepository) MergeTeams(ctx context.Context, from, into uuid.UUID) (library.Team, error) {
	team, err := r.LibraryRepository.MergeTeams(ctx, from, into)
	if err != nil {
		return library.Team{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "team_merged", ID: into.String()})
	return team, nil
}

func (r *eventLibraryRepository) CreateSeries(ctx context.Context, s *library.Series) error {
	if err := r.LibraryRepository.CreateSeries(ctx, s); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "series_created", ID: s.ID.String()})
	return nil
}

func (r *eventLibraryRepository) UpdateSeries(ctx context.Context, id uuid.UUID, s library.Series) (library.Series, error) {
	updated, err := r.LibraryRepository.UpdateSeries(ctx, id, s)
	if err != nil {
		return library.Series{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "series_updated", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) DeleteSeries(ctx context.Context, id uuid.UUID) error {
	if err := r.LibraryRepository.DeleteSeries(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "series_deleted", ID: id.String()})
	return nil
}

func (r *eventLibraryRepository) CreatePlay(ctx context.Context, p *library.Play) error {
	if err := r.LibraryRepository.CreatePlay(ctx, p); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "play_created", ID: p.ID.String()})
	return nil
}

func (r *eventLibraryRepository) UpdatePlay(ctx context.Context, id uuid.UUID, patch library.PlayPatch) (library.Play, error) {
	updated, err := r.LibraryRepository.UpdatePlay(ctx, id, patch)
	if err != nil {
		return library.Play{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "play_updated", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) DeletePlay(ctx context.Context, id uuid.UUID) error {
	if err := r.LibraryRepository.DeletePlay(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "play_deleted", ID: id.String()})
	return nil
}

func (r *eventLibraryRepository) CreateLineup(ctx context.Context, l *library.Lineup) error {
	if err := r.LibraryRepository.CreateLineup(ctx, l); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "lineup_created", ID: l.ID.String()})
	return nil
}

func (r *eventLibraryRepository) UpdateLineup(ctx context.Context, id uuid.UUID, patch library.LineupPatch) (library.Lineup, error) {
	updated, err := r.LibraryRepository.UpdateLineup(ctx, id, patch)
	if err != nil {
		return library.Lineup{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "lineup_updated", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) DeleteLineup(ctx context.Context, id uuid.UUID) error {
	if err := r.LibraryRepository.DeleteLineup(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "lineup_deleted", ID: id.String()})
	return nil
}

func (r *eventLibraryRepository) CreatePattern(ctx context.Context, p *library.Pattern) error {
	if err := r.LibraryRepository.CreatePattern(ctx, p); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "pattern_created", ID: p.ID.String()})
	return nil
}

func (r *eventLibraryRepository) UpdatePattern(ctx context.Context, id uuid.UUID, patch library.PatternPatch) (library.Pattern, error) {
	updated, err := r.LibraryRepository.UpdatePattern(ctx, id, patch)
	if err != nil {
		return library.Pattern{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "pattern_updated", ID: id.String()})
	return updated, nil
}

func (r *eventLibraryRepository) DeletePattern(ctx context.Context, id uuid.UUID) error {
	if err := r.LibraryRepository.DeletePattern(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicLibrary, Action: "pattern_deleted", ID: id.String()})
	return nil
}

type eventPublicationRepository struct {
	store.PublicationRepository
	pub events.Publisher
}

func wrapPublicationRepository(inner store.PublicationRepository, pub events.Publisher) store.PublicationRepository {
	if inner == nil || pub == nil {
		return inner
	}
	return &eventPublicationRepository{PublicationRepository: inner, pub: pub}
}

func (r *eventPublicationRepository) UpsertVideoPublication(ctx context.Context, p publications.Publication) (publications.Publication, error) {
	saved, err := r.PublicationRepository.UpsertVideoPublication(ctx, p)
	if err != nil {
		return publications.Publication{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicVideos, Action: "publication_upserted", ID: saved.ID})
	return saved, nil
}

func (r *eventPublicationRepository) DeleteVideoPublication(ctx context.Context, id string) error {
	if err := r.PublicationRepository.DeleteVideoPublication(ctx, id); err != nil {
		return err
	}
	r.pub.Publish(events.Event{Topic: events.TopicVideos, Action: "publication_deleted", ID: id})
	return nil
}

func (r *eventPublicationRepository) UpdatePublicationStats(ctx context.Context, id string, stats publications.Stats) (publications.Publication, error) {
	saved, err := r.PublicationRepository.UpdatePublicationStats(ctx, id, stats)
	if err != nil {
		return publications.Publication{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicVideos, Action: "publication_stats", ID: id})
	return saved, nil
}

type eventAutopilotRepository struct {
	store.AutopilotRepository
	pub events.Publisher
}

func wrapAutopilotRepository(inner store.AutopilotRepository, pub events.Publisher) store.AutopilotRepository {
	if inner == nil || pub == nil {
		return inner
	}
	return &eventAutopilotRepository{AutopilotRepository: inner, pub: pub}
}

func (r *eventAutopilotRepository) UpsertDiscovered(ctx context.Context, match autopilot.Match) (autopilot.Match, bool, error) {
	saved, created, err := r.AutopilotRepository.UpsertDiscovered(ctx, match)
	if err != nil {
		return autopilot.Match{}, false, err
	}
	if created {
		r.pub.Publish(events.Event{Topic: events.TopicAutopilot, Action: "discovered", ID: saved.ID.String()})
	}
	return saved, created, nil
}

func (r *eventAutopilotRepository) UpdateAutopilotMatch(ctx context.Context, id uuid.UUID, patch autopilot.Patch) (autopilot.Match, error) {
	updated, err := r.AutopilotRepository.UpdateAutopilotMatch(ctx, id, patch)
	if err != nil {
		return autopilot.Match{}, err
	}
	r.pub.Publish(events.Event{Topic: events.TopicAutopilot, Action: "updated", ID: id.String()})
	return updated, nil
}
