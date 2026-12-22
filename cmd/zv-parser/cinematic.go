package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/cinematiccapture"
	"github.com/rechedev9/cliphub/internal/demosafe"
	"github.com/rechedev9/cliphub/internal/mapgeo"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/rules"
)

type cinematicArgs struct {
	demo, steamid, cs2, outDir string
	round                      int
}

func runCinematic(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("cinematic", flag.ContinueOnError)
	fs.SetOutput(stderr)
	var ca cinematicArgs
	fs.StringVar(&ca.demo, "demo", "", "path to .dem file")
	fs.StringVar(&ca.steamid, "steamid", "", "target SteamID64")
	fs.IntVar(&ca.round, "round", 0, "round to film (default the one with most kills)")
	fs.StringVar(&ca.cs2, "cs2", "", "path to cs2.exe, to check the cameras against the map")
	fs.StringVar(&ca.outDir, "out-dir", "", "folder for the kill plan, the plan and one file per pasada")
	if err := fs.Parse(args); err != nil {
		return exitInvalidArgs
	}
	if ca.demo == "" || ca.steamid == "" || ca.outDir == "" || ca.round < 0 {
		fmt.Fprintln(stderr, "error: --demo, --steamid and --out-dir are required, and --round is a positive number")
		return exitInvalidArgs
	}
	files, err := planCinematic(ca)
	if err != nil {
		fmt.Fprintf(stderr, "error: %v\n", err)
		switch {
		case errors.Is(err, parser.ErrTargetNotFound):
			return exitTargetNotFound
		case errors.Is(err, os.ErrNotExist):
			return exitFileError
		}
		return exitUnexpected
	}
	for _, file := range files {
		raw, err := json.MarshalIndent(file.value, "", "  ")
		if err != nil {
			fmt.Fprintf(stderr, "error: marshaling %s: %v\n", file.name, err)
			return exitUnexpected
		}
		path := filepath.Join(ca.outDir, file.name)
		if code := writeBytes(append(raw, '\n'), path, stdout, stderr); code != exitSuccess {
			return code
		}
		fmt.Fprintln(stdout, path)
	}
	return exitSuccess
}

type cinematicFile struct {
	name  string
	value any
}

func planCinematic(ca cinematicArgs) ([]cinematicFile, error) {
	demo, err := os.Open(ca.demo)
	if err != nil {
		return nil, err
	}
	defer demo.Close()
	sha, err := sha256Hex(demo)
	if err != nil {
		return nil, err
	}
	if _, err := demo.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	p, err := demosafe.NewParser(demo)
	if err != nil {
		return nil, err
	}
	defer p.Close()
	dual, err := parser.RunDualWithOptions(p, ca.steamid, rules.Default(), parser.PlanMeta{DemoPath: ca.demo, SHA256: sha}, parser.RunOptions{SegmentMode: parser.SegmentModeKills, AlsoRecap: true})
	if err != nil {
		return nil, err
	}
	round := ca.round
	if round == 0 {
		round = cinematic.BestRound(cinematic.Rounds(dual.Facts, dual.Kills))
	}
	in, err := cinematic.InputFor(dual.Facts, dual.Kills, cinematic.Options{Round: round, Intensity: cinematic.IntensityMedium, Cards: true})
	if err != nil {
		return nil, err
	}
	if _, err := demo.Seek(0, io.SeekStart); err != nil {
		return nil, err
	}
	external, err := cinematiccapture.Resolve(context.Background(), demo, cinematiccapture.Request{Input: in, SteamID64: ca.steamid, Map: mapgeo.Source{CS2Exe: ca.cs2, Map: in.Map}})
	if err != nil {
		return nil, err
	}
	plan, err := external.Plan(in)
	if err != nil {
		return nil, err
	}
	files := []cinematicFile{{"killplan.json", dual.Kills}, {"plan.json", plan}}
	for _, pasada := range cinematic.Pasadas(plan, external, ca.steamid) {
		files = append(files, cinematicFile{"pasada-" + string(pasada.Kind) + ".json", pasada})
	}
	return files, nil
}
