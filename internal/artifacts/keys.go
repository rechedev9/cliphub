// Package artifacts defines durable object-storage keys for job outputs.
package artifacts

import (
	"fmt"
	"path"
	"regexp"

	"github.com/google/uuid"
)

var artifactTokenPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_-]*$`)

func JobPrefix(id uuid.UUID) string {
	return path.Join("jobs", id.String())
}

func RecordingResultKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recording", "recording-result.json")
}

func RecordingScriptKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recording", "recording.js")
}

func SegmentClipKey(id uuid.UUID, segmentID string) (string, error) {
	if err := ValidateArtifactToken("segment id", segmentID); err != nil {
		return "", err
	}
	return path.Join(JobPrefix(id), "recording", "segments", segmentID+".mp4"), nil
}

// CaptureSelectionKey is the storage key for the ordered segment ids the
// in-flight recording run will capture. The record worker overwrites it at the
// start of every record task (last writer wins - it is the in-flight reel), and
// the job poll reads it to scope capture progress to that reel instead of the
// whole kill plan.
func CaptureSelectionKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recording", "capture-selection.json")
}

// CaptureProgressKey is a non-committing status document for the in-flight
// recorder. It never makes a segment reusable; validated clips are still
// published only with the authoritative recording result.
func CaptureProgressKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recording", "capture-progress.json")
}

// RenderProgressKey is a non-committing status document for the in-flight
// editor. It never publishes render outputs; ready artifacts still come only
// from the render revision namespace.
func RenderProgressKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "render", "render-progress.json")
}

func CompositionResultKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "composition", "composition-result.json")
}

func FinalMP4Key(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "composition", "final.mp4")
}

// MomentsKey returns the durable JSON key for the job's scored moment index.
func MomentsKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "moments", "moments.json")
}

// RosterKey is the storage key for a job's roster scan result.
func RosterKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "roster.json")
}

// RecapPlanKey is the sidecar full-round plan used when match_recap is on.
// The job kill plan stays the Shorts burst windows; this artifact is the
// landscape recap ranges captured by HLAE.
func RecapPlanKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recap-plan.json")
}

// DeathPlanKey is the sidecar plan of the target's deaths, one clip per death.
func DeathPlanKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "death-plan.json")
}

func FullDemoFactsKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo", "facts.json")
}

func CinematicExternalKey(id uuid.UUID, round int) string {
	return path.Join(JobPrefix(id), "cinematic", fmt.Sprintf("external-r%02d.json", round))
}

func FullDemoPlanKey(id, planID uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo", "plans", planID.String()+".json")
}

func FullDemoCurrentPlanKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo", "current-plan.json")
}

func FullDemoVoicePrefix(id uuid.UUID, contentHash string) (string, error) {
	if err := ValidateArtifactToken("voice content hash", contentHash); err != nil {
		return "", err
	}
	return path.Join(JobPrefix(id), "full-demo", "voice", contentHash), nil
}

// FullDemoCaptureRevisionsPrefix holds one dir per Full Demo capture attempt.
func FullDemoCaptureRevisionsPrefix(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "recording", "revisions")
}

func FullDemoCapturePrefix(id, attemptID uuid.UUID) string {
	return path.Join(FullDemoCaptureRevisionsPrefix(id), attemptID.String())
}

func MediaAssetProvenanceKey(id uuid.UUID) string {
	return path.Join("editor-assets", id.String(), "provenance.json")
}

// FullDemoFaceitKey is optional FACEIT enrichment for Full Demo overlays.
// Workers read it as demooverlay.Enrichment JSON and never invent numbers.
func FullDemoFaceitKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo-faceit.json")
}

// FullDemoSteamAvatarsKey is the optional, immutable-at-admission snapshot of
// public Steam avatar metadata for a local Full Demo roster. It contains no
// FACEIT profile fields and lets a retry reproduce the accepted roster without
// looking up Steam again.
func FullDemoSteamAvatarsKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo-steam-avatars.json")
}

// FullDemoSourceKey is the user-selected overlay source for a Full Demo recap
// (premier / professional / faceit). It is a sidecar so the record task
// payload — and Asynq uniqueness — stay job-scoped, not source-scoped.
func FullDemoSourceKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "full-demo-source.json")
}

// TacticalIndexKey is the storage key for a job's tactical document: the round
// index, its classification, and the descriptor of the position blob.
func TacticalIndexKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "tactical", "tactical.json")
}

// TacticalPositionsKey is the storage key for the sidecar position blob the
// tactical document indexes. It is binary and seekable per round, so readers
// fetch one round instead of the whole match.
func TacticalPositionsKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "tactical", "positions.zvpos")
}

// TacticalStatusKey is the storage key for the tactical readiness document.
func TacticalStatusKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "tactical", "status.json")
}

// LibraryDemoPrefix is the storage prefix of one library demo: the demo file
// and the tactical artifacts scanned from it, removed together.
func LibraryDemoPrefix(id uuid.UUID) string {
	return path.Join("library", id.String())
}

// LibraryDemoKey is the storage key of a library demo file.
func LibraryDemoKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "demo.dem")
}

// LibraryTacticalIndexKey is the storage key of a library demo's tactical
// document, the same format as TacticalIndexKey.
func LibraryTacticalIndexKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "tactical.json")
}

// LibraryTacticalPositionsKey is the storage key of the position blob the
// library demo's tactical document indexes.
func LibraryTacticalPositionsKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "positions.zvpos")
}

// LibraryScanRunningKey holds the boot id of the process scanning a library demo, empty when none is.
func LibraryScanRunningKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "scan-running")
}

// LibraryScanCrashesKey counts the scans of a library demo that a fatal error of the process cut short.
func LibraryScanCrashesKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "scan-crashes")
}

// LibraryScanFailedBuildKey holds the Studio build that last failed a library demo or retried it on its own.
func LibraryScanFailedBuildKey(id uuid.UUID) string {
	return path.Join(LibraryDemoPrefix(id), "scan-failed-build")
}

// GenerateIntentKey is the storage key for a job's one-click generate intent:
// the latest accepted preset, music, and edit shown by the workbench. Record
// tasks carry their own immutable intent rather than reading this mutable view.
func GenerateIntentKey(id uuid.UUID) string {
	return path.Join(JobPrefix(id), "generate-intent.json")
}

// RenderVariantPrefix returns the durable storage prefix for a named render
// variant, such as a vertical Shorts pack or a future mobile render.
func RenderVariantPrefix(id uuid.UUID, variant string) (string, error) {
	if err := ValidateArtifactToken("render variant", variant); err != nil {
		return "", err
	}
	return path.Join(JobPrefix(id), "renders", variant), nil
}

// RenderVariantResultKey returns the JSON result key for a named render
// variant.
func RenderVariantResultKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "render-result.json"), nil
}

// RenderVariantStatusKey returns the durable status document key for a named
// render variant.
func RenderVariantStatusKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "status.json"), nil
}

// RenderVariantEditDocumentKey returns the stable user/edit intent document key
// for a named render variant.
func RenderVariantEditDocumentKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "edit-document.json"), nil
}

// RenderVariantEditManifestKey returns the compiled editor manifest key for a
// named render variant.
func RenderVariantEditManifestKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "edit-manifest.json"), nil
}

// RenderVariantPackManifestKey returns the publish-pack manifest key for a
// named render variant.
func RenderVariantPackManifestKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "pack-manifest.json"), nil
}

// RenderVariantPublishSummaryKey returns the markdown summary key for a named
// render variant.
func RenderVariantPublishSummaryKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "publish-summary.md"), nil
}

// RenderVariantVideoKey returns the MP4 key for one video artifact inside a
// named render variant.
func RenderVariantVideoKey(id uuid.UUID, variant, name string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	if err := ValidateArtifactToken("artifact name", name); err != nil {
		return "", err
	}
	return path.Join(prefix, "videos", name+".mp4"), nil
}

// RenderVariantGalleryKey returns the HTML gallery key for a named render
// variant.
func RenderVariantGalleryKey(id uuid.UUID, variant string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	return path.Join(prefix, "index.html"), nil
}

// RenderVariantLogKey returns a log artifact key for a named render variant.
func RenderVariantLogKey(id uuid.UUID, variant, name string) (string, error) {
	prefix, err := RenderVariantPrefix(id, variant)
	if err != nil {
		return "", err
	}
	if err := ValidateArtifactToken("log name", name); err != nil {
		return "", err
	}
	return path.Join(prefix, "logs", name+".log"), nil
}

// ValidateArtifactToken rejects values that cannot safely be used as one
// artifact-name path component.
func ValidateArtifactToken(label, value string) error {
	if !artifactTokenPattern.MatchString(value) {
		return fmt.Errorf("invalid %s %q", label, value)
	}
	return nil
}
