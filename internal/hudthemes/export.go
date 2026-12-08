package hudthemes

import (
	"fmt"
	"strings"
	"unicode"
)

const (
	ExportSchemaVersion = "1.0"
	MaxExportBytes      = 16 << 10
)

type ExportDocument struct {
	SchemaVersion string `json:"schema_version"`
	Base          string `json:"base"`
	Style
}

func Export(t Theme) ExportDocument {
	copyTheme := t.Copy()
	return ExportDocument{
		SchemaVersion: ExportSchemaVersion,
		Base:          copyTheme.Base,
		Style:         copyTheme.Style,
	}
}

func (d ExportDocument) Clean(validBase func(string) bool) (ExportDocument, error) {
	d.SchemaVersion = strings.TrimSpace(d.SchemaVersion)
	if d.SchemaVersion != ExportSchemaVersion {
		return ExportDocument{}, fmt.Errorf("schema_version must be %q", ExportSchemaVersion)
	}
	d.Base = strings.TrimSpace(d.Base)
	if validBase == nil || !validBase(d.Base) {
		return ExportDocument{}, fmt.Errorf("base must be a HUD design id from the catalog")
	}
	style, err := d.Style.Clean()
	if err != nil {
		return ExportDocument{}, err
	}
	d.Style = style
	return d, nil
}

func ExportFilename(name string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			b.WriteRune(r)
			lastDash = false
		case unicode.IsSpace(r) || r == '-' || r == '_':
			if b.Len() > 0 && !lastDash {
				b.WriteByte('-')
				lastDash = true
			}
		}
		if b.Len() >= 48 {
			break
		}
	}
	slug := strings.Trim(b.String(), "-")
	if slug == "" {
		return "hud-theme.json"
	}
	return "hud-theme-" + slug + ".json"
}
