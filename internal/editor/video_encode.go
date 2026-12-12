package editor

import (
	"fmt"
	"strings"

	"github.com/rechedev9/cliphub/internal/videoencode"
)

func validateVideoEncoder(encoder string) error {
	switch strings.TrimSpace(encoder) {
	case "", VideoEncoderNVENC, VideoEncoderAMF:
		return nil
	default:
		return fmt.Errorf("unsupported video encoder %q (supported: %q, %q or libx264 default)", encoder, VideoEncoderNVENC, VideoEncoderAMF)
	}
}

func appendVideoEncodeArgs(command []string, short ShortEdit) []string {
	return videoencode.AppendH264(command, short.VideoEncoder, videoPresetForCommand(short.VideoPreset), videoCRFForCommand(short.VideoCRF))
}
