package tasks

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/hibiken/asynq"

	"github.com/rechedev9/cliphub/internal/renderplan"
)

const testRenderVariant = "viral-60-clean"

func TestNewParseDemoTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewParseDemoTask(id)
	if err != nil {
		t.Fatalf("NewParseDemoTask error = %v", err)
	}
	if tk.Type() != TypeParseDemo {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeParseDemo)
	}

	var payload ParseDemoPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
}

func TestBoundStreamRenderTaskKeepsUniquePayloadAndCarriesIntent(t *testing.T) {
	jobID := uuid.New()
	plain, err := NewRenderStreamClipTask(jobID, "streamer-40-60")
	if err != nil {
		t.Fatal(err)
	}
	intent := StreamRenderIntent{
		AttemptID:           uuid.New(),
		EditPlanFingerprint: strings.Repeat("a", 64),
	}
	bound, err := NewBoundRenderStreamClipTask(jobID, "streamer-40-60", intent)
	if err != nil {
		t.Fatal(err)
	}
	if string(bound.Payload()) != string(plain.Payload()) {
		t.Fatalf("bound payload = %s, want stable unique payload %s", bound.Payload(), plain.Payload())
	}
	got, ok, err := StreamRenderIntentFromTask(bound)
	if err != nil || !ok || got != intent {
		t.Fatalf("StreamRenderIntentFromTask = (%+v, %v, %v), want (%+v, true, nil)", got, ok, err, intent)
	}
	if _, ok, err := StreamRenderIntentFromTask(plain); err != nil || ok {
		t.Fatalf("plain intent = (_, %v, %v), want (_, false, nil)", ok, err)
	}
}

func TestNewRenderTimelineTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	attempt := uuid.New()
	fp := strings.Repeat("ab", 32)
	tk, err := NewRenderTimelineTask(RenderTimelinePayload{ProjectID: id, AttemptID: attempt, Fingerprint: fp})
	if err != nil {
		t.Fatal(err)
	}
	if tk.Type() != TypeRenderTimeline {
		t.Fatalf("type = %q", tk.Type())
	}
	var payload RenderTimelinePayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatal(err)
	}
	if payload.ProjectID != id || payload.AttemptID != attempt || payload.Fingerprint != fp {
		t.Fatalf("payload = %+v", payload)
	}
	var legacy RenderTimelinePayload
	if err := json.Unmarshal([]byte(`{"project_id":"`+id.String()+`","fingerprint":"`+fp+`"}`), &legacy); err != nil {
		t.Fatal(err)
	}
	if legacy.ProjectID != id || legacy.AttemptID != uuid.Nil {
		t.Fatalf("legacy payload = %+v", legacy)
	}
	if _, err := NewRenderTimelineTask(RenderTimelinePayload{ProjectID: id, Fingerprint: "nope"}); err == nil {
		t.Fatal("expected invalid fingerprint")
	}
}

func TestNewScanRosterTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewScanRosterTask(id)
	if err != nil {
		t.Fatalf("NewScanRosterTask error = %v", err)
	}
	if tk.Type() != TypeScanRoster {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeScanRoster)
	}

	var payload ScanRosterPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
}

func TestNewAnalyzeTacticalTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewAnalyzeTacticalTask(id, 16)
	if err != nil {
		t.Fatalf("NewAnalyzeTacticalTask error = %v", err)
	}
	if tk.Type() != TypeAnalyzeTactical {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeAnalyzeTactical)
	}

	var payload AnalyzeTacticalPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
	if payload.SampleHZ != 16 {
		t.Errorf("SampleHZ = %v, want 16", payload.SampleHZ)
	}

	// The sampling rate is part of the payload, so two rates are distinct tasks
	// rather than duplicates of one another.
	other, err := NewAnalyzeTacticalTask(id, 0)
	if err != nil {
		t.Fatalf("NewAnalyzeTacticalTask error = %v", err)
	}
	if string(other.Payload()) == string(tk.Payload()) {
		t.Errorf("payload for a different sample rate = %s, want a distinct payload", other.Payload())
	}
}

func TestNewRecordDemoTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewRecordDemoTask(RecordDemoPayload{JobID: id, HUDMode: ""})
	if err != nil {
		t.Fatalf("NewRecordDemoTask error = %v", err)
	}
	if tk.Type() != TypeRecordDemo {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeRecordDemo)
	}

	var payload RecordDemoPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
	if payload.SegmentIDs != nil {
		t.Errorf("SegmentIDs = %v, want nil", payload.SegmentIDs)
	}
	if payload.UseRecapPlan {
		t.Error("UseRecapPlan = true, want false")
	}
}

func TestNewRecordDemoTaskWithRecapRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewRecordDemoTask(RecordDemoPayload{JobID: id, HUDMode: "gameplay", UseRecapPlan: true})
	if err != nil {
		t.Fatalf("NewRecordDemoTask error = %v", err)
	}
	if !strings.Contains(string(tk.Payload()), `"use_recap_plan":true`) {
		t.Errorf("payload missing use_recap_plan: %s", tk.Payload())
	}
	var payload RecordDemoPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if !payload.UseRecapPlan {
		t.Error("UseRecapPlan = false, want true")
	}
	if payload.HUDMode != "gameplay" {
		t.Errorf("HUDMode = %q, want gameplay", payload.HUDMode)
	}
}

func TestNewRecordDemoTaskWithSourceRoundtrip(t *testing.T) {
	id := uuid.New()
	tests := []string{"premier", "professional", "faceit"}
	for _, source := range tests {
		t.Run(source, func(t *testing.T) {
			tk, err := NewRecordDemoTask(RecordDemoPayload{JobID: id, HUDMode: "gameplay", UseRecapPlan: true, DemoSource: source})
			if err != nil {
				t.Fatalf("NewRecordDemoTask error = %v", err)
			}
			if !strings.Contains(string(tk.Payload()), `"demo_source":"`+source+`"`) {
				t.Errorf("payload missing demo_source: %s", tk.Payload())
			}
			var payload RecordDemoPayload
			if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
				t.Fatalf("Unmarshal payload error = %v", err)
			}
			if payload.DemoSource != source {
				t.Fatalf("DemoSource = %q, want %q", payload.DemoSource, source)
			}
			if !payload.UseRecapPlan {
				t.Fatal("UseRecapPlan = false, want true")
			}
		})
	}
}

func TestNewRecordDemoTaskRoundtripWithSegmentIDs(t *testing.T) {
	id := uuid.New()
	want := []string{"seg-001", "seg-002"}
	tk, err := NewRecordDemoTask(RecordDemoPayload{JobID: id, HUDMode: "clean", SegmentIDs: want, PortraitSafeKillfeed: true})
	if err != nil {
		t.Fatalf("NewRecordDemoTask error = %v", err)
	}

	// The wire field is snake_case so the proxy and handler agree on the name.
	if !strings.Contains(string(tk.Payload()), `"segment_ids"`) {
		t.Errorf("payload missing segment_ids field: %s", tk.Payload())
	}

	var payload RecordDemoPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.HUDMode != "clean" {
		t.Errorf("HUDMode = %q, want clean", payload.HUDMode)
	}
	if !payload.PortraitSafeKillfeed {
		t.Error("PortraitSafeKillfeed = false, want true")
	}
	if len(payload.SegmentIDs) != len(want) {
		t.Fatalf("SegmentIDs = %v, want %v", payload.SegmentIDs, want)
	}
	for i := range want {
		if payload.SegmentIDs[i] != want[i] {
			t.Errorf("SegmentIDs[%d] = %q, want %q", i, payload.SegmentIDs[i], want[i])
		}
	}
}

