package main

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func compactClient(t *testing.T, server *mcp.Server) *mcp.ClientSession {
	t.Helper()
	if err := registerCompactTools(t.Context(), server); err != nil {
		t.Fatal(err)
	}
	return connectWith(t, server, nil)
}

func appsOptions(types any) *mcp.ClientOptions {
	caps := &mcp.ClientCapabilities{}
	caps.AddExtension("io.modelcontextprotocol/ui", map[string]any{"mimeTypes": types})
	return &mcp.ClientOptions{Capabilities: caps}
}

func TestCompactKeepsAppsAndRoutesEveryOperation(t *testing.T) {
	server := mcp.NewServer(studioImplementation(), &mcp.ServerOptions{PageSize: 17})
	registerTools(server, closedStudio(t))
	full := connectWith(t, server, nil)
	var original []*mcp.Tool
	for tool, err := range full.Tools(t.Context(), nil) {
		if err != nil {
			t.Fatal(err)
		}
		original = append(original, tool)
	}
	plain := compactClient(t, server)
	cs := connectWith(t, server, appsOptions([]string{"text/html", appMIMEType}))
	visible := map[string]*mcp.Tool{}
	for tool, err := range cs.Tools(t.Context(), nil) {
		if err != nil {
			t.Fatal(err)
		}
		visible[tool.Name] = tool
	}
	for _, name := range []string{"studio_status", "list_hud_themes", "plan_full_demo", "get_player_card", "list_short_options", "list_videos", "list_stream_videos", searchAPIName, runScriptName, readName, actionName} {
		if visible[name] == nil {
			t.Errorf("missing %s", name)
		}
	}
	if len(visible) != 28 {
		t.Errorf("unexpected MCP Apps catalog: %d tools", len(visible))
	}
	f := codeModeFixture{cs: cs}
	index, failed := f.text(t, &mcp.CallToolParams{Name: searchAPIName})
	if failed {
		t.Fatal(index)
	}
	for _, tool := range original {
		route := runScriptName
		if visible[tool.Name] != nil {
			route = "direct"
		} else if tool.Meta["ui"] != nil || strings.HasPrefix(tool.Name, "wait_for_") || strings.HasPrefix(tool.Name, "choose_") {
			t.Errorf("%s must be called directly", tool.Name)
		} else if _, refused := refusal(tool); refused {
			route = actionName
		}
		if !strings.Contains("\n"+index, "\n"+tool.Name+" ["+route+"]") {
			t.Errorf("missing route %s for %s", route, tool.Name)
		}
	}
	checkPlainCatalog(t, plain, original)
	checkPlainCatalog(t, connectWith(t, server, appsOptions([]string{"text/html"})), original)
	checkPlainCatalog(t, connectWith(t, server, appsOptions(appMIMEType)), original)
	mixed, failed := f.text(t, &mcp.CallToolParams{Name: searchAPIName, Arguments: map[string]any{"names": []string{"list_matches", "create_job", "choose_hud"}}})
	for _, want := range []string{"list_matches(args:", "create_job [execute_action]", `"demo_id"`, "choose_hud [direct]"} {
		if failed || !strings.Contains(mixed, want) {
			t.Fatalf("missing %s in %s", want, mixed)
		}
	}
	guide, err := cs.ReadResource(t.Context(), &mcp.ReadResourceParams{URI: "studio://guide"})
	if err != nil || len(guide.Contents) != 1 || !strings.Contains(guide.Contents[0].Text, "job_demo_missing") {
		t.Fatalf("missing guide: %v", err)
	}
}

func checkPlainCatalog(t *testing.T, cs *mcp.ClientSession, original []*mcp.Tool) {
	t.Helper()
	var names []string
	for tool, err := range cs.Tools(t.Context(), nil) {
		if err != nil {
			t.Fatal(err)
		}
		names = append(names, tool.Name)
	}
	slices.Sort(names)
	if !slices.Equal(names, []string{actionName, readName, runScriptName, searchAPIName}) {
		t.Fatalf("plain catalog: %v", names)
	}
	f := codeModeFixture{cs: cs}
	index, failed := f.text(t, &mcp.CallToolParams{Name: searchAPIName})
	if failed || strings.Contains(index, "[direct]") {
		t.Fatal("plain search should route all operations through the four tools")
	}
	for _, tool := range original {
		route := actionName
		if tool.Annotations != nil && tool.Annotations.ReadOnlyHint {
			route = runScriptName
			if strings.HasPrefix(tool.Name, "wait_for_") || strings.HasPrefix(tool.Name, "choose_") || tool.Name == "get_song_audio" || tool.Name == "list_hud_themes" {
				route = readName
			}
		}
		if !strings.Contains("\n"+index, "\n"+tool.Name+" ["+route+"]") {
			t.Errorf("missing route %s for %s", route, tool.Name)
		}
	}
}

