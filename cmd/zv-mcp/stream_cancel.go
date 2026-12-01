package main

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type cancelStreamIn struct {
	ID      string `json:"id" jsonschema:"id of the stream whose render stopped making progress"`
	Approve string `json:"approve,omitempty" jsonschema:"only when asked: the approval code from a previous call, after the user agreed"`
}

func registerCancelStreamTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "cancel_stream", Annotations: &mcp.ToolAnnotations{DestructiveHint: new(true)},
		Description: "Cancel a stream render that stopped making progress, as Cancelar does next to Sin progreso desde hace X min in the Trabajos list. " +
			"Studio stops the worker if one still runs and marks the stream and its active render failed with a cancelled reason. " +
			"Use it only after the stream render has shown the same clip for 20 min. A stream with nothing in flight is refused. A download that is still moving is not offered in the UI. " + deleteApprovalHint},
		func(ctx context.Context, req *mcp.CallToolRequest, in cancelStreamIn) (*mcp.CallToolResult, cancelJobOut, error) {
			if err := checkUUID("id", in.ID); err != nil {
				return nil, cancelJobOut{}, err
			}
			summary := "Cancelar el stream que no avanza: se detiene y queda como fallido. Podrás importarlo de nuevo después."
			ok, err := sessionApprovals.approve(req, approvalSpec{Tool: "cancel_stream", JobID: in.ID, Summary: summary, Given: in.Approve, Question: "¿Cancelar ahora?"})
			if err != nil {
				return nil, cancelJobOut{}, err
			}
			if ok.Ask != nil {
				return ok.Ask, cancelJobOut{}, nil
			}
			if !ok.Approved {
				return nil, cancelJobOut{NeedsApproval: true, ApprovalCode: ok.Code, Summary: summary}, nil
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, cancelJobOut{}, toolError(err)
			}
			res, err := c.CancelStreamJob(ctx, in.ID)
			if err != nil {
				return nil, cancelJobOut{}, toolError(err)
			}
			return nil, cancelJobOut{Summary: summary, Cancelled: res.Cancelled, Renders: res.Renders}, nil
		})
}
