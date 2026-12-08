package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/killplan"
	"github.com/rechedev9/cliphub/internal/moments"
	"github.com/rechedev9/cliphub/internal/rules"
	"github.com/rechedev9/cliphub/internal/store"
)

func playFeedbackTestJob() (job.Job, killplan.Plan) {
	plan := killplan.NewPlan()
	plan.Demo.Tickrate = 64
	plan.Demo.Map = "de_mirage"
	plan.Target = killplan.Target{SteamID64: "76561198000000000", NameInDemo: "tester", TeamAtStart: "CT"}
	plan.Segments = []killplan.Segment{
		{
			ID:        "seg-001",
			Round:     1,
			TickStart: 100,
			TickEnd:   500,
			Kills: []killplan.Kill{
				{Tick: 180, Weapon: "weapon_ak47", Killer: killplan.Player{SteamID64: "76561198000000000", TeamAtKill: "CT"}, Victim: killplan.Player{NameInDemo: "v1"}},
				{Tick: 260, Weapon: "weapon_ak47", Killer: killplan.Player{SteamID64: "76561198000000000", TeamAtKill: "CT"}, Victim: killplan.Player{NameInDemo: "v2"}},
			},
		},
		{
			ID:        "seg-002",
			Round:     2,
			TickStart: 700,
			TickEnd:   1100,
			Kills: []killplan.Kill{
				{Tick: 760, Weapon: "weapon_awp", Headshot: true, Killer: killplan.Player{SteamID64: "76561198000000000", TeamAtKill: "CT"}, Victim: killplan.Player{NameInDemo: "v3"}},
				{Tick: 820, Weapon: "weapon_awp", Killer: killplan.Player{SteamID64: "76561198000000000", TeamAtKill: "CT"}, Victim: killplan.Player{NameInDemo: "v4"}},
			},
		},
	}
	j := job.Job{
		ID:            uuid.New(),
		Status:        job.StatusParsed,
		TargetSteamID: plan.Target.SteamID64,
		Rules:         rules.Default(),
		KillPlan:      &plan,
	}
	return j, plan
}

