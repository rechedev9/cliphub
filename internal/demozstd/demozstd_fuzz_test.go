package demozstd

import (
	"bytes"
	"io"
	"testing"

	"github.com/klauspost/compress/zstd"
)

func FuzzOpen(f *testing.F) {
	enc, err := zstd.NewWriter(nil)
	if err != nil {
		f.Fatal(err)
	}
	plain := append([]byte("PBDEMS2\x00"), bytes.Repeat([]byte("cliphub"), 400)...)
	f.Add(plain)
	f.Add(enc.EncodeAll(plain, nil))
	const limit = 1 << 20
	f.Fuzz(func(t *testing.T, upload []byte) {
		r, _, err := Open(bytes.NewReader(upload), "match.dem.zst", limit)
		if err != nil {
			return
		}
		defer r.Close()
		n, err := io.Copy(io.Discard, r)
		if n > limit {
			t.Fatalf("read %d bytes past a limit of %d (%v)", n, limit, err)
		}
	})
}
