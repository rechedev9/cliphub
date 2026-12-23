package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"time"

	"github.com/rechedev9/cliphub/internal/feedback"
)

type api struct {
	store  *store
	reader readerKey
	hourly *sourceLimiter
	daily  *sourceLimiter
}

func newAPI(s *store, reader readerKey) *api {
	return &api{store: s, reader: reader, hourly: newSourceLimiter(sourcePerHour, time.Hour), daily: newSourceLimiter(sourcePerDay, 24*time.Hour)}
}

func (a *api) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/feedback", a.receive)
	a.readerRoutes(mux)
	return mux
}

func (a *api) receive(w http.ResponseWriter, r *http.Request) {
	source, now := requestSource(r), time.Now()
	if !a.hourly.allow(source, now) || !a.daily.allow(source, now) {
		writeError(w, http.StatusTooManyRequests, "too many requests")
		return
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, feedback.MaxSubmitBytes))
	decoder.DisallowUnknownFields()
	var sub feedback.Submission
	if err := decoder.Decode(&sub); err != nil {
		writeError(w, http.StatusBadRequest, "invalid feedback JSON")
		return
	}
	if _, err := decoder.Token(); !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, "invalid feedback JSON")
		return
	}
	cleaned, err := feedback.Clean(sub)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	id, err := a.store.add(r.Context(), cleaned, time.Now())
	switch {
	case errors.Is(err, errInboxFull):
		log.Printf("feedback stage=receive class=daily_limit")
		writeError(w, http.StatusInsufficientStorage, "the inbox is full for today")
	case err != nil:
		log.Printf("feedback stage=receive class=internal error=%v", err)
		writeError(w, http.StatusInternalServerError, "internal error")
	default:
		writeJSON(w, http.StatusCreated, feedback.Receipt{Reference: referenceOf(id)})
	}
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}
