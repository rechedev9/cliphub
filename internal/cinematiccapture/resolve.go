package cinematiccapture

import (
	"context"
	"errors"
	"io"
	"log"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/mapgeo"
	"github.com/rechedev9/cliphub/internal/parser"
)

const cameraReach = 256

type Request struct {
	Input     cinematic.Input
	SteamID64 string
	Map       mapgeo.Source
}

func MapKey(source mapgeo.Source) string {
	key, err := source.CacheKey("collision")
	if err != nil {
		return ""
	}
	return key
}

func Resolve(ctx context.Context, demo io.Reader, req Request) (cinematic.External, error) {
	start, end := cinematic.SceneWindow(req.Input)
	scene, err := parser.ExtractCinematicScene(ctx, demo, parser.CinematicSceneOptions{SteamID64: req.SteamID64, TickRate: req.Input.TickRate, TickStart: start, TickEnd: end})
	if err != nil {
		return cinematic.External{}, err
	}
	if len(scene.Path) == 0 {
		return cinematic.External{}, cinematic.ErrNoPath
	}
	var world cinematic.World
	key := MapKey(req.Map)
	collision, err := req.Map.ExtractCollision(sceneArea(scene))
	switch {
	case err == nil:
		world = collision
	case !errors.Is(err, mapgeo.ErrCS2NotFound) && !errors.Is(err, mapgeo.ErrMapNotFound):
		key = ""
		log.Printf("cinematic: no collision of map %s, the cameras stay behind the player: %v", req.Map.Map, err)
	}
	external, err := cinematic.ResolveExternal(req.Input, scene, world)
	external.MapKey = key
	return external, err
}

func sceneArea(scene cinematic.Scene) mapgeo.Bounds {
	var area mapgeo.Bounds
	for axis := range 3 {
		lo, hi := scene.Path[0].Feet[axis], scene.Path[0].Feet[axis]
		for _, sample := range scene.Path {
			lo, hi = min(lo, sample.Feet[axis]), max(hi, sample.Feet[axis])
		}
		for _, kill := range scene.Kills {
			lo, hi = min(lo, kill.Feet[axis]), max(hi, kill.Feet[axis])
		}
		area.Min[axis], area.Max[axis] = float32(lo-cameraReach), float32(hi+cameraReach)
	}
	return area
}
