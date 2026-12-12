package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type languageInput struct {
	Language string `json:"language,omitempty" jsonschema:"es (Spanish), en (English), ru (Russian) or pt (Portuguese). Omit to read."`
}
type languagePreference struct {
	Language string `json:"language"`
}

func registerLanguageTool(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "studio_language", Description: "Read or set the desktop interface language for the next launch. Does not restart Studio."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in languageInput) (*mcp.CallToolResult, languagePreference, error) {
			if _, err := s.client(ctx); err != nil {
				return nil, languagePreference{}, toolError(err)
			}
			value, err := studioLanguage(filepath.Join(filepath.Dir(s.sessionPath), "language.txt"), in.Language)
			if err != nil {
				return nil, languagePreference{}, toolError(err)
			}
			return nil, languagePreference{Language: value}, nil
		})
}

func studioLanguage(file, language string) (string, error) {
	switch language {
	case "es", "en", "ru", "pt":
		return language, os.WriteFile(file, []byte(language), 0600)
	case "":
		raw, err := os.ReadFile(file)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
		switch v := strings.TrimSpace(string(raw)); v {
		case "en", "ru", "pt":
			return v, nil
		}
		return "es", nil
	default:
		return "", errors.New("expected es, en, ru or pt")
	}
}
