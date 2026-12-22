package mapgeo

import (
	"errors"
	"fmt"
	"math"
	"slices"
)

func (s Source) worldPhysics(pack *VPK) ([]Triangle, error) {
	var data []byte
	var err error
	for _, name := range physicsResources {
		if data, err = pack.ReadFile("maps/" + s.Map + "/" + name); !errors.Is(err, ErrNotInVPK) {
			break
		}
	}
	if err != nil {
		return nil, fmt.Errorf("%s world physics: %w", s.Map, err)
	}
	tris, err := physicsTriangles(data)
	if err != nil {
		return nil, fmt.Errorf("%s world physics: %w", s.Map, err)
	}
	return tris, nil
}

func (s Source) ExtractCollision(area Bounds) (*Collision, error) {
	pack, err := s.open()
	if err != nil {
		return nil, err
	}
	defer pack.Close()
	tris, err := s.worldPhysics(pack)
	if err != nil {
		return nil, err
	}
	tris = slices.DeleteFunc(tris, func(t Triangle) bool { return !touches(triangleBounds(t), area) })
	return NewCollision(tris), nil
}

const collisionLeaf = 8

type Collision struct {
	tris  []Triangle
	nodes []collisionNode
}

type collisionNode struct {
	box         Bounds
	first, size int
	right       int
}

func NewCollision(tris []Triangle) *Collision {
	c := &Collision{tris: tris}
	if len(tris) > 0 {
		c.build(0, len(tris))
	}
	return c
}

func (c *Collision) build(first, end int) int {
	at := len(c.nodes)
	node := collisionNode{box: triangleBounds(c.tris[first]), first: first, size: end - first}
	for _, t := range c.tris[first+1 : end] {
		b := triangleBounds(t)
		for axis := range 3 {
			node.box.Min[axis] = min(node.box.Min[axis], b.Min[axis])
			node.box.Max[axis] = max(node.box.Max[axis], b.Max[axis])
		}
	}
	c.nodes = append(c.nodes, node)
	if node.size <= collisionLeaf {
		return at
	}
	axis := 0
	for i := range 3 {
		if node.box.Max[i]-node.box.Min[i] > node.box.Max[axis]-node.box.Min[axis] {
			axis = i
		}
	}
	slices.SortFunc(c.tris[first:end], func(a, b Triangle) int {
		left, right := a[0][axis]+a[1][axis]+a[2][axis], b[0][axis]+b[1][axis]+b[2][axis]
		switch {
		case left < right:
			return -1
		case left > right:
			return 1
		}
		return 0
	})
	middle := first + node.size/2
	c.build(first, middle)
	c.nodes[at].size, c.nodes[at].right = 0, c.build(middle, end)
	return at
}

func (c *Collision) Blocked(from, to [3]float64) bool {
	if len(c.nodes) == 0 {
		return false
	}
	stack := []int{0}
	for len(stack) > 0 {
		at := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		node := c.nodes[at]
		if !segmentHitsBox(from, to, node.box) {
			continue
		}
		if node.size == 0 {
			stack = append(stack, at+1, node.right)
			continue
		}
		for _, t := range c.tris[node.first : node.first+node.size] {
			if segmentHitsTriangle(from, to, t) {
				return true
			}
		}
	}
	return false
}

func triangleBounds(t Triangle) Bounds {
	var b Bounds
	for axis := range 3 {
		b.Min[axis] = min(t[0][axis], t[1][axis], t[2][axis])
		b.Max[axis] = max(t[0][axis], t[1][axis], t[2][axis])
	}
	return b
}

func touches(a, b Bounds) bool {
	for axis := range 3 {
		if a.Max[axis] < b.Min[axis] || a.Min[axis] > b.Max[axis] {
			return false
		}
	}
	return true
}

func segmentHitsBox(from, to [3]float64, box Bounds) bool {
	enter, exit := 0.0, 1.0
	for axis := range 3 {
		lo, hi := float64(box.Min[axis]), float64(box.Max[axis])
		step := to[axis] - from[axis]
		if step == 0 {
			if from[axis] < lo || from[axis] > hi {
				return false
			}
			continue
		}
		near, far := (lo-from[axis])/step, (hi-from[axis])/step
		if near > far {
			near, far = far, near
		}
		enter, exit = max(enter, near), min(exit, far)
		if enter > exit+1e-9 {
			return false
		}
	}
	return true
}

func segmentHitsTriangle(from, to [3]float64, t Triangle) bool {
	var ray, ab, ac, offset [3]float64
	for i := range 3 {
		a := float64(t[0][i])
		ray[i], offset[i] = to[i]-from[i], from[i]-a
		ab[i], ac[i] = float64(t[1][i])-a, float64(t[2][i])-a
	}
	p := cross(ray, ac)
	det := dot(ab, p)
	if math.Abs(det) < 1e-9 {
		return false
	}
	u := dot(offset, p) / det
	q := cross(offset, ab)
	v := dot(ray, q) / det
	along := dot(ac, q) / det
	const edge = 1e-9
	return u >= -edge && v >= -edge && u+v <= 1+edge && along >= 0 && along <= 1
}

func cross(a, b [3]float64) [3]float64 {
	return [3]float64{a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]}
}

func dot(a, b [3]float64) float64 {
	return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
}
