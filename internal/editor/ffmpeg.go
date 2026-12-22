package editor

import (
	"context"
	"fmt"
	"math"
	"os"
	"os/exec"
	"strings"
)

const filterComplexScriptThreshold = 4096

func BuildFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	if len(short.Parts) > 0 {
		return BuildCompilationFFmpegCommand(ffmpegPath, short)
	}
	if short.MusicPath != "" || short.NarrationAudio != "" || len(short.VoiceTracks) > 0 {
		return buildMixedFFmpegCommand(ffmpegPath, short)
	}
	command := []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-i", short.Input,
	}
	command = appendBrandImageInputs(command, short)
	// Killfeed overlays need the source stream twice (program feed + crop
	// branches), and the cover first-frame freeze needs the filtered stream
	// twice, which -vf cannot express; plain renders keep the historical
	// -vf command.
	if killfeeds := killfeedEffects(short.Effects); len(killfeeds) > 0 || short.CoverFirstFrame || len(singleClipBrandImages(short)) > 0 {
		command = append(command,
			"-filter_complex", strings.Join(singleClipVideoClauses(short, killfeeds), ";"),
			"-map", "[v]",
			"-map", "0:a?",
		)
	} else {
		command = append(command,
			"-map", "0:v:0",
			"-map", "0:a?",
			"-vf", sourceVideoFilter(short),
		)
	}
	command = appendVideoEncodeArgs(command, short)
	command = appendAudioEncodeArgs(command, short)
	command = append(command, "-movflags", "+faststart")
	command = append(command, tailTrimArgs(short)...)
	command = appendThreadArgs(command, short)
	return append(command, short.Output)
}

const (
	defaultGameMixVolume  = 0.70
	defaultVoiceMixVolume = 0.85
)

// musicMixVolume is the gain applied to the looped music track. Zero means
// unset, which keeps the historical 1.00 balance so existing renders are
// unchanged; a value in (0,1] overrides it.
func musicMixVolume(short ShortEdit) float64 {
	if short.MusicVolume > 0 {
		return short.MusicVolume
	}
	return 1.0
}

func gameMixVolume(short ShortEdit) float64 {
	if short.GameVolume != nil {
		return *short.GameVolume
	}
	return defaultGameMixVolume
}

func voiceMixVolume(short ShortEdit) float64 {
	if short.VoiceVolume != nil {
		return *short.VoiceVolume
	}
	return defaultVoiceMixVolume
}

func musicGameVolumeFilter(short ShortEdit) string {
	if short.GameVolume != nil && len(short.VoiceTracks) > 0 {
		return "[gamea]anull[game]"
	}
	return fmt.Sprintf("[gamea]%svolume=%.2f[game]", phonkGameFilter(short), gameMixVolume(short))
}

func buildMixedFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	videoClauses := []string{fmt.Sprintf("[0:v]%s[v]", sourceVideoFilter(short))}
	if killfeeds := killfeedEffects(short.Effects); len(killfeeds) > 0 || short.CoverFirstFrame || len(singleClipBrandImages(short)) > 0 {
		videoClauses = singleClipVideoClauses(short, killfeeds)
	}
	command := []string{ffmpegPath, "-y", "-v", "error", "-i", short.Input}
	bed := "[0:a]"
	if short.SourceArtifact.VideoStreams > 0 && short.SourceArtifact.AudioStreams == 0 && short.DurationSeconds > 0 {
		bed = fmt.Sprintf("anullsrc=r=48000:cl=stereo:d=%.6f,", short.DurationSeconds)
	}
	if hit := impactFilter(short, short.Kills, short.DurationSeconds); hit != "" {
		bed += hit + ","
	}
	if short.MusicPath != "" {
		command = append(command, "-stream_loop", "-1", "-i", short.MusicPath)
	}
	for _, track := range short.VoiceTracks {
		command = append(command, "-i", track)
	}
	bed = singleClipComms(short, bed)
	if short.MusicPath != "" {
		volume := gameMixVolume(short)
		if short.GameVolume != nil && len(short.VoiceTracks) > 0 {
			volume = 1
		}
		bed += fmt.Sprintf("%svolume=%.2f[game];[1:a]%svolume=%.2f[music];", phonkGameFilter(short), volume, phonkMusicFilter(short), musicMixVolume(short)) + musicBed
	}
	command = appendBrandImageInputs(command, short)
	if short.NarrationAudio != "" {
		command = append(command, "-i", short.NarrationAudio)
	}
	audio := shortAudioOutput(short, bed, singleClipImageInputStart(short)+len(singleClipBrandImages(short)))
	command = append(command,
		"-filter_complex", strings.Join(append(videoClauses, audio), ";"),
		"-map", "[v]",
		"-map", "[a]",
	)
	command = appendVideoEncodeArgs(command, short)
	command = appendAudioCodecArgs(command)
	command = append(command, "-movflags", "+faststart")
	command = append(command, tailTrimArgs(short)...)
	command = appendThreadArgs(command, short)
	if short.MusicPath != "" {
		command = append(command, "-shortest")
	}
	return append(command, short.Output)
}

