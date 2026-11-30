package workers

import "sync"

var orphanRisk struct {
	mu   sync.Mutex
	text string
}

func OrphanRisk() string {
	orphanRisk.mu.Lock()
	defer orphanRisk.mu.Unlock()
	return orphanRisk.text
}
