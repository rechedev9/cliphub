package main

import (
	"context"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// pinNegotiatedVersion stores the negotiated protocol version in the session's
// initialize params. Before SDK 1.9 the SDK picked input requests from the
// version the client asked for, so a newer client never saw the approval
// question. SDK 1.9 records the negotiated version itself; this stays as a
// guard until a behaviour test replaces protocol_test.go.
func pinNegotiatedVersion(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
		res, err := next(ctx, method, req)
		if err != nil || method != "initialize" {
			return res, err
		}
		params, okParams := req.GetParams().(*mcp.InitializeParams)
		result, okResult := res.(*mcp.InitializeResult)
		if okParams && okResult && params != nil && result != nil {
			params.ProtocolVersion = result.ProtocolVersion
		}
		return res, err
	}
}