// appendThreadArgs adds the encoder thread cap right before the output file
// whenever the short requested an explicit count. A zero Threads is left as
// "unset" so FFmpeg keeps its own default, keeping historical commands intact.
func appendThreadArgs(command []string, short ShortEdit) []string {
	if short.Threads <= 0 {
		return command
	}
	return append(command, "-threads", fmt.Sprintf("%d", short.Threads))
}

// tailTrimArgs bounds the output to the tail-trimmed duration. Emitted only
// when a trim is in play (a positive tail and kills to anchor it), so
// untrimmed renders keep their historical commands.
func tailTrimArgs(short ShortEdit) []string {
	if short.TailTrimSeconds <= 0 || short.DurationSeconds <= 0 || len(short.Kills) == 0 {
		return nil
	}
	return []string{"-t", fmt.Sprintf("%.3f", short.DurationSeconds)}
}

// singleClipVideoClauses builds the filter_complex video clauses for a
// single-clip short with killfeed overlays and/or the cover first-frame
// freeze: the source splits into the main program feed plus one branch per
// killfeed overlay, each branch crops and freezes its kill notice, and the
// frozen badges chain onto the filtered main feed. Same clause shape as the
// compiled path in CompilationFilter.
func singleClipVideoClauses(short ShortEdit, killfeeds []Effect) []string {
	var clauses []string
	if len(killfeeds) == 0 {
		clauses = []string{fmt.Sprintf("[0:v]%s[vbase]", sourceVideoFilter(short))}
	} else {
		split := fmt.Sprintf("[0:v]split=%d[main]", len(killfeeds)+1)
		for i := range killfeeds {
			split += fmt.Sprintf("[kfsrc%d]", i)
		}
		clauses = []string{
			split,
			fmt.Sprintf("[main]%s[vbase]", sourceVideoFilter(short)),
		}
	}
	current := "vbase"
	for i, effect := range killfeeds {
		_, sampleSeconds := killfeedSamplePart(&short, effect)
		killfeedLabel := fmt.Sprintf("kf%d", i)
		next := fmt.Sprintf("vkf%d", i)
		clauses = append(clauses,
			fmt.Sprintf("[kfsrc%d]%s[%s]", i, killfeedCropFilter(effect, short, sampleSeconds), killfeedLabel),
			fmt.Sprintf("[%s][%s]overlay=x=%s:y=%s:format=yuv420:enable='%s'[%s]",
				current,
				killfeedLabel,
				effectPosition(effect.X, "W-w-18"),
				effectPosition(effect.Y, "438"),
				betweenExpression(effect.StartSeconds, effect.EndSeconds),
				next,
			),
		)
		current = next
	}
	if images := singleClipBrandImages(short); len(images) > 0 {
		clauses = appendImageOverlayClauses(clauses, current, singleClipImageInputStart(short), images, short, "vbrand")
		current = "vbrand"
	}
	radar, current := radarClauses(short, current)
	clauses = append(clauses, radar...)
	coverClauses, current := coverFirstFrameClauses(short, current)
	clauses = append(clauses, coverClauses...)
	return append(clauses, fmt.Sprintf("[%s]format=yuv420p[v]", current))
}

// coverFirstFrameCount is how many leading frames show the frozen cover frame.
// Two frames survive YouTube's first-frame heuristics while staying invisible
// at 60fps playback.
const coverFirstFrameCount = 2

