package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/recapplan"
	"github.com/rechedev9/cliphub/internal/rules"
)

func cinematicRequest(t *testing.T, edit func(*job.Job, *recapplan.Facts), query string) *httptest.ResponseRecorder {
	t.Helper()
	plan := killplan.NewPlan()
	plan.Demo.Map, plan.Target.NameInDemo = "de_ancient", "molodoy"
	plan.Rounds = []killplan.RoundResult{{Number: 1, Winner: "T", TargetSide: "CT"}, {Number: 2, Winner: "CT", TargetSide: "CT"}}
	j := job.Job{ID: uuid.New(), Status: job.StatusParsed, Rules: rules.Default(), KillPlan: &plan}
	facts := recapplan.Facts{SchemaVersion: recapplan.DocumentVersion, TickRate: 64, Warnings: []recapplan.Notice{}}
	for number, kills := range [][]int{{3000}, {9000, 9200, 9400}} {
		round := recapplan.RoundFacts{Number: number + 1, StartTick: number * 6000, Kills: []killplan.Kill{}, Utility: []killplan.UtilityThrow{}}
		for _, tick := range kills {
			round.Kills = append(round.Kills, killplan.Kill{Tick: tick, Killer: killplan.Player{TeamAtKill: "CT"}, Victim: killplan.Player{TeamAtKill: "T"}})
		}
		facts.Rounds = append(facts.Rounds, round)
	}
	edit(&j, &facts)
	repo, files := newFakeRepo(), newFakeStorage()
	repo.jobs[j.ID] = j
	raw, err := json.Marshal(facts)
	if err != nil {
		t.Fatal(err)
	}
	if len(facts.Rounds) > 0 {
		if err := files.Put(artifacts.FullDemoFactsKey(j.ID), bytes.NewReader(raw)); err != nil {
			t.Fatal(err)
		}
	}
	r := chi.NewRouter()
	r.Get("/api/jobs/{id}/cinematic/plan", NewHandlers(repo, files, &fakeQueue{}).GetCinematicPlan)
	rw := httptest.NewRecorder()
	r.ServeHTTP(rw, httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/cinematic/plan"+query, nil))
	return rw
}

func TestGetCinematicPlanPlansTheBestRound(t *testing.T) {
	t.Setenv(cinematic.PreviewEnv, "1")
	rw := cinematicRequest(t, func(*job.Job, *recapplan.Facts) {}, "?intensity=fuerte&counter=true")
	var got cinematic.Proposal
	if err := json.Unmarshal(rw.Body.Bytes(), &got); err != nil || rw.Code != http.StatusOK {
		t.Fatalf("status = %d, err = %v, body = %s", rw.Code, err, rw.Body)
	}
	if o := got.Plan.Options; o.Round != 2 || o.Intensity != cinematic.IntensityStrong || !o.Counter || !o.Cards {
		t.Fatalf("options = %+v", o)
	}
	if len(got.Rounds) != 2 || len(got.Plan.Accents) != 3 || got.Plan.Cards[1].Title != "3K" || got.Plan.Cards[1].Subtitle != "1-1" {
		t.Fatalf("proposal = %+v", got)
	}
}

func TestGetCinematicPlanRefusals(t *testing.T) {
	same := func(*job.Job, *recapplan.Facts) {}
	for _, tc := range []struct {
		name, preview, query, code string
		status                     int
		edit                       func(*job.Job, *recapplan.Facts)
	}{
		{"preview off", "", "", "cinematic_unavailable", 404, same},
		{"bad round", "1", "?round=0", "invalid_cinematic_options", 400, same},
		{"bad intensity", "1", "?intensity=max", "invalid_cinematic_options", 400, same},
		{"bad cards", "1", "?cards=si", "invalid_cinematic_options", 400, same},
		{"round without bajas", "1", "?round=9", "cinematic_round", 400, same},
		{"unknown song", "1", "?song_id=../x", "cinematic_song", 400, same},
		{"not analysed", "1", "", "cinematic_not_ready", 409, func(j *job.Job, _ *recapplan.Facts) { j.KillPlan = nil }},
		{"several players", "1", "", "cinematic_one_player", 400, func(j *job.Job, _ *recapplan.Facts) { j.MultiPOV = &job.MultiPOV{SteamIDs: []string{"1", "2"}} }},
		{"old analysis", "1", "", "cinematic_reanalyse", 409, func(_ *job.Job, f *recapplan.Facts) { f.Rounds = nil }},
		{"no bajas", "1", "", "cinematic_no_bajas", 409, func(_ *job.Job, f *recapplan.Facts) { f.Rounds = f.Rounds[:1]; f.Rounds[0].Kills = []killplan.Kill{} }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv(cinematic.PreviewEnv, tc.preview)
			rw := cinematicRequest(t, tc.edit, tc.query)
			if rw.Code != tc.status || !strings.Contains(rw.Body.String(), `"`+tc.code+`"`) {
				t.Fatalf("status = %d, body = %s", rw.Code, rw.Body)
			}
		})
	}
}
