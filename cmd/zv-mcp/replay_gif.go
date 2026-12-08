package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/png"
	"math"
	"os"
	"slices"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/replaygif"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
	"github.com/rechedev9/cliphub/internal/tuiclient"
)

type replayGIFIn struct {
	MatchID      string  `json:"match_id" jsonschema:"match id from list_matches"`
	Round        int     `json:"round" jsonschema:"round number, as in a round ref"`
	FromSecond   float64 `json:"from_second,omitempty" jsonschema:"start of the tramo, in seconds after the round went live (or after the plant with from_plant); 0 by default"`
	ToSecond     float64 `json:"to_second,omitempty" jsonschema:"end of the tramo, on the same clock; the end of the round by default"`
	FromPlant    bool    `json:"from_plant,omitempty" jsonschema:"count from_second and to_second from the bomb plant, as the Replay's tramo can"`
	Speed        float64 `json:"speed,omitempty" jsonschema:"how fast the GIF plays the tramo: 0.5, 1 (default), 2 or 4"`
	Size         int     `json:"size,omitempty" jsonschema:"side of the GIF in pixels, from 128 to 1024; 512 by default"`
	SkipDrawings bool    `json:"skip_drawings,omitempty" jsonschema:"true leaves out the drawings saved on the round's notes"`
	Path         string  `json:"path" jsonschema:"absolute path of a new .gif file on this PC"`
	Copy         bool    `json:"copy,omitempty" jsonschema:"also put the saved file on the Windows clipboard, so Ctrl+V pastes it animated into a document, as the Studio button does"`
}

type replayGIFOut struct {
	Path     string  `json:"path"`
	Copied   bool    `json:"copied,omitempty" jsonschema:"the file is on the clipboard"`
	Bytes    int     `json:"bytes"`
	Frames   int     `json:"frames"`
	FPS      int     `json:"fps" jsonschema:"frames a second: 10, lower for a long tramo or a big size so the GIF stays in memory"`
	Seconds  float64 `json:"seconds" jsonschema:"how long the GIF plays"`
	Radar    bool    `json:"radar" jsonschema:"false when Studio has no CS2 radar for the map: the players are drawn on a plain plate"`
	Drawings int     `json:"drawings" jsonschema:"saved drawings of the round, each shown at its moment"`
}

var gifSpeeds = []float64{0.5, 1, 2, 4}

// gifTicks turns the tramo's seconds into round ticks.
func gifTicks(in replayGIFIn, round tuiclient.TacticalRoundFrames, tickrate float64) (int, int, error) {
	origin := round.Round.TickFreezeEnd
	if in.FromPlant {
		if round.Round.Bomb == nil || round.Round.Bomb.PlantTick == 0 {
			return 0, 0, fmt.Errorf("round %d has no plant: pick a tramo from the start of the round", in.Round)
		}
		origin = round.Round.Bomb.PlantTick
	}
	if in.FromSecond < 0 || in.ToSecond < 0 || math.IsNaN(in.FromSecond) || math.IsNaN(in.ToSecond) {
		return 0, 0, errors.New("from_second and to_second must not be negative")
	}
	from := origin + int(in.FromSecond*tickrate)
	to := round.Round.TickEnd
	if in.ToSecond > 0 {
		to = min(to, origin+int(in.ToSecond*tickrate))
	}
	if to <= from {
		return 0, 0, fmt.Errorf("the tramo ends before it starts: round %d runs %.0f s after going live", in.Round, float64(round.Round.TickEnd-round.Round.TickFreezeEnd)/tickrate)
	}
	return from, to, nil
}

