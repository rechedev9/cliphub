package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"log"
	"net/http"

	"github.com/rechedev9/cliphub/internal/job"
	"github.com/rechedev9/cliphub/internal/rules"
)

func writeDemoTooLarge(w http.ResponseWriter) {
	writeCodedError(w, http.StatusRequestEntityTooLarge, codeDemoTooLarge, "demo file exceeds the maximum allowed size")
}

func (h *Handlers) persistAndEnqueueDemo(ctx context.Context, demo io.Reader, fileName, targetSteamID, seriesID string, effectiveRules rules.Rules) (*job.Job, error) {
	j := newDemoJob(fileName, targetSteamID, seriesID, effectiveRules)
	h256 := sha256.New()
	stored := &storedDemo{r: demo}
	if err := h.storage.Put(j.DemoPath, io.TeeReader(stored, h256)); err != nil {
		return nil, fmt.Errorf("store demo: %w", err)
	}
	if err := stored.checkLength(); err != nil {
		h.discardStoredDemo(j.DemoPath)
		log.Printf("httpapi: refuse demo code=%s: %v", codeTruncatedDemo, err)
		return nil, err
	}
	j.DemoSHA256 = hex.EncodeToString(h256.Sum(nil))
	return h.admitDemoJob(ctx, j)
}
