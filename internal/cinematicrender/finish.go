package cinematicrender

import (
	"fmt"
	"math"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/ffmpegfilter"
	"github.com/rechedev9/cliphub/internal/videoencode"
)

const (
	gameLoudness    = "loudnorm=I=-17:TP=-2:LRA=11"
	musicLoudness   = "loudnorm=I=-20:TP=-2:LRA=11"
	duckPart        = 0.27
	duckLead        = 0.07
	duckTail        = 0.25
	punchFrames     = 12
	shakeFrames     = 10
	splitFrames     = 6
	flashFrames     = 4
	previewWidth    = 960
	previewHeight   = 540
	deliveryCRF     = 20
	deliveryEncoder = "medium"
)

type window struct {
	first int
	end   int
}

type finishing struct {
	list    string
	music   string
	ass     string
	fonts   string
	encoder string
	out     string
	frames  window
	offset  int
	preview bool
}

func strength(intensity cinematic.Intensity) float64 {
	switch intensity {
	case cinematic.IntensitySoft:
		return 0.6
	case cinematic.IntensityStrong:
		return 1.5
	default:
		return 1
	}
}

func decay(accents []int, frames int, clock string) string {
	terms := []string{}
	for _, at := range accents {
		terms = append(terms, fmt.Sprintf("between(%s,%d,%d)*(1-(%s-%d)/%d)", clock, at, at+frames-1, clock, at, frames))
	}
	return strings.Join(terms, "+")
}

func during(accents []int, frames int) string {
	terms := []string{}
	for _, at := range accents {
		terms = append(terms, fmt.Sprintf("between(n,%d,%d)", at, at+frames-1))
	}
	return strings.Join(terms, "+")
}

func videoFilters(plan cinematic.Plan, f finishing) []string {
	k := strength(plan.Options.Intensity)
	accents := []int{}
	for _, accent := range plan.Accents {
		accents = append(accents, accent.Frame-f.offset)
	}
	filters := []string{
		fmt.Sprintf("eq=contrast=%s:saturation=%s:gamma=%s", number(1+0.03*k), number(1+0.10*k), number(1+0.05*k)),
		fmt.Sprintf("vignette=angle=%s", number(math.Pi/8*k)),
	}
	if len(accents) > 0 {
		shake := decay(accents, shakeFrames, "on")
		filters = append(filters,
			fmt.Sprintf("zoompan=z='%s+%s*(%s)':x='iw/2-iw/zoom/2+%s*sin(on*2.4)*(%s)':y='ih/2-ih/zoom/2+%s*cos(on*3.1)*(%s)':d=1:s=%dx%d:fps=%d",
				number(1+0.012*k), number(0.05*k), decay(accents, punchFrames, "on"), number(7*k), shake, number(5*k), shake, width, height, cinematic.OutputFPS),
			fmt.Sprintf("rgbashift=rh=%d:bh=-%d:enable='%s'", int(math.Round(6*k)), int(math.Round(6*k)), during(accents, splitFrames)),
			fmt.Sprintf("eq=brightness=%s:enable='%s'", number(0.12*k), during(accents, flashFrames)),
		)
	}
	filters = append(filters, fmt.Sprintf("noise=alls=%d:allf=t:all_seed=7", int(math.Round(5*k))))
	if f.ass != "" {
		filters = append(filters, fmt.Sprintf("subtitles=filename=%s:fontsdir=%s", ffmpegfilter.Path(f.ass), ffmpegfilter.Path(f.fonts)))
	}
	filters = append(filters, fmt.Sprintf("trim=start_frame=%d:end_frame=%d", f.frames.first-f.offset, f.frames.end-f.offset), "setpts=PTS-STARTPTS")
	if f.preview {
		filters = append(filters, fmt.Sprintf("scale=%d:%d", previewWidth, previewHeight))
	}
	return append(filters, "format=yuv420p")
}

func musicFilters(plan cinematic.Plan) string {
	seconds := func(frame int) float64 { return float64(frame) / cinematic.OutputFPS }
	resample := "aresample=" + strconv.Itoa(sampleRate)
	source := "[1:a]" + resample + ",aformat=channel_layouts=stereo"
	if loop := plan.Music.LoopSeconds; loop > 0 {
		source += fmt.Sprintf(",atrim=start=%s:end=%s,asetpts=PTS-STARTPTS,aloop=loop=-1:size=%d", number(plan.Music.StartSeconds), number(plan.Music.StartSeconds+loop), int(math.Round(loop*sampleRate)))
	} else {
		source += fmt.Sprintf(",atrim=start=%s,asetpts=PTS-STARTPTS", number(plan.Music.StartSeconds))
	}
	source += fmt.Sprintf(",%s,%s,apad,atrim=end=%s", musicLoudness, resample, number(seconds(plan.TotalFrames)))
	ducks := []string{}
	for _, accent := range plan.Accents {
		ducks = append(ducks, fmt.Sprintf("between(t,%s,%s)", number(seconds(accent.Frame)-duckLead), number(seconds(accent.Frame)+duckTail)))
	}
	sink := "0"
	if len(plan.Accents) > 0 {
		last := seconds(plan.Accents[len(plan.Accents)-1].Frame)
		sink = fmt.Sprintf("between(t,%s,%s)", number(last-60/plan.BPM), number(last))
	}
	return strings.Join([]string{
		source + ",asplit=2[clean][deep]",
		fmt.Sprintf("[clean]volume='(1-(%s))*(1-%s*min(1,%s))':eval=frame[high]", sink, number(duckPart), strings.Join(append(ducks, "0"), "+")),
		fmt.Sprintf("[deep]lowpass=f=300,volume='%s':eval=frame[low]", sink),
		"[high][low]amix=inputs=2:normalize=0[music]",
	}, ";")
}

func finishArgs(plan cinematic.Plan, f finishing) []string {
	args := []string{"-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", f.list}
	start := float64(f.frames.first-f.offset) / cinematic.OutputFPS
	end := float64(f.frames.end-f.offset) / cinematic.OutputFPS
	graph := []string{"[0:v]" + strings.Join(videoFilters(plan, f), ",") + "[v]"}
	audio := fmt.Sprintf("[0:a]%s,aresample=%d[game]", gameLoudness, sampleRate)
	mix := "[game]anull"
	if f.music != "" && plan.Music != nil {
		args = append(args, "-i", f.music)
		whole := musicFilters(plan)
		if f.offset > 0 {
			whole = strings.Replace(whole, "[high][low]amix=inputs=2:normalize=0[music]", fmt.Sprintf("[high][low]amix=inputs=2:normalize=0,atrim=start=%s,asetpts=PTS-STARTPTS[music]", number(float64(f.offset)/cinematic.OutputFPS)), 1)
		}
		graph = append(graph, whole)
		mix = "[game][music]amix=inputs=2:normalize=0:duration=first"
	}
	graph = append(graph, audio, fmt.Sprintf("%s,alimiter=limit=0.84:level=false:latency=true,atrim=start=%s:end=%s,asetpts=PTS-STARTPTS[a]", mix, number(start), number(end)))
	args = append(args, "-filter_complex", strings.Join(graph, ";"), "-map", "[v]", "-map", "[a]", "-r", strconv.Itoa(cinematic.OutputFPS))
	args = videoencode.AppendH264(args, f.encoder, deliveryEncoder, deliveryCRF)
	return append(args, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", f.out)
}