func TestNewGenerateRecordDemoTaskCarriesIntentOutsideUniquePayload(t *testing.T) {
	id := uuid.New()
	want := renderplan.GenerateIntent{
		Variant:    testRenderVariant,
		MusicKey:   "track-01",
		Edit:       renderplan.DefaultEditRequest(),
		SegmentIDs: []string{"seg-001"},
	}
	task, err := NewGenerateRecordDemoTaskWithRecap(id, "deathnotices", []string{"seg-001"}, true, false, want)
	if err != nil {
		t.Fatalf("NewGenerateRecordDemoTask error = %v", err)
	}
	got, ok, err := GenerateIntentFromTask(task)
	if err != nil {
		t.Fatalf("GenerateIntentFromTask error = %v", err)
	}
	if !ok || !reflect.DeepEqual(got, want) {
		t.Fatalf("GenerateIntentFromTask = (%#v, %v), want (%#v, true)", got, ok, want)
	}

	plain, err := NewRecordDemoTask(RecordDemoPayload{JobID: id, HUDMode: "deathnotices", SegmentIDs: []string{"seg-001"}, PortraitSafeKillfeed: true})
	if err != nil {
		t.Fatalf("NewRecordDemoTask error = %v", err)
	}
	if string(task.Payload()) != string(plain.Payload()) {
		t.Fatalf("generate payload = %s, want capture-only payload %s", task.Payload(), plain.Payload())
	}
	if _, ok, err := GenerateIntentFromTask(plain); err != nil || ok {
		t.Fatalf("plain GenerateIntentFromTask = (_, %v, %v), want (_, false, nil)", ok, err)
	}
}

func TestGenerateIntentFromTaskRejectsInvalidHeader(t *testing.T) {
	task := asynq.NewTaskWithHeaders(TypeRecordDemo, nil, map[string]string{
		generateIntentHeader: `{"variant":"missing"}`,
	})
	if _, _, err := GenerateIntentFromTask(task); err == nil {
		t.Fatal("GenerateIntentFromTask error = nil, want invalid intent error")
	}
}

func TestUniqueScope(t *testing.T) {
	jobA, jobB := uuid.New(), uuid.New()
	projectID := uuid.New()
	edit := renderplan.DefaultEditRequest()
	must := func(task *asynq.Task, err error) *asynq.Task {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return task
	}
	recordA := must(NewRecordDemoTask(RecordDemoPayload{JobID: jobA, HUDMode: "clean"}))
	composeA := must(NewComposeFinalTask(jobA))
	composeB := must(NewComposeFinalTask(jobB))
	renderA := must(NewRenderVariantTask(jobA, testRenderVariant, "", 0, nil, edit, nil))
	streamA := must(NewRenderStreamClipTask(jobA, "streamer-40-60"))
	timeline := must(NewRenderTimelineTask(RenderTimelinePayload{ProjectID: projectID, Fingerprint: strings.Repeat("ab", 32)}))
	tacticalA := must(NewAnalyzeTacticalTask(jobA, 8))
	parseA := must(NewParseDemoTask(jobA))

	cases := []struct {
		name      string
		task      *asynq.Task
		wantOK    bool
		wantScope string
	}{
		{name: "record is per job", task: recordA, wantOK: true, wantScope: TypeRecordDemo + ":" + jobA.String()},
		{name: "compose is per job", task: composeA, wantOK: true, wantScope: TypeComposeFinal + ":" + jobA.String()},
		{name: "compose other job", task: composeB, wantOK: true, wantScope: TypeComposeFinal + ":" + jobB.String()},
		{name: "render is per job+variant", task: renderA, wantOK: true, wantScope: TypeRenderVariant + ":" + jobA.String() + ":" + testRenderVariant},
		{name: "stream render is per job+variant", task: streamA, wantOK: true, wantScope: TypeRenderStreamClip + ":" + jobA.String() + ":streamer-40-60"},
		{name: "timeline is per project", task: timeline, wantOK: true, wantScope: TypeRenderTimeline + ":" + projectID.String()},
		{name: "tactical is per job", task: tacticalA, wantOK: true, wantScope: TypeAnalyzeTactical + ":" + jobA.String()},
		{name: "parse falls back to payload hash", task: parseA},
		{name: "nil task", task: nil},
		{name: "compose missing job", task: asynq.NewTask(TypeComposeFinal, []byte(`{"job_id":"00000000-0000-0000-0000-000000000000"}`))},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := UniqueScope(tc.task)
			if ok != tc.wantOK || got != tc.wantScope {
				t.Fatalf("UniqueScope = (%q, %v), want (%q, %v)", got, ok, tc.wantScope, tc.wantOK)
			}
		})
	}
}

func TestNewComposeFinalTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	tk, err := NewComposeFinalTask(id)
	if err != nil {
		t.Fatalf("NewComposeFinalTask error = %v", err)
	}
	if tk.Type() != TypeComposeFinal {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeComposeFinal)
	}

	var payload ComposeFinalPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
}

func TestNewRenderVariantTaskRoundtrip(t *testing.T) {
	id := uuid.New()
	edit := renderplan.EditRequest{Format: renderplan.FormatLandscape16x9, KillEffect: renderplan.KillEffectVelocity, Transition: renderplan.TransitionWhip, Intro: true, HookText: true, KillCounter: true, CoverStrategy: renderplan.CoverStrategyNone}
	segmentIDs := []string{"seg-002", "seg-001"}
	tk, err := NewRenderVariantTask(id, testRenderVariant, "concrete-teeth", 0.35, nil, edit, segmentIDs)
	if err != nil {
		t.Fatalf("NewRenderVariantTask error = %v", err)
	}
	if tk.Type() != TypeRenderVariant {
		t.Errorf("Type() = %q, want %q", tk.Type(), TypeRenderVariant)
	}

	var payload RenderVariantPayload
	if err := json.Unmarshal(tk.Payload(), &payload); err != nil {
		t.Fatalf("Unmarshal payload error = %v", err)
	}
	if payload.JobID != id {
		t.Errorf("JobID = %v, want %v", payload.JobID, id)
	}
	if payload.Variant != testRenderVariant {
		t.Errorf("Variant = %q, want %q", payload.Variant, testRenderVariant)
	}
	if payload.MusicKey != "concrete-teeth" || payload.MusicVolume != 0.35 {
		t.Errorf("music = %q/%v, want concrete-teeth/0.35", payload.MusicKey, payload.MusicVolume)
	}
	if !reflect.DeepEqual(payload.Edit, edit) {
		t.Errorf("Edit = %#v, want %#v", payload.Edit, edit)
	}
	if len(payload.SegmentIDs) != 2 || payload.SegmentIDs[0] != "seg-002" || payload.SegmentIDs[1] != "seg-001" {
		t.Errorf("SegmentIDs = %v, want [seg-002 seg-001] preserved in order", payload.SegmentIDs)
	}
	if !strings.Contains(string(tk.Payload()), `"hook_text":true`) || !strings.Contains(string(tk.Payload()), `"kill_counter":true`) {
		t.Errorf("payload missing automatic text fields: %s", tk.Payload())
	}
	if !strings.Contains(string(tk.Payload()), `"cover_strategy":"no-cover"`) {
		t.Errorf("payload missing cover strategy: %s", tk.Payload())
	}
}

func TestNewRenderVariantTaskRejectsUnsafeVariant(t *testing.T) {
	id := uuid.New()
	for _, variant := range []string{"", "../x", "x/y", `x\y`, "-bad", "x.mp4"} {
		if _, err := NewRenderVariantTask(id, variant, "", 0, nil, renderplan.EditRequest{}, nil); err == nil {
			t.Fatalf("NewRenderVariantTask(%q) error = nil, want error", variant)
		}
	}
}

func TestNewRenderVariantTaskRejectsOutOfRangeMusicVolume(t *testing.T) {
	id := uuid.New()
	for _, volume := range []float64{-0.1, 1.5} {
		if _, err := NewRenderVariantTask(id, testRenderVariant, "", volume, nil, renderplan.EditRequest{}, nil); err == nil {
			t.Fatalf("NewRenderVariantTask(volume=%v) error = nil, want error", volume)
		}
	}
}

func TestNewRenderVariantTaskRejectsOutOfRangeGameVolume(t *testing.T) {
	id := uuid.New()
	for _, volume := range []float64{-0.1, 1.5} {
		v := volume
		if _, err := NewRenderVariantTask(id, testRenderVariant, "track01", 1, &v, renderplan.EditRequest{}, nil); err == nil {
			t.Fatalf("NewRenderVariantTask(gameVolume=%v) error = nil, want error", volume)
		}
	}
}
