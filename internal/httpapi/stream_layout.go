package httpapi

import (
	"bytes"
	"encoding/json"
	"log"

	"github.com/rechedev9/cliphub/internal/streamclips"
)

func (h *Handlers) newStreamEditPlan(named string) streamclips.EditPlan {
	if named == "" {
		named = h.lastStreamLayout()
	}
	return streamclips.NewEditPlan(named)
}

func (h *Handlers) lastStreamLayout() string {
	rc, err := h.storage.Open(streamclips.LastLayoutKey)
	if err != nil {
		if !storageNotExist(err) {
			log.Printf("httpapi: open the last stream layout: %v", err)
		}
		return ""
	}
	defer rc.Close()
	var choice streamclips.LayoutChoice
	if err := json.NewDecoder(rc).Decode(&choice); err != nil {
		log.Printf("httpapi: read the last stream layout: %v", err)
		return ""
	}
	return choice.Variant
}

func (h *Handlers) rememberStreamLayout(variant string) {
	if !streamclips.RemembersLayout(variant) {
		return
	}
	b, err := json.Marshal(streamclips.LayoutChoice{Variant: variant})
	if err == nil {
		err = h.storage.Put(streamclips.LastLayoutKey, bytes.NewReader(b))
	}
	if err != nil {
		log.Printf("httpapi: remember the stream layout: %v", err)
	}
}