func TestPlayFeedbackEndpointsAndPersonalRanking(t *testing.T) {
	repo := newFakeRepo()
	st := newFakeStorage()
	j, _ := playFeedbackTestJob()
	repo.jobs[j.ID] = j
	fb := store.NewMemoryPlayFeedbackRepository()
	h := NewHandlers(repo, st, &fakeQueue{}, WithPlayFeedback(fb))
	r := Routes(h)

	putFeedback := func(segID string, body string, want int) moments.PlayFeedback {
		t.Helper()
		req := httptest.NewRequest(http.MethodPut, "/api/jobs/"+j.ID.String()+"/moments/"+segID+"/feedback", bytes.NewBufferString(body))
		req.Header.Set("Content-Type", "application/json")
		rw := httptest.NewRecorder()
		r.ServeHTTP(rw, req)
		if rw.Code != want {
			t.Fatalf("PUT feedback %s status = %d, want %d; body=%s", segID, rw.Code, want, rw.Body.String())
		}
		var out moments.PlayFeedback
		if want == http.StatusOK {
			if err := json.Unmarshal(rw.Body.Bytes(), &out); err != nil {
				t.Fatal(err)
			}
		}
		return out
	}

	putFeedback("seg-001", `{"rating":2}`, http.StatusBadRequest)
	putFeedback("seg-999", `{"rating":1}`, http.StatusNotFound)

	saved := putFeedback("seg-001", `{"rating":1}`, http.StatusOK)
	if saved.Rating != 1 || len(saved.ReasonCodes) == 0 {
		t.Fatalf("saved = %+v", saved)
	}
	putFeedback("seg-002", `{"rating":-1}`, http.StatusOK)

	rw := httptest.NewRecorder()
	r.ServeHTTP(rw, httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/moments", nil))
	if rw.Code != http.StatusOK {
		t.Fatalf("GET moments status = %d; body=%s", rw.Code, rw.Body.String())
	}
	var doc moments.Document
	if err := json.Unmarshal(rw.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	if len(doc.Moments) != 2 || doc.Moments[0].SegmentID != "seg-001" {
		t.Fatalf("moments order = %+v, want seg-001 first", doc.Moments)
	}
	if doc.Moments[0].UserRating != 1 || doc.Moments[0].PersonalScore <= doc.Moments[0].Score {
		t.Fatalf("seg-001 = %+v", doc.Moments[0])
	}
	if doc.Moments[1].UserRating != -1 || doc.Moments[1].PersonalScore >= doc.Moments[1].Score {
		t.Fatalf("seg-002 = %+v", doc.Moments[1])
	}

	batchRW := httptest.NewRecorder()
	r.ServeHTTP(batchRW, httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/shorts-batch?min_score=0.55&limit=5", nil))
	if batchRW.Code != http.StatusOK {
		t.Fatalf("GET shorts-batch status = %d; body=%s", batchRW.Code, batchRW.Body.String())
	}
	var batch shortsBatchResponse
	if err := json.Unmarshal(batchRW.Body.Bytes(), &batch); err != nil {
		t.Fatal(err)
	}
	if len(batch.SegmentIDs) != 1 || batch.SegmentIDs[0] != "seg-001" {
		t.Fatalf("shorts-batch = %+v, want only seg-001 (seg-002 downvoted below bar)", batch)
	}

	povRW := httptest.NewRecorder()
	r.ServeHTTP(povRW, httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/auto-pov?target_seconds=60", nil))
	if povRW.Code != http.StatusOK {
		t.Fatalf("GET auto-pov status = %d; body=%s", povRW.Code, povRW.Body.String())
	}
	var dir moments.Direction
	if err := json.Unmarshal(povRW.Body.Bytes(), &dir); err != nil {
		t.Fatal(err)
	}
	if len(dir.Plays) != 2 || dir.Plays[0].UserRating != 1 || dir.Plays[0].PersonalScore <= dir.Plays[0].Score {
		t.Fatalf("auto-pov plays = %+v", dir.Plays)
	}

	delRW := httptest.NewRecorder()
	r.ServeHTTP(delRW, httptest.NewRequest(http.MethodDelete, "/api/jobs/"+j.ID.String()+"/moments/seg-002/feedback", nil))
	if delRW.Code != http.StatusOK {
		t.Fatalf("DELETE feedback status = %d; body=%s", delRW.Code, delRW.Body.String())
	}
	rows, err := fb.ListJobPlayFeedback(context.Background(), j.ID)
	if err != nil || len(rows) != 1 || rows[0].SegmentID != "seg-001" {
		t.Fatalf("rows after delete = %+v, %v", rows, err)
	}
}

func TestImplicitRenderedPlaysSignalRespectsExplicitThumbsDown(t *testing.T) {
	repo := newFakeRepo()
	st := newFakeStorage()
	j, _ := playFeedbackTestJob()
	j.Status = job.StatusParsed
	repo.jobs[j.ID] = j
	j2, _ := playFeedbackTestJob()
	j2.Status = job.StatusRecorded
	j2.KillPlan.Segments[1].Kills = j2.KillPlan.Segments[1].Kills[:1]
	repo.jobs[j2.ID] = j2

	fb := store.NewMemoryPlayFeedbackRepository()
	if _, err := fb.SetPlayFeedback(context.Background(), moments.PlayFeedback{
		JobID:       j2.ID,
		SegmentID:   "seg-002",
		Rating:      -1,
		ReasonCodes: []string{"awp", "headshot"},
	}); err != nil {
		t.Fatal(err)
	}

	h := NewHandlers(repo, st, &fakeQueue{},
		WithPlayFeedback(fb),
		WithCapabilities(Capabilities{
			RecordEnabled: true,
			RenderEnabled: true,
		}),
	)
	r := Routes(h)

	genBody, _ := json.Marshal(map[string]any{
		"preset":      editor.PresetViral60Clean,
		"segment_ids": []string{"seg-001"},
	})
	genReq := httptest.NewRequest(http.MethodPost, "/api/jobs/"+j.ID.String()+"/generate", bytes.NewReader(genBody))
	genReq.Header.Set("Content-Type", "application/json")
	genRW := httptest.NewRecorder()
	r.ServeHTTP(genRW, genReq)
	if genRW.Code != http.StatusAccepted {
		t.Fatalf("POST generate status = %d; body=%s", genRW.Code, genRW.Body.String())
	}

	renderBody, _ := json.Marshal(map[string]any{
		"segment_ids": []string{"seg-002"},
	})
	renderReq := httptest.NewRequest(http.MethodPost, "/api/jobs/"+j2.ID.String()+"/renders/"+editor.PresetViral60Clean, bytes.NewReader(renderBody))
	renderReq.Header.Set("Content-Type", "application/json")
	renderRW := httptest.NewRecorder()
	r.ServeHTTP(renderRW, renderReq)
	if renderRW.Code != http.StatusAccepted {
		t.Fatalf("POST render status = %d; body=%s", renderRW.Code, renderRW.Body.String())
	}

	rowsJ1, err := fb.ListJobPlayFeedback(context.Background(), j.ID)
	if err != nil || len(rowsJ1) != 1 || rowsJ1[0].SegmentID != "seg-001" || rowsJ1[0].ImplicitRendered != 1 || rowsJ1[0].Rating != 0 {
		t.Fatalf("j1 feedback = %+v, %v", rowsJ1, err)
	}
	rowsJ2, err := fb.ListJobPlayFeedback(context.Background(), j2.ID)
	if err != nil || len(rowsJ2) != 1 || rowsJ2[0].SegmentID != "seg-002" || rowsJ2[0].Rating != -1 || rowsJ2[0].ImplicitRendered != 1 {
		t.Fatalf("j2 explicit -1 must remain intact: %+v, %v", rowsJ2, err)
	}

	momRW := httptest.NewRecorder()
	r.ServeHTTP(momRW, httptest.NewRequest(http.MethodGet, "/api/jobs/"+j2.ID.String()+"/moments", nil))
	var doc moments.Document
	if err := json.Unmarshal(momRW.Body.Bytes(), &doc); err != nil {
		t.Fatal(err)
	}
	byMom := map[string]moments.Moment{}
	for _, m := range doc.Moments {
		byMom[m.SegmentID] = m
	}
	if m1 := byMom["seg-001"]; m1.PersonalScore <= m1.Score {
		t.Fatalf("seg-001 should be nudged up by historical implicit render: %+v", m1)
	}
	if m2 := byMom["seg-002"]; m2.UserRating != -1 || m2.PersonalScore >= m2.Score {
		t.Fatalf("seg-002 explicit -1 must stay below score: %+v", m2)
	}
}
