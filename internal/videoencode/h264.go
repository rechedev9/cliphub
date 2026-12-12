package videoencode

import (
	"fmt"
	"strings"

	"github.com/rechedev9/cliphub/internal/recording"
)

const nvencCQOffset = 4

func AppendH264(command []string, encoder, preset string, crf int) []string {
	switch strings.TrimSpace(encoder) {
	case recording.EncoderNVENC:
		return append(command,
			"-c:v", "h264_nvenc",
			"-preset", "p4",
			"-rc", "vbr",
			"-b:v", "0",
			"-cq", fmt.Sprintf("%d", min(crf+nvencCQOffset, 51)),
			"-pix_fmt", "yuv420p",
		)
	case recording.EncoderAMF:
		qp := fmt.Sprintf("%d", crf)
		return append(command,
			"-c:v", "h264_amf",
			"-quality", "balanced",
			"-rc", "cqp",
			"-qp_i", qp,
			"-qp_p", qp,
			"-pix_fmt", "yuv420p",
		)
	default:
		return append(command,
			"-c:v", "libx264",
			"-preset", preset,
			"-crf", fmt.Sprintf("%d", crf),
		)
	}
}
