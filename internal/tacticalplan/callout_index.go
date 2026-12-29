package tacticalplan

import (
	"math"
	"sort"

	"github.com/rechedev9/cliphub/internal/radarmap"
)

type calloutFloor struct {
	name string
	z    int
}

type calloutCell struct {
	floors []calloutFloor
	owner  string
	owned  bool
}

type calloutCellKey struct {
	level string
	x, y  int
}

type calloutIndex struct {
	geometry MapGeometry
	cells    map[calloutCellKey]calloutCell
}

type calloutCellSource interface {
	calloutCell(level string, cx, cy int) calloutCell
}

func newCalloutIndex(g MapGeometry) calloutIndex {
	idx := calloutIndex{geometry: g}
	if g.CellSize <= 0 || len(g.Callouts) == 0 {
		return idx
	}
	capacity := 0
	for _, c := range g.Callouts {
		capacity += len(c.Cells) + len(c.Stacked)
	}
	cells := make(map[calloutCellKey]calloutCell, capacity)
	for _, c := range g.Callouts {
		for _, at := range c.Cells {
			key := calloutCellKey{level: c.Level, x: at[0], y: at[1]}
			cell := cells[key]
			if !cell.owned {
				cell.owned, cell.owner = true, c.Name
				cells[key] = cell
			}
		}
		var last [2]int
		hasLast := false
		for _, s := range c.Stacked {
			at := [2]int{s[0], s[1]}
			if hasLast && at == last {
				continue
			}
			hasLast, last = true, at
			key := calloutCellKey{level: c.Level, x: at[0], y: at[1]}
			cell := cells[key]
			cell.floors = append(cell.floors, calloutFloor{name: c.Name, z: s[2]})
			cells[key] = cell
		}
	}
	idx.cells = cells
	return idx
}

func (g MapGeometry) calloutCell(level string, cx, cy int) calloutCell {
	var out calloutCell
	for _, c := range g.Callouts {
		if c.Level != level {
			continue
		}
		i := sort.Search(len(c.Stacked), func(i int) bool { return !cellLess(c.Stacked[i][0], c.Stacked[i][1], cx, cy) })
		if i < len(c.Stacked) && c.Stacked[i][0] == cx && c.Stacked[i][1] == cy {
			out.floors = append(out.floors, calloutFloor{name: c.Name, z: c.Stacked[i][2]})
		}
	}
	for _, c := range g.Callouts {
		if c.Level != level {
			continue
		}
		i := sort.Search(len(c.Cells), func(i int) bool { return !cellLess(c.Cells[i][0], c.Cells[i][1], cx, cy) })
		if i < len(c.Cells) && c.Cells[i] == [2]int{cx, cy} {
			out.owner, out.owned = c.Name, true
			break
		}
	}
	return out
}

func (idx calloutIndex) calloutCell(level string, cx, cy int) calloutCell {
	return idx.cells[calloutCellKey{level: level, x: cx, y: cy}]
}

func resolveCalloutCell(cell calloutCell, z float64) string {
	best, bestGap := "", math.Inf(1)
	for _, floor := range cell.floors {
		if gap := math.Abs(z - float64(floor.z)); gap < bestGap || (gap == bestGap && floor.name < best) {
			best, bestGap = floor.name, gap
		}
	}
	if best != "" {
		return best
	}
	if cell.owned {
		return cell.owner
	}
	return ""
}

func calloutAtFrom[S calloutCellSource](cellSize float64, source S, level string, x, y, z float64) string {
	if cellSize <= 0 {
		return ""
	}
	cx, cy := int(math.Floor(x/cellSize)), int(math.Floor(y/cellSize))
	if name := resolveCalloutCell(source.calloutCell(level, cx, cy), z); name != "" {
		return name
	}
	best, bestDist := "", math.Inf(1)
	for dx := -1; dx <= 1; dx++ {
		for dy := -1; dy <= 1; dy++ {
			name := resolveCalloutCell(source.calloutCell(level, cx+dx, cy+dy), z)
			if name == "" {
				continue
			}
			d := math.Hypot(x-(float64(cx+dx)+0.5)*cellSize, y-(float64(cy+dy)+0.5)*cellSize)
			if d < bestDist || (d == bestDist && name < best) {
				best, bestDist = name, d
			}
		}
	}
	return best
}

func nearestCenter(callouts []Callout, level string, pos [3]float64) string {
	for _, sameLevel := range []bool{true, false} {
		best, bestDist := "", math.Inf(1)
		for _, c := range callouts {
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

func nearestCalloutOnSource[S calloutCellSource](g MapGeometry, source S, level string, pos [3]float64) string {
	if level == "" {
		level = radarmap.LevelDefault
	}
	if name := calloutAtFrom(g.CellSize, source, level, pos[0], pos[1], pos[2]); name != "" {
		return name
	}
	return nearestCenter(g.Callouts, level, pos)
}

func (idx calloutIndex) nearest(pos [3]float64) string {
	return idx.nearestOn(idx.geometry.Calibration.Level(pos[2]), pos)
}

func (idx calloutIndex) nearestOn(level string, pos [3]float64) string {
	return nearestCalloutOnSource(idx.geometry, idx, level, pos)
}