// coverFirstFrameClauses freezes the fully-composited frame at
// CoverTimeSeconds over the first frames of the final video, so the visible
// thumbnail frame matches the extracted cover JPG and YouTube's Shorts frame
// selector can pick it without a separate upload. Duration and audio are
// untouched. Same trim+loop freeze pattern as killfeedCropFilter.
func coverFirstFrameClauses(short ShortEdit, in string) ([]string, string) {
	if !short.CoverFirstFrame {
		return nil, in
	}
	start := short.CoverTimeSeconds
	// Back the freeze sample off the very end of the clip so trim always has a
	// frame to grab.
	if short.DurationSeconds > 0 && start > short.DurationSeconds-0.1 {
		start = short.DurationSeconds - 0.1
	}
	if start < 0 {
		start = 0
	}
	clauses := []string{
		fmt.Sprintf("[%s]split=2[cfmain][cfsrc]", in),
		fmt.Sprintf(
			"[cfsrc]trim=start=%.3f:duration=0.050,loop=loop=-1:size=1:start=0,setpts=N/%d/TB,trim=end_frame=%d[cffreeze]",
			start, outputFPS(short), coverFirstFrameCount,
		),
		fmt.Sprintf("[cfmain][cffreeze]overlay=eof_action=pass:enable='lt(n,%d)'[cfcover]", coverFirstFrameCount),
	}
	return clauses, "cfcover"
}

func appendAudioEncodeArgs(command []string, short ShortEdit) []string {
	filter := singleClipAudioWindow(short)
	if hit := impactFilter(short, short.Kills, short.DurationSeconds); hit != "" {
		filter += hit + ","
	}
	if short.AudioNormalize {
		filter += shortNormalizationFilter(short)
	}
	if filter != "" {
		command = append(command, "-af", strings.TrimSuffix(filter, ","))
	}
	return appendAudioCodecArgs(command)
}

func singleClipAudioWindow(short ShortEdit) string {
	if short.DurationSeconds <= 0 || len(short.Parts) != 0 {
		return ""
	}
	return fmt.Sprintf("apad=whole_dur=%.6f,atrim=duration=%.6f,", short.DurationSeconds, short.DurationSeconds)
}

func appendAudioCodecArgs(command []string) []string {
	return append(command,
		"-c:a", "aac",
		"-b:a", "192k",
		"-ar", "48000",
		"-ac", "2",
	)
}

func BuildCompilationFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	if isFullDemoNative(short.Preset, short.OutputFormat, len(short.Parts) > 0) {
		return buildFullDemoCompilationCommand(ffmpegPath, short)
	}
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	command := []string{
		ffmpegPath,
		"-y",
		"-v", "error",
	}
	for i, part := range short.Parts {
		if part.SourceStartSeconds > 0 {
			command = append(command, "-ss", fmt.Sprintf("%.3f", part.SourceStartSeconds))
		}
		// Input-level trim keeps the concat filtergraph untouched while the
		// tail-trimmed part durations stay the timeline source of truth.
		if part.IsHook || (short.TailTrimSeconds > 0 && len(part.Kills) > 0) {
			command = append(command, "-t", fmt.Sprintf("%.3f", part.DurationSeconds+cinemaOverlap(short, i)))
		}
		command = append(command, "-i", part.Input)
	}
	if short.MusicPath != "" {
		command = append(command, "-stream_loop", "-1", "-i", short.MusicPath)
	}
	for _, track := range short.VoiceTracks {
		command = append(command, "-i", track)
	}
	for _, effect := range imageEffects(short.Effects) {
		command = append(command, "-i", effect.Path)
	}
	if short.NarrationAudio != "" {
		command = append(command, "-i", short.NarrationAudio)
	}
	command = append(command,
		"-filter_complex", CompilationFilter(short),
		"-map", "[v]",
		"-map", "[a]",
	)
	command = appendVideoEncodeArgs(command, short)
	command = appendAudioCodecArgs(command)
	command = append(command, "-movflags", "+faststart")
	command = appendThreadArgs(command, short)
	if short.MusicPath != "" {
		command = append(command, "-shortest")
	}
	return append(command, short.Output)
}

