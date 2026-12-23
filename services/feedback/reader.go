package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
)

type readerKey []byte

func parseReaderKey(hash string) (readerKey, error) {
	hash = strings.TrimSpace(hash)
	if hash == "" {
		return nil, nil
	}
	sum, err := hex.DecodeString(hash)
	if err != nil || len(sum) != sha256.Size {
		return nil, errors.New("CLIPHUB_FEEDBACK_READER_SHA256 must be the SHA-256 of the reader key in hex")
	}
	return sum, nil
}

func (k readerKey) opens(r *http.Request) bool {
	key, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || len(k) != sha256.Size {
		return false
	}
	sum := sha256.Sum256([]byte(key))
	return subtle.ConstantTimeCompare(sum[:], k) == 1
}

func (a *api) readerRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /v1/feedback/inbox", a.forReader(a.readInbox))
	mux.HandleFunc("POST /v1/feedback/inbox/{reference}/done", a.forReader(a.markDone))
}

func (a *api) forReader(next func(*http.Request) (any, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if !a.reader.opens(r) {
			writeError(w, http.StatusUnauthorized, "reader key required")
			return
		}
		body, err := next(r)
		switch {
		case errors.Is(err, errNotFound):
			writeError(w, http.StatusNotFound, err.Error())
		case errors.Is(err, errAmbiguous):
			writeError(w, http.StatusConflict, err.Error())
		case err != nil:
			log.Printf("feedback stage=reader class=internal error=%v", err)
			writeError(w, http.StatusInternalServerError, "internal error")
		default:
			writeJSON(w, http.StatusOK, body)
		}
	}
}

func (a *api) readInbox(r *http.Request) (any, error) {
	return a.store.list(r.Context(), false)
}

func (a *api) markDone(r *http.Request) (any, error) {
	found, err := a.store.find(r.Context(), r.PathValue("reference"))
	if err != nil {
		return nil, err
	}
	if err := a.store.setStatus(r.Context(), found.ID, statusDone); err != nil {
		return nil, fmt.Errorf("mark as done: %w", err)
	}
	return map[string]string{"reference": found.Reference, "status": statusDone}, nil
}
