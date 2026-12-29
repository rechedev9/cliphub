package httpapi

import (
	"bytes"
	"math"
	"testing"

	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

func TestReadTacticalRoundFramesRefusesSizesTheFileDoesNotHave(t *testing.T) {
	blob, err := tacticalplan.EncodePositions([]tacticalplan.RoundFrames{
		{Round: 1, Frames: []tacticalplan.Frame{{Tick: 100, Samples: []tacticalplan.Sample{{Slot: 0, X: 1, Health: 100}}}}},
	}, 8, 64)
	if err != nil {
		t.Fatal(err)
	}
	files, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := files.Put("positions.bin", bytes.NewReader(blob.Data)); err != nil {
		t.Fatal(err)
	}
	h := &Handlers{storage: files}
	frames, err := h.readTacticalRoundFrames("positions.bin", blob.Descriptor, 1)
	if err != nil || len(frames) != 1 {
		t.Fatalf("intact round = %d frames, %v", len(frames), err)
	}
	const huge = int64(1) << 62
	for name, tamper := range map[string]func(*tacticalplan.Positions){
		"document inflates the file size": func(p *tacticalplan.Positions) {
			p.ByteLength, p.RoundOffsets[0].ByteLength = huge, huge-p.RoundOffsets[0].ByteOffset
		},
		"offset plus length overflows": func(p *tacticalplan.Positions) {
			p.RoundOffsets[0].ByteOffset, p.RoundOffsets[0].ByteLength = math.MaxInt64, huge
		},
	} {
		t.Run(name, func(t *testing.T) {
			desc := blob.Descriptor
			desc.RoundOffsets = append([]tacticalplan.RoundOffset{}, desc.RoundOffsets...)
			tamper(&desc)
			if _, err := h.readTacticalRoundFrames("positions.bin", desc, 1); err == nil {
				t.Fatal("a round outside the file was read")
			}
		})
	}
}
