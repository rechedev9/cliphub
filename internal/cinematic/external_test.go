package cinematic

import (
	"errors"
	"math"
	"math/rand/v2"
	"reflect"
	"slices"
	"testing"
)

type wall func(from, to [3]float64) bool

func (w wall) Blocked(from, to [3]float64) bool { return w(from, to) }

var openAir = wall(func(_, _ [3]float64) bool { return false })

func ceiling(height float64) wall {
	return func(from, to [3]float64) bool { return from[2] > height && to[2] < height }
}

func testScene(in Input, edit func(tick int, s *PathSample)) Scene {
	start, end := SceneWindow(in)
	scene := Scene{TickStart: start, TickEnd: end}
	for tick := start; tick <= end; tick++ {
		sample := PathSample{Tick: tick, Yaw: 90}
		if edit != nil {
			edit(tick, &sample)
		}
		sample.Eye = sample.Feet
		sample.Eye[2] += 64
		scene.Path = append(scene.Path, sample)
	}
	for _, baja := range in.Round.Bajas {
		scene.Kills = append(scene.Kills, KillPose{Tick: baja.Tick, Feet: Vec{0, 800, 0}})
	}
	return scene
}

func mustResolve(t *testing.T, in Input, scene Scene, world World) External {
	t.Helper()
	external, err := ResolveExternal(in, scene, world)
	if err != nil {
		t.Fatal(err)
	}
	return external
}

func TestExternalCamerasStandWhereTheirPlanoSays(t *testing.T) {
	in := testInput(30)
	external := mustResolve(t, in, testScene(in, nil), openAir)
	if len(external.Shots) != 3 {
		t.Fatalf("%d shots, want frontal, hombro and contraplano", len(external.Shots))
	}
	set := DefaultCameras()
	for i, want := range []struct {
		camera Camera
		ahead  bool
		fov    float64
	}{{CameraFrontal, true, set.Frontal.FOV}, {CameraHombro, false, set.Hombro.FOV}, {CameraContraplano, true, set.Contraplano.FOV}} {
		shot := external.Shots[i]
		if shot.Camera != want.camera || shot.FOV != want.fov {
			t.Fatalf("shot %d = %s at FOV %g", i, shot.Camera, shot.FOV)
		}
		for _, s := range shot.Samples {
			if (s[1] > 0) != want.ahead {
				t.Fatalf("%s camera at %v, player looks along +y", shot.Camera, s)
			}
			distance := math.Hypot(s[0], s[1])
			if want.camera == CameraFrontal && (distance < 65.9 || distance > 92 || s[2] != 43) {
				t.Fatalf("frontal camera %g units away at height %g", distance, s[2])
			}
			if want.camera == CameraContraplano && (s[1] < 800 || math.Abs(math.Remainder(s[4]+90, 360)) > 10) {
				t.Fatalf("contraplano %v does not look at the player over the victim", s)
			}
			if want.camera == CameraHombro && math.Abs(math.Remainder(s[4]-90, 360)) > 5 {
				t.Fatalf("hombro %v does not look where the player looks", s)
			}
		}
	}
}

func TestCoveredPlanoFallsBackInOrder(t *testing.T) {
	in := testInput(30)
	right := wall(func(from, _ [3]float64) bool { return from[0] > 5 })
	left := wall(func(from, _ [3]float64) bool { return from[0] < -5 })
	front := wall(func(from, _ [3]float64) bool { return from[1] > 0 })
	everywhere := wall(func(_, _ [3]float64) bool { return true })
	first := func(world World) CameraSpan {
		return mustResolve(t, in, testScene(in, nil), world).Capture.External[0]
	}
	plain := first(openAir)
	if plain.Camera != CameraFrontal || plain.Mirrored || plain.Cover != "" || plain.Planned != "" {
		t.Fatalf("open air = %+v", plain)
	}
	one, other := first(right), first(left)
	if one.Mirrored == other.Mirrored || one.Camera != CameraFrontal || other.Camera != CameraFrontal {
		t.Fatalf("one side covered = %+v and %+v, want one of them mirrored", one, other)
	}
	if got := first(front); got.Camera != CameraHombro || got.Planned != CameraFrontal || got.Cover != CoverWall {
		t.Fatalf("front covered = %+v", got)
	}
	external := mustResolve(t, in, testScene(in, nil), everywhere)
	if len(external.Shots) != 0 || external.Capture.External[0].Camera != CameraPOV {
		t.Fatalf("everything covered = %+v", external.Capture.External)
	}
	if low := first(ceiling(70)); low.Camera != CameraFrontal {
		t.Fatalf("a ceiling above the frontal camera = %+v", low)
	}
	if spans := mustResolve(t, in, testScene(in, nil), ceiling(70)).Capture.External; spans[1].Camera != CameraFrontal || spans[1].Cover != CoverWall {
		t.Fatalf("a ceiling under the hombro camera = %+v", spans[1])
	}
}

