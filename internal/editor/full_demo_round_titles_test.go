package editor

import (
	"path/filepath"
	"testing"

	"github.com/rechedev9/cliphub/internal/demooverlay"
)

func TestRoundTitleWindowAvoidsIntroHalftimeAndOutro(t *testing.T) {
	dir := t.TempDir()
	short := storyFixtureShort(dir, storyFixtureMatch(3))

	win1, ok := fullDemoRoundTitleWindow(short, 1)
	if !ok || win1.start != demooverlay.IntroOverlayEnd()+fullDemoStoryGapSeconds {
		t.Fatalf("round 1 window = %+v %t, want start after intro", win1, ok)
	}

	win2, ok := fullDemoRoundTitleWindow(short, 2)
	if !ok || win2.start != 60 || win2.end != 60+demooverlay.RoundTitleSeconds {
		t.Fatalf("round 2 window = %+v %t, want start at 60s", win2, ok)
	}

	tiny := storyFixtureShort(dir, []storyFixtureItem{{round: 1, seconds: 60}, {round: 2, seconds: 1}})
	if _, ok := fullDemoRoundTitleWindow(tiny, 2); ok {
		t.Fatal("tiny round shorter than min duration should be skipped")
	}

	if !isSupportedFullDemoOverlaySource(fullDemoRoundTitleSourcePrefix + "002") {
		t.Fatal("round title overlay must stay eligible for per-item composition")
	}
}

func TestRoundTitleEffectsEmptyReturnsNil(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", "")
	manifest := &Manifest{OutputDir: dir, fullDemoOverlay: &demooverlay.Document{}}
	short := storyFixtureShort(dir, storyFixtureMatch(2))
	effects, err := fullDemoRoundTitleEffects(manifest, short)
	if err != nil || effects != nil {
		t.Fatalf("empty round titles returned %+v (%v)", effects, err)
	}
	eff := fullDemoRoundTitleEffect(2, filepath.Join(dir, "rt.png"), fullDemoStoryWindow{start: 60, end: 64})
	if eff.Source != fullDemoRoundTitleSourcePrefix+"002" || eff.Type != EffectImage || eff.Width != demooverlay.FrameWidth {
		t.Fatalf("unexpected effect: %+v", eff)
	}
}