func CompilationFilter(short ShortEdit) string {
	partShort := short
	partShort.Effects = nil
	partShort.Parts = nil
	partShort.Phonk = nil
	partShort.redlineASS = ""
	// The killfeed, the vertical HUD and the subtitles run once on the concatenated timeline, never per part.
	partShort.KillfeedASS, partShort.VerticalHUDASS, partShort.SubtitlesASS = "", "", ""
	partShort.NarrationASS = ""
	clauses := []string{}
	concatLabels := []string{}
	concatCount := 0
	fps := outputFPS(short)
	layout := compilationLayout(short)
	for i, part := range short.Parts {
		partShort.SegmentOrdinal = i + 1
		partShort.SegmentTotal = len(short.Parts)
		world := ""
		if !isVictimReplayPart(part) && !part.IsHook {
			world = worldOverlayFilter(short, part.SegmentID)
		}
		partDuration := compilationPartDuration(short, part)
		partFrames, gapFrames := layout[i].frames, layout[i].gapFrames
		if gapFrames > 0 {
			gapV := fmt.Sprintf("gapv%d", i)
			gapA := fmt.Sprintf("gapa%d", i)
			gapDuration := float64(gapFrames) / float64(fps)
			clauses = append(clauses,
				fmt.Sprintf(
					// trim to a single source frame before VideoFilter: only
					// that frame survives, so filtering the rest of the part
					// just to discard it is wasted work.
					"[%d:v]trim=end_frame=1,%s%s,loop=loop=-1:size=1:start=0,setpts=N/%d/TB,trim=end_frame=%d[%s]",
					i, world, VideoFilter(partShort), fps, gapFrames, gapV,
				),
				fmt.Sprintf("anullsrc=channel_layout=stereo:sample_rate=48000:d=%.6f[%s]", gapDuration, gapA),
			)
			concatLabels = append(concatLabels, "["+gapV+"]["+gapA+"]")
			concatCount++
		}
		videoLabel := fmt.Sprintf("pv%d", i)
		audioLabel := fmt.Sprintf("pa%d", i)
		slowIn, slowFlash, slowAudio := slowMotionFilters(part)
		if !part.IsHook && !isVictimReplayPart(part) && !isSlowMotion(part) {
			slowIn = velocityFilter(short, part.Kills, partDuration)
			if hit := impactFilter(short, part.Kills, partDuration); hit != "" {
				slowAudio = "," + hit
			}
		}
		if short.Transition == TransitionFlash {
			slowFlash = "" // The transition already flashes into every part.
		}
		if cinemaOverlap(short, i-1) > 0 {
			slowAudio += ",afade=t=in:d=0.135:curve=qsin"
		}
		holdV, holdA, _ := partHoldFilters(part, fps)
		clauses = append(clauses,
			fmt.Sprintf("[%d:v]%s%s%s%s,trim=end_frame=%d,setpts=PTS-STARTPTS%s[%s]", i, world, slowIn, VideoFilter(partShort), slowFlash, partFrames, holdV, videoLabel),
			fmt.Sprintf("[%d:a]aformat=channel_layouts=stereo,aresample=48000%s,atrim=duration=%.6f,asetpts=PTS-STARTPTS,apad=whole_dur=%.6f%s[%s]", i, slowAudio, partDuration, partDuration, holdA, audioLabel),
		)
		if voice := voiceMixFilter(short, i, part, audioLabel, partDuration); voice != "" {
			clauses = append(clauses, voice)
			audioLabel = fmt.Sprintf("pav%d", i)
		}
		concatLabels = append(concatLabels, "["+videoLabel+"]["+audioLabel+"]")
		concatCount++
	}
	dings := bellDingMix{in: "gameraw", out: "gamea", rings: spriteRingSeconds(short.Effects, shortSubscribeSource)}.clauses()
	gameOut := "gamea"
	if len(dings) > 0 {
		gameOut = "gameraw"
	}
	bridges := cinemaBridges(short, gameOut)
	if len(bridges) > 0 {
		gameOut = "cinemadry"
	}
	clauses = append(clauses, fmt.Sprintf("%sconcat=n=%d:v=1:a=1[catv][%s]", strings.Join(concatLabels, ""), concatCount, gameOut))
	clauses = append(clauses, bridges...)
	clauses = append(clauses, dings...)
	imageInputStart := len(short.Parts)
	if short.MusicPath != "" {
		imageInputStart++
	}
	imageInputStart += len(short.VoiceTracks)
	clauses = appendCompilationProgramVideo(clauses, short, "catv", imageInputStart)
	bed := "[gamea]"
	if short.MusicPath != "" {
		bed = fmt.Sprintf("[%d:a]%svolume=%.2f[music];%s;", len(short.Parts), phonkMusicFilter(short), musicMixVolume(short), musicGameVolumeFilter(short)) + musicBed
	}
	clauses = append(clauses, shortAudioOutput(short, bed, imageInputStart+len(imageEffects(short.Effects))))
	return strings.Join(clauses, ";")
}