func TestASmokeThatStillHidesAtItsEdgeCoversTheCamera(t *testing.T) {
	set := DefaultCameras()
	d := director{
		set:   set,
		path:  newPlayerPath([]PathSample{{Tick: 0, Eye: Vec{300, 0, 60}}}, 64, set),
		scene: Scene{Smokes: []Smoke{{TickEnd: 64}}},
	}
	if cover := d.between(CameraSample{143, 0, 60}, 0); cover != CoverSmoke {
		t.Fatalf("a camera CS2 renders grey, 143 units from the smoke, = %q", cover)
	}
}

func TestShoulderCameraFollowsACrouch(t *testing.T) {
	in := testInput(30)
	height := func(eyeAboveFeet float64) float64 {
		scene := testScene(in, nil)
		for i := range scene.Path {
			scene.Path[i].Eye[2] = eyeAboveFeet
		}
		for _, shot := range mustResolve(t, in, scene, openAir).Shots {
			if shot.Camera == CameraHombro {
				return shot.Samples[0][2] - eyeAboveFeet
			}
		}
		t.Fatal("no shoulder shot")
		return 0
	}
	if standing, crouched := height(64), height(46); standing != crouched {
		t.Fatalf("camera above the eye: %g standing, %g crouched", standing, crouched)
	}
}

func TestShoulderCameraKeepsThePlayerInFrameWhenTheyLookUpOrDown(t *testing.T) {
	in := testInput(30)
	for _, view := range []float64{-40, 0, 40} {
		scene := testScene(in, func(_ int, s *PathSample) { s.Pitch = view })
		for _, shot := range mustResolve(t, in, scene, openAir).Shots {
			if shot.Camera != CameraHombro {
				continue
			}
			for _, s := range shot.Samples {
				if s[3] < 8 || s[3] > 16 {
					t.Fatalf("player looking %g degrees down: camera pitch %g", view, s[3])
				}
			}
		}
	}
}

func TestSmokeCoversOnlyWhileItBurns(t *testing.T) {
	in := testInput(30)
	scene := testScene(in, nil)
	scene.Smokes = []Smoke{{At: Vec{0, 0, 0}, TickStart: scene.TickStart, TickEnd: scene.TickStart + 40}}
	external := mustResolve(t, in, scene, openAir)
	if spans := external.Capture.External; spans[0].Camera != CameraPOV || spans[0].Cover != CoverSmoke || spans[1].Camera != CameraHombro {
		t.Fatalf("spans = %+v", spans)
	}
	scene.Smokes[0].TickEnd = scene.TickStart + 4
	if got := mustResolve(t, in, scene, openAir).Capture.External[0]; got.Camera != CameraFrontal {
		t.Fatalf("a smoke that fades in 4 ticks moved the camera: %+v", got)
	}
}

func TestWithoutMeshEveryCameraIsHombro(t *testing.T) {
	in := testInput(30, 36)
	external := mustResolve(t, in, testScene(in, nil), nil)
	for _, s := range external.Shots {
		if s.Camera != CameraHombro {
			t.Fatalf("shot %s without the mesh", s.Camera)
		}
	}
	plan, err := external.Plan(in)
	if err != nil || !hasNotice(plan, NoticeNoMesh) {
		t.Fatalf("notices = %+v, err = %v", plan.Notices, err)
	}
}

func TestPathSmoothsAcrossTheYawWrapWithoutSpinning(t *testing.T) {
	in := testInput(30)
	scene := testScene(in, func(tick int, s *PathSample) {
		s.Yaw = math.Remainder(178+4*math.Sin(float64(tick)/20), 360)
		s.Feet[0] = float64(tick)
	})
	for _, shot := range mustResolve(t, in, scene, openAir).Shots {
		for i := 1; i < len(shot.Samples); i++ {
			if turned := math.Abs(shot.Samples[i][4] - shot.Samples[i-1][4]); turned > 3 {
				t.Fatalf("%s turns %g degrees in %d ticks", shot.Camera, turned, SampleTicks)
			}
		}
	}
}

