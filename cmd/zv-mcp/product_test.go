package main

import (
	"strings"
	"testing"
)

func TestStudioServerIdentityIsPinned(t *testing.T) {
	impl := studioImplementation()
	if impl.Name != "cliphub-studio" {
		t.Errorf("MCP server Name = %q, want \"cliphub-studio\": it is an internal identifier that existing MCP client configs use, and renaming it leaves current users without the server (ADR-001 in docs/shaping/socialpro-studio.md: SocialPro Studio changes the visible brand only)", impl.Name)
	}
	if impl.Title != productName || !strings.HasPrefix(serverInstructions, productName) {
		t.Errorf("MCP Title = %q and serverInstructions must open with %q", impl.Title, productName)
	}
}
