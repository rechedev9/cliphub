package mapgeo

import (
	"errors"
	"math/rand/v2"
	"path/filepath"
	"testing"
)

func TestExtractCollisionKeepsCeilings(t *testing.T) {
	root := t.TempDir()
	exe := filepath.Join(root, "game", "bin", "win64", "cs2.exe")
	writeFile(t, exe, []byte("exe"))
	ceiling := meshShape(0, Triangle{{-50, -50, 100}, {-50, 50, 100}, {50, 0, 100}})
	physics := buildResource(map[string][]byte{"PHYS": encodeKV3(map[string]any{
		"m_collisionAttributes": []any{attribute("Default", []any{}, []any{})},
		"m_parts":               []any{map[string]any{"m_rnShape": map[string]any{"m_hulls": []any{}, "m_meshes": []any{ceiling}}}},
	}, kv3Zstd)})
	writeFile(t, filepath.Join(root, "game", "csgo", "maps", "de_roof.vpk"), buildVPK([]vpkFile{{path: "maps/de_roof/world_physics.vmdl_c", data: physics}}))
	source := Source{CS2Exe: exe, Map: "de_roof"}
	area := Bounds{Min: Vec3{-100, -100, 0}, Max: Vec3{100, 100, 200}}
	world, err := source.ExtractCollision(area)
	if err != nil {
		t.Fatal(err)
	}
	if !world.Blocked([3]float64{0, 0, 150}, [3]float64{0, 0, 60}) || world.Blocked([3]float64{0, 0, 90}, [3]float64{0, 0, 60}) {
		t.Fatal("a camera above the ceiling sees the player, or one below it does not")
	}
	source.Map = "de_missing"
	if _, err := source.ExtractCollision(area); !errors.Is(err, ErrMapNotFound) {
		t.Fatalf("missing map error = %v", err)
	}
}

func TestCollisionTreeAgreesWithEveryTriangle(t *testing.T) {
	random := rand.New(rand.NewPCG(3, 5))
	point := func(span float64) [3]float64 {
		return [3]float64{random.Float64() * span, random.Float64() * span, random.Float64() * span}
	}
	tris := []Triangle{}
	for range 600 {
		base := point(1000)
		var tri Triangle
		for c := range tri {
			offset := point(90)
			for axis := range 3 {
				tri[c][axis] = float32(base[axis] + offset[axis])
			}
		}
		tris = append(tris, tri)
	}
	world := NewCollision(append([]Triangle{}, tris...))
	blocked := 0
	for range 3000 {
		from, to := point(1000), point(1000)
		want := false
		for _, tri := range tris {
			want = want || segmentHitsTriangle(from, to, tri)
		}
		if got := world.Blocked(from, to); got != want {
			t.Fatalf("Blocked(%v, %v) = %v, want %v", from, to, got, want)
		}
		if want {
			blocked++
		}
	}
	if blocked == 0 || blocked == 3000 {
		t.Fatalf("%d of 3000 rays blocked, the case proves nothing", blocked)
	}
	if NewCollision(nil).Blocked([3]float64{}, [3]float64{1, 1, 1}) {
		t.Fatal("an empty world blocks a ray")
	}
}