type compilationSlot struct{ gapFrames, startFrame, frames, holdFrames int }

func compilationLayout(short ShortEdit) []compilationSlot {
	fps := outputFPS(short)
	cursor := 0
	slots := make([]compilationSlot, len(short.Parts))
	for i, part := range short.Parts {
		gap := int(math.Round(part.GapBeforeSeconds * float64(fps)))
		if part.TimelineStartSeconds > 0 {
			gap = max(0, int(math.Round(part.TimelineStartSeconds*float64(fps)))-cursor)
		}
		_, _, hold := partHoldFilters(part, fps)
		frames := max(1, int(math.Round(compilationPartDuration(short, part)*float64(fps))))
		slots[i] = compilationSlot{gapFrames: gap, startFrame: cursor + gap, frames: frames, holdFrames: hold}
		cursor += gap + frames + hold
	}
	return slots
}

func partHoldFilters(part ShortPart, fps int) (string, string, int) {
	frames := int(math.Round(part.HoldAfterSeconds * float64(fps)))
	if frames <= 0 {
		return "", "", 0
	}
	return fmt.Sprintf(",tpad=stop_mode=clone:stop=%d", frames), fmt.Sprintf(",apad=pad_dur=%.6f", float64(frames)/float64(fps)), frames
}

func compilationPartDuration(short ShortEdit, part ShortPart) float64 {
	fps := outputFPS(short)
	tickrate := short.Tickrate
	if tickrate <= 0 {
		tickrate = short.VoiceTickrate
	}
	mediaSeconds := part.DurationSeconds
	if sync := partSyncDuration(part, tickrate); sync > 0 {
		mediaSeconds = sync
	}
	partFrames := max(1, int(math.Round(mediaSeconds*float64(fps))))
	return float64(partFrames) / float64(fps)
}

func appendCompilationProgramVideo(clauses []string, short ShortEdit, catLabel string, imageInputStart int) []string {
	images := imageEffects(short.Effects)
	killfeeds := killfeedEffects(short.Effects)
	if len(images) == 0 && len(killfeeds) == 0 && !short.CoverFirstFrame {
		return append(clauses, fmt.Sprintf("[%s]%s[v]", catLabel, compilationPostConcatFilter(short)))
	}
	clauses = append(clauses, fmt.Sprintf("[%s]%s[vbase]", catLabel, compilationPostConcatFilter(short)))
	current := "vbase"
	if dim, dimOut, ok := fullDemoOutroDimClauses(short, current, "vdim"); ok {
		clauses = append(clauses, dim...)
		current = dimOut
	}
	for i, effect := range killfeeds {
		partIndex, sampleSeconds := killfeedSamplePart(&short, effect)
		if partIndex < 0 {
			partIndex = 0
		}
		killfeedLabel := fmt.Sprintf("kf%d", i)
		next := fmt.Sprintf("vkf%d", i)
		clauses = append(clauses,
			fmt.Sprintf("[%d:v]%s[%s]", partIndex, killfeedCropFilter(effect, short, sampleSeconds), killfeedLabel),
			fmt.Sprintf("[%s][%s]overlay=x=%s:y=%s:format=yuv420:enable='%s'[%s]",
				current,
				killfeedLabel,
				effectPosition(effect.X, "W-w-18"),
				effectPosition(effect.Y, "438"),
				betweenExpression(effect.StartSeconds, effect.EndSeconds),
				next,
			),
		)
		current = next
	}
	if len(images) > 0 {
		clauses = appendImageOverlayClauses(clauses, current, imageInputStart, images, short, "vimages")
		current = "vimages"
	}
	radar, current := radarClauses(short, current)
	clauses = append(clauses, radar...)
	coverClauses, coverOut := coverFirstFrameClauses(short, current)
	clauses = append(clauses, coverClauses...)
	return append(clauses, fmt.Sprintf("[%s]format=yuv420p[v]", coverOut))
}

