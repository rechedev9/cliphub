package editor

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"math"
	"path/filepath"

	"github.com/rechedev9/cliphub/internal/mediaassets"
	"github.com/rechedev9/cliphub/internal/recapplan"
)

type FullDemoPrevious struct {
	Path             string               `json:"path,omitempty"`
	SHA256           string               `json:"sha256,omitempty"`
	VideoFingerprint string               `json:"video_fingerprint,omitempty"`
	Tracks           []FullDemoTrackLevel `json:"tracks,omitempty"`
	VideoMS          int64                `json:"video_ms,omitempty"`
	AudioMS          int64                `json:"audio_ms,omitempty"`
}

func (p *FullDemoPrevious) reusableVideo(ctx context.Context, key string) bool {
	if p == nil || !filepath.IsAbs(p.Path) || !recapplan.ValidHash(key) || key != p.VideoFingerprint || !recapplan.ValidHash(p.SHA256) {
		return false
	}
	hash, err := mediaassets.FileDigest(ctx, p.Path, 64<<30)
	return err == nil && hash == p.SHA256
}

func (p *FullDemoPrevious) voiceMeasurement(voice FullDemoLocalVoice, filter string) *LoudnessMeasurement {
	if p == nil || !recapplan.ValidHash(voice.SHA256) {
		return nil
	}
	for _, level := range p.Tracks {
		if level.Role != "team-voice" || level.SourceSHA256 != voice.SHA256 || level.ReferenceFilter != filter {
			continue
		}
		m := level.Measurement
		if m.Status == "silent" {
			return &m
		}
		if m.Status != "measured" {
			return nil
		}
		for _, v := range []*float64{m.IntegratedLUFS, m.TruePeakDBTP, m.LRA, m.Threshold, m.Offset} {
			if v == nil || math.IsInf(*v, 0) || math.IsNaN(*v) {
				return nil
			}
		}
		return &m
	}
	return nil
}

func fullDemoVideoFingerprint(ctx context.Context, s ShortEdit) string {
	r, e := s.fullDemo, s.FullDemo
	if r == nil || e == nil || !fullDemoItemOverlayEligible(s) || len(r.cameras) > 0 || r.radar != nil || fullDemoCUDAEnabled(s) {
		return ""
	}
	d := e.Effective
	d.PlanID, d.PlanHash, d.Revision = "", "", 0
	d.Options.Audio = recapplan.AudioOptions{}
	h := sha256.New()
	enc := json.NewEncoder(h)
	for _, v := range []any{"video-v1", d, e.CaptureTailPads, e.BumperPads, e.Transitions, e.HUD, r.execution.Subtitles, s.CoverFirstFrame, s.CoverTimeSeconds, appendVideoEncodeArgs(nil, s)} {
		if enc.Encode(v) != nil {
			return ""
		}
	}
	hashes := make(map[string]string)
	for _, a := range r.recording.Artifacts {
		if a.Role == "segment" && a.Type == "video" {
			if _, exists := hashes[a.SegmentID]; exists {
				return ""
			}
			hashes[a.SegmentID] = a.ContentSHA256
		}
	}
	if len(s.Parts) == 0 {
		return ""
	}
	for _, part := range s.Parts {
		hash := hashes[part.SegmentID]
		if !recapplan.ValidHash(hash) {
			return ""
		}
		if enc.Encode([]any{part.SegmentID, hash, part.CaptureTickStart, part.CaptureTickEnd}) != nil {
			return ""
		}
	}
	for _, effect := range s.Effects {
		hash, err := mediaassets.FileDigest(ctx, effect.Path, 128<<20)
		if err != nil {
			return ""
		}
		effect.Path = hash
		if enc.Encode(effect) != nil {
			return ""
		}
	}
	return fmt.Sprintf("%x", h.Sum(nil))
}

func (b *fullDemoBranchProgress) adjust(p *FullDemoPrevious) {
	if p != nil && p.VideoMS > 0 && p.AudioMS > 0 {
		b.videoWeight = max(.15, min(.85, float64(p.VideoMS)/(float64(p.VideoMS)+float64(p.AudioMS))))
	}
}

func recordFullDemoVideoMode(ctx context.Context, mode string) {
	if c := fullDemoTimingCollectorFrom(ctx); c != nil {
		c.mu.Lock()
		c.videoMode = mode
		c.mu.Unlock()
	}
}

func fullDemoReencodeReason(s ShortEdit) string {
	if s.CoverFirstFrame {
		return "global_cover"
	}
	for _, effect := range s.Effects {
		if effect.Type != EffectImage {
			return "global_effect"
		}
	}
	return "global_overlay"
}
