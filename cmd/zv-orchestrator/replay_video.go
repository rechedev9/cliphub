package main

import (
	"context"
	"log"
	"path/filepath"

	"github.com/rechedev9/cliphub/internal/editor"
	"github.com/rechedev9/cliphub/internal/httpapi"
	"github.com/rechedev9/cliphub/internal/replayvideo"
)

type editorVideoCompiler struct {
	ffmpeg  string
	ffprobe string
}

func (c editorVideoCompiler) Compile(ctx context.Context, in editor.CompileVideosInput, outPath string) (editor.CompileVideosResult, error) {
	return editor.CompileVideos(ctx, c.ffmpeg, c.ffprobe, in, outPath)
}

func compileVideosDeps(cfg config) httpapi.CompileVideosDeps {
	if cfg.FFmpegPath == "" {
		return httpapi.CompileVideosDeps{}
	}
	return httpapi.CompileVideosDeps{
		Compiler: editorVideoCompiler{ffmpeg: cfg.FFmpegPath, ffprobe: cfg.FFprobePath},
		Dir:      filepath.Join(cfg.DataDir, "compiled-videos"),
	}
}

// replayVideoDeps enables the Replay's MP4 export; it needs FFmpeg.
func replayVideoDeps(cfg config) httpapi.ReplayVideoDeps {
	if cfg.FFmpegPath == "" {
		log.Printf("replay video: no FFmpeg, the Replay's MP4 export is disabled")
		return httpapi.ReplayVideoDeps{}
	}
	return httpapi.ReplayVideoDeps{Encoder: replayvideo.Encoder{FFmpeg: cfg.FFmpegPath}, Dir: filepath.Join(cfg.DataDir, "replay-video")}
}
