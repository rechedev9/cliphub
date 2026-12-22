package teamvoice

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"math"
	"os"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/library"
)

const fakeWhisperEnv = "CLIPHUB_FAKE_WHISPER"

func fakeWhisper(texts string) int {
	list := strings.Split(texts, "|")
	n := 0
	for i, arg := range os.Args {
		if arg != "-f" {
			continue
		}
		info, err := os.Stat(os.Args[i+1])
		if err != nil || info.Size() <= 44 || n >= len(list) {
			return 3
		}
		raw, _ := json.Marshal(map[string]any{"transcription": []map[string]string{{"text": " " + list[n]}, {"text": " [BLANK_AUDIO]"}}})
		if err := os.WriteFile(os.Args[i+1]+".json", raw, 0o600); err != nil {
			return 4
		}
		n++
	}
	return 0
}

type talkAt struct {
	totalMS int64
	spans   []library.VoiceSpan
}

func (d talkAt) RawPCM(_ context.Context, job PCMJob) error {
	pcm := make([]byte, d.totalMS*bytesPerMS)
	for _, s := range d.spans {
		for i := s.StartMS * bytesPerMS / 2; i < s.EndMS*bytesPerMS/2; i++ {
			binary.LittleEndian.PutUint16(pcm[i*2:], uint16(int16(12000*math.Sin(float64(i)/5))))
		}
	}
	return os.WriteFile(job.Dst, pcm, 0o600)
}

func TestReferenceReaderKeepsEachTextWithItsStretchOfTalk(t *testing.T) {
	t.Setenv(fakeWhisperEnv, "one under palace|flash (gunfire) now")
	talk := talkAt{totalMS: 20_000, spans: []library.VoiceSpan{{StartMS: 1000, EndMS: 2000}, {StartMS: 3000, EndMS: 4000}, {StartMS: 12_000, EndMS: 13_000}}}
	got, err := ReferenceReader{Media: talk, CLI: os.Args[0], Model: "large.bin"}.Read(context.Background(), "track.ogg")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 {
		t.Fatalf("windows = %+v; want the two near calls together and the far one alone", got)
	}
	if got[0].Text != "one under palace" || got[0].StartMS > 1000 || got[0].EndMS < 4000 || got[0].EndMS > 12_000 {
		t.Fatalf("first window = %+v", got[0])
	}
	if got[1].Text != "flash now" || got[1].StartMS > 12_000 || got[1].EndMS < 13_000 {
		t.Fatalf("second window = %+v; want the words without the sound note", got[1])
	}
}

func TestReferenceReaderFailsWhenTheModelFails(t *testing.T) {
	t.Setenv(fakeWhisperEnv, "")
	talk := talkAt{totalMS: 40_000, spans: []library.VoiceSpan{{StartMS: 1000, EndMS: 2000}, {StartMS: 20_000, EndMS: 21_000}}}
	if got, err := (ReferenceReader{Media: talk, CLI: os.Args[0], Model: "large.bin"}).Read(context.Background(), "track.ogg"); err == nil {
		t.Fatalf("Read = %+v; want an error, not a reference with missing text", got)
	}
}

func TestReferenceWindowsCoverLongTalkWithoutPassingTheLimit(t *testing.T) {
	got := referenceWindows([]library.VoiceSpan{{StartMS: 0, EndMS: 70_000}}, 70_000)
	at := int64(0)
	for _, w := range got {
		if w.StartMS != at || w.EndMS-w.StartMS > referenceMaxMS {
			t.Fatalf("windows = %+v; want them joined and within the limit", got)
		}
		at = w.EndMS
	}
	if at != 70_000 {
		t.Fatalf("windows = %+v; want all the talk covered", got)
	}
}
