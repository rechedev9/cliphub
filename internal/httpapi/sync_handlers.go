package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"

	"github.com/rechedev9/cliphub/internal/store"
)

const maxSyncBodyBytes = 8 << 20 // 8 MiB

// WithSyncLog enables the device sync change endpoints.
func WithSyncLog(log *store.SyncLog) Option {
	return func(h *Handlers) {
		h.syncLog = log
	}
}

// WithSyncHub makes the sync endpoints a hub: pushed changes are logged under
// the pushing device (the X-ClipMind-Device header) so the other devices pull
// them and the sender does not get its own edits back.
func WithSyncHub(log *store.SyncLog) Option {
	return func(h *Handlers) {
		h.syncLog = log
		h.clipmind.syncHub = true
	}
}

// SyncDeviceHeader names the pushing device; the server in front sets it from the session.
const SyncDeviceHeader = "X-ClipMind-Device"

// syncContractOK answers 409 when the device's synced tables differ from the hub's.
func (h *Handlers) syncContractOK(w http.ResponseWriter, r *http.Request) bool {
	if !h.clipmind.syncHub {
		return true
	}
	own, err := h.syncLog.Contract(r.Context())
	if err != nil {
		internalError(w, "sync contract", err)
		return false
	}
	if r.Header.Get(store.SyncContractHeader) == own.Hash {
		return true
	}
	schema, err := strconv.Atoi(r.Header.Get(store.SyncSchemaHeader))
	if err != nil || schema < own.Schema {
		writeCodedError(w, http.StatusConflict, store.CodeSyncClientOutdated, "this Studio is older than the server: update it to sync")
		return false
	}
	writeCodedError(w, http.StatusConflict, store.CodeSyncServerOutdated, "the server is older than this Studio: sync resumes when it is updated")
	return false
}

// GetSyncChanges handles GET /api/sync/changes.
func (h *Handlers) GetSyncChanges(w http.ResponseWriter, r *http.Request) {
	if !h.syncContractOK(w, r) {
		return
	}
	after, err := strconv.ParseInt(r.URL.Query().Get("after"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "after must be an integer")
		return
	}
	limit := 1000
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 || parsed > 1000 {
			writeError(w, http.StatusBadRequest, "limit must be an integer from 1 to 1000")
			return
		}
		limit = parsed
	}
	var batch store.SyncBatch
	if h.clipmind.syncHub {
		batch, err = h.syncLog.ChangesExcluding(r.Context(), after, limit, r.Header.Get(SyncDeviceHeader))
	} else {
		batch, err = h.syncLog.Changes(r.Context(), after, limit)
	}
	if err != nil {
		internalError(w, "list sync changes", err)
		return
	}
	writeJSON(w, http.StatusOK, batch)
}

// ApplySyncChanges handles POST /api/sync/changes.
func (h *Handlers) ApplySyncChanges(w http.ResponseWriter, r *http.Request) {
	if !h.syncContractOK(w, r) {
		return
	}
	var req struct {
		Changes []store.SyncChange `json:"changes"`
		After   *int64             `json:"after"`
	}
	if err := decodeSyncChangesBody(w, r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid sync changes JSON")
		return
	}
	var err error
	if h.clipmind.syncHub {
		device := r.Header.Get(SyncDeviceHeader)
		if device == "" {
			writeError(w, http.StatusBadRequest, "the hub needs a device")
			return
		}
		err = h.syncLog.ApplyFrom(r.Context(), device, req.Changes, req.After)
		if errors.Is(err, store.ErrSyncStale) {
			writeCodedError(w, http.StatusConflict, "sync_stale", "El equipo guardó cambios. Vuelve a sincronizar.")
			return
		}
	} else {
		err = h.syncLog.Apply(r.Context(), req.Changes)
	}
	if err != nil {
		var input *store.SyncInputError
		if errors.As(err, &input) {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		internalError(w, "apply sync changes", err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// decodeSyncChangesBody bounds the body and keeps JSON numbers exact, so
// integer keys survive the round trip without floating point loss.
func decodeSyncChangesBody(w http.ResponseWriter, r *http.Request, dst any) error {
	r.Body = http.MaxBytesReader(w, r.Body, maxSyncBodyBytes)
	dec := json.NewDecoder(r.Body)
	dec.UseNumber()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var trailing any
	switch err := dec.Decode(&trailing); {
	case errors.Is(err, io.EOF):
		return nil
	case err == nil:
		return errMultipleJSONValues
	default:
		return fmt.Errorf("invalid trailing JSON data: %w", err)
	}
}
