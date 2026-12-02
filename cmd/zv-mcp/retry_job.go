package main

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type retryJobIn struct {
	JobID string `json:"job_id" jsonschema:"job_id of the failed match to retry from its saved demo"`
}

type retryJobOut struct {
	Summary string `json:"summary"`
	Status  string `json:"status,omitempty"`
}

func registerRetryJobTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "retry_job",
		Description: "Retry a failed match from the demo Studio already kept, as Reintentar does in Partidas. " +
			"A scan, parse, parse_timeout, or an interrupted or cancelled analysis runs again. " +
			"A failure after analysis (capture, Steam, a stalled capture, or a cancel or interrupt after the analysis) returns the match to ready without opening CS2. " +
			"A running job, or a demo retry cannot fix (an old CS2 build, a POV demo, a cut demo), is refused. " +
			"capture_incompatible needs a Studio restart first, not this tool.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in retryJobIn) (*mcp.CallToolResult, retryJobOut, error) {
		if err := checkUUID("job_id", in.JobID); err != nil {
			return nil, retryJobOut{}, err
		}
		c, err := s.client(ctx)
		if err != nil {
			return nil, retryJobOut{}, toolError(err)
		}
		res, err := c.RetryJob(ctx, in.JobID)
		if err != nil {
			return nil, retryJobOut{}, toolError(err)
		}
		return nil, retryJobOut{Summary: "Reintento pedido. La demo guardada se vuelve a analizar, o la partida queda lista para crear, sin abrir CS2.", Status: res.Status}, nil
	})
}
