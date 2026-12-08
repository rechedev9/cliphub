package httpapi

import (
	"errors"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/hudthemes"
)

const (
	hudGalleryOK          = "ok"
	hudGalleryDisabled    = "disabled"
	hudGalleryUnavailable = "unavailable"
	codeRateLimited       = "rate_limited"
)

type hudThemeGalleryBody struct {
	Status string                        `json:"status"`
	Themes []community.CommunityHUDTheme `json:"themes"`
	Total  int                           `json:"total"`
	Page   int                           `json:"page"`
	Pages  int                           `json:"pages"`
}

func isCatalogHUDDesign(id string) bool {
	_, ok := customhud.Lookup(id)
	return ok
}

func (h *Handlers) ExportHUDTheme(w http.ResponseWriter, r *http.Request) {
	if !h.hudThemesReady(w) {
		return
	}
	id, ok := hudThemeID(w, r)
	if !ok {
		return
	}
	theme, err := h.hudThemes.GetHUDTheme(r.Context(), id)
	if err != nil {
		writeHUDThemeError(w, "export hud theme", err)
		return
	}
	w.Header().Set("Content-Disposition", `attachment; filename="`+hudthemes.ExportFilename(theme.Name)+`"`)
	writeJSON(w, http.StatusOK, hudthemes.Export(theme))
}

func (h *Handlers) ImportHUDTheme(w http.ResponseWriter, r *http.Request) {
	if !h.hudThemesReady(w) {
		return
	}
	var doc hudthemes.ExportDocument
	if err := decodeJSONBody(w, r, &doc, true, hudthemes.MaxExportBytes); err != nil {
		writeError(w, http.StatusBadRequest, "invalid HUD theme JSON")
		return
	}
	cleaned, err := doc.Clean(isCatalogHUDDesign)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	theme := hudthemes.Theme{Base: cleaned.Base, Style: cleaned.Style}
	if err := h.hudThemes.CreateHUDTheme(r.Context(), &theme); err != nil {
		writeHUDThemeError(w, "import hud theme", err)
		return
	}
	writeJSON(w, http.StatusCreated, theme)
}

func (h *Handlers) GetHUDThemeGallery(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	base := strings.TrimSpace(q.Get("base"))
	if base != "" && !isCatalogHUDDesign(base) {
		writeError(w, http.StatusBadRequest, "base must be a HUD design id from the catalog")
		return
	}
	page := 1
	if raw := strings.TrimSpace(q.Get("page")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 {
			writeError(w, http.StatusBadRequest, "page must be at least 1")
			return
		}
		page = v
	}
	limit := 0
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		v, err := strconv.Atoi(raw)
		if err != nil || v < 1 || v > 100 {
			writeError(w, http.StatusBadRequest, "limit must be between 1 and 100")
			return
		}
		limit = v
	}
	query := strings.TrimSpace(q.Get("q"))
	client := h.references.community.Client
	if client == nil {
		writeJSON(w, http.StatusOK, hudThemeGalleryBody{
			Status: hudGalleryDisabled,
			Themes: []community.CommunityHUDTheme{},
			Total:  0,
			Page:   1,
			Pages:  1,
		})
		return
	}
	res, err := client.ListHUDThemes(r.Context(), base, query, page, limit)
	if err != nil {
		log.Printf("httpapi: hud theme gallery: %v", err)
		writeJSON(w, http.StatusOK, hudThemeGalleryBody{
			Status: hudGalleryUnavailable,
			Themes: []community.CommunityHUDTheme{},
			Total:  0,
			Page:   1,
			Pages:  1,
		})
		return
	}
	writeJSON(w, http.StatusOK, hudThemeGalleryBody{
		Status: hudGalleryOK,
		Themes: res.Themes,
		Total:  res.Total,
		Page:   res.Page,
		Pages:  res.Pages,
	})
}

func (h *Handlers) ShareHUDTheme(w http.ResponseWriter, r *http.Request) {
	if !h.hudThemesReady(w) {
		return
	}
	id, ok := hudThemeID(w, r)
	if !ok {
		return
	}
	var req struct {
		Author      string `json:"author"`
		Description string `json:"description"`
	}
	if err := decodeSingleJSONBody(w, r, &req, true); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid share HUD theme JSON")
		return
	}
	theme, err := h.hudThemes.GetHUDTheme(r.Context(), id)
	if err != nil {
		writeHUDThemeError(w, "share hud theme", err)
		return
	}
	sub, err := community.CleanHUDThemeSubmission(community.HUDThemeSubmission{
		Base:        theme.Base,
		Name:        theme.Name,
		Author:      req.Author,
		Description: req.Description,
		CT:          theme.CT,
		T:           theme.T,
		Background:  theme.Background,
		Radius:      theme.Radius,
	}, isCatalogHUDDesign)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	client := h.references.community.Client
	if client == nil {
		writeCodedError(w, http.StatusServiceUnavailable, codeCommunityOff, "the community server is disabled")
		return
	}
	created, err := client.SubmitHUDTheme(r.Context(), sub)
	switch {
	case errors.Is(err, community.ErrHUDRateLimited):
		writeCodedError(w, http.StatusTooManyRequests, codeRateLimited, "too many HUD themes shared recently")
	case err != nil:
		log.Printf("httpapi: share hud theme: %v", err)
		writeCodedError(w, http.StatusBadGateway, codeCommunityDown, "the community server did not answer")
	default:
		writeJSON(w, http.StatusCreated, created)
	}
}
