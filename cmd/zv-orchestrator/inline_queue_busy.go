package main

import (
	"slices"

	"github.com/rechedev9/cliphub/internal/httpapi"
)

func withActivity(capabilities httpapi.Capabilities, queued func() []string) httpapi.Capabilities {
	capabilities.Activity = httpapi.NewActivity(queued)
	return capabilities
}

func busyKind(taskType string) string {
	switch {
	case isCaptureTaskType(taskType):
		return "capture"
	case isRenderTaskType(taskType):
		return "render"
	default:
		return "import"
	}
}

func (q *inlineQueue) Busy() []string {
	var kinds []string
	for _, lane := range []*inlineTaskQueue{q.tasks, q.captureTasks} {
		lane.mu.Lock()
		for _, task := range lane.tasks {
			kinds = append(kinds, busyKind(task.task.Type()))
		}
		lane.mu.Unlock()
	}
	q.runningMu.Lock()
	for taskType, count := range q.runningTypes {
		if count > 0 {
			kinds = append(kinds, busyKind(taskType))
		}
	}
	q.runningMu.Unlock()
	slices.Sort(kinds)
	return slices.Compact(kinds)
}

func (q *inlineQueue) countRunning(taskType string, delta int) {
	q.runningMu.Lock()
	defer q.runningMu.Unlock()
	q.runningTypes[taskType] += delta
}
