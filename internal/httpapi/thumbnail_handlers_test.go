package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/brandkit"
	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/overlayassets"
	"github.com/rechedev9/cliphub/internal/renderplan"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/store"
)

func writeSampleJPEG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func writeSampleMP4(t *testing.T, ffmpeg string, w, h int) []byte {
	t.Helper()
	dir := t.TempDir()
	outPath := filepath.Join(dir, "sample.mp4")
	cmd := exec.Command(ffmpeg, "-y", "-v", "error", "-f", "lavfi",
		"-i", "testsrc=size="+strconv.Itoa(w)+"x"+strconv.Itoa(h)+":rate=30:duration=3",
		"-c:v", "libx264", "-pix_fmt", "yuv420p", outPath)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("create sample mp4: %v: %s", err, string(out))
	}
	data, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func seedReadyRenderWithManifest(
	t *testing.T,
	ffmpeg string,
	variant string,
	segmentID string,
	withCover bool,
	kills []editor.KillCue,
) (*fakeRepo, storage.Storage, *Handlers, job.Job, renderplan.RenderVariantState) {
	t.Helper()
	repo := newFakeRepo()
	dir := t.TempDir()
	localStore, err := storage.NewLocal(dir)
	if err != nil {
		t.Fatal(err)
	}
	j := job.Job{
		ID:        uuid.New(),
		Status:    job.StatusRecorded,
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := repo.Create(context.Background(), &j); err != nil {
		t.Fatal(err)
	}
	loadout, err := renderplan.LoadoutForVariant(variant)
	if err != nil {
		t.Fatal(err)
	}
	revID := uuid.New()
	state, err := renderplan.NewRenderVariantStateForLoadout(renderplan.NewRenderVariantStateForLoadoutOptions{
		JobID:      j.ID,
		Loadout:    loadout,
		Status:     renderplan.RenderVariantStatusReady,
		RevisionID: revID,
		Now:        time.Now().UTC(),
	})
	if err != nil {
		t.Fatal(err)
	}
	stateKey, err := renderplan.RenderVariantStateKey(j.ID, variant)
	if err != nil {
		t.Fatal(err)
	}
	stateRaw, _ := json.Marshal(state)
	if err := localStore.Put(stateKey, bytes.NewReader(stateRaw)); err != nil {
		t.Fatal(err)
	}
	format := editor.OutputFormatShort9x16
	vw, vh := 1080, 1920
	if variant == editor.PresetGameplayPOV60 {
		format = editor.OutputFormatLandscape16x9
		vw, vh = 1920, 1080
	}
	videoRef, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactVideo, segmentID)
	if err != nil {
		t.Fatal(err)
	}
	if err := localStore.Put(videoRef.Key, bytes.NewReader(writeSampleMP4(t, ffmpeg, vw, vh))); err != nil {
		t.Fatal(err)
	}
	if withCover {
		coverRef, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactCover, segmentID)
		if err != nil {
			t.Fatal(err)
		}
		if err := localStore.Put(coverRef.Key, bytes.NewReader(writeSampleJPEG(t, vw, vh, color.RGBA{R: 20, G: 120, B: 200, A: 255}))); err != nil {
			t.Fatal(err)
		}
	}
	coverTime := 0.0
	if len(kills) > 0 {
		coverTime = editor.CandidateTimeSeconds(editor.ShortEdit{DurationSeconds: 3.0}, kills[0])
	}
	manifest := editor.Manifest{
		Preset: variant,
		Shorts: []editor.ShortEdit{{
			SegmentID:        segmentID,
			OutputFormat:     format,
			DurationSeconds:  3.0,
			CoverTimeSeconds: coverTime,
			Kills:            kills,
		}},
	}
	manifestRaw, _ := json.Marshal(manifest)
	if err := localStore.Put(state.EditManifestKey, bytes.NewReader(manifestRaw)); err != nil {
		t.Fatal(err)
	}
	result := editor.Result{
		Preset:        variant,
		CoversEnabled: withCover,
		Shorts: []editor.ShortResult{{
			SegmentID:        segmentID,
			DurationSeconds:  3.0,
			CoverTimeSeconds: coverTime,
		}},
	}
	resultRaw, _ := json.Marshal(result)
	if err := localStore.Put(state.RenderResultKey, bytes.NewReader(resultRaw)); err != nil {
		t.Fatal(err)
	}
	h := NewHandlers(repo, localStore, &fakeQueue{}, WithStreamFFmpeg(ffmpeg))
	return repo, localStore, h, j, state
}

