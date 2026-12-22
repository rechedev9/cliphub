package cinematicjob

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"github.com/rechedev9/cliphub/internal/cinematic"
)

const captureProfile = "cinematic-capture-v1"

func PasadaKey(pasada cinematic.Pasada) (string, error) {
	return digest(captureProfile, pasada)
}

func RenderKey(plan cinematic.Plan, pasadaKeys []string) (string, error) {
	return digest(plan, pasadaKeys)
}

func digest(parts ...any) (string, error) {
	raw, err := json.Marshal(parts)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])[:24], nil
}