// compilationPostConcatFilter builds the video filter applied to [catv],
// the concatenated program feed. Every part already ran through
// VideoFilter(partShort) using the short-level dimensions/fps/preset
// (partShort only strips Effects and Parts, see CompilationFilter), so
// scale/crop/setsar/fps/temporal-smoothing already sit on every frame
// reaching [catv]; re-running that whole chain here would just repeat the
// same per-frame work for no visible change.
//
// The one exception is an active zoom effect: it drives the scale height by
// timeline position (zoomHeightExpression), and that dynamic scale can only
// be computed once the compiled short's effect timing is known — a part
// filtered alone (Effects stripped) has no such timing. So a zoom effect
// keeps the full VideoFilter chain here, crop/setsar/fps included, since the
// scaled frame size changes with it.
func compilationPostConcatFilter(short ShortEdit) string {
	_, height := outputDimensions(short)
	if zoomHeightExpression(short.Effects, height) != "" {
		return VideoFilter(short)
	}
	filters := appendEffectFilters([]string{}, short, false)
	filters = appendFullDemoFadeFromBlack(filters, short, true)
	filters = append(filters, "format=yuv420p")
	return strings.Join(filters, ",")
}

// compilationPartIndexAt finds the part whose compiled-timeline window covers
// the killfeed effect, so the overlay crops death notices from the source
// footage that is actually on screen. Falls back to the last part started
// before the effect (effects can outlive their segment into a gap).
func compilationPartIndexAt(parts []ShortPart, effect Effect) int {
	at := effect.AtSeconds
	if at == 0 {
		at = effect.StartSeconds
	}
	index := 0
	for i, part := range parts {
		if part.TimelineStartSeconds > at {
			break
		}
		index = i
	}
	return index
}

// killfeedCropFilter crops the killfeed region from the probed
// source frame and freezes it for the whole compiled timeline. The notice
// background is translucent, so playing it live would carry moving source
// footage inside the overlay; a frozen frame reads as a static badge.
func killfeedCropFilter(effect Effect, short ShortEdit, sampleSeconds float64) string {
	cropWidth := effect.CropWidth
	if cropWidth == 0 {
		cropWidth = 360
	}
	cropHeight := effect.CropHeight
	if cropHeight == 0 {
		cropHeight = 110
	}
	filters := []string{
		// trim first: only the sampled frame needs to survive scale/crop/lanczos
		// below, so trimming before those per-frame filters skips re-scaling
		// every discarded frame from t=0 to the sample point.
		fmt.Sprintf("trim=start=%.3f:duration=0.050", sampleSeconds),
		scaleFilter("1080", short),
		fmt.Sprintf("crop=%d:%d:%d:%d", cropWidth, cropHeight, effect.CropX, effect.CropY),
		sourceCropScaleFilter(effect),
		"loop=loop=-1:size=1:start=0",
		fmt.Sprintf("setpts=N/%d/TB", outputFPS(short)),
	}
	if short.DurationSeconds > 0 {
		filters = append(filters, fmt.Sprintf("trim=duration=%.3f", short.DurationSeconds))
	}
	filters = append(filters, gradeFilters(short.Effects, short.DurationSeconds)...)
	// The notice background is translucent, so the frozen frame still bakes
	// in source-world pixels. Crushing the shadows flattens them into a
	// uniform dark backing while the bright text and icons stay untouched.
	filters = append(filters, "curves=all='0/0 0.35/0.08 1/1'")
	filters = append(filters, "format=rgba")
	filters = append(filters, overlayFadeFilters(effect)...)
	return strings.Join(filters, ",")
}

func videoCRFForCommand(crf int) int {
	if crf <= 0 {
		return DefaultVideoCRF
	}
	return crf
}

func videoPresetForCommand(preset string) string {
	preset = strings.ToLower(strings.TrimSpace(preset))
	if preset == "" {
		return DefaultVideoPreset
	}
	return preset
}

func BuildCoverFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	width, height := outputDimensions(short)
	filter := fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=increase,crop=%d:%d,setsar=1", width, height, width, height)
	if short.HQFilters && short.FullDemo == nil {
		filter = fmt.Sprintf("thumbnail=30,scale=%d:%d:force_original_aspect_ratio=increase:flags=%s,crop=%d:%d,setsar=1", width, height, hqScaleFlags(short), width, height)
	}
	seek := fmt.Sprintf("%.3f", short.CoverTimeSeconds)
	if short.FullDemo != nil {
		// Rounding a frame timestamp up to milliseconds can select the next
		// frame (a bumper). Keep the approved gameplay frame at microsecond
		// resolution, rounding down so FFmpeg cannot cross that boundary.
		seek = fmt.Sprintf("%.6f", math.Floor(short.CoverTimeSeconds*1e6)/1e6)
	}
	if end, ok := openingCardWindow(short); ok && openingPlayerCard(short) != "" && short.CoverTimeSeconds < end {
		// The frame comes after the opening card, so the cover never catches it.
		seek = fmt.Sprintf("%.3f", end)
	}
	if card := coverPlayerCard(short); card != "" {
		// The cover card lies over the cover frame, so the thumbnail keeps the play behind it.
		return []string{
			ffmpegPath, "-y", "-v", "error", "-ss", seek, "-i", short.Output, "-i", card, "-frames:v", "1",
			"-filter_complex", fmt.Sprintf("[0:v]%s[frame];[1:v]format=rgba,scale=%d:%d[card];[frame][card]overlay=0:0:format=auto", filter, width, height),
			"-q:v", "2", short.CoverPath,
		}
	}
	return []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-ss", seek,
		"-i", short.Output,
		"-frames:v", "1",
		"-vf", filter,
		"-q:v", "2",
		short.CoverPath,
	}
}

func BuildCoverSheetFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	tileW, tileH := 360, 640
	if isLandscapeOutput(short) {
		tileW, tileH = 640, 360
	}
	selection := ""
	if short.FullDemo != nil {
		for _, item := range short.FullDemo.Effective.Timeline {
			if item.Role == "bumper" {
				selection += fmt.Sprintf("select='not(between(n,%d,%d))',", item.StartFrame, item.EndFrame-1)
			}
		}
	}
	return []string{
		ffmpegPath,
		"-y",
		"-v", "error",
		"-i", short.Output,
		"-frames:v", "1",
		"-vf", selection + fmt.Sprintf("fps=2,scale=%d:%d:force_original_aspect_ratio=increase:flags=%s,crop=%d:%d,setsar=1,tile=3x3", tileW, tileH, hqScaleFlags(short), tileW, tileH),
		"-q:v", "3",
		short.CoverSheetPath,
	}
}

func qualityCheckFilters(short ShortEdit) []string {
	filters := []string{"blackdetect=d=0.40:pix_th=0.10", "freezedetect=n=-60dB:d=1"}
	if !presetUsesFullFrame(short.Preset) {
		filters = append(filters, "cropdetect=24:16:0")
	}
	return filters
}

func BuildQualityCheckFFmpegCommand(ffmpegPath string, short ShortEdit) []string {
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	return shortDeliveryCommand(ffmpegPath, short.Output, qualityCheckFilters(short))
}

func shortDeliveryCommand(ffmpeg, input string, filters []string) []string {
	command := []string{
		ffmpeg, "-hide_banner", "-nostats", "-v", "info", "-xerror", "-i", input,
		"-map", "0:v:0", "-map", "0:a:0?", "-fps_mode", "passthrough",
	}
	if len(filters) > 0 {
		command = append(command, "-vf", strings.Join(filters, ","))
	}
	return append(command, "-f", "null", "-")
}

func runFFmpegOutput(ctx context.Context, command []string, label string) (string, error) {
	if len(command) == 0 || command[0] == "" {
		return "", fmt.Errorf("ffmpeg command is empty")
	}
	if label == "" {
		label = "command"
	}
	command, cleanup, err := commandWithFilterComplexScript(command)
	if err != nil {
		return "", err
	}
	defer cleanup()
	// #nosec G204 -- commands are generated by this package as argument slices, not shell strings.
	cmd := exec.CommandContext(ctx, command[0], command[1:]...)
	var out diagnosticCommandBuffer
	cmd.Stdout, cmd.Stderr = &out, &out
	err = runDiagnosticFFmpeg(ctx, cmd, label)
	output := out.String()
	if err != nil {
		msg := strings.TrimSpace(output)
		if msg != "" {
			return output, fmt.Errorf("ffmpeg %s: %w: %s", label, err, msg)
		}
		return output, fmt.Errorf("ffmpeg %s: %w", label, err)
	}
	return output, nil
}

