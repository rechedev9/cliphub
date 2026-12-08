package tuiclient

import (
	"context"
	"io"
	"net/http"
	"net/url"
)

type CompileVideoSegment struct {
	JobID   string `json:"job_id"`
	Variant string `json:"variant"`
	Name    string `json:"name,omitempty"`
	Title   string `json:"title,omitempty"`
}

type CompileVideosRequest struct {
	Title    string                `json:"title,omitempty"`
	Segments []CompileVideoSegment `json:"segments"`
}

type CompileVideosResponse struct {
	VideoID         string  `json:"video_id"`
	DownloadURL     string  `json:"download_url"`
	Bytes           int64   `json:"bytes"`
	Segments        int     `json:"segments"`
	DurationSeconds float64 `json:"duration_seconds"`
}

func (c *Client) CompileVideos(ctx context.Context, req CompileVideosRequest) (CompileVideosResponse, error) {
	var out CompileVideosResponse
	err := c.doJSON(ctx, http.MethodPost, "/api/videos/compile", req, &out)
	return out, err
}

func (c *Client) CompiledVideoFile(ctx context.Context, videoID string, dst io.Writer) error {
	_, err := c.stream(ctx, "/api/videos/compiled/"+url.PathEscape(videoID), dst)
	return err
}
