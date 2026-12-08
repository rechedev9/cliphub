package tuiclient

import (
	"context"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"

	"github.com/rechedev9/cliphub/internal/artifacts"
	"github.com/rechedev9/cliphub/internal/tacticalplan"
)

// CreateJobResponse is the body of POST /api/jobs and /parse.
type CreateJobResponse struct {
	ID     string `json:"id"`
	Status string `json:"status"`
}

// EnqueueResponse is the body of the record/compose/render enqueue endpoints.
type EnqueueResponse struct {
	ID        string `json:"id"`
	Task      string `json:"task,omitempty"`
	Status    string `json:"status,omitempty"`
	Variant   string `json:"variant,omitempty"`
	Duplicate bool   `json:"duplicate,omitempty"`
}

// ListJobs returns the most recent jobs (kill_plan omitted), newest first.
func (c *Client) ListJobs(ctx context.Context, limit int) ([]Job, error) {
	if limit <= 0 {
		limit = 50
	}
	var out struct {
		Jobs []Job `json:"jobs"`
	}
	if err := c.getJSON(ctx, "/api/jobs"+query(map[string]string{"limit": strconv.Itoa(limit)}), &out); err != nil {
		return nil, err
	}
	return out.Jobs, nil
}

// GetJob returns one job, including its kill plan when parsed.
func (c *Client) GetJob(ctx context.Context, id string) (Job, error) {
	var job Job
	err := c.getJSON(ctx, jobPath(id), &job)
	return job, err
}

// CreateJob uploads a .dem file. When targetSteamID is empty the orchestrator
// runs the roster scan flow (job ends in "scanned", awaiting a target pick);
// when set, it parses straight to a kill plan.
func (c *Client) CreateJob(ctx context.Context, demoPath, targetSteamID string) (CreateJobResponse, error) {
	config := configJSON(map[string]string{"target_steamid": targetSteamID})
	var out CreateJobResponse
	err := c.uploadMultipart(ctx, upload{Path: "/api/jobs", FileField: "demo", FilePath: demoPath, Fields: configField(config)}, &out)
	return out, err
}

// StartParse assigns a target player to a scanned (or re-parses a parsed) job
// and enqueues parsing.
func (c *Client) StartParse(ctx context.Context, id, targetSteamID string) (CreateJobResponse, error) {
	body := map[string]string{"target_steamid": targetSteamID}
	var out CreateJobResponse
	err := c.doJSON(ctx, http.MethodPost, jobPath(id)+"/parse", body, &out)
	return out, err
}

// GetPlan returns the kill plan, or a 409 APIError if not parsed.
func (c *Client) GetPlan(ctx context.Context, id string) (Plan, error) {
	var plan Plan
	err := c.getJSON(ctx, jobPath(id)+"/plan", &plan)
	return plan, err
}

func (c *Client) GetRecapPlan(ctx context.Context, id string) (Plan, error) {
	var plan Plan
	err := c.getJSON(ctx, jobPath(id)+"/recap-plan", &plan)
	return plan, err
}

// GetRoster returns the roster scan, or a 409 APIError if the scan
// has not finished.
func (c *Client) GetRoster(ctx context.Context, id string) (RosterResult, error) {
	var roster RosterResult
	err := c.getJSON(ctx, jobPath(id)+"/roster", &roster)
	return roster, err
}

// GetMoments returns the scored moments, or a 409 APIError if not ready.
func (c *Client) GetMoments(ctx context.Context, id string) (MomentsDocument, error) {
	return c.FilterMoments(ctx, MomentsQuery{JobID: id})
}

// MomentsQuery asks for the moments of one job that pass a filter; empty
// fields match everything (internal/moments.Filter).
type MomentsQuery struct {
	JobID  string
	Weapon string
	Kinds  []string
	Side   string
	// Player keeps one player's plays of a multi-POV job, by SteamID64 or name.
	Player string
}

// FilterMoments returns the scored moments that pass the query's filter.
func (c *Client) FilterMoments(ctx context.Context, q MomentsQuery) (MomentsDocument, error) {
	values := url.Values{}
	if q.Weapon != "" {
		values.Set("weapon", q.Weapon)
	}
	for _, kind := range q.Kinds {
		values.Add("kind", kind)
	}
	if q.Side != "" {
		values.Set("side", q.Side)
	}
	if q.Player != "" {
		values.Set("player", q.Player)
	}
	path := jobPath(q.JobID) + "/moments"
	if len(values) > 0 {
		path += "?" + values.Encode()
	}
	var doc MomentsDocument
	err := c.getJSON(ctx, path, &doc)
	return doc, err
}

// GetDeaths lists one clip per death of the job's player, in match order.
func (c *Client) GetDeaths(ctx context.Context, id string) (MomentsDocument, error) {
	var doc MomentsDocument
	err := c.getJSON(ctx, jobPath(id)+"/deaths", &doc)
	return doc, err
}

// StartRecording enqueues HLAE/CS2 recording. An empty preset uses the default;
// empty segmentIDs records every segment in the plan.
func (c *Client) StartRecording(ctx context.Context, id, preset string, segmentIDs []string) (EnqueueResponse, error) {
	body := map[string]any{}
	if preset != "" {
		body["preset"] = preset
	}
	if len(segmentIDs) > 0 {
		body["segment_ids"] = segmentIDs
	}
	var out EnqueueResponse
	err := c.doJSON(ctx, http.MethodPost, jobPath(id)+"/record", body, &out)
	return out, err
}

