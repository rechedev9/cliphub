package httpapi

import (
	"errors"
	"log"
	"net/http"

	"github.com/rechedev9/cliphub/internal/feedback"
)

const codeInboxFull = "inbox_full"

type FeedbackDeps struct {
	ProfileDir    string
	StudioVersion string
}

func WithFeedback(deps FeedbackDeps) Option {
	return func(h *Handlers) {
		h.feedback = deps
	}
}

func (h *Handlers) readFeedbackDiagnostics() feedback.Diagnostics {
	if h.feedback.ProfileDir == "" {
		return feedback.Diagnostics{}
	}
	out, err := feedback.ReadDiagnostics(h.feedback.ProfileDir, h.feedback.StudioVersion)
	if err != nil {
		log.Printf("httpapi: feedback diagnostics: %v", err)
	}
	return out
}

func (h *Handlers) GetFeedbackDiagnostics(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, h.readFeedbackDiagnostics())
}

func (h *Handlers) SendFeedback(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Kind               string  `json:"kind"`
		Message            string  `json:"message"`
		Contact            string  `json:"contact"`
		IncludeDiagnostics bool    `json:"include_diagnostics"`
		Log                *string `json:"log"`
	}
	if err := decodeSingleJSONBody(w, r, &req, true); err != nil {
		writeError(w, http.StatusBadRequest, "invalid feedback JSON")
		return
	}
	diagnostics := h.readFeedbackDiagnostics()
	sub := feedback.Submission{
		Kind:          req.Kind,
		Message:       req.Message,
		Contact:       req.Contact,
		StudioVersion: diagnostics.StudioVersion,
	}
	if req.IncludeDiagnostics {
		sub.SupportCode = diagnostics.SupportCode
		sub.Log = diagnostics.Log
		if req.Log != nil {
			sub.Log = *req.Log
		}
	}
	sub, err := feedback.Clean(sub)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	client := h.references.community.Client
	if client == nil {
		writeCodedError(w, http.StatusServiceUnavailable, codeCommunityOff, "the community server is disabled")
		return
	}
	receipt, err := client.SubmitFeedback(r.Context(), sub)
	switch {
	case errors.Is(err, feedback.ErrRateLimited):
		writeCodedError(w, http.StatusTooManyRequests, codeRateLimited, "too many messages sent recently")
	case errors.Is(err, feedback.ErrInboxFull):
		writeCodedError(w, http.StatusServiceUnavailable, codeInboxFull, "the feedback inbox is full for today")
	case err != nil:
		log.Printf("httpapi: send feedback: %v", err)
		writeCodedError(w, http.StatusServiceUnavailable, codeCommunityDown, "the feedback inbox did not answer")
	default:
		writeJSON(w, http.StatusCreated, receipt)
	}
}