func registerReplayGIFTool(server *mcp.Server, s *studio) {
	registerPlayGIFTool(server, s)
	mcp.AddTool(server, &mcp.Tool{Name: "export_replay_gif", Annotations: &mcp.ToolAnnotations{},
		Description: "Save one round's tramo of the 2D Replay as a looping GIF on this PC, as Exportar GIF does under the Replay's map bar: CS2's radar, " +
			"the players, smokes, fires, the planted bomb, the round clock and the drawings saved on the round's notes. " +
			"The Studio button records exactly what is on screen (layers, framing, superposed rounds, the drawing in progress); " +
			"this tool draws a fixed view of one round, which is what fits in a prep document or a Discord message."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in replayGIFIn) (*mcp.CallToolResult, replayGIFOut, error) {
			if err := checkUUID("match_id", in.MatchID); err != nil {
				return nil, replayGIFOut{}, err
			}
			if in.Round < 1 || in.Round > maxPlayRound {
				return nil, replayGIFOut{}, fmt.Errorf("round must be from 1 to %d", maxPlayRound)
			}
			if in.Speed != 0 && !slices.Contains(gifSpeeds, in.Speed) {
				return nil, replayGIFOut{}, errors.New("speed must be 0.5, 1, 2 or 4")
			}
			if err := checkNewLocalFile(in.Path, ".gif"); err != nil {
				return nil, replayGIFOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, replayGIFOut{}, toolError(err)
			}
			doc, err := c.LibraryTacticalPlan(ctx, in.MatchID)
			if err != nil {
				return nil, replayGIFOut{}, toolError(err)
			}
			round, err := c.LibraryTacticalRound(ctx, in.MatchID, in.Round)
			if err != nil {
				return nil, replayGIFOut{}, toolError(err)
			}
			rate := docTickrate(doc)
			from, to, err := gifTicks(in, round, rate)
			if err != nil {
				return nil, replayGIFOut{}, err
			}
			scene := replaygif.Scene{Calibration: doc.Geometry.Calibration, Tickrate: rate, Round: round.Round,
				Frames: round.Frames, FromTick: from, ToTick: to, Speed: in.Speed, Size: in.Size}
			if !in.SkipDrawings {
				notes, err := c.LibraryRoundNotes(ctx, in.MatchID, in.Round)
				if err != nil {
					return nil, replayGIFOut{}, toolError(err)
				}
				scene.Notes = gifNotes(notes)
			}
			out, err := renderAndSaveGIF(ctx, c, doc.Demo.Map, scene, in.Path, in.Copy)
			if err != nil {
				return nil, replayGIFOut{}, err
			}
			return nil, out, nil
		})
}

type playGIFIn struct {
	JobID     string  `json:"job_id" jsonschema:"job id from create_job or wait_for_job"`
	SegmentID string  `json:"segment_id,omitempty" jsonschema:"segment id from list_moments (or leave empty when specifying round)"`
	Deaths    bool    `json:"deaths,omitempty" jsonschema:"true when segment_id comes from list_moments with deaths"`
	Round     int     `json:"round,omitempty" jsonschema:"round number (1-based), used when segment_id is omitted"`
	FromTick  int     `json:"from_tick,omitempty" jsonschema:"optional start tick within the round when segment_id is omitted"`
	ToTick    int     `json:"to_tick,omitempty" jsonschema:"optional end tick within the round when segment_id is omitted"`
	Speed     float64 `json:"speed,omitempty" jsonschema:"how fast the GIF plays the tramo: 0.5, 1 (default), 2 or 4"`
	Size      int     `json:"size,omitempty" jsonschema:"side of the GIF in pixels, from 128 to 1024; 512 by default"`
	Path      string  `json:"path,omitempty" jsonschema:"absolute path of a new .gif file on this PC; when omitted, Studio creates a temporary .gif file and returns its path"`
	Copy      bool    `json:"copy,omitempty" jsonschema:"also put the saved file on the Windows clipboard, so Ctrl+V pastes it animated into a document"`
}

type playGIFOut struct {
	replayGIFOut
	Round    int `json:"round"`
	FromTick int `json:"from_tick"`
	ToTick   int `json:"to_tick"`
}

func registerPlayGIFTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "export_play_gif", Annotations: &mcp.ToolAnnotations{},
		Description: "Save a 2D Replay preview GIF of one play (segment_id from list_moments) or one round tramo of a parsed job, " +
			"matching Ver en 2D on the play row. Starts and waits for the job's tactical analysis if not ready yet, then draws " +
			"CS2's radar, players, utility, bomb and round clock."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in playGIFIn) (*mcp.CallToolResult, playGIFOut, error) {
			if err := checkUUID("job_id", in.JobID); err != nil {
				return nil, playGIFOut{}, err
			}
			if in.SegmentID != "" {
				if !segmentIDPattern.MatchString(in.SegmentID) {
					return nil, playGIFOut{}, fmt.Errorf("segment_id must come from list_moments, not %q", cleanName(in.SegmentID))
				}
			} else if in.Round < 1 || in.Round > maxPlayRound {
				return nil, playGIFOut{}, fmt.Errorf("round must be from 1 to %d when segment_id is omitted", maxPlayRound)
			}
			if in.Speed != 0 && !slices.Contains(gifSpeeds, in.Speed) {
				return nil, playGIFOut{}, errors.New("speed must be 0.5, 1, 2 or 4")
			}
			if in.Path != "" {
				if err := checkNewLocalFile(in.Path, ".gif"); err != nil {
					return nil, playGIFOut{}, err
				}
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, playGIFOut{}, toolError(err)
			}
			roundNum, fromTick, toTick, durationSecs, err := resolvePlayTramo(ctx, c, in)
			if err != nil {
				return nil, playGIFOut{}, err
			}
			if err := ensureJobTacticalReady(ctx, c, in.JobID); err != nil {
				return nil, playGIFOut{}, err
			}
			doc, err := c.JobTacticalPlan(ctx, in.JobID)
			if err != nil {
				return nil, playGIFOut{}, toolError(err)
			}
			round, err := c.JobTacticalRound(ctx, in.JobID, roundNum)
			if err != nil {
				return nil, playGIFOut{}, toolError(err)
			}
			rate := docTickrate(doc)
			from, to, err := clampPlayTicks(round.Round, rate, fromTick, toTick, durationSecs)
			if err != nil {
				return nil, playGIFOut{}, err
			}
			scene := replaygif.Scene{Calibration: doc.Geometry.Calibration, Tickrate: rate, Round: round.Round,
				Frames: round.Frames, FromTick: from, ToTick: to, Speed: in.Speed, Size: in.Size}
			out, err := renderAndSaveGIF(ctx, c, doc.Demo.Map, scene, in.Path, in.Copy)
			if err != nil {
				return nil, playGIFOut{}, err
			}
			return nil, playGIFOut{replayGIFOut: out, Round: roundNum, FromTick: from, ToTick: to}, nil
		})
}

func docTickrate(doc tacticalplan.Document) float64 {
	if doc.Demo.Tickrate > 0 {
		return doc.Demo.Tickrate
	}
	return 64
}

func resolvePlayTramo(ctx context.Context, c *tuiclient.Client, in playGIFIn) (round, fromTick, toTick int, durationSecs float64, err error) {
	if in.SegmentID == "" {
		return in.Round, in.FromTick, in.ToTick, 0, nil
	}
	var doc tuiclient.MomentsDocument
	if in.Deaths {
		doc, err = c.GetDeaths(ctx, in.JobID)
	} else {
		doc, err = c.GetMoments(ctx, in.JobID)
	}
	if err != nil {
		return 0, 0, 0, 0, toolError(err)
	}
	for _, m := range doc.Moments {
		if m.SegmentID == in.SegmentID {
			return m.Round, m.TickStart, m.TickEnd, m.DurationSeconds, nil
		}
	}
	return 0, 0, 0, 0, fmt.Errorf("segment id %s is not a play of this job; use an id from list_moments", in.SegmentID)
}