// StartCompose enqueues the final concat/composition of the recorded segments.
func (c *Client) StartCompose(ctx context.Context, id string) (EnqueueResponse, error) {
	var out EnqueueResponse
	err := c.doJSON(ctx, http.MethodPost, jobPath(id)+"/compose", nil, &out)
	return out, err
}

// StartRenderVariant enqueues rendering of a named preset variant into a
// publish-ready Short.
func (c *Client) StartRenderVariant(ctx context.Context, id, variant string) (EnqueueResponse, error) {
	var out EnqueueResponse
	err := c.doJSON(ctx, http.MethodPost, renderPath(id, variant), map[string]any{}, &out)
	return out, err
}

// GetRenderVariant returns the state of one render variant, or a 404 APIError
// when it has never been requested.
func (c *Client) GetRenderVariant(ctx context.Context, id, variant string) (RenderVariantState, error) {
	var state RenderVariantState
	err := c.getJSON(ctx, renderPath(id, variant), &state)
	return state, err
}

// DownloadFinal streams the composed MP4 to dst. Returns a 409 APIError when the
// job has not been composed yet.
func (c *Client) DownloadFinal(ctx context.Context, id string, dst io.Writer) error {
	_, err := c.stream(ctx, jobPath(id)+"/final", dst)
	return err
}

// Capabilities reports which media stages (record/render/compose/stream) are
// configured on the orchestrator host.
func (c *Client) Capabilities(ctx context.Context) (Capabilities, error) {
	var caps Capabilities
	err := c.getJSON(ctx, "/api/capabilities", &caps)
	return caps, err
}

// Presets returns the render preset registry.
func (c *Client) Presets(ctx context.Context) (PresetList, error) {
	var list PresetList
	err := c.getJSON(ctx, "/api/presets", &list)
	return list, err
}

// formField is one text part of a multipart upload.
type formField struct{ Name, Value string }

// upload is one multipart POST: text Fields first, then the file part, since
// the server reads fields such as a library tag before the file.
type upload struct {
	Path      string
	FileField string
	FilePath  string
	Fields    []formField
}

// configField is the "config" JSON field POST /api/jobs and /api/stream-jobs accept.
func configField(config string) []formField {
	return []formField{{Name: "config", Value: config}}
}

// uploadMultipart posts u and decodes the JSON response into out.
func (c *Client) uploadMultipart(ctx context.Context, u upload, out any) error {
	path, filePath := u.Path, u.FilePath
	f, err := os.Open(filePath) // #nosec G304 -- operator-chosen local upload path
	if err != nil {
		return fmt.Errorf("open %s: %w", filePath, err)
	}
	defer f.Close()

	pr, pw := io.Pipe()
	defer pr.Close()
	defer pw.Close()
	mw := multipart.NewWriter(pw)

	// Build the request before starting the writer goroutine: if the request
	// fails to build, close the pipe and return without a goroutine that would
	// otherwise block forever writing to a body nobody reads.
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, pr)
	if err != nil {
		_ = pw.Close()
		return fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())

	done := make(chan struct{})
	go func() {
		defer close(done)
		var werr error
		defer func() { _ = pw.CloseWithError(werr) }()
		for _, field := range u.Fields {
			if werr = mw.WriteField(field.Name, field.Value); werr != nil {
				return
			}
		}
		part, err := mw.CreateFormFile(u.FileField, filepath.Base(filePath))
		if err != nil {
			werr = err
			return
		}
		if _, werr = io.Copy(part, f); werr != nil {
			return
		}
		werr = mw.Close()
	}()

	err = c.send(req, http.MethodPost, path, out)
	// A rejection or cancelled transport may stop reading before EOF. Closing
	// the reader releases the owned writer before its input file is closed.
	_ = pr.Close()
	<-done
	return err
}

// jobPath is the escaped URL path of one job.
func jobPath(id string) string {
	return "/api/jobs/" + url.PathEscape(id)
}

func (c *Client) JobTacticalStatus(ctx context.Context, id string) (artifacts.TacticalStatus, error) {
	var out artifacts.TacticalStatus
	err := c.getJSON(ctx, jobPath(id)+"/tactical/status", &out)
	return out, err
}

func (c *Client) StartJobTactical(ctx context.Context, id string) (artifacts.TacticalStatus, error) {
	var out artifacts.TacticalStatus
	err := c.doJSON(ctx, http.MethodPost, jobPath(id)+"/tactical", nil, &out)
	return out, err
}

func (c *Client) JobTacticalPlan(ctx context.Context, id string) (tacticalplan.Document, error) {
	var out tacticalplan.Document
	err := c.getJSON(ctx, jobPath(id)+"/tactical", &out)
	return out, err
}

func (c *Client) JobTacticalRound(ctx context.Context, id string, round int) (TacticalRoundFrames, error) {
	var out TacticalRoundFrames
	err := c.getJSON(ctx, jobPath(id)+"/tactical/rounds/"+strconv.Itoa(round), &out)
	return out, err
}