func TestGetRenderThumbnailExports1280x720FromCoverAndFallbackVideo(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}

	t.Run("from existing portrait cover", func(t *testing.T) {
		_, _, h, j, _ := seedReadyRenderWithManifest(t, ffmpeg, editor.PresetViral60Clean, "seg-001", true, nil)
		req := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetViral60Clean+"/covers/seg-001/thumbnail", nil)
		rw := httptest.NewRecorder()
		Routes(h).ServeHTTP(rw, req)
		if rw.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
		}
		if got := rw.Header().Get("Content-Type"); got != "image/jpeg" {
			t.Fatalf("Content-Type = %q", got)
		}
		if disp := rw.Header().Get("Content-Disposition"); !strings.Contains(disp, "attachment") || !strings.Contains(disp, ".jpg") {
			t.Fatalf("Content-Disposition = %q", disp)
		}
		if rw.Body.Len() == 0 || rw.Body.Len() > editor.YouTubeThumbnailMaxBytes {
			t.Fatalf("body len = %d", rw.Body.Len())
		}
		img, err := jpeg.Decode(bytes.NewReader(rw.Body.Bytes()))
		if err != nil {
			t.Fatalf("decode jpeg: %v", err)
		}
		if img.Bounds().Dx() != 1280 || img.Bounds().Dy() != 720 {
			t.Fatalf("dims = %dx%d, want 1280x720", img.Bounds().Dx(), img.Bounds().Dy())
		}
	})

	t.Run("full demo without cover falls back to video", func(t *testing.T) {
		kills := []editor.KillCue{{Tick: 100, TimeSeconds: 1.5, Weapon: "AK-47", Victim: "ropz", Headshot: true}}
		_, _, h, j, _ := seedReadyRenderWithManifest(t, ffmpeg, editor.PresetGameplayPOV60, "demo-compilation", false, kills)
		req := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60+"/covers/demo-compilation/thumbnail", nil)
		rw := httptest.NewRecorder()
		Routes(h).ServeHTTP(rw, req)
		if rw.Code != http.StatusOK {
			t.Fatalf("status = %d, body = %s", rw.Code, rw.Body.String())
		}
		img, err := jpeg.Decode(bytes.NewReader(rw.Body.Bytes()))
		if err != nil {
			t.Fatalf("decode jpeg: %v", err)
		}
		if img.Bounds().Dx() != 1280 || img.Bounds().Dy() != 720 {
			t.Fatalf("dims = %dx%d, want 1280x720", img.Bounds().Dx(), img.Bounds().Dy())
		}
	})
}

func TestRenderCoverCandidatesPreviewAndSelectPersistsAcrossReload(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	kills := []editor.KillCue{
		{Tick: 64, TimeSeconds: 0.8, Weapon: "AK-47", Victim: "zywoo", Headshot: true},
		{Tick: 128, TimeSeconds: 2.1, Weapon: "AWP", Victim: "donk", ClutchVs: 1, ClutchResult: "won"},
	}
	_, store, h, j, state := seedReadyRenderWithManifest(t, ffmpeg, editor.PresetGameplayPOV60, "demo-compilation", false, kills)
	router := Routes(h)

	candReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60+"/covers/demo-compilation/candidates", nil)
	candRW := httptest.NewRecorder()
	router.ServeHTTP(candRW, candReq)
	if candRW.Code != http.StatusOK {
		t.Fatalf("candidates status = %d, body = %s", candRW.Code, candRW.Body.String())
	}
	var candBody coverCandidatesResponse
	if err := json.Unmarshal(candRW.Body.Bytes(), &candBody); err != nil {
		t.Fatal(err)
	}
	if candBody.HasCover {
		t.Fatal("HasCover = true before selection, want false")
	}
	if len(candBody.Candidates) != 2 {
		t.Fatalf("candidates len = %d, want 2", len(candBody.Candidates))
	}
	if candBody.Candidates[1].Victim != "donk" || !candBody.Candidates[1].ClutchWon {
		t.Fatalf("candidate 1 = %+v", candBody.Candidates[1])
	}

	prevReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60+"/covers/demo-compilation/candidates/1", nil)
	prevRW := httptest.NewRecorder()
	router.ServeHTTP(prevRW, prevReq)
	if prevRW.Code != http.StatusOK {
		t.Fatalf("preview status = %d, body = %s", prevRW.Code, prevRW.Body.String())
	}
	prevImg, err := jpeg.Decode(bytes.NewReader(prevRW.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode preview: %v", err)
	}
	if prevImg.Bounds().Dx() != 480 || prevImg.Bounds().Dy() != 270 {
		t.Fatalf("preview dims = %dx%d", prevImg.Bounds().Dx(), prevImg.Bounds().Dy())
	}

	selBody := `{"name":"demo-compilation","kill_index":1}`
	selReq := httptest.NewRequest(http.MethodPost, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60+"/covers/select", strings.NewReader(selBody))
	selRW := httptest.NewRecorder()
	router.ServeHTTP(selRW, selReq)
	if selRW.Code != http.StatusOK {
		t.Fatalf("select status = %d, body = %s", selRW.Code, selRW.Body.String())
	}
	var selResp coverCandidatesResponse
	if err := json.Unmarshal(selRW.Body.Bytes(), &selResp); err != nil {
		t.Fatal(err)
	}
	if !selResp.HasCover || selResp.SelectedIndex == nil || *selResp.SelectedIndex != 1 {
		t.Fatalf("select response = %+v", selResp)
	}

	oldReq := httptest.NewRequest(http.MethodPost, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60+"/covers/select?revision="+uuid.NewString(), strings.NewReader(selBody))
	oldRW := httptest.NewRecorder()
	router.ServeHTTP(oldRW, oldReq)
	if oldRW.Code != http.StatusConflict {
		t.Fatalf("select on an older revision = %d, body = %s", oldRW.Code, oldRW.Body.String())
	}

	coverRef, err := renderplan.NewRenderVariantArtifactRefForState(state, renderplan.RenderVariantArtifactCover, "demo-compilation")
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := store.Exists(coverRef.Key); err != nil || !ok {
		t.Fatalf("cover not persisted at %s: ok=%v err=%v", coverRef.Key, ok, err)
	}

	variantReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetGameplayPOV60, nil)
	variantRW := httptest.NewRecorder()
	router.ServeHTTP(variantRW, variantReq)
	if variantRW.Code != http.StatusOK {
		t.Fatalf("variant status = %d", variantRW.Code)
	}
	var variantResp renderVariantResponse
	if err := json.Unmarshal(variantRW.Body.Bytes(), &variantResp); err != nil {
		t.Fatal(err)
	}
	if len(variantResp.Covers) != 1 || variantResp.Covers[0] != "demo-compilation" {
		t.Fatalf("variant covers = %v", variantResp.Covers)
	}
	if variantResp.SelectedCovers["demo-compilation"].KillIndex != 1 {
		t.Fatalf("persisted selected_covers = %+v", variantResp.SelectedCovers)
	}
}

