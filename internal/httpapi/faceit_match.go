package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
	"github.com/rechedev9/cliphub/internal/faceit"
)

type cachedFaceitMatchRoom struct {
	room  faceit.MatchRoom
	until time.Time
}

func (h *Handlers) ImportFaceitMatchDemo(w http.ResponseWriter, r *http.Request) {
	roomID := chi.URLParam(r, "roomId")
	if _, err := uuid.Parse(strings.TrimPrefix(roomID, "1-")); err != nil || !faceit.ValidPlayerID(roomID) {
		writeError(w, http.StatusBadRequest, "FACEIT match id is invalid")
		return
	}
	found, ok := autopilot.FindFaceitDemoInDownloads(h.resolvedAutopilotDownloadsDir(), roomID, time.Time{})
	if !ok {
		writeFaceitDemoNotInDownloads(w, "https://www.faceit.com/en/cs2/room/"+roomID)
		return
	}
	created, ok := h.importFaceitDemoFile(w, r, found, "")
	if !ok {
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":     created.ID,
		"status": created.Status,
		"job_id": created.ID,
	})
}

func (h *Handlers) GetFaceitMatch(w http.ResponseWriter, r *http.Request) {
	if !h.faceitReady(w) {
		return
	}
	roomID := chi.URLParam(r, "roomId")
	if !faceit.ValidPlayerID(roomID) {
		writeError(w, http.StatusBadRequest, "FACEIT match id is invalid")
		return
	}
	if room, ok := h.faceitCache.lookupMatchRoom(roomID); ok {
		writeJSON(w, http.StatusOK, map[string]any{"match": room})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	room, err := h.faceit.MatchRoom(ctx, roomID)
	if err != nil {
		writeFaceitError(w, err)
		return
	}
	for _, team := range room.Teams {
		for _, p := range team.Players {
			if p.Avatar != "" {
				h.faceitCache.storeAvatar(p.PlayerID, p.Avatar)
			}
		}
	}
	h.faceitCache.storeMatchRoom(roomID, room)
	writeJSON(w, http.StatusOK, map[string]any{"match": room})
}

func (c *faceitResponseCache) lookupMatchRoom(roomID string) (faceit.MatchRoom, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	entry, ok := c.matchRooms[roomID]
	if !ok || !c.clock().Before(entry.until) {
		return faceit.MatchRoom{}, false
	}
	return entry.room, true
}

func (c *faceitResponseCache) storeMatchRoom(roomID string, room faceit.MatchRoom) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.matchRooms == nil {
		c.matchRooms = map[string]cachedFaceitMatchRoom{}
	}
	c.matchRooms[roomID] = cachedFaceitMatchRoom{room: room, until: c.clock().Add(faceitCacheTTL)}
}
