package editor

import (
	"fmt"

	"github.com/rechedev9/cliphub/internal/recapplan"
)

const fullDemoHookLetterboxHeight = 138

func fullDemoLeadIn(item recapplan.TimelineItem) bool {
	return item.Role == "bumper" || item.IsHook()
}

func fullDemoHookItem(d recapplan.Document) (recapplan.TimelineItem, bool) {
	for _, item := range d.Timeline {
		if item.IsHook() {
			return item, true
		}
	}
	return recapplan.TimelineItem{}, false
}

func fullDemoHookVideoFilter(item recapplan.TimelineItem) string {
	if !item.IsHook() {
		return ""
	}
	return fmt.Sprintf(",hue=s=0,eq=contrast=1.18:brightness=-0.02:gamma=0.95,vignette=angle=PI/4,drawbox=x=0:y=0:w=iw:h=%d:color=black:t=fill,drawbox=x=0:y=ih-%d:w=iw:h=%d:color=black:t=fill",
		fullDemoHookLetterboxHeight, fullDemoHookLetterboxHeight, fullDemoHookLetterboxHeight)
}
