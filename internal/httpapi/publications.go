package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"

	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
)

type PublicationRepository interface {
	ListVideoPublications(ctx context.Context, filter publications.Filter) ([]publications.Publication, error)
	GetVideoPublication(ctx context.Context, id string) (publications.Publication, error)
	UpsertVideoPublication(ctx context.Context, pub publications.Publication) (publications.Publication, error)
	DeleteVideoPublication(ctx context.Context, id string) error
	UpdatePublicationStats(ctx context.Context, id string, stats publications.Stats) (publications.Publication, error)
}

func WithPublications(repo PublicationRepository) Option {
	return func(h *Handlers) {
		h.publications = repo
	}
}

type publicationsListBody struct {
	Publications []publications.Publication `json:"publications"`
}

func (h *Handlers) publicationsReady(w http.ResponseWriter) bool {
	if h.publications == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "publications repository is not available")
		return false
	}
	return true
}

func (h *Handlers) ListVideoPublications(w http.ResponseWriter, r *http.Request) {
	if !h.publicationsReady(w) {
		return
	}
	q := r.URL.Query()
	filter := publications.Filter{
		JobID:     strings.TrimSpace(q.Get("job_id")),
		Variant:   strings.TrimSpace(q.Get("variant")),
		Revision:  strings.TrimSpace(q.Get("revision")),
		SegmentID: strings.TrimSpace(q.Get("segment_id")),
		Status:    strings.TrimSpace(q.Get("status")),
	}
	list, err := h.publications.ListVideoPublications(r.Context(), filter)
	if err != nil {
		internalError(w, "list video publications", err)
		return
	}
	writeJSON(w, http.StatusOK, publicationsListBody{Publications: list})
}

func (h *Handlers) UpsertVideoPublication(w http.ResponseWriter, r *http.Request) {
	if !h.publicationsReady(w) {
		return
	}
	var req publications.Publication
	if err := decodeSingleJSONBody(w, r, &req, false); err != nil {
		writeError(w, http.StatusBadRequest, "invalid publication JSON")
		return
	}
	cleaned, err := req.Clean()
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	saved, err := h.publications.UpsertVideoPublication(r.Context(), cleaned)
	if err != nil {
		internalError(w, "save video publication", err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (h *Handlers) DeleteVideoPublication(w http.ResponseWriter, r *http.Request) {
	if !h.publicationsReady(w) {
		return
	}
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "publication id is required")
		return
	}
	err := h.publications.DeleteVideoPublication(r.Context(), id)
	if errors.Is(err, publications.ErrNotFound) {
		writeError(w, http.StatusNotFound, "publication not found")
		return
	}
	if err != nil {
		internalError(w, "delete video publication", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) RefreshPublicationStats(w http.ResponseWriter, r *http.Request) {
	if !h.publicationsReady(w) {
		return
	}
	id := strings.TrimSpace(chi.URLParam(r, "id"))
	if id == "" {
		writeError(w, http.StatusBadRequest, "publication id is required")
		return
	}
	pub, err := h.publications.GetVideoPublication(r.Context(), id)
	if errors.Is(err, publications.ErrNotFound) {
		writeError(w, http.StatusNotFound, "publication not found")
		return
	}
	if err != nil {
		internalError(w, "get video publication", err)
		return
	}
	if pub.RemoteID == "" {
		writeCodedError(w, http.StatusConflict, "youtube_url_required", "Este vídeo todavía no tiene una URL de YouTube guardada.")
		return
	}
	if h.youtube == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "La integración con YouTube no está disponible.")
		return
	}
	stats, err := h.youtube.FetchVideoStats(r.Context(), pub.RemoteID)
	if err != nil {
		switch {
		case errors.Is(err, youtubeoauth.ErrNotConfigured):
			writeCodedError(w, http.StatusConflict, "youtube_oauth_not_configured", "Configura el Client ID de YouTube en Ajustes para actualizar estadísticas.")
		case errors.Is(err, youtubeoauth.ErrNotConnected):
			writeCodedError(w, http.StatusConflict, "youtube_not_connected", "Conecta tu cuenta de YouTube en Ajustes para leer estadísticas.")
		case errors.Is(err, youtubeoauth.ErrVideoNotFound):
			writeCodedError(w, http.StatusNotFound, "youtube_video_not_found", "YouTube no devolvió estadísticas para este vídeo.")
		case errors.Is(err, youtubeoauth.ErrTokenRejected):
			writeCodedError(w, http.StatusBadGateway, "youtube_token_rejected", "La sesión de YouTube caducó o fue revocada. Reconecta tu cuenta en Ajustes.")
		default:
			writeCodedError(w, http.StatusBadGateway, "youtube_api_error", err.Error())
		}
		return
	}
	updated, err := h.publications.UpdatePublicationStats(r.Context(), pub.ID, stats)
	if errors.Is(err, publications.ErrNotFound) {
		writeError(w, http.StatusNotFound, "publication not found")
		return
	}
	if err != nil {
		internalError(w, "update publication stats", err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}
