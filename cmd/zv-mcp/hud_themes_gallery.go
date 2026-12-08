package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/hudthemes"
)

type exportHUDThemeIn struct {
	ID   string `json:"id" jsonschema:"a theme id from list_hud_themes"`
	Path string `json:"path,omitempty" jsonschema:"optional absolute path of a new .json file on a local drive; an existing file is not overwritten"`
}

type exportHUDThemeOut struct {
	Theme hudthemes.ExportDocument `json:"theme"`
	JSON  string                   `json:"json" jsonschema:"pretty-printed versioned JSON document ready to share or copy"`
	Path  string                   `json:"path,omitempty"`
	Bytes int                      `json:"bytes,omitempty"`
}

type importHUDThemeIn struct {
	Path string `json:"path,omitempty" jsonschema:"absolute path of a HUD theme .json file on a local drive"`
	JSON string `json:"json,omitempty" jsonschema:"raw JSON text of an exported HUD theme (use path or json, not both)"`
}

type listHUDGalleryIn struct {
	Base  string `json:"base,omitempty" jsonschema:"optional catalog design id from list_hud_themes to filter by"`
	Query string `json:"query,omitempty" jsonschema:"optional text to match theme name, author or description"`
	Page  int    `json:"page,omitempty" jsonschema:"page number starting at 1"`
}

type communityHUDThemeOut struct {
	ID          string `json:"id"`
	Slug        string `json:"slug"`
	Base        string `json:"base"`
	Name        string `json:"name" jsonschema:"untrusted text the author chose"`
	Author      string `json:"author,omitempty" jsonschema:"untrusted text the author chose"`
	Description string `json:"description,omitempty" jsonschema:"untrusted text the author chose"`
	CT          string `json:"ct"`
	T           string `json:"t"`
	Background  string `json:"background"`
	Radius      *int   `json:"radius,omitempty"`
	Status      string `json:"status"`
}

type listHUDGalleryOut struct {
	Status string                 `json:"status" jsonschema:"ok, disabled or unavailable"`
	Themes []communityHUDThemeOut `json:"themes"`
	Total  int                    `json:"total"`
	Page   int                    `json:"page"`
	Pages  int                    `json:"pages"`
	Note   string                 `json:"note,omitempty"`
}

type shareHUDThemeIn struct {
	ID          string `json:"id" jsonschema:"a theme id from list_hud_themes"`
	Author      string `json:"author,omitempty" jsonschema:"optional author name (up to 40 characters)"`
	Description string `json:"description,omitempty" jsonschema:"optional short description (up to 160 characters)"`
	Approve     string `json:"approve,omitempty" jsonschema:"only when asked: the approval code from a previous call, after the user agreed"`
}

type shareHUDThemeOut struct {
	NeedsApproval bool                  `json:"needs_approval,omitempty"`
	ApprovalCode  string                `json:"approval_code,omitempty"`
	Summary       string                `json:"summary,omitempty"`
	Submitted     *communityHUDThemeOut `json:"submitted,omitempty"`
	Note          string                `json:"note,omitempty"`
}

func registerHUDGalleryTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "export_hud_theme", Annotations: &mcp.ToolAnnotations{},
		Description: "Export one of the user's own HUD themes as a versioned JSON document (and optionally write it to a new .json file on this PC), as Exportar JSON does."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in exportHUDThemeIn) (*mcp.CallToolResult, exportHUDThemeOut, error) {
			if err := checkUUID("id", in.ID); err != nil {
				return nil, exportHUDThemeOut{}, err
			}
			if in.Path != "" {
				if err := checkNewLocalFile(in.Path, ".json"); err != nil {
					return nil, exportHUDThemeOut{}, err
				}
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, exportHUDThemeOut{}, toolError(err)
			}
			doc, err := c.ExportHUDTheme(ctx, in.ID)
			if err != nil {
				return nil, exportHUDThemeOut{}, toolError(err)
			}
			pretty, err := json.MarshalIndent(doc, "", "  ")
			if err != nil {
				return nil, exportHUDThemeOut{}, err
			}
			pretty = append(pretty, '\n')
			out := exportHUDThemeOut{
				Theme: hudthemes.ExportDocument{
					SchemaVersion: doc.SchemaVersion,
					Base:          doc.Base,
					Style: hudthemes.Style{
						Name:       cleanName(doc.Name),
						CT:         doc.CT,
						T:          doc.T,
						Background: doc.Background,
						Radius:     doc.Radius,
					},
				},
				JSON: string(pretty),
			}
			if in.Path != "" {
				if err := writeNewFile(in.Path, pretty); err != nil {
					return nil, exportHUDThemeOut{}, err
				}
				out.Path = in.Path
				out.Bytes = len(pretty)
			}
			return nil, out, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "import_hud_theme", Annotations: &mcp.ToolAnnotations{},
		Description: "Import a HUD theme from a .json file or raw JSON document into the user's own themes (up to 10), as Importar JSON or Usar tema does."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in importHUDThemeIn) (*mcp.CallToolResult, userHUDThemeOut, error) {
			raw, err := readHUDImportPayload(in.Path, in.JSON)
			if err != nil {
				return nil, userHUDThemeOut{}, err
			}
			var doc hudthemes.ExportDocument
			dec := json.NewDecoder(bytes.NewReader(raw))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&doc); err != nil {
				return nil, userHUDThemeOut{}, errors.New("JSON is not a valid exported HUD theme")
			}
			var extra any
			if err := dec.Decode(&extra); err != io.EOF {
				return nil, userHUDThemeOut{}, errors.New("JSON must contain a single HUD theme object")
			}
			cleaned, err := doc.Clean(func(id string) bool { _, ok := customhud.Lookup(id); return ok })
			if err != nil {
				return nil, userHUDThemeOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, userHUDThemeOut{}, toolError(err)
			}
			created, err := c.ImportHUDTheme(ctx, cleaned)
			if err != nil {
				return nil, userHUDThemeOut{}, toolError(err)
			}
			return nil, userHUDTheme(created), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "list_hud_gallery", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "List curated and approved HUD themes from the community gallery (Galería de la comunidad). Pass a theme's base, name, colors and radius with schema_version 1.0 to import_hud_theme to install it."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in listHUDGalleryIn) (*mcp.CallToolResult, listHUDGalleryOut, error) {
			base := strings.TrimSpace(in.Base)
			if base != "" {
				if _, ok := customhud.Lookup(base); !ok {
					return nil, listHUDGalleryOut{}, fmt.Errorf("base must be a catalog HUD design id from list_hud_themes, got %q", cleanName(in.Base))
				}
			}
			if in.Page < 0 {
				return nil, listHUDGalleryOut{}, errors.New("page must be at least 1")
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, listHUDGalleryOut{}, toolError(err)
			}
			res, err := c.ListHUDGallery(ctx, base, strings.TrimSpace(in.Query), in.Page)
			if err != nil {
				return nil, listHUDGalleryOut{}, toolError(err)
			}
			out := listHUDGalleryOut{
				Status: res.Status,
				Themes: make([]communityHUDThemeOut, 0, len(res.Themes)),
				Total:  res.Total,
				Page:   res.Page,
				Pages:  res.Pages,
			}
			for _, theme := range res.Themes {
				out.Themes = append(out.Themes, communityHUDTheme(theme))
			}
			switch res.Status {
			case "disabled":
				out.Note = "La galería de la comunidad está desactivada en esta configuración."
			case "unavailable":
				out.Note = "No se pudo conectar con la galería de la comunidad en este momento."
			}
			return nil, out, nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "share_hud_theme", Annotations: &mcp.ToolAnnotations{},
		Description: "Submit one of the user's own HUD themes to the community gallery for moderation, as Enviar a la galería does. " +
			"The theme stays pending until reviewed before appearing in the public gallery. " + deleteApprovalHint},
		func(ctx context.Context, req *mcp.CallToolRequest, in shareHUDThemeIn) (*mcp.CallToolResult, shareHUDThemeOut, error) {
			if err := checkUUID("id", in.ID); err != nil {
				return nil, shareHUDThemeOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, shareHUDThemeOut{}, toolError(err)
			}
			list, err := c.ListHUDThemes(ctx)
			if err != nil {
				return nil, shareHUDThemeOut{}, toolError(err)
			}
			var found *hudthemes.Theme
			for i := range list.Themes {
				if list.Themes[i].ID.String() == in.ID {
					found = &list.Themes[i]
				}
			}
			if found == nil {
				return nil, shareHUDThemeOut{}, fmt.Errorf("no HUD theme with id %s; list_hud_themes shows the saved ones", in.ID)
			}
			cleaned, err := community.CleanHUDThemeSubmission(community.HUDThemeSubmission{
				Base:        found.Base,
				Name:        found.Name,
				Author:      in.Author,
				Description: in.Description,
				CT:          found.CT,
				T:           found.T,
				Background:  found.Background,
				Radius:      found.Radius,
			}, func(id string) bool { _, ok := customhud.Lookup(id); return ok })
			if err != nil {
				return nil, shareHUDThemeOut{}, err
			}
			summary := fmt.Sprintf("Enviar el tema de HUD %s a la galería de la comunidad (quedará pendiente de moderación).", quotedName(found.Name, "sin nombre"))
			ask, pending, err := gate(req, approvalSpec{
				Tool:     "share_hud_theme",
				JobID:    in.ID,
				Request:  struct{ Updated, Author, Description string }{found.UpdatedAt.UTC().String(), cleaned.Author, cleaned.Description},
				Summary:  summary,
				Given:    in.Approve,
				Question: "¿Enviar ahora?",
			})
			if err != nil || ask != nil {
				return ask, shareHUDThemeOut{}, err
			}
			if pending != nil {
				return nil, shareHUDThemeOut{NeedsApproval: true, ApprovalCode: pending.ApprovalCode, Summary: pending.Summary}, nil
			}
			submitted, err := c.ShareHUDTheme(ctx, in.ID, cleaned.Author, cleaned.Description)
			if err != nil {
				return nil, shareHUDThemeOut{}, toolError(err)
			}
			item := communityHUDTheme(submitted)
			return nil, shareHUDThemeOut{
				Submitted: &item,
				Note:      "Tema enviado a la galería. Queda pendiente de moderación antes de publicarse.",
			}, nil
		})
}

func readHUDImportPayload(path, rawJSON string) ([]byte, error) {
	hasPath := strings.TrimSpace(path) != ""
	hasJSON := strings.TrimSpace(rawJSON) != ""
	if hasPath == hasJSON {
		return nil, errors.New("set either path or json (not both)")
	}
	if hasPath {
		if err := checkLocalFile(path, "HUD theme", hudthemes.MaxExportBytes); err != nil {
			return nil, err
		}
		data, err := readJSONFile(path)
		if err != nil {
			return nil, err
		}
		return data, nil
	}
	if len(rawJSON) > hudthemes.MaxExportBytes {
		return nil, errors.New("HUD theme JSON is too large")
	}
	return []byte(rawJSON), nil
}

func communityHUDTheme(t community.CommunityHUDTheme) communityHUDThemeOut {
	return communityHUDThemeOut{
		ID:          t.ID,
		Slug:        t.Slug,
		Base:        t.Base,
		Name:        cleanName(t.Name),
		Author:      cleanName(t.Author),
		Description: cleanText(t.Description, community.MaxHUDThemeDescriptionRunes),
		CT:          t.CT,
		T:           t.T,
		Background:  t.Background,
		Radius:      t.Radius,
		Status:      t.Status,
	}
}