func TestCompactPickerUsesCallingClientsRoute(t *testing.T) {
	server := mcp.NewServer(studioImplementation(), nil)
	registerTools(server, closedStudio(t))
	plain := compactClient(t, server)
	apps := connectWith(t, server, appsOptions([]string{appMIMEType}))
	args := map[string]string{"job_id": "6f1c2a9e-3b7d-4c8a-9e21-5d4b3a2f1e0c"}
	direct := func() *mcp.CallToolParams {
		return &mcp.CallToolParams{Name: "choose_hud", Arguments: args}
	}
	wrapped := func() *mcp.CallToolParams {
		return &mcp.CallToolParams{Name: readName, Arguments: map[string]any{"name": "choose_hud", "arguments": args}}
	}
	f := codeModeFixture{cs: plain}
	schema, failed := f.text(t, &mcp.CallToolParams{Name: searchAPIName, Arguments: map[string]any{"names": []string{"choose_hud", "wait_for_job", "generate_short"}}})
	for _, want := range []string{"choose_hud [read_studio]", "wait_for_job [read_studio]", "generate_short [execute_action]", `"job_id"`, `"segment_ids"`} {
		if failed || !strings.Contains(schema, want) {
			t.Fatalf("missing %s", want)
		}
	}
	if r, err := plain.CallTool(t.Context(), direct()); err == nil && !r.IsError {
		t.Fatal("plain client bypassed read_studio")
	}
	a := codeModeFixture{cs: apps}
	if _, failed := a.text(t, wrapped()); !failed {
		t.Fatal("interactive client bypassed the picker")
	}
	want, failed := a.text(t, direct())
	if failed || !strings.Contains(want, "plan_full_demo") {
		t.Fatal(want)
	}
	if got, failed := f.text(t, wrapped()); failed || got != want {
		t.Fatalf("picker fallback lost choices: %s", got)
	}
}

func TestCompactSeparatesReadsActionsAndDirectCalls(t *testing.T) {
	server := mcp.NewServer(studioImplementation(), nil)
	var writes int
	mcp.AddTool(server, &mcp.Tool{Name: "write_test"}, func(_ context.Context, _ *mcp.CallToolRequest, in fakeEchoIn) (*mcp.CallToolResult, fakeEchoIn, error) {
		writes++
		return nil, in, nil
	})
	mcp.AddTool(server, &mcp.Tool{Name: "read_test", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true}}, func(_ context.Context, _ *mcp.CallToolRequest, in fakeEchoIn) (*mcp.CallToolResult, fakeEchoIn, error) {
		return nil, in, nil
	})
	cs := compactClient(t, server)
	f := codeModeFixture{cs: cs}
	for _, pair := range [][2]string{{readName, "read_test"}, {actionName, "write_test"}} {
		got, failed := f.text(t, &mcp.CallToolParams{Name: pair[0], Arguments: map[string]any{"name": pair[1], "arguments": map[string]string{"name": "test"}}})
		if failed || !strings.Contains(got, `"name":"test"`) {
			t.Fatalf("%v: %s", pair, got)
		}
	}
	for _, pair := range [][2]string{{readName, "write_test"}, {actionName, "read_test"}, {actionName, actionName}, {actionName, runScriptName}, {actionName, "unknown"}, {actionName, "write_test"}} {
		_, failed := f.text(t, &mcp.CallToolParams{Name: pair[0], Arguments: map[string]any{"name": pair[1], "arguments": map[string]any{}}})
		if !failed {
			t.Errorf("accepted %v", pair)
		}
	}
	if r, err := cs.CallTool(t.Context(), &mcp.CallToolParams{Name: "write_test", Arguments: map[string]string{"name": "hidden"}}); err == nil && !r.IsError {
		t.Error("direct hidden call succeeded")
	}
	if _, failure := f.run(t, `async () => studio.write_test({name:"hidden"})`); failure == "" {
		t.Error("script wrote")
	}
	reply, failure := f.run(t, `async () => (await studio.read_test({name:"visible"})).name`)
	if failure != "" || string(reply.Result) != `"visible"` || writes != 1 {
		t.Fatalf("reads=%s failure=%s writes=%d", reply.Result, failure, writes)
	}
}

func TestCompactPreservesApprovalSession(t *testing.T) {
	server := newAskServer(newApprover())
	cs := compactClient(t, server)
	invoke := func(cs *mcp.ClientSession, code string) (askOut, bool) {
		t.Helper()
		text, failed := (codeModeFixture{cs: cs}).text(t, &mcp.CallToolParams{Name: actionName, Arguments: map[string]any{"name": "ask", "arguments": map[string]string{"given": code}}})
		var out askOut
		if !failed && json.Unmarshal([]byte(text), &out) != nil {
			t.Fatalf("invalid result %s", text)
		}
		return out, failed
	}
	first, failed := invoke(cs, "")
	if failed || first.Approved || first.Code == "" {
		t.Fatal("no approval challenge")
	}
	if got, failed := invoke(cs, first.Code); failed || !got.Approved {
		t.Error("valid code refused")
	}
	if _, failed := invoke(cs, first.Code); !failed {
		t.Error("code reused")
	}
	for _, version := range []string{"", "2025-06-18"} {
		for _, action := range []string{"decline", "accept"} {
			asked := 0
			client := connectVersion(t, server, &mcp.ClientOptions{ElicitationHandler: func(context.Context, *mcp.ElicitRequest) (*mcp.ElicitResult, error) {
				asked++
				return &mcp.ElicitResult{Action: action}, nil
			}}, version)
			got, failed := invoke(client, "")
			if asked != 1 || got.Approved != (action == "accept") || failed != (action == "decline") || got.Code != "" {
				t.Errorf("%s %s: asked=%d failed=%t result=%+v", version, action, asked, failed, got)
			}
		}
	}
}