func voiceInputStart(short ShortEdit) int {
	n := max(1, len(short.Parts))
	if short.MusicPath != "" {
		n++
	}
	return n
}

func captureTicks(part ShortPart) (start, end int) {
	start, end = part.TickStart, part.TickEnd
	if part.CaptureTickStart > 0 {
		start = part.CaptureTickStart
	}
	if part.CaptureTickEnd > 0 {
		end = part.CaptureTickEnd
	}
	return start, end
}

func partSyncDuration(part ShortPart, tickrate int) float64 {
	videoDur := part.DurationSeconds
	start, end := captureTicks(part)
	if tickrate <= 0 || end <= start {
		return videoDur
	}
	tickDur := float64(end-start) / float64(tickrate)
	if videoDur <= 0 {
		return tickDur
	}
	if videoDur < tickDur {
		return videoDur
	}
	return tickDur
}

func voiceMixWindow(part ShortPart, tickrate int, partDuration float64) (start, end float64) {
	if tickrate <= 0 {
		return 0, 0
	}
	startTick, endTick := captureTicks(part)
	start = float64(startTick) / float64(tickrate)
	if partDuration > 0 {
		end = start + partDuration
	} else {
		end = float64(endTick) / float64(tickrate)
	}
	if end <= start {
		return 0, 0
	}
	return start, end
}

func voiceMixFilter(short ShortEdit, partIdx int, part ShortPart, gameLabel string, partDuration float64) string {
	start, end := voiceMixWindow(part, short.VoiceTickrate, partDuration)
	if len(short.VoiceTracks) == 0 || short.VoiceTickrate <= 0 || end <= start || isSlowMotion(part) || isVictimReplayPart(part) || part.IsHook {
		return ""
	}
	base := voiceInputStart(short)
	var clauses []string
	var labels []string
	voiceVol := "0.85"
	if short.VoiceVolume != nil {
		voiceVol = fmt.Sprintf("%.2f", voiceMixVolume(short))
	}
	for i := range short.VoiceTracks {
		lab := fmt.Sprintf("vt%d_%d", partIdx, i)
		clauses = append(clauses, fmt.Sprintf(
			"[%d:a]atrim=start=%.6f:end=%.6f,asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo,aresample=48000,volume=%s[%s]",
			base+i, start, end, voiceVol, lab,
		))
		labels = append(labels, "["+lab+"]")
	}
	voiceLab := fmt.Sprintf("vmix%d", partIdx)
	if len(labels) == 1 {
		clauses = append(clauses, fmt.Sprintf("%sanull[%s]", labels[0], voiceLab))
	} else {
		clauses = append(clauses, fmt.Sprintf("%samix=inputs=%d:duration=longest:dropout_transition=0:normalize=0[%s]", strings.Join(labels, ""), len(labels), voiceLab))
	}
	mixGame := gameLabel
	if short.MusicPath != "" && short.GameVolume != nil {
		ducked := fmt.Sprintf("pag%d", partIdx)
		clauses = append(clauses, fmt.Sprintf("[%s]volume=%.2f[%s]", gameLabel, *short.GameVolume, ducked))
		mixGame = ducked
	}
	clauses = append(clauses, fmt.Sprintf("[%s][%s]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[pav%d]", mixGame, voiceLab, partIdx))
	return strings.Join(clauses, ";")
}

func commandWithFilterComplexScript(command []string) ([]string, func(), error) {
	for i := 0; i < len(command)-1; i++ {
		if command[i] != "-filter_complex" || len(command[i+1]) <= filterComplexScriptThreshold {
			continue
		}
		f, err := os.CreateTemp("", "zv-filter-complex-*.txt")
		if err != nil {
			return nil, func() {}, fmt.Errorf("creating filter_complex script: %w", err)
		}
		path := f.Name()
		if _, err := f.WriteString(command[i+1]); err != nil {
			_ = f.Close()
			_ = os.Remove(path)
			return nil, func() {}, fmt.Errorf("writing filter_complex script: %w", err)
		}
		if err := f.Close(); err != nil {
			_ = os.Remove(path)
			return nil, func() {}, fmt.Errorf("closing filter_complex script: %w", err)
		}

		next := append([]string(nil), command...)
		next[i] = "-filter_complex_script"
		next[i+1] = path
		return next, func() { _ = os.Remove(path) }, nil
	}
	return command, func() {}, nil
}
