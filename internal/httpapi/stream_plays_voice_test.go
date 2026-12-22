package httpapi

import (
	"os/exec"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/rechedev9/cliphub/internal/streamclips"
	"github.com/rechedev9/cliphub/internal/vodplays"
)

func TestStartScanRequestKeepsDefaultsForMissingFields(t *testing.T) {
	off := false
	cases := []struct {
		name string
		req  startScanRequest
		want vodplays.VoiceSettings
	}{
		{"empty body", startScanRequest{}, vodplays.VoiceSettings{Enabled: true, Sensitivity: 3}},
		{"switched off", startScanRequest{Voice: &off}, vodplays.VoiceSettings{Enabled: false, Sensitivity: 3}},
		{"high sensitivity", startScanRequest{VoiceSensitivity: 5}, vodplays.VoiceSettings{Enabled: true, Sensitivity: 5}},
		{"out of range", startScanRequest{VoiceSensitivity: 40}, vodplays.VoiceSettings{Enabled: true, Sensitivity: 5}},
	}
	for _, c := range cases {
		if got := c.req.settings(); got != c.want {
			t.Errorf("%s: settings = %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestVoiceScanTellsAQuietMicFromNoMic(t *testing.T) {
	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	h := &Handlers{streamFFmpeg: ffmpeg}
	tone, quiet := "sine=f=300:d=20", "sine=f=300:d=20,volume=-80dB"
	for _, tc := range []struct {
		name          string
		tracks        []string
		titles        []string
		mix, quietMic bool
	}{
		{"a mic loud enough", []string{tone, tone}, []string{"Game", "Mic"}, false, false},
		{"a mic too quiet", []string{tone, quiet}, []string{"Game", "Mic"}, true, true},
		{"no mic track", []string{tone}, []string{"Game"}, true, false},
		{"a silent second track that is no mic", []string{tone, quiet}, []string{"Game", "Music"}, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			source := filepath.Join(t.TempDir(), "source.mka")
			args := []string{"-v", "error"}
			for _, track := range tc.tracks {
				args = append(args, "-f", "lavfi", "-i", track)
			}
			for i := range tc.tracks {
				args = append(args, "-map", strconv.Itoa(i))
			}
			if out, err := exec.Command(ffmpeg, append(args, "-c:a", "pcm_s16le", source)...).CombinedOutput(); err != nil {
				t.Fatalf("make test audio: %v: %s", err, out)
			}
			_, scan := h.scanVoice(streamPlayScanRun{source: source, voice: vodplays.DefaultVoiceSettings(),
				probe: streamclips.SourceProbe{AudioCodec: "pcm_s16le", AudioStreams: len(tc.tracks), AudioTitles: tc.titles}})
			if scan.Status != voiceDone || scan.Mix != tc.mix || scan.QuietMic != tc.quietMic {
				t.Fatalf("scan = %+v, want done with mix %v and quiet mic %v", scan, tc.mix, tc.quietMic)
			}
		})
	}
}
