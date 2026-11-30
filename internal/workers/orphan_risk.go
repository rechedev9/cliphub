package workers

import "sync"

type orphanRiskNote struct {
	mu   sync.Mutex
	text string
}

func (n *orphanRiskNote) read() string {
	n.mu.Lock()
	defer n.mu.Unlock()
	return n.text
}

var orphanRisk orphanRiskNote

func OrphanRisk() string {
	return orphanRisk.read()
}
