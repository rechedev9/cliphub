package httpapi

import (
	"context"
	"errors"
	"io"
	"net/http"

	"github.com/rechedev9/cliphub/internal/publications"
	"github.com/rechedev9/cliphub/internal/youtubeoauth"
)

type YouTubeService interface {
	Status(ctx context.Context) youtubeoauth.Status
	StartConnect(ctx context.Context, req youtubeoauth.ConnectRequest) (youtubeoauth.ConnectResult, error)
	Disconnect(ctx context.Context) error
	FetchVideoStats(ctx context.Context, videoID string) (publications.Stats, error)
}

func WithYouTubeOAuth(svc YouTubeService) Option {
	return func(h *Handlers) {
		h.youtube = svc
	}
}

func (h *Handlers) youtubeReady(w http.ResponseWriter) bool {
	if h.youtube == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "La integración con YouTube no está disponible.")
		return false
	}
	return true
}

func (h *Handlers) GetYouTubeStatus(w http.ResponseWriter, r *http.Request) {
	if !h.youtubeReady(w) {
		return
	}
	writeJSON(w, http.StatusOK, h.youtube.Status(r.Context()))
}

func (h *Handlers) ConnectYouTube(w http.ResponseWriter, r *http.Request) {
	if !h.youtubeReady(w) {
		return
	}
	var req youtubeoauth.ConnectRequest
	if err := decodeSingleJSONBody(w, r, &req, true); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid youtube connect JSON")
		return
	}
	res, err := h.youtube.StartConnect(r.Context(), req)
	if err != nil {
		if errors.Is(err, youtubeoauth.ErrNotConfigured) {
			writeCodedError(
				w,
				http.StatusConflict,
				"youtube_oauth_not_configured",
				"Falta el Client ID de OAuth de YouTube. Define ZV_YOUTUBE_CLIENT_ID o introduce tu Client ID en Ajustes → YouTube.",
			)
			return
		}
		internalError(w, "connect youtube", err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (h *Handlers) DisconnectYouTube(w http.ResponseWriter, r *http.Request) {
	if !h.youtubeReady(w) {
		return
	}
	if err := h.youtube.Disconnect(r.Context()); err != nil {
		internalError(w, "disconnect youtube", err)
		return
	}
	writeJSON(w, http.StatusOK, h.youtube.Status(r.Context()))
}
