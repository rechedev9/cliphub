package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/rechedev9/cliphub/internal/cinematicrender"
)

func runCinematic(args []string) error {
	request, err := parseCinematicArgs(args, os.Stderr)
	if err != nil {
		return err
	}
	request.Stage = func(stage string) { fmt.Println(stage) }
	if err := cinematicrender.Render(context.Background(), request); err != nil {
		return err
	}
	fmt.Println(request.Out)
	return nil
}

func parseCinematicArgs(args []string, stderr io.Writer) (cinematicrender.Request, error) {
	fs := flag.NewFlagSet("zv-editor cinematic", flag.ContinueOnError)
	fs.SetOutput(stderr)
	var request cinematicrender.Request
	var preview cinematicrender.Range
	planPath := fs.String("plan", "", "plan.json of the Cinemática, as zv-parser cinematic writes it")
	fs.StringVar(&request.Sources.POV, "pov", "", "video of the POV pasada")
	fs.StringVar(&request.Sources.External, "external", "", "video of the external pasada")
	fs.StringVar(&request.Music, "music", "", "audio file of the plan's song")
	fs.StringVar(&request.Out, "out", "", "output MP4")
	fs.StringVar(&request.FFmpeg, "ffmpeg", "ffmpeg", "path to ffmpeg")
	fs.StringVar(&request.FFprobe, "ffprobe", "ffprobe", "path to ffprobe")
	fs.StringVar(&request.Encoder, "encoder", "", "H.264 encoder (default libx264)")
	fs.IntVar(&preview.FirstFrame, "preview-from", 0, "first frame of a 540p preview")
	fs.IntVar(&preview.EndFrame, "preview-to", 0, "frame after the last one of a 540p preview")
	if err := fs.Parse(args); err != nil {
		return request, err
	}
	if strings.TrimSpace(*planPath) == "" || request.Sources.POV == "" || request.Out == "" {
		return request, errors.New("--plan, --pov and --out are required")
	}
	raw, err := os.ReadFile(*planPath)
	if err != nil {
		return request, fmt.Errorf("read plan: %w", err)
	}
	if err := json.Unmarshal(raw, &request.Plan); err != nil {
		return request, fmt.Errorf("decode plan: %w", err)
	}
	if preview.FirstFrame != 0 || preview.EndFrame != 0 {
		if preview.EndFrame == 0 {
			preview.EndFrame = request.Plan.TotalFrames
		}
		request.Preview = &preview
	}
	return request, nil
}
