package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type compileSegmentIn struct {
	JobID   string `json:"job_id" jsonschema:"job id from list_all_videos"`
	Variant string `json:"variant" jsonschema:"variant from list_all_videos"`
	Name    string `json:"name,omitempty" jsonschema:"video clip name from list_all_videos; empty uses the first video of that variant"`
	Title   string `json:"title,omitempty" jsonschema:"optional title card inserted before this video"`
}

type compileVideoIn struct {
	Title    string             `json:"title,omitempty" jsonschema:"optional compilation title"`
	Segments []compileSegmentIn `json:"segments" jsonschema:"2 to 20 rendered videos in playback order, each with an optional title card"`
	Path     string             `json:"path" jsonschema:"absolute path of a new .mp4 file on this PC"`
}

type compileVideoOut struct {
	Path            string  `json:"path"`
	Bytes           int64   `json:"bytes"`
	Segments        int     `json:"segments"`
	DurationSeconds float64 `json:"duration_seconds"`
}

func registerCompileVideoTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "compile_review_video", Annotations: &mcp.ToolAnnotations{},
		Description: "Concatenate 2 to 20 already-rendered match videos (e.g. maps of a series or review videos) into one MP4 on this PC, " +
			"inserting a clean title card before each segment that sets title. Studio runs FFmpeg locally."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in compileVideoIn) (*mcp.CallToolResult, compileVideoOut, error) {
			if len(in.Segments) < 2 || len(in.Segments) > 20 {
				return nil, compileVideoOut{}, errors.New("segments must contain between 2 and 20 videos")
			}
			if err := checkNewLocalFile(in.Path, ".mp4"); err != nil {
				return nil, compileVideoOut{}, err
			}
			reqSegments := make([]tuiclient.CompileVideoSegment, 0, len(in.Segments))
			for i, seg := range in.Segments {
				if err := checkUUID(fmt.Sprintf("segments[%d].job_id", i), seg.JobID); err != nil {
					return nil, compileVideoOut{}, err
				}
				if err := checkArtifactName("variant", seg.Variant); err != nil {
					return nil, compileVideoOut{}, err
				}
				reqSegments = append(reqSegments, tuiclient.CompileVideoSegment{
					JobID:   seg.JobID,
					Variant: seg.Variant,
					Name:    strings.TrimSpace(seg.Name),
					Title:   strings.TrimSpace(seg.Title),
				})
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, compileVideoOut{}, toolError(err)
			}
			res, err := c.CompileVideos(ctx, tuiclient.CompileVideosRequest{
				Title:    strings.TrimSpace(in.Title),
				Segments: reqSegments,
			})
			if err != nil {
				return nil, compileVideoOut{}, toolError(err)
			}
			var mp4 bytes.Buffer
			if err := c.CompiledVideoFile(ctx, res.VideoID, &mp4); err != nil {
				return nil, compileVideoOut{}, toolError(err)
			}
			if err := writeNewFile(in.Path, mp4.Bytes()); err != nil {
				return nil, compileVideoOut{}, err
			}
			return nil, compileVideoOut{
				Path:            in.Path,
				Bytes:           int64(mp4.Len()),
				Segments:        res.Segments,
				DurationSeconds: res.DurationSeconds,
			}, nil
		})
}
