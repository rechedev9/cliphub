package tuiclient

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/hudthemes"
)

const hudThemesPath = "/api/full-demo/hud-themes"

type HUDGalleryResponse struct {
	Status string                        `json:"status"`
	Themes []community.CommunityHUDTheme `json:"themes"`
	Total  int                           `json:"total"`
	Page   int                           `json:"page"`
	Pages  int                           `json:"pages"`
}

// HUDThemes is the user's own HUD themes and how many Studio keeps.
type HUDThemes struct {
	Themes []hudthemes.Theme `json:"themes"`
	Max    int               `json:"max"`
}

func (c *Client) ListHUDThemes(ctx context.Context) (HUDThemes, error) {
	var out HUDThemes
	err := c.getJSON(ctx, hudThemesPath, &out)
	return out, err
}

// CreateHUDTheme duplicates the catalog design base with style.
func (c *Client) CreateHUDTheme(ctx context.Context, base string, style hudthemes.Style) (hudthemes.Theme, error) {
	var out hudthemes.Theme
	err := c.doJSON(ctx, http.MethodPost, hudThemesPath, struct {
		Base string `json:"base"`
		hudthemes.Style
	}{base, style}, &out)
	return out, err
}

func (c *Client) UpdateHUDTheme(ctx context.Context, id string, style hudthemes.Style) (hudthemes.Theme, error) {
	var out hudthemes.Theme
	err := c.doJSON(ctx, http.MethodPut, hudThemesPath+"/"+url.PathEscape(id), style, &out)
	return out, err
}

func (c *Client) DeleteHUDTheme(ctx context.Context, id string) error {
	return c.doJSON(ctx, http.MethodDelete, hudThemesPath+"/"+url.PathEscape(id), nil, nil)
}

func (c *Client) ExportHUDTheme(ctx context.Context, id string) (hudthemes.ExportDocument, error) {
	var out hudthemes.ExportDocument
	err := c.getJSON(ctx, hudThemesPath+"/"+url.PathEscape(id)+"/export", &out)
	return out, err
}

func (c *Client) ImportHUDTheme(ctx context.Context, doc hudthemes.ExportDocument) (hudthemes.Theme, error) {
	var out hudthemes.Theme
	err := c.doJSON(ctx, http.MethodPost, hudThemesPath+"/import", doc, &out)
	return out, err
}

func (c *Client) ListHUDGallery(ctx context.Context, base, query string, page int) (HUDGalleryResponse, error) {
	q := url.Values{}
	if base != "" {
		q.Set("base", base)
	}
	if query != "" {
		q.Set("q", query)
	}
	if page > 0 {
		q.Set("page", strconv.Itoa(page))
	}
	path := hudThemesPath + "/gallery"
	if encoded := q.Encode(); encoded != "" {
		path += "?" + encoded
	}
	var out HUDGalleryResponse
	err := c.getJSON(ctx, path, &out)
	return out, err
}

func (c *Client) ShareHUDTheme(ctx context.Context, id, author, description string) (community.CommunityHUDTheme, error) {
	var out community.CommunityHUDTheme
	err := c.doJSON(ctx, http.MethodPost, hudThemesPath+"/"+url.PathEscape(id)+"/share", struct {
		Author      string `json:"author,omitempty"`
		Description string `json:"description,omitempty"`
	}{Author: author, Description: description}, &out)
	return out, err
}
