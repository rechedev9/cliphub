package editor

import (
	"fmt"
	"math"
	"slices"
	"strings"
)

func killTimes(kills []KillCue, duration float64) []float64 {
	var times []float64
	for _, k := range kills {
		if k.TimeSeconds >= 0 && k.TimeSeconds < duration {
			times = append(times, k.TimeSeconds)
		}
	}
	slices.Sort(times)
	return times
}

type velocityWindow struct{ at, radius float64 }

func velocityWindows(times []float64, duration float64) []velocityWindow {
	var windows []velocityWindow
	for i, t := range times {
		if i > 0 && t-times[i-1] < 0.65 || i+1 < len(times) && times[i+1]-t < 0.65 {
			continue
		}
		radius := min(0.54, t, duration-t)
		if i > 0 {
			radius = min(radius, (t-times[i-1])/2)
		}
		if i+1 < len(times) {
			radius = min(radius, (times[i+1]-t)/2)
		}
		if radius >= 0.18 {
			windows = append(windows, velocityWindow{at: t, radius: radius})
		}
	}
	return windows
}

func velocityFilter(short ShortEdit, kills []KillCue, duration float64) string {
	if short.KillEffect != KillEffectVelocity || short.OutputFormat != OutputFormatShort9x16 {
		return ""
	}
	var shifts []string
	for _, w := range velocityWindows(killTimes(kills, duration), duration) {
		shifts = append(shifts, fmt.Sprintf("(T-%.6f)*pow(max(0,1-abs(T-%.6f)/%.6f),2)", w.at, w.at, w.radius))
	}
	if len(shifts) == 0 {
		return ""
	}
	return "settb=AVTB,setpts=PTS-STARTPTS,setpts='PTS+(" + strings.Join(shifts, "+") + ")/TB',"
}

func impactFilter(short ShortEdit, kills []KillCue, duration float64) string {
	if !short.ImpactSound || short.OutputFormat != OutputFormatShort9x16 {
		return ""
	}
	var hits []string
	last := math.Inf(-1)
	for _, t := range killTimes(kills, duration) {
		if t-last < 0.32 {
			continue
		}
		last = t
		hits = append(hits, fmt.Sprintf("if(between(t,%.6f,%.6f),st(0,t-%.6f);0.17*(1-exp(-600*ld(0)))*exp(-25*ld(0))*sin(2*PI*(105*ld(0)-145*ld(0)*ld(0))),0)", t, t+0.22, t))
	}
	if len(hits) == 0 {
		return ""
	}
	return "aeval='val(ch)+" + strings.Join(hits, "+") + "':c=same"
}
