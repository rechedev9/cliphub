package cinematicjob

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/cinematic"
	"github.com/rechedev9/cliphub/internal/storage"
	"github.com/rechedev9/cliphub/internal/terminalstate"
)

const Variant = "cinematic"

const (
	StatusQueued  = "queued"
	StatusRunning = "running"
	StatusReady   = "ready"
	StatusFailed  = "failed"
)

const (
	PhaseWaiting           = "waiting"
	PhaseCapturingPOV      = "capturing_pov"
	PhaseCapturingExternal = "capturing_external"
	PhaseEditing           = "editing"
	PhaseMixing            = "mixing"
	PhaseValidating        = "validating"
)

var ErrSuperseded = errors.New("this Cinemática run was cancelled or replaced")

type Run struct {
	ID        uuid.UUID         `json:"id"`
	Status    string            `json:"status"`
	Phase     string            `json:"phase,omitempty"`
	Options   cinematic.Options `json:"options"`
	Preview   bool              `json:"preview,omitempty"`
	Error     string            `json:"error,omitempty"`
	UpdatedAt time.Time         `json:"updated_at"`
}

func (r *Run) Active() bool {
	return r != nil && (r.Status == StatusQueued || r.Status == StatusRunning)
}

type Video struct {
	Round     int               `json:"round"`
	Options   cinematic.Options `json:"options"`
	Player    string            `json:"player"`
	Map       string            `json:"map"`
	Seconds   float64           `json:"seconds"`
	RenderKey string            `json:"render_key"`
	CreatedAt time.Time         `json:"created_at"`
}

type Preview struct {
	Round     int       `json:"round"`
	Key       string    `json:"key,omitempty"`
	Stretch   Stretch   `json:"stretch"`
	CreatedAt time.Time `json:"created_at"`
}

type Document struct {
	Preview *Preview          `json:"preview,omitempty"`
	Run     *Run              `json:"run,omitempty"`
	Videos  []Video           `json:"videos,omitempty"`
	Pasadas map[string]string `json:"pasadas,omitempty"`
}

func (d Document) Video(round int) (Video, bool) {
	for _, video := range d.Videos {
		if video.Round == round {
			return video, true
		}
	}
	return Video{}, false
}

func (d *Document) Publish(video Video) {
	d.Remove(video.Round)
	d.Videos = append(d.Videos, video)
	slices.SortFunc(d.Videos, func(a, b Video) int { return a.Round - b.Round })
}

func (d *Document) Remove(round int) {
	d.Videos = slices.DeleteFunc(d.Videos, func(v Video) bool { return v.Round == round })
}

func (d Document) Recorded() []int {
	rounds := []int{}
	for id := range d.Pasadas {
		var round int
		if _, err := fmt.Sscanf(id, "cinematic-r%02d-", &round); err != nil || !strings.HasSuffix(id, "-pov") {
			continue
		}
		_, published := d.Video(round)
		if _, external := d.Pasadas[fmt.Sprintf("cinematic-r%02d-external", round)]; external || published {
			rounds = append(rounds, round)
		}
	}
	slices.Sort(rounds)
	return rounds
}

func StateKey(id uuid.UUID) string {
	return path.Join(artifacts.JobPrefix(id), Variant, "state.json")
}

func VideoKey(id uuid.UUID, round int, renderKey string) string {
	return path.Join(artifacts.JobPrefix(id), Variant, fmt.Sprintf("video-r%02d-%s.mp4", round, renderKey))
}

func Forget(id uuid.UUID) {
	terminal.Forget(artifacts.JobPrefix(id))
}

func PasadasPrefix(id uuid.UUID) string {
	return path.Join(artifacts.JobPrefix(id), Variant, "pasadas")
}

var (
	mu       sync.Mutex
	terminal = terminalstate.NewFiles(200 * time.Millisecond)
)

func Read(files storage.Storage, id uuid.UUID) (Document, error) {
	mu.Lock()
	defer mu.Unlock()
	return read(files, id)
}

func read(files storage.Storage, id uuid.UUID) (Document, error) {
	stored, err := terminal.Open(files, StateKey(id))
	if errors.Is(err, fs.ErrNotExist) {
		return Document{}, nil
	}
	if err != nil {
		return Document{}, err
	}
	defer stored.Close()
	var doc Document
	if err := json.NewDecoder(stored).Decode(&doc); err != nil {
		return Document{}, fmt.Errorf("decode the Cinemática state: %w", err)
	}
	return doc, nil
}

func Update(files storage.Storage, id uuid.UUID, change func(*Document) error) (Document, error) {
	mu.Lock()
	defer mu.Unlock()
	doc, err := read(files, id)
	if err != nil {
		return doc, err
	}
	if err := change(&doc); err != nil {
		return doc, err
	}
	raw, err := json.Marshal(doc)
	if err != nil {
		return doc, err
	}
	return doc, terminal.Put(files, StateKey(id), raw)
}

func UpdateRun(files storage.Storage, id, runID uuid.UUID, change func(*Document)) (Document, error) {
	return Update(files, id, func(doc *Document) error {
		if doc.Run == nil || doc.Run.ID != runID || !doc.Run.Active() {
			return ErrSuperseded
		}
		change(doc)
		doc.Run.UpdatedAt = time.Now().UTC()
		return nil
	})
}

func FailActive(files storage.Storage, id uuid.UUID, reason string) (bool, error) {
	current, err := Read(files, id)
	if err != nil || !current.Run.Active() {
		return false, err
	}
	_, err = UpdateRun(files, id, current.Run.ID, func(doc *Document) {
		doc.Run.Status, doc.Run.Phase, doc.Run.Error = StatusFailed, "", reason
	})
	if errors.Is(err, ErrSuperseded) {
		return false, nil
	}
	return err == nil, err
}
