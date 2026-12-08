package hudthemes

import (
	"testing"

	"github.com/google/uuid"
)

func TestExportDocumentCleanNormalizesAndValidates(t *testing.T) {
	radius := 8
	theme := Theme{
		ID:    uuid.New(),
		Base:  "arena",
		Style: Style{Name: "Mi tema", CT: "42C9E8", T: "FFB32C", Background: "101927", Radius: &radius},
	}
	exported := Export(theme)
	if exported.SchemaVersion != ExportSchemaVersion || exported.Base != "arena" || exported.Radius == nil || *exported.Radius != 8 {
		t.Fatalf("exported = %+v", exported)
	}
	*exported.Radius = 1
	if *theme.Radius != 8 {
		t.Fatal("Export shared radius pointer with source theme")
	}

	dirty := ExportDocument{
		SchemaVersion: " 1.0 ",
		Base:          " prism ",
		Style:         Style{Name: "  Azul  ", CT: "#42c9e8", T: "#ffb32c", Background: "#101927", Radius: &radius},
	}
	cleaned, err := dirty.Clean(func(id string) bool { return id == "prism" })
	if err != nil {
		t.Fatalf("Clean failed: %v", err)
	}
	if cleaned.Base != "prism" || cleaned.Name != "Azul" || cleaned.CT != "42C9E8" || cleaned.T != "FFB32C" || cleaned.Background != "101927" {
		t.Fatalf("cleaned = %+v", cleaned)
	}

	bad := []ExportDocument{
		{SchemaVersion: "2.0", Base: "prism", Style: Style{Name: "A", CT: "111111", T: "222222", Background: "333333"}},
		{SchemaVersion: "1.0", Base: "unknown", Style: Style{Name: "A", CT: "111111", T: "222222", Background: "333333"}},
		{SchemaVersion: "1.0", Base: "prism", Style: Style{Name: "A\x00", CT: "111111", T: "222222", Background: "333333"}},
		{SchemaVersion: "1.0", Base: "prism", Style: Style{Name: "A", CT: "GGGGGG", T: "222222", Background: "333333"}},
	}
	for i, tc := range bad {
		if _, err := tc.Clean(func(id string) bool { return id == "prism" }); err == nil {
			t.Errorf("case %d accepted invalid export document", i)
		}
	}
}

func TestExportFilenameSanitizesThemeNames(t *testing.T) {
	if got := ExportFilename("  Hielo Nórdico / Pro! "); got != "hud-theme-hielo-nrdico-pro.json" {
		t.Fatalf("filename = %q", got)
	}
	if got := ExportFilename("!!!"); got != "hud-theme.json" {
		t.Fatalf("fallback filename = %q", got)
	}
}
