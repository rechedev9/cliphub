package parallax

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

//go:embed focus.py
var script string

type Plan struct {
	Power                    float64
	Cover                    int
	Start, End               float64
	Player, Venue, Font      string
	Opening, Closing, Clutch float64
	Cuts, Kills              []float64
	Top, Bottom              bool
}

func Render(ctx context.Context, p Plan, src string, command []string, progress io.Writer) error {
	dir, err := runtimeDir(ctx)
	if err != nil {
		return err
	}
	cfg, err := json.Marshal(p)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(src), "focus-*.json")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(cfg)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	worker := exec.CommandContext(ctx, filepath.Join(dir, "python.exe"), "-I", "-B", "-X", "utf8", "-", src, f.Name())
	worker.Dir = dir
	worker.Stdin = strings.NewReader(script)
	enc := exec.CommandContext(ctx, command[0], command[1:]...)
	var msgs, log bytes.Buffer
	worker.Stderr = &msgs
	enc.Stderr = &log
	enc.Stdout = progress
	reader, writer, err := os.Pipe()
	if err != nil {
		return err
	}
	defer reader.Close()
	defer writer.Close()
	enc.Stdin = reader
	worker.Stdout = writer
	if err := enc.Start(); err != nil {
		return err
	}
	reader.Close()
	err = worker.Run()
	writer.Close()
	encodeErr := enc.Wait()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if err != nil {
		return fmt.Errorf("Parallax: %w: %s %s", err, strings.TrimSpace(msgs.String()), strings.TrimSpace(log.String()))
	}
	if encodeErr != nil {
		return fmt.Errorf("Parallax FFmpeg: %w: %s", encodeErr, log.String())
	}
	return nil
}