func TestDeathAfterTheRoundEndMovesTheTailOutOfThePOV(t *testing.T) {
	in := testInput(30)
	scene := testScene(in, nil)
	dead := in.Round.Bajas[0].Tick + 20
	scene.DeathTick = dead
	scene.Path = slices.DeleteFunc(scene.Path, func(s PathSample) bool { return s.Tick >= dead })
	external := mustResolve(t, in, scene, openAir)
	plan, err := external.Plan(in)
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range plan.Planos {
		if p.Camera == CameraPOV && p.Curve[len(p.Curve)-1].Tick > float64(dead) {
			t.Fatalf("POV reads tick %g after the death at %d", p.Curve[len(p.Curve)-1].Tick, dead)
		}
	}
	if !hasNotice(plan, NoticeDeath) {
		t.Fatalf("notices = %+v", plan.Notices)
	}
	for _, pasada := range Pasadas(plan, external, "1") {
		if pasada.LiveEndTick != dead-1 || pasada.Validate() != nil {
			t.Fatalf("pasada %s = live until %d, %v", pasada.Kind, pasada.LiveEndTick, pasada.Validate())
		}
	}
	covered := mustResolve(t, in, scene, wall(func(_, _ [3]float64) bool { return true }))
	for _, span := range covered.Capture.External {
		if span.Camera == CameraPOV && span.TickEnd > dead {
			t.Fatalf("a covered ending went back to the POV of a dead player: %+v", span)
		}
	}
	in.Round.Bajas = append(in.Round.Bajas, Baja{Tick: dead + 30})
	if external := mustResolve(t, in, scene, openAir); external.Capture.TickEnd != plan.Capture.TickEnd {
		t.Fatalf("a kill after the death moved the capture end to %d", external.Capture.TickEnd)
	}
}

func TestCaptureStopsBeforeTheDemoRunsOut(t *testing.T) {
	in := testInput(30)
	last := in.Round.Bajas[0].Tick
	in.Round.EndTick = 0
	for _, tc := range []struct{ demo, want int }{
		{last + 150, last + 150 - 2*in.TickRate},
		{last + 40, last + 1},
	} {
		in.DemoTicks = tc.demo
		if _, end := captureBounds(last, last, in); end != tc.want {
			t.Fatalf("demo of %d ticks: capture ends at %d, want %d", tc.demo, end, tc.want)
		}
	}
}

func TestResolvedPlanKeepsItsInvariantsOnAnyRound(t *testing.T) {
	random := rand.New(rand.NewPCG(9, 4))
	for run := range 300 {
		at := 6 + random.Float64()*20
		seconds := []float64{}
		for range 1 + random.IntN(5) {
			seconds = append(seconds, at)
			at += math.Pow(random.Float64(), 3) * 60
		}
		in := testInput(seconds...)
		in.Track, in.Options.SongID = testTrack(90+random.Float64()*90, 180), "song"
		phase := random.Float64() * 400
		world := wall(func(from, _ [3]float64) bool { return math.Mod(from[0]+phase, 400) < 150 })
		scene := testScene(in, func(tick int, s *PathSample) { s.Feet[0], s.Yaw = float64(tick-in.Round.StartTick)*3, float64(tick) })
		external := mustResolve(t, in, scene, world)
		if again := mustResolve(t, in, scene, world); !reflect.DeepEqual(again, external) {
			t.Fatalf("run %d: the same scene gives other cameras", run)
		}
		plan, err := external.Plan(in)
		if errors.Is(err, ErrNoBajas) {
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		checkInvariants(t, in, plan)
		for _, pasada := range Pasadas(plan, external, "1") {
			if err := pasada.Validate(); err != nil {
				t.Fatalf("run %d: %v", run, err)
			}
		}
	}
}

func TestPlanRefusesTheCamerasOfAnotherWindow(t *testing.T) {
	in := testInput(30)
	external := mustResolve(t, in, testScene(in, nil), openAir)
	if _, err := external.Plan(testInput(31)); !errors.Is(err, ErrStaleExternal) {
		t.Fatalf("err = %v", err)
	}
	if _, err := ResolveExternal(in, Scene{}, openAir); !errors.Is(err, ErrNoPath) {
		t.Fatalf("err = %v", err)
	}
}
