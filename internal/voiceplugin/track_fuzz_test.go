package voiceplugin

import (
	"io"
	"os"
	"path/filepath"
	"testing"
)

func FuzzOpenTrack(f *testing.F) {
	f.Add([]byte("0 100\n48000 200\n"), uint16(300))
	f.Add([]byte("10 5\nbroken\n12 9\n"), uint16(40))
	f.Add([]byte("9223372036854775807 1\n0 4\n"), uint16(9))
	f.Fuzz(func(t *testing.T, index []byte, speech uint16) {
		if len(index) > 4096 {
			return
		}
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "01-ana.idx"), index, 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "01-ana.pcm"), make([]byte, speech), 0o600); err != nil {
			t.Fatal(err)
		}
		track, err := OpenTrack(dir, "01-ana")
		if err != nil {
			return
		}
		defer track.Close()
		if track.Samples < int64(speech)/2 || track.Samples > maxTrackSamples {
			t.Fatalf("%d samples from %d bytes of speech", track.Samples, speech)
		}
		if track.Samples > 1<<20 {
			return
		}
		read, err := io.Copy(io.Discard, track.PCM())
		if err != nil || read != track.Samples*2 {
			t.Fatalf("read %d bytes of %d samples, error %v", read, track.Samples, err)
		}
	})
}
