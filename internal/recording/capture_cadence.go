package recording

import "fmt"

const recordEndCommand = "mirv_streams record end"

func cadenceLockTick(plan RecordingPlan, s RecordingSegment) int {
	return max(1, EffectiveRecordStartTick(s, plan.Tickrate)-max(1, plan.Tickrate/2))
}

func cadenceCarriesOver(plan RecordingPlan, captures []RecordingSegment, index, rewind int) bool {
	return index > 0 && index < len(captures) && index != rewind &&
		cadenceLockTick(plan, captures[index]) <= EffectiveRecordEndTick(captures[index-1], plan)
}

func cadenceLockCommands(plan RecordingPlan, captures []RecordingSegment, index, rewind, pass int) []scheduledCommand {
	if cadenceCarriesOver(plan, captures, index, rewind) {
		return nil
	}
	return []scheduledCommand{{
		Pass:     pass,
		Tick:     cadenceLockTick(plan, captures[index]),
		Key:      "cadence-lock-" + captures[index].ID,
		Commands: []string{fmt.Sprintf("host_framerate %d", plan.Stream.FPS)},
	}}
}

func recordEndCommands(plan RecordingPlan, captures []RecordingSegment, index, rewind int) []string {
	if cadenceCarriesOver(plan, captures, index+1, rewind) {
		return []string{recordEndCommand}
	}
	return []string{recordEndCommand, "host_framerate 0"}
}
