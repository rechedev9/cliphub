package workers

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/mediaassets"
)

type spyTimelineAssets struct {
	TimelineAssetRepository
	spy func()
}

func (s spyTimelineAssets) Get(ctx context.Context, id uuid.UUID) (mediaassets.Asset, error) {
	s.spy()
	return s.TimelineAssetRepository.Get(ctx, id)
}

func TestTimelineRenderWithoutWorkDirStaysInTheTempDir(t *testing.T) {
	temp := t.TempDir()
	for _, name := range []string{"TMPDIR", "TMP", "TEMP"} {
		t.Setenv(name, temp)
	}
	t.Chdir(t.TempDir())
	fixture := newTimelineOwnerFixture(t, "")
	fixture.worker.cfg.WorkDir = ""
	fixture.worker.cfg.FFmpegPath = filepath.Join(temp, "missing-ffmpeg")
	var during []string
	fixture.worker.assets = spyTimelineAssets{TimelineAssetRepository: fixture.worker.assets, spy: func() {
		matches, err := filepath.Glob(filepath.Join(temp, "zv-editor-*"))
		if err != nil {
			t.Fatal(err)
		}
		during = matches
	}}
	attempt := uuid.New()
	fixture.seedState(t, attempt)

	if err := fixture.run(t, attempt); err == nil {
		t.Fatal("render with a missing ffmpeg succeeded")
	}

	if len(during) != 1 {
		t.Fatalf("work dirs under the temp dir during the render = %v, want one", during)
	}
	if _, err := os.Stat(during[0]); !os.IsNotExist(err) {
		t.Fatalf("work dir survived the failed render: %v", err)
	}
}
