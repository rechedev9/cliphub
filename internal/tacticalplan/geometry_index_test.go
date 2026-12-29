package tacticalplan

import (
	"math"
	"math/rand"
	"sort"
	"testing"

	"github.com/rechedev9/cliphub/internal/radarmap"
)

func referenceCellOwner(g MapGeometry, level string, cx, cy int, z float64) string {
	best, bestGap := "", math.Inf(1)
	for _, c := range g.Callouts {
		if c.Level != level {
			continue
		}
		for _, s := range c.Stacked {
			if s[0] == cx && s[1] == cy {
				if gap := math.Abs(z - float64(s[2])); gap < bestGap || (gap == bestGap && c.Name < best) {
					best, bestGap = c.Name, gap
				}
				break
			}
		}
	}
	if best != "" {
		return best
	}
	for _, c := range g.Callouts {
		if c.Level != level {
			continue
		}
		for _, cell := range c.Cells {
			if cell == [2]int{cx, cy} {
				return c.Name
			}
		}
	}
	return ""
}

func referenceCalloutAt(g MapGeometry, level string, x, y, z float64) string {
	if g.CellSize <= 0 {
		return ""
	}
	cx, cy := int(math.Floor(x/g.CellSize)), int(math.Floor(y/g.CellSize))
	if name := referenceCellOwner(g, level, cx, cy, z); name != "" {
		return name
	}
	best, bestDist := "", math.Inf(1)
	for dx := -1; dx <= 1; dx++ {
		for dy := -1; dy <= 1; dy++ {
			name := referenceCellOwner(g, level, cx+dx, cy+dy, z)
			if name == "" {
				continue
			}
			d := math.Hypot(x-(float64(cx+dx)+0.5)*g.CellSize, y-(float64(cy+dy)+0.5)*g.CellSize)
			if d < bestDist || (d == bestDist && name < best) {
				best, bestDist = name, d
			}
		}
	}
	return best
}

func referenceNearestCalloutOn(g MapGeometry, level string, pos [3]float64) string {
	if level == "" {
		level = radarmap.LevelDefault
	}
	if name := referenceCalloutAt(g, level, pos[0], pos[1], pos[2]); name != "" {
		return name
	}
	for _, sameLevel := range []bool{true, false} {
		best, bestDist := "", math.Inf(1)
		for _, c := range g.Callouts {
			if sameLevel && c.Level != level {
				continue
			}
			dx, dy := c.Center[0]-pos[0], c.Center[1]-pos[1]
			d := dx*dx + dy*dy
			if d < bestDist || (d == bestDist && c.Name < best) {
				best, bestDist = c.Name, d
			}
		}
		if best != "" {
			return best
		}
	}
	return ""
}

func referenceNearestCallout(g MapGeometry, pos [3]float64) string {
	return referenceNearestCalloutOn(g, g.Calibration.Level(pos[2]), pos)
}

func checkCalloutIndex(t *testing.T, name string, g MapGeometry, levels []string, positions [][3]float64) {
	t.Helper()
	idx := newCalloutIndex(g)
	for _, level := range levels {
		for _, pos := range positions {
			want := referenceNearestCalloutOn(g, level, pos)
			if got := idx.nearestOn(level, pos); got != want {
				t.Fatalf("%s: index nearestOn(%q, %v) = %q, want %q", name, level, pos, got, want)
			}
			if got := NearestCalloutOn(g, level, pos); got != want {
				t.Fatalf("%s: scan nearestOn(%q, %v) = %q, want %q", name, level, pos, got, want)
			}
		}
	}
	for _, pos := range positions {
		want := referenceNearestCallout(g, pos)
		if got := idx.nearest(pos); got != want {
			t.Fatalf("%s: index nearest(%v) = %q, want %q", name, pos, got, want)
		}
		if got := NearestCallout(g, pos); got != want {
			t.Fatalf("%s: scan nearest(%v) = %q, want %q", name, pos, got, want)
		}
	}
}

