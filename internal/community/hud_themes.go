package community

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/rechedev9/cliphub/internal/hudthemes"
)

const (
	HUDThemeStatusCurated  = "curated"
	HUDThemeStatusApproved = "approved"
	HUDThemeStatusPending  = "pending"
	HUDThemeStatusRejected = "rejected"

	HUDThemeModerateApprove = "approve"
	HUDThemeModerateReject  = "reject"

	MaxHUDThemeAuthorRunes      = 40
	MaxHUDThemeDescriptionRunes = 160
	MaxHUDThemeSubmitBytes      = 8 << 10
)

var ErrHUDRateLimited = errors.New("community: hud theme submission rate limited")

type CommunityHUDTheme struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Base        string `json:"base"`
	Name        string `json:"name"`
	Author      string `json:"author"`
	Description string `json:"description"`
	CT          string `json:"ct"`
	T           string `json:"t"`
	Background  string `json:"background"`
	Radius      *int   `json:"radius,omitempty"`
	Status      string `json:"status"`
	CreatedAt   string `json:"created_at"`
	ApprovedAt  string `json:"approved_at,omitempty"`
}

type HUDThemeGalleryResponse struct {
	Themes []CommunityHUDTheme `json:"themes"`
	Total  int                 `json:"total"`
	Page   int                 `json:"page"`
	Pages  int                 `json:"pages"`
}

type HUDThemeSubmission struct {
	Base        string `json:"base"`
	Name        string `json:"name"`
	Author      string `json:"author,omitempty"`
	Description string `json:"description,omitempty"`
	CT          string `json:"ct"`
	T           string `json:"t"`
	Background  string `json:"background"`
	Radius      *int   `json:"radius,omitempty"`
}

type HUDThemeModerateRequest struct {
	Action string `json:"action"`
}

func CleanHUDThemeSubmission(sub HUDThemeSubmission, validBase func(string) bool) (HUDThemeSubmission, error) {
	sub.Base = strings.TrimSpace(sub.Base)
	if validBase == nil || !validBase(sub.Base) {
		return HUDThemeSubmission{}, errors.New("base must be a HUD design id from the catalog")
	}
	style, err := (hudthemes.Style{
		Name:       sub.Name,
		CT:         sub.CT,
		T:          sub.T,
		Background: sub.Background,
		Radius:     sub.Radius,
	}).Clean()
	if err != nil {
		return HUDThemeSubmission{}, err
	}
	author, err := cleanOptionalLine(sub.Author, MaxHUDThemeAuthorRunes, "author")
	if err != nil {
		return HUDThemeSubmission{}, err
	}
	description, err := cleanOptionalLine(sub.Description, MaxHUDThemeDescriptionRunes, "description")
	if err != nil {
		return HUDThemeSubmission{}, err
	}
	sub.Name = style.Name
	sub.CT = style.CT
	sub.T = style.T
	sub.Background = style.Background
	sub.Radius = style.Radius
	sub.Author = author
	sub.Description = description
	return sub, nil
}

func cleanOptionalLine(raw string, maxRunes int, field string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if utf8.RuneCountInString(trimmed) > maxRunes || strings.IndexFunc(trimmed, unicode.IsControl) >= 0 {
		return "", fmt.Errorf("%s must hold at most %d characters", field, maxRunes)
	}
	return trimmed, nil
}

func (c *Client) ListHUDThemes(ctx context.Context, base, query string, page, limit int) (HUDThemeGalleryResponse, error) {
	q := url.Values{}
	if strings.TrimSpace(base) != "" {
		q.Set("base", strings.TrimSpace(base))
	}
	if strings.TrimSpace(query) != "" {
		q.Set("q", strings.TrimSpace(query))
	}
	if page > 0 {
		q.Set("page", strconv.Itoa(page))
	}
	if limit > 0 {
		q.Set("limit", strconv.Itoa(limit))
	}
	path := "/v1/hud-themes"
	if encoded := q.Encode(); encoded != "" {
		path += "?" + encoded
	}
	req, err := c.request(ctx, http.MethodGet, path, nil)
	if err != nil {
		return HUDThemeGalleryResponse{}, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return HUDThemeGalleryResponse{}, fmt.Errorf("community: list hud themes: %w", err)
	}
	defer resp.Body.Close()
	body, err := readBody(resp, maxResponseBytes)
	if err != nil {
		return HUDThemeGalleryResponse{}, err
	}
	var out HUDThemeGalleryResponse
	if err := json.Unmarshal(body, &out); err != nil {
		return HUDThemeGalleryResponse{}, fmt.Errorf("community: decode hud themes: %w", err)
	}
	if out.Themes == nil {
		out.Themes = []CommunityHUDTheme{}
	}
	return out, nil
}

func (c *Client) SubmitHUDTheme(ctx context.Context, sub HUDThemeSubmission) (CommunityHUDTheme, error) {
	payload, err := json.Marshal(sub)
	if err != nil {
		return CommunityHUDTheme{}, err
	}
	req, err := c.request(ctx, http.MethodPost, "/v1/hud-themes", payload)
	if err != nil {
		return CommunityHUDTheme{}, err
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return CommunityHUDTheme{}, fmt.Errorf("community: submit hud theme: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusTooManyRequests {
		return CommunityHUDTheme{}, ErrHUDRateLimited
	}
	body, err := readBody(resp, maxResponseBytes)
	if err != nil {
		return CommunityHUDTheme{}, err
	}
	var out CommunityHUDTheme
	if err := json.Unmarshal(body, &out); err != nil {
		return CommunityHUDTheme{}, fmt.Errorf("community: decode hud theme submission: %w", err)
	}
	return out, nil
}
