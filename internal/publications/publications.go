package publications

import (
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"
)

const (
	PlatformYouTube = "youtube"
	StatusDraft     = "draft"
	StatusPublished = "published"
)

var (
	ErrNotFound         = errors.New("publication not found")
	ErrInvalidURL       = errors.New("la URL no corresponde a un vídeo válido de YouTube")
	ErrURLRequired      = errors.New("indica la URL de YouTube para marcar el vídeo como publicado")
	ErrTargetRequired   = errors.New("job_id y variant son obligatorios")
	ErrInvalidStatus    = errors.New("estado de publicación no válido")
	ErrInvalidPlatform  = errors.New("plataforma de publicación no válida")
	youtubeVideoIDRegex = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)
)

type Publication struct {
	ID                string     `json:"id"`
	JobID             string     `json:"job_id"`
	Variant           string     `json:"variant"`
	Revision          string     `json:"revision"`
	SegmentID         string     `json:"segment_id,omitempty"`
	Platform          string     `json:"platform"`
	RemoteID          string     `json:"remote_id,omitempty"`
	URL               string     `json:"url,omitempty"`
	Title             string     `json:"title"`
	Description       string     `json:"description"`
	Tags              []string   `json:"tags"`
	PublishedAt       *time.Time `json:"published_at,omitempty"`
	Status            string     `json:"status"`
	ViewCount         *int64     `json:"view_count,omitempty"`
	LikeCount         *int64     `json:"like_count,omitempty"`
	CommentCount      *int64     `json:"comment_count,omitempty"`
	AvgViewPercentage *float64   `json:"avg_view_percentage,omitempty"`
	StatsUpdatedAt    *time.Time `json:"stats_updated_at,omitempty"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

type Filter struct {
	JobID     string
	Variant   string
	Revision  string
	SegmentID string
	Status    string
}

type Stats struct {
	ViewCount         int64
	LikeCount         int64
	CommentCount      int64
	AvgViewPercentage *float64
	StatsUpdatedAt    time.Time
}

func (p Publication) Copy() Publication {
	out := p
	out.Tags = slices.Clone(p.Tags)
	if out.Tags == nil {
		out.Tags = []string{}
	}
	out.PublishedAt = cloneTimePtr(p.PublishedAt)
	out.StatsUpdatedAt = cloneTimePtr(p.StatsUpdatedAt)
	out.ViewCount = cloneInt64Ptr(p.ViewCount)
	out.LikeCount = cloneInt64Ptr(p.LikeCount)
	out.CommentCount = cloneInt64Ptr(p.CommentCount)
	out.AvgViewPercentage = cloneFloat64Ptr(p.AvgViewPercentage)
	return out
}

func (p Publication) Clean() (Publication, error) {
	out := p.Copy()
	out.ID = strings.TrimSpace(out.ID)
	out.JobID = strings.TrimSpace(out.JobID)
	out.Variant = strings.TrimSpace(out.Variant)
	out.Revision = strings.TrimSpace(out.Revision)
	out.SegmentID = strings.TrimSpace(out.SegmentID)
	out.Platform = strings.ToLower(strings.TrimSpace(out.Platform))
	if out.Platform == "" {
		out.Platform = PlatformYouTube
	}
	if out.Platform != PlatformYouTube {
		return Publication{}, ErrInvalidPlatform
	}
	out.Status = strings.ToLower(strings.TrimSpace(out.Status))
	if out.Status == "" {
		if strings.TrimSpace(out.URL) != "" {
			out.Status = StatusPublished
		} else {
			out.Status = StatusDraft
		}
	}
	if out.Status != StatusDraft && out.Status != StatusPublished {
		return Publication{}, ErrInvalidStatus
	}
	if out.JobID == "" || out.Variant == "" {
		return Publication{}, ErrTargetRequired
	}
	out.Title = strings.TrimSpace(out.Title)
	out.Description = strings.TrimSpace(out.Description)
	out.Tags = cleanTags(out.Tags)
	rawURL := strings.TrimSpace(out.URL)
	if rawURL != "" {
		videoID, err := ExtractYouTubeVideoID(rawURL)
		if err != nil {
			return Publication{}, err
		}
		out.RemoteID = videoID
		out.URL = CanonicalYouTubeURL(videoID)
	} else {
		out.RemoteID = ""
		out.URL = ""
		if out.Status == StatusPublished {
			return Publication{}, ErrURLRequired
		}
	}
	return out, nil
}

func ExtractYouTubeVideoID(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", ErrInvalidURL
	}
	if !strings.Contains(trimmed, "://") {
		trimmed = "https://" + trimmed
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return "", ErrInvalidURL
	}
	host := strings.ToLower(parsed.Hostname())
	var id string
	switch host {
	case "youtu.be":
		parts := splitPathSegments(parsed.Path)
		if len(parts) == 1 {
			id = parts[0]
		}
	case "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com":
		parts := splitPathSegments(parsed.Path)
		switch {
		case len(parts) == 1 && parts[0] == "watch":
			id = parsed.Query().Get("v")
		case len(parts) >= 2 && (parts[0] == "shorts" || parts[0] == "embed" || parts[0] == "live" || parts[0] == "v"):
			id = parts[1]
		}
	default:
		return "", ErrInvalidURL
	}
	if !youtubeVideoIDRegex.MatchString(id) {
		return "", ErrInvalidURL
	}
	return id, nil
}

func CanonicalYouTubeURL(videoID string) string {
	return "https://www.youtube.com/watch?v=" + videoID
}

func splitPathSegments(p string) []string {
	raw := strings.Split(strings.Trim(p, "/"), "/")
	out := make([]string, 0, len(raw))
	for _, seg := range raw {
		if seg != "" {
			out = append(out, seg)
		}
	}
	return out
}

func cleanTags(tags []string) []string {
	out := make([]string, 0, len(tags))
	seen := make(map[string]struct{}, len(tags))
	for _, tag := range tags {
		trimmed := strings.TrimSpace(tag)
		if trimmed == "" {
			continue
		}
		key := strings.ToLower(trimmed)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, trimmed)
	}
	return out
}

func cloneTimePtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := t.UTC().Truncate(time.Millisecond)
	return &v
}

func cloneInt64Ptr(v *int64) *int64 {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}

func cloneFloat64Ptr(v *float64) *float64 {
	if v == nil {
		return nil
	}
	c := *v
	return &c
}