func TestCalloutIndexMatchesReferenceOnEdgeCases(t *testing.T) {
	lower := -100.0
	cal := radarmap.Calibration{LowerAltitudeMax: &lower}
	special := [][3]float64{
		{math.NaN(), 0, 0}, {0, math.NaN(), 0}, {0, 0, math.NaN()},
		{math.Inf(1), 0, 0}, {math.Inf(-1), 0, 0}, {0, 0, math.Inf(1)},
		{0, 0, math.Inf(-1)}, {math.Inf(1), math.Inf(-1), math.NaN()},
		{9999, -9999, 0}, {-9999, 9999, -500}, {0, 0, 50}, {0, 0, -300},
	}
	levels := []string{"", "default", "lower", "unknown"}

	empty := MapGeometry{CellSize: 64, Calibration: cal}
	checkCalloutIndex(t, "no callouts", empty, levels, special)

	noCells := MapGeometry{
		CellSize: 64, Calibration: cal,
		Callouts: []Callout{
			{Name: "Beta", Level: "default", Center: [2]float64{100, 100}},
			{Name: "Alpha", Level: "lower", Center: [2]float64{200, 0}},
			{Name: "Gamma", Level: "", Center: [2]float64{-100, 50}},
		},
	}
	offGrid := append(append([][3]float64{}, special...),
		[3]float64{900, 900, 0}, [3]float64{200, 0, -300}, [3]float64{-100, 50, 10},
		[3]float64{150, 50, 0}, [3]float64{100, 100, 0})
	checkCalloutIndex(t, "centre fallback", noCells, levels, offGrid)

	for _, size := range []float64{0, -64} {
		zeroSize := MapGeometry{
			CellSize: size, Calibration: cal,
			Callouts: []Callout{{Name: "Alpha", Level: "default", Center: [2]float64{10, 20}, Cells: [][2]int{{0, 0}}}},
		}
		checkCalloutIndex(t, "non-positive cell size", zeroSize, levels, append(special, [3]float64{10, 20, 0}))
	}

	stacked := MapGeometry{
		CellSize: 64, Calibration: cal,
		Callouts: []Callout{
			{Name: "Zed", Level: "default", Cells: [][2]int{{0, 0}}, Stacked: [][3]int{{0, 0, 0}, {0, 0, 5}}},
			{Name: "Beta", Level: "default", Cells: [][2]int{{0, 0}, {1, 0}}, Stacked: [][3]int{{0, 0, 0}}},
			{Name: "Alpha", Level: "default", Cells: [][2]int{{1, 0}}, Stacked: [][3]int{{0, 0, 0}, {2, 0, 200}}},
			{Name: "Lower", Level: "lower", Cells: [][2]int{{0, 0}}, Stacked: [][3]int{{0, 0, 0}}},
			{Name: "", Level: "default", Cells: [][2]int{{2, 0}}},
		},
	}
	stackedPositions := append(append([][3]float64{}, special...),
		[3]float64{32, 32, 0}, [3]float64{32, 32, 2}, [3]float64{32, 32, 100},
		[3]float64{32, 32, -300}, [3]float64{96, 32, 0}, [3]float64{160, 32, 200},
		[3]float64{32, 32, -500})
	checkCalloutIndex(t, "stacked and duplicates", stacked, levels, stackedPositions)
}

func randomCells(rng *rand.Rand, n int) [][2]int {
	set := map[[2]int]bool{}
	for len(set) < n {
		set[[2]int{rng.Intn(8) - 4, rng.Intn(8) - 4}] = true
	}
	out := make([][2]int, 0, len(set))
	for cell := range set {
		out = append(out, cell)
	}
	sort.Slice(out, func(i, j int) bool { return cellLess(out[i][0], out[i][1], out[j][0], out[j][1]) })
	return out
}

func randomStacked(rng *rand.Rand, n int) [][3]int {
	cells := randomCells(rng, n)
	out := make([][3]int, 0, len(cells))
	for _, cell := range cells {
		out = append(out, [3]int{cell[0], cell[1], (rng.Intn(5) - 2) * 100})
	}
	return out
}

func TestCalloutIndexMatchesReferenceOnGeneratedGeometries(t *testing.T) {
	rng := rand.New(rand.NewSource(42))
	lower := -100.0
	names := []string{"Alpha", "Beta", "Gamma", "Delta", "Echo"}
	levelNames := []string{"default", "lower", "", "upper"}
	levels := []string{"", "default", "lower", "unknown", "upper"}

	for i := 0; i < 40; i++ {
		cellSize := []float64{64, 32, 48, 0, -32}[rng.Intn(5)]
		cal := radarmap.Calibration{}
		if i%2 == 0 {
			cal.LowerAltitudeMax = &lower
		}
		g := MapGeometry{CellSize: cellSize, Calibration: cal}
		if i%7 == 0 {
			g.Callouts = []Callout{}
		} else {
			count := rng.Intn(9)
			for c := 0; c < count; c++ {
				callout := Callout{
					Name:   names[rng.Intn(len(names))],
					Level:  levelNames[rng.Intn(len(levelNames))],
					Center: [2]float64{rng.Float64()*600 - 300, rng.Float64()*600 - 300},
				}
				if rng.Intn(3) != 0 {
					callout.Cells = randomCells(rng, rng.Intn(5))
				}
				if rng.Intn(3) != 0 {
					callout.Stacked = randomStacked(rng, rng.Intn(4))
				}
				g.Callouts = append(g.Callouts, callout)
			}
		}
		positions := [][3]float64{
			{math.NaN(), 0, 0}, {0, math.NaN(), 0}, {0, 0, math.NaN()},
			{math.Inf(1), 0, 0}, {math.Inf(-1), 0, 0}, {0, 0, math.Inf(1)},
			{0, 0, math.Inf(-1)}, {5000, -5000, -500}, {-5000, 5000, 500},
		}
		for _, c := range g.Callouts {
			positions = append(positions, [3]float64{c.Center[0], c.Center[1], 0}, [3]float64{c.Center[0], c.Center[1], -300})
			for _, cell := range c.Cells {
				for _, dx := range []float64{0.1, 0.5, 0.9} {
					positions = append(positions, [3]float64{(float64(cell[0]) + dx) * max(cellSize, 32), (float64(cell[1]) + 0.5) * max(cellSize, 32), 0})
				}
			}
			for _, s := range c.Stacked {
				for _, dz := range []float64{-200, 0, 50, 200, 700} {
					positions = append(positions, [3]float64{(float64(s[0]) + 0.5) * max(cellSize, 32), (float64(s[1]) + 0.5) * max(cellSize, 32), float64(s[2]) + dz})
				}
			}
		}
		for p := 0; p < 30; p++ {
			x, y := rng.Float64()*1000-500, rng.Float64()*1000-500
			z := rng.Float64()*800 - 400
			positions = append(positions, [3]float64{x, y, z})
			if p%11 == 0 {
				positions = append(positions, [3]float64{float64(int(x)), float64(int(y)), 0})
			}
		}
		checkCalloutIndex(t, "generated", g, levels, positions)
	}
}
