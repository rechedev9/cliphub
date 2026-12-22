package cinematicjob

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"path"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/cinematic"
)

const captureProfile = "cinematic-capture-v1"

func PasadaKey(pasada cinematic.Pasada) (string, error) {
	return digest(captureProfile, pasada)
}

func PasadaPath(id uuid.UUID, pasada cinematic.Pasada) (string, error) {
	key, err := PasadaKey(pasada)
	if err != nil {
		return "", err
	}
	return path.Join(PasadasPrefix(id), pasada.ID()+"-"+key+".mp4"), nil
}

func PreviewPath(id uuid.UUID, round int, renderKey string, stretch Stretch) (string, error) {
	key, err := digest(renderKey, stretch)
	if err != nil {
		return "", err
	}
	return path.Join(artifacts.JobPrefix(id), Variant, fmt.Sprintf("preview-r%02d-%s.mp4", round, key)), nil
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