func TestGetRenderThumbnailEditorialTemplateAndRendererErrors(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	kills := []editor.KillCue{{Tick: 100, TimeSeconds: 1.5, Weapon: "AWP", Victim: "donk", ClutchVs: 3, ClutchResult: "won"}}
	repo, localStore, _, j, _ := seedReadyRenderWithManifest(t, ffmpeg, editor.PresetViral60Clean, "seg-001", true, kills)

	brandRepo := store.NewMemoryBrandKitRepository()
	var logoBuf bytes.Buffer
	if err := png.Encode(&logoBuf, image.NewNRGBA(image.Rect(0, 0, 32, 32))); err != nil {
		t.Fatal(err)
	}
	logoAsset, err := overlayassets.Store(context.Background(), localStore, &logoBuf, "logo.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := brandRepo.SaveBrandKit(context.Background(), brandkit.Kit{
		Logo:             &brandkit.ImageRef{ID: logoAsset.ID.String(), SHA256: logoAsset.SHA256},
		WatermarkCorner:  brandkit.CornerTopRight,
		WatermarkOpacity: 0.8,
		ChannelName:      "ClipHub RSN",
	}); err != nil {
		t.Fatal(err)
	}

	h := NewHandlers(repo, localStore, &fakeQueue{}, WithStreamFFmpeg(ffmpeg), WithBrandKit(brandRepo))
	router := Routes(h)

	badReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetViral60Clean+"/covers/seg-001/thumbnail?template=unknown", nil)
	badRW := httptest.NewRecorder()
	router.ServeHTTP(badRW, badReq)
	if badRW.Code != http.StatusBadRequest {
		t.Fatalf("bad template status = %d, want 400", badRW.Code)
	}

	t.Setenv("ZV_OVERLAY_RENDERER_PATH", "")
	noRendererReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetViral60Clean+"/covers/seg-001/thumbnail?template=editorial", nil)
	noRendererRW := httptest.NewRecorder()
	router.ServeHTTP(noRendererRW, noRendererReq)
	if noRendererRW.Code != http.StatusServiceUnavailable {
		t.Fatalf("missing renderer status = %d, body = %s", noRendererRW.Code, noRendererRW.Body.String())
	}

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", self)
	t.Setenv("ZV_OVERLAY_RENDERER_APP", "")

	req := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetViral60Clean+"/covers/seg-001/thumbnail?template=editorial&title=4K%20EN%20MIRAGE", nil)
	rw := httptest.NewRecorder()
	router.ServeHTTP(rw, req)
	if rw.Code != http.StatusOK {
		t.Fatalf("editorial status = %d, body = %s", rw.Code, rw.Body.String())
	}
	if got := rw.Header().Get("Content-Type"); got != "image/jpeg" {
		t.Fatalf("Content-Type = %q", got)
	}
	if rw.Body.Len() == 0 || rw.Body.Len() > editor.YouTubeThumbnailMaxBytes {
		t.Fatalf("editorial body len = %d", rw.Body.Len())
	}
	img, err := jpeg.Decode(bytes.NewReader(rw.Body.Bytes()))
	if err != nil {
		t.Fatalf("decode editorial jpeg: %v", err)
	}
	if img.Bounds().Dx() != 1280 || img.Bounds().Dy() != 720 {
		t.Fatalf("editorial dims = %dx%d, want 1280x720", img.Bounds().Dx(), img.Bounds().Dy())
	}

	plainReq := httptest.NewRequest(http.MethodGet, "/api/jobs/"+j.ID.String()+"/renders/"+editor.PresetViral60Clean+"/covers/seg-001/thumbnail?template=none", nil)
	plainRW := httptest.NewRecorder()
	router.ServeHTTP(plainRW, plainReq)
	if plainRW.Code != http.StatusOK {
		t.Fatalf("none template status = %d", plainRW.Code)
	}
}
