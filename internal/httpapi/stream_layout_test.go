package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/streamclips"
)

type layoutStudio struct {
	t      *testing.T
	router http.Handler
	repo   *fakeStreamRepo
}

func openLayoutStudio(t *testing.T, root string, repo *fakeStreamRepo) layoutStudio {
	t.Helper()
	store, err := storage.NewLocal(root)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHandlers(newFakeRepo(), store, &fakeQueue{},
		WithStreamRepository(repo), WithCapabilities(Capabilities{YtdlpEnabled: true}))
	return layoutStudio{t: t, router: Routes(h), repo: repo}
}

func (s layoutStudio) serve(method, target, contentType string, body []byte) *httptest.ResponseRecorder {
	s.t.Helper()
	req := httptest.NewRequest(method, target, bytes.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	rw := httptest.NewRecorder()
	s.router.ServeHTTP(rw, req)
	return rw
}

func (s layoutStudio) created(rw *httptest.ResponseRecorder) uuid.UUID {
	s.t.Helper()
	if rw.Code != http.StatusCreated && rw.Code != http.StatusAccepted {
		s.t.Fatalf("create status = %d; body=%s", rw.Code, rw.Body.String())
	}
	var res struct {
		ID uuid.UUID `json:"id"`
	}
	if err := json.Unmarshal(rw.Body.Bytes(), &res); err != nil {
		s.t.Fatal(err)
	}
	return res.ID
}

func (s layoutStudio) importLink(link, variant string) uuid.UUID {
	s.t.Helper()
	body, err := json.Marshal(map[string]string{"source_url": link, "variant": variant})
	if err != nil {
		s.t.Fatal(err)
	}
	return s.created(s.serve(http.MethodPost, "/api/stream-jobs", "application/json", body))
}

func (s layoutStudio) upload(config string) *httptest.ResponseRecorder {
	s.t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, err := form.CreateFormFile("video", "stream.mp4")
	if err != nil {
		s.t.Fatal(err)
	}
	if _, err := file.Write([]byte("mp4")); err != nil {
		s.t.Fatal(err)
	}
	if err := form.WriteField("config", config); err != nil {
		s.t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		s.t.Fatal(err)
	}
	return s.serve(http.MethodPost, "/api/stream-jobs", form.FormDataContentType(), body.Bytes())
}

func (s layoutStudio) plan(id uuid.UUID) streamclips.EditPlan {
	s.t.Helper()
	rw := s.serve(http.MethodGet, "/api/stream-jobs/"+id.String()+"/edit-plan", "", nil)
	if rw.Code != http.StatusOK {
		s.t.Fatalf("get plan status = %d; body=%s", rw.Code, rw.Body.String())
	}
	var plan streamclips.EditPlan
	if err := json.Unmarshal(rw.Body.Bytes(), &plan); err != nil {
		s.t.Fatal(err)
	}
	return plan
}

func (s layoutStudio) save(id uuid.UUID, change func(*streamclips.EditPlan)) {
	s.t.Helper()
	plan := s.plan(id)
	change(&plan)
	body, err := json.Marshal(plan)
	if err != nil {
		s.t.Fatal(err)
	}
	rw := s.serve(http.MethodPut, "/api/stream-jobs/"+id.String()+"/edit-plan", "application/json", body)
	if rw.Code != http.StatusOK {
		s.t.Fatalf("save plan status = %d; body=%s", rw.Code, rw.Body.String())
	}
}

func (s layoutStudio) choose(id uuid.UUID, variant string) {
	s.t.Helper()
	s.save(id, func(p *streamclips.EditPlan) { p.Variant = variant })
}

func TestNewStreamsStartWithTheLastChosenLayout(t *testing.T) {
	const link = "https://clips.twitch.tv/SomeSlug"
	const nocam, camera = streamclips.VariantStreamerFullframeNoCam, streamclips.VariantStreamer4060
	root := t.TempDir()
	repo := newFakeStreamRepo()
	studio := openLayoutStudio(t, root, repo)
	want := func(step string, id uuid.UUID, variant string) {
		t.Helper()
		if got := studio.plan(id).Variant; got != variant {
			t.Fatalf("%s: variant = %q, want %q", step, got, variant)
		}
	}

	older := studio.importLink(link, "")
	want("never chose", older, camera)
	want("never chose, upload", studio.created(studio.upload(`{}`)), camera)

	first := studio.importLink(link, "")
	studio.choose(first, nocam)
	studio = openLayoutStudio(t, root, repo)

	next := studio.importLink(link, "")
	want("after restart, link", next, nocam)
	want("after restart, upload", studio.created(studio.upload(`{}`)), nocam)
	want("stream that already had a plan", older, camera)

	named := studio.importLink(link, camera)
	want("call that names a layout", named, camera)
	want("call that names a layout, upload", studio.created(studio.upload(`{"variant":"`+camera+`"}`)), camera)
	want("naming a layout is not a choice", studio.importLink(link, ""), nocam)

	studio.save(older, func(p *streamclips.EditPlan) { p.Music.Volume = 0.5 })
	want("saving without changing the layout", studio.importLink(link, ""), nocam)

	studio.choose(older, streamclips.VariantStreamerLandscape16x9)
	want("16:9 is not offered by the picker", studio.importLink(link, ""), nocam)

	studio.choose(next, camera)
	after := studio.plan(studio.importLink(link, ""))
	if after.Variant != camera || after.FaceCrop != streamclips.DefaultEditPlan().FaceCrop {
		t.Fatalf("after choosing the camera again: %q %+v", after.Variant, after.FaceCrop)
	}
}

func TestSoloJuegoPlanKeepsAUsableCameraCropForLater(t *testing.T) {
	studio := openLayoutStudio(t, t.TempDir(), newFakeStreamRepo())
	id := studio.importLink("https://clips.twitch.tv/SomeSlug", streamclips.VariantStreamerFullframeNoCam)
	studio.choose(id, streamclips.VariantStreamer4060)
}

func TestSeededLayoutChangesOnlyTheVariant(t *testing.T) {
	const link = "https://clips.twitch.tv/SomeSlug"
	studio := openLayoutStudio(t, t.TempDir(), newFakeStreamRepo())
	studio.choose(studio.importLink(link, ""), streamclips.VariantStreamerVerticalStack)

	want := streamclips.DefaultEditPlan()
	for step, id := range map[string]uuid.UUID{
		"remembered": studio.importLink(link, ""),
		"named":      studio.importLink(link, streamclips.VariantStreamerVerticalStack),
	} {
		got := studio.plan(id)
		if got.Variant != streamclips.VariantStreamerVerticalStack || got.FaceCrop != want.FaceCrop || got.GameplayCrop != want.GameplayCrop {
			t.Fatalf("%s: variant = %q face = %+v gameplay = %+v", step, got.Variant, got.FaceCrop, got.GameplayCrop)
		}
	}
}

func TestCreateStreamJobRefusesTheLandscapeLayout(t *testing.T) {
	repo := newFakeStreamRepo()
	studio := openLayoutStudio(t, t.TempDir(), repo)
	link := studio.serve(http.MethodPost, "/api/stream-jobs", "application/json",
		[]byte(`{"source_url":"https://clips.twitch.tv/SomeSlug","variant":"streamer-landscape-16x9"}`))
	for name, rw := range map[string]*httptest.ResponseRecorder{"link": link, "upload": studio.upload(`{"variant":"streamer-landscape-16x9"}`)} {
		if rw.Code != http.StatusBadRequest || !strings.Contains(rw.Body.String(), "a new stream cannot start with") {
			t.Fatalf("%s: status = %d body=%s", name, rw.Code, rw.Body.String())
		}
	}
	if len(repo.jobs) != 0 {
		t.Fatalf("jobs = %d, want none", len(repo.jobs))
	}
}

type refusingStreamRepo struct{ *fakeStreamRepo }

func (refusingStreamRepo) Create(context.Context, *streamclips.Job) error {
	return errors.New("database is locked")
}

type refusingPutStorage struct{ storage.Storage }

func (refusingPutStorage) Put(string, io.Reader) error { return errors.New("disk is full") }

func TestLinkImportLeavesNoFolderWhenTheRowFails(t *testing.T) {
	root := t.TempDir()
	store, err := storage.NewLocal(root)
	if err != nil {
		t.Fatal(err)
	}
	h := NewHandlers(newFakeRepo(), store, &fakeQueue{},
		WithStreamRepository(refusingStreamRepo{newFakeStreamRepo()}), WithCapabilities(Capabilities{YtdlpEnabled: true}))
	studio := layoutStudio{t: t, router: Routes(h)}
	rw := studio.serve(http.MethodPost, "/api/stream-jobs", "application/json", []byte(`{"source_url":"https://clips.twitch.tv/SomeSlug"}`))
	if rw.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d; body=%s", rw.Code, rw.Body.String())
	}
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("data folder has %d entries, want none", len(entries))
	}
}

