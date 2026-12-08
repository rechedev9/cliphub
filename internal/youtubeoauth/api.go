package youtubeoauth

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/rechedev9/cliphub/internal/publications"
)

func (s *Service) FetchVideoStats(ctx context.Context, videoID string) (publications.Stats, error) {
	trimmed := strings.TrimSpace(videoID)
	if trimmed == "" {
		return publications.Stats{}, publications.ErrInvalidURL
	}
	token, err := s.validAccessToken(ctx)
	if err != nil {
		return publications.Stats{}, err
	}
	views, likes, comments, publishedDate, err := s.fetchDataAPIStats(ctx, token, trimmed)
	if err != nil {
		return publications.Stats{}, err
	}
	avgPct := s.fetchAverageViewPercentage(ctx, token, trimmed, publishedDate)
	return publications.Stats{
		ViewCount:         views,
		LikeCount:         likes,
		CommentCount:      comments,
		AvgViewPercentage: avgPct,
		StatsUpdatedAt:    s.now().UTC().Truncate(time.Millisecond),
	}, nil
}

func (s *Service) fetchDataAPIStats(ctx context.Context, token, videoID string) (int64, int64, int64, string, error) {
	endpoint := fmt.Sprintf("%s/videos?part=statistics,snippet&id=%s", s.dataAPIBase, url.QueryEscape(videoID))
	body, status, err := s.getJSONWithBearer(ctx, endpoint, token)
	if err != nil {
		return 0, 0, 0, "", err
	}
	if status < 200 || status >= 300 {
		return 0, 0, 0, "", fmt.Errorf("youtube data api returned %d", status)
	}
	var payload struct {
		Items []struct {
			Snippet struct {
				PublishedAt string `json:"publishedAt"`
			} `json:"snippet"`
			Statistics struct {
				ViewCount    string `json:"viewCount"`
				LikeCount    string `json:"likeCount"`
				CommentCount string `json:"commentCount"`
			} `json:"statistics"`
		} `json:"items"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return 0, 0, 0, "", fmt.Errorf("decode youtube video stats: %w", err)
	}
	if len(payload.Items) == 0 {
		return 0, 0, 0, "", ErrVideoNotFound
	}
	item := payload.Items[0]
	views := parseStatInt64(item.Statistics.ViewCount)
	likes := parseStatInt64(item.Statistics.LikeCount)
	comments := parseStatInt64(item.Statistics.CommentCount)
	publishedDate := ""
	if parsed, err := time.Parse(time.RFC3339, item.Snippet.PublishedAt); err == nil {
		publishedDate = parsed.UTC().Format(time.DateOnly)
	}
	return views, likes, comments, publishedDate, nil
}

func (s *Service) fetchAverageViewPercentage(ctx context.Context, token, videoID, startDate string) *float64 {
	if startDate == "" {
		startDate = "2005-01-01"
	}
	endDate := s.now().UTC().Format(time.DateOnly)
	q := url.Values{}
	q.Set("ids", "channel==MINE")
	q.Set("startDate", startDate)
	q.Set("endDate", endDate)
	q.Set("metrics", "averageViewPercentage")
	q.Set("filters", "video=="+videoID)
	endpoint := s.analyticsAPIBase + "/reports?" + q.Encode()

	body, status, err := s.getJSONWithBearer(ctx, endpoint, token)
	if err != nil || status < 200 || status >= 300 {
		return nil
	}
	var payload struct {
		Rows [][]any `json:"rows"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.Rows) == 0 || len(payload.Rows[0]) == 0 {
		return nil
	}
	val, ok := payload.Rows[0][0].(float64)
	if !ok {
		return nil
	}
	return &val
}

func (s *Service) fetchChannelInfo(ctx context.Context, token string) (string, string) {
	endpoint := s.dataAPIBase + "/channels?part=snippet&mine=true"
	body, status, err := s.getJSONWithBearer(ctx, endpoint, token)
	if err != nil || status < 200 || status >= 300 {
		return "", ""
	}
	var payload struct {
		Items []struct {
			ID      string `json:"id"`
			Snippet struct {
				Title string `json:"title"`
			} `json:"snippet"`
		} `json:"items"`
	}
	if err := json.Unmarshal(body, &payload); err != nil || len(payload.Items) == 0 {
		return "", ""
	}
	return strings.TrimSpace(payload.Items[0].ID), strings.TrimSpace(payload.Items[0].Snippet.Title)
}

func (s *Service) getJSONWithBearer(ctx context.Context, endpoint, token string) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, 0, fmt.Errorf("build youtube request: %w", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	resp, err := s.httpClient.Do(req)
	if err != nil {
		return nil, 0, fmt.Errorf("youtube api request: %w", err)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxHTTPResponseBytes))
	if err != nil {
		return nil, resp.StatusCode, fmt.Errorf("read youtube api response: %w", err)
	}
	return body, resp.StatusCode, nil
}

func parseStatInt64(raw string) int64 {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return 0
	}
	v, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil || v < 0 {
		return 0
	}
	return v
}