func ensureJobTacticalReady(ctx context.Context, c *tuiclient.Client, jobID string) error {
	st, err := c.JobTacticalStatus(ctx, jobID)
	if err != nil {
		return toolError(err)
	}
	if st.State == artifacts.TacticalStateNone {
		st, err = c.StartJobTactical(ctx, jobID)
		if err != nil {
			return toolError(err)
		}
	}
	if st.State == artifacts.TacticalStateReady {
		return nil
	}
	if st.State == artifacts.TacticalStateFailed {
		return fmt.Errorf("tactical analysis failed: %s", cleanText(st.Error, maxErrorRunes))
	}
	err = poll(ctx, 45, func() (bool, error) {
		cur, err := c.JobTacticalStatus(ctx, jobID)
		if err != nil {
			return false, err
		}
		st = cur
		return cur.State == artifacts.TacticalStateReady || cur.State == artifacts.TacticalStateFailed, nil
	})
	if err != nil {
		return toolError(err)
	}
	if st.State == artifacts.TacticalStateFailed {
		return fmt.Errorf("tactical analysis failed: %s", cleanText(st.Error, maxErrorRunes))
	}
	if st.State != artifacts.TacticalStateReady {
		return errors.New("tactical analysis is still running for this job; call export_play_gif again in a few seconds")
	}
	return nil
}

func clampPlayTicks(round tacticalplan.Round, rate float64, fromTick, toTick int, durationSecs float64) (int, int, error) {
	from := fromTick
	if from <= 0 {
		from = round.TickFreezeEnd
	}
	if round.TickStart > 0 && from < round.TickStart {
		from = round.TickStart
	}
	to := toTick
	if to <= 0 && durationSecs > 0 {
		to = from + int(math.Round(durationSecs*rate))
	}
	if to <= 0 || (round.TickEnd > 0 && to > round.TickEnd) {
		to = round.TickEnd
	}
	if to <= from {
		return 0, 0, fmt.Errorf("the play tramo is empty for round %d", round.Number)
	}
	return from, to, nil
}

func renderAndSaveGIF(ctx context.Context, c *tuiclient.Client, mapName string, scene replaygif.Scene, path string, copyClipboard bool) (replayGIFOut, error) {
	if raw, err := c.MapRadar(ctx, mapName); err == nil {
		if radar, err := png.Decode(bytes.NewReader(raw)); err == nil {
			scene.Radar = radar
		}
	}
	var buf bytes.Buffer
	got, err := replaygif.Encode(ctx, &buf, scene)
	if err != nil {
		return replayGIFOut{}, err
	}
	savedPath := path
	if savedPath == "" {
		tmp, err := os.CreateTemp("", "cliphub-play-*.gif")
		if err != nil {
			return replayGIFOut{}, errors.New("cannot create a temporary .gif file")
		}
		savedPath = tmp.Name()
		if _, err := tmp.Write(buf.Bytes()); err != nil {
			_ = tmp.Close()
			_ = os.Remove(savedPath)
			return replayGIFOut{}, errors.New("cannot write the temporary .gif file")
		}
		if err := tmp.Close(); err != nil {
			_ = os.Remove(savedPath)
			return replayGIFOut{}, errors.New("cannot close the temporary .gif file")
		}
	} else if err := writeNewFile(savedPath, buf.Bytes()); err != nil {
		return replayGIFOut{}, err
	}
	copied := false
	if copyClipboard {
		if err := copyFileToClipboard(ctx, savedPath); err != nil {
			return replayGIFOut{}, fmt.Errorf("the GIF is saved at %s but could not be copied: %w", savedPath, err)
		}
		copied = true
	}
	return replayGIFOut{
		Path:     savedPath,
		Copied:   copied,
		Bytes:    buf.Len(),
		Frames:   got.Frames,
		FPS:      got.FPS,
		Seconds:  got.Seconds,
		Radar:    scene.Radar != nil,
		Drawings: drawnNotes(scene.Notes),
	}, nil
}

func gifNotes(notes []tuiclient.RoundNote) []replaygif.Note {
	out := make([]replaygif.Note, 0, len(notes))
	for _, n := range notes {
		note := replaygif.Note{Tick: n.Tick}
		for _, st := range n.Strokes {
			note.Strokes = append(note.Strokes, replaygif.Stroke{Color: st.Color, Width: st.Width, Arrow: st.Arrow, Points: st.Points})
		}
		out = append(out, note)
	}
	return out
}

func drawnNotes(notes []replaygif.Note) int {
	n := 0
	for _, note := range notes {
		if len(note.Strokes) > 0 {
			n++
		}
	}
	return n
}
