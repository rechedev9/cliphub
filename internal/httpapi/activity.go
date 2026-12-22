package httpapi

import (
	"net/http"
	"slices"
	"sync"
)

type Activity struct {
	queued func() []string

	mu      sync.Mutex
	serving map[string]int
}

func NewActivity(queued func() []string) *Activity {
	return &Activity{queued: queued, serving: map[string]int{}}
}

func (a *Activity) track(kind string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if a == nil {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			a.add(kind, 1)
			defer a.add(kind, -1)
			next.ServeHTTP(w, r)
		})
	}
}

func (a *Activity) add(kind string, delta int) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.serving[kind] += delta
}

func (a *Activity) busy() []string {
	kinds := []string{}
	if a == nil {
		return kinds
	}
	if a.queued != nil {
		kinds = append(kinds, a.queued()...)
	}
	a.mu.Lock()
	for kind, count := range a.serving {
		if count > 0 {
			kinds = append(kinds, kind)
		}
	}
	a.mu.Unlock()
	slices.Sort(kinds)
	return slices.Compact(kinds)
}
