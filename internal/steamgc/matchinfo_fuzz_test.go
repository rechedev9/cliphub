package steamgc

import "testing"

func FuzzDecodeMatchList(f *testing.F) {
	f.Add([]byte{0x22, 0x04, 0x08, 0x01, 0x10, 0x02})
	f.Add([]byte{0x22, 0xff, 0xff, 0xff, 0xff, 0x0f})
	f.Fuzz(func(t *testing.T, payload []byte) {
		matches, err := DecodeMatchList(payload)
		if err != nil && matches != nil {
			t.Fatalf("an error came with %d matches", len(matches))
		}
	})
}
