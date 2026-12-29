package community

import (
	"encoding/json"
	"math"
	"testing"

	"github.com/rechedev9/cliphub/internal/radarmap"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

func FuzzProAnalysis(f *testing.F) {
	blob, err := tacticalplan.EncodePositions([]tacticalplan.RoundFrames{
		{Round: 1, Frames: []tacticalplan.Frame{{Tick: 100, Samples: []tacticalplan.Sample{{Slot: 0, X: 1, Y: 2, Health: 100}}}}},
	}, 8, 64)
	if err != nil {
		f.Fatal(err)
	}
	doc := tacticalplan.NewDocument()
	doc.Demo = tacticalplan.Demo{Map: "de_mirage", Tickrate: 64}
	doc.Rounds = []tacticalplan.Round{{Number: 1}}
	cal, _ := radarmap.Lookup("de_mirage")
	doc.Geometry = tacticalplan.MapGeometry{Map: "de_mirage", Calibration: cal}
	doc.Positions = blob.Descriptor
	base, err := json.Marshal(doc)
	if err != nil {
		f.Fatal(err)
	}
	offset := blob.Descriptor.RoundOffsets[0]
	f.Add([]byte(`{}`), blob.Data, offset.ByteOffset, offset.ByteLength, offset.FrameCount)
	f.Add([]byte(`{"rounds":[{"number":-1}]}`), blob.Data, int64(math.MaxInt64), int64(1<<40), 1)
	f.Fuzz(func(t *testing.T, patch, positions []byte, byteOffset, byteLength int64, frameCount int) {
		h := ProAnalysisHeader{Format: ProAnalysisFormat, Entry: "a.dem"}
		if err := json.Unmarshal(base, &h.Document); err != nil {
			t.Fatal(err)
		}
		h.Document.Positions.RoundOffsets = []tacticalplan.RoundOffset{{Round: 1, ByteOffset: byteOffset, ByteLength: byteLength, FrameCount: frameCount}}
		if err := json.Unmarshal(patch, &h.Document); err != nil {
			return
		}
		if CheckProAnalysis(h, positions) != nil {
			return
		}
		for _, o := range h.Document.Positions.RoundOffsets {
			if o.ByteOffset > int64(len(positions)) || o.ByteLength > int64(len(positions)) {
				t.Fatalf("an accepted analysis points at %d+%d of %d bytes", o.ByteOffset, o.ByteLength, len(positions))
			}
		}
		other := ProPart{Header: h, Blob: positions}
		other.Header.Entry = "b.dem"
		_, _, _ = MergeProParts([]ProPart{{Header: h, Blob: positions}, other})
	})
}
