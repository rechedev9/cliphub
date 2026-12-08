package httpapi

import (
	"context"
	"net/http"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

type ChannelStyleRepository interface {
	GetChannelStyle(ctx context.Context) (channelstyle.Style, error)
	SaveChannelStyle(ctx context.Context, style channelstyle.Style) (channelstyle.Style, error)
}

func WithChannelStyle(repo ChannelStyleRepository) Option {
	return func(h *Handlers) {
		h.channelStyle = repo
	}
}

func (h *Handlers) channelStyleReady(w http.ResponseWriter) bool {
	if h.channelStyle == nil {
		writeCodedError(w, http.StatusServiceUnavailable, "not_configured", "channel style is not available")
		return false
	}
	return true
}

func (h *Handlers) GetChannelStyle(w http.ResponseWriter, r *http.Request) {
	if !h.channelStyleReady(w) {
		return
	}
	style, err := h.channelStyle.GetChannelStyle(r.Context())
	if err != nil {
		internalError(w, "get channel style", err)
		return
	}
	writeJSON(w, http.StatusOK, style)
}

func (h *Handlers) SaveChannelStyle(w http.ResponseWriter, r *http.Request) {
	if !h.channelStyleReady(w) {
		return
	}
	var style channelstyle.Style
	if err := decodeSingleJSONBody(w, r, &style, true); err != nil {
		writeError(w, http.StatusBadRequest, "invalid channel style JSON")
		return
	}
	cleaned, err := style.Clean()
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	saved, err := h.channelStyle.SaveChannelStyle(r.Context(), cleaned)
	if err != nil {
		internalError(w, "save channel style", err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}