func TestLinkImportFailsTheRowWhenThePlanCannotBeWritten(t *testing.T) {
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	repo := newFakeStreamRepo()
	queue := &fakeQueue{}
	h := NewHandlers(newFakeRepo(), refusingPutStorage{store}, queue,
		WithStreamRepository(repo), WithCapabilities(Capabilities{YtdlpEnabled: true}))
	studio := layoutStudio{t: t, router: Routes(h)}
	rw := studio.serve(http.MethodPost, "/api/stream-jobs", "application/json", []byte(`{"source_url":"https://clips.twitch.tv/SomeSlug"}`))
	if rw.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d; body=%s", rw.Code, rw.Body.String())
	}
	if len(repo.jobs) != 1 {
		t.Fatalf("jobs = %d, want 1", len(repo.jobs))
	}
	for _, j := range repo.jobs {
		if j.Status != streamclips.StatusFailed {
			t.Fatalf("status = %q, want failed", j.Status)
		}
	}
}

func TestImportedKickLinkSeedsTheKickBanner(t *testing.T) {
	studio := openLayoutStudio(t, t.TempDir(), newFakeStreamRepo())
	id := studio.importLink("https://kick.com/aimagia/clips/clip_01K8TRRRRPK5NL1N1FFFZ7C7", "")
	if got := studio.plan(id).StreamerBanner.Platform; got != streamclips.StreamerBannerPlatformKick {
		t.Fatalf("platform = %q, want kick", got)
	}
}

func TestCreateStreamJobRejectsAnUnknownLayout(t *testing.T) {
	repo := newFakeStreamRepo()
	studio := openLayoutStudio(t, t.TempDir(), repo)
	link := studio.serve(http.MethodPost, "/api/stream-jobs", "application/json",
		[]byte(`{"source_url":"https://clips.twitch.tv/SomeSlug","variant":"nope"}`))
	for name, rw := range map[string]*httptest.ResponseRecorder{"link": link, "upload": studio.upload(`{"variant":"nope"}`)} {
		if rw.Code != http.StatusBadRequest || !strings.Contains(rw.Body.String(), "unsupported stream render variant") {
			t.Fatalf("%s: status = %d body=%s", name, rw.Code, rw.Body.String())
		}
	}
	if len(repo.jobs) != 0 {
		t.Fatalf("jobs = %d, want none", len(repo.jobs))
	}
}
