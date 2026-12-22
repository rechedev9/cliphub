package teamvoice

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/rechedev9/cliphub/internal/library"
)

const (
	referencePadMS = 300
	referenceGapMS = 2_000
	referenceMaxMS = 28_000
)

type ReferenceReader struct {
	Media Decoder
	CLI   string
	Model string
}

type ReferenceWindow struct {
	StartMS int64  `json:"start_ms"`
	EndMS   int64  `json:"end_ms"`
	Text    string `json:"text"`
}

func (r ReferenceReader) Read(ctx context.Context, track string) ([]ReferenceWindow, error) {
	dir, err := os.MkdirTemp("", "cliphub-reference-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	audio, err := decodeTrack(ctx, r.Media, TranscribeJob{Audio: track}, dir)
	if err != nil {
		return nil, err
	}
	defer audio.Close()
	speech, _, err := DetectSpeech(io.NewSectionReader(audio, 0, audio.size))
	if err != nil {
		return nil, err
	}
	windows := referenceWindows(speech, audio.durationMS())
	for from := 0; from < len(windows); from += regionBatch {
		batch := windows[from:min(len(windows), from+regionBatch)]
		if err := r.readBatch(ctx, referenceBatch{dir: dir, audio: audio, windows: batch}); err != nil {
			return nil, err
		}
	}
	return windows, nil
}

type referenceBatch struct {
	dir     string
	audio   *pcmFile
	windows []ReferenceWindow
}

func (r ReferenceReader) readBatch(ctx context.Context, b referenceBatch) error {
	args := []string{"-m", r.Model, "-l", "auto", "-t", threads(), "-sns", "-np", "-oj"}
	paths := make([]string, len(b.windows))
	spans := make([]library.VoiceSpan, len(b.windows))
	for i, w := range b.windows {
		paths[i] = filepath.Join(b.dir, fmt.Sprintf("w%04d.wav", i))
		spans[i] = library.VoiceSpan{StartMS: w.StartMS, EndMS: w.EndMS}
		if err := b.audio.writeWAV(paths[i], spans[i]); err != nil {
			return err
		}
		args = append(args, "-f", paths[i])
	}
	ctx, cancel := context.WithTimeout(ctx, 10*nemoRunTimeout(spans))
	defer cancel()
	cmd := exec.CommandContext(ctx, r.CLI, args...)
	cmd.Dir = filepath.Dir(r.CLI)
	if raw, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("whisper-cli: %w: %s", err, lastChars(string(raw), 400))
	}
	for i, path := range paths {
		text, err := takeWhisperText(path + ".json")
		if err != nil {
			return err
		}
		b.windows[i].Text = text
	}
	return nil
}

var whisperNote = regexp.MustCompile(`\[[^\]]*\]|\([^)]*\)|\*[^*]*\*`)

func takeWhisperText(path string) (string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read whisper-cli output: %w", err)
	}
	if err := os.Remove(path); err != nil {
		return "", err
	}
	var doc struct {
		Transcription []struct {
			Text string `json:"text"`
		} `json:"transcription"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return "", fmt.Errorf("read whisper-cli output: %w", err)
	}
	var text strings.Builder
	for _, s := range doc.Transcription {
		text.WriteString(s.Text + " ")
	}
	return strings.Join(strings.Fields(whisperNote.ReplaceAllString(text.String(), " ")), " "), nil
}

func referenceWindows(speech []library.VoiceSpan, durationMS int64) []ReferenceWindow {
	out := []ReferenceWindow{}
	for _, s := range speech {
		start, end := max(0, s.StartMS-referencePadMS), min(durationMS, s.EndMS+referencePadMS)
		if n := len(out); n > 0 {
			last := &out[n-1]
			if start-last.EndMS < referenceGapMS && end-last.StartMS <= referenceMaxMS {
				last.EndMS = max(last.EndMS, end)
				continue
			}
			start = max(start, last.EndMS)
		}
		for ; end-start > referenceMaxMS; start += referenceMaxMS {
			out = append(out, ReferenceWindow{StartMS: start, EndMS: start + referenceMaxMS})
		}
		if end > start {
			out = append(out, ReferenceWindow{StartMS: start, EndMS: end})
		}
	}
	return out
}
