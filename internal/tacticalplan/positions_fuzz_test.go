package tacticalplan

import "testing"

func FuzzDecodeFrames(f *testing.F) {
	blob, err := EncodePositions([]RoundFrames{
		{Round: 1, Frames: []Frame{
			{Tick: 100, Samples: []Sample{{Slot: 0, X: 1, Y: 2, Health: 100}, {Slot: 9, X: -40, Y: 7, Health: 12}}},
			{Tick: 108, Samples: []Sample{{Slot: 0, X: 3, Y: 4, Health: 90}}},
		}},
	}, 8, 64)
	if err != nil {
		f.Fatal(err)
	}
	offset := blob.Descriptor.RoundOffsets[0]
	f.Add(blob.Data, offset.ByteOffset, offset.FrameCount)
	f.Add(blob.Data, offset.ByteOffset, -1)
	f.Add(blob.Data, offset.ByteOffset, 1<<40)
	f.Add([]byte("ZVPOS1\x02\x00\n\x0000000000000000000000000000  00000000000000000000"), int64(32), 4)
	f.Fuzz(func(t *testing.T, data []byte, byteOffset int64, frameCount int) {
		header, err := DecodeHeader(data)
		if err != nil {
			return
		}
		frames, err := DecodeFrames(data, byteOffset, frameCount, header)
		if err == nil && len(frames) != frameCount {
			t.Fatalf("decoded %d frames, want %d", len(frames), frameCount)
		}
	})
}
