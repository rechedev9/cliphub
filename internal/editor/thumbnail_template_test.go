package editor

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/rechedev9/cliphub/internal/playercard"
)

const testOverlayRendererFlag = "--cliphub-render-overlay"

func runFakeEditorOverlayRenderer(requestPath string) error {
	raw, err := os.ReadFile(requestPath)
	if err != nil {
		return err
	}
	var req struct {
		HTMLPath   string `json:"html_path"`
		OutputPath string `json:"output_path"`
		Width      int    `json:"width"`
		Height     int    `json:"height"`
	}
	if err := json.Unmarshal(raw, &req); err != nil {
		return err
	}
	if _, err := os.Stat(req.HTMLPath); err != nil {
		return err
	}
	img := image.NewRGBA(image.Rect(0, 0, req.Width, req.Height))
	for y := 0; y < req.Height; y++ {
		for x := 0; x < req.Width; x++ {
			img.Set(x, y, color.RGBA{R: uint8((x + y) % 255), G: 40, B: 90, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return err
	}
	return os.WriteFile(req.OutputPath, buf.Bytes(), 0o600)
}

func sampleJPEGBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{R: 25, G: 110, B: 190, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func samplePNGBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestBuildEditorialThumbnailHTMLWithAndWithoutBrandKit(t *testing.T) {
	bg := sampleJPEGBytes(t, 1280, 720)
	logo := samplePNGBytes(t, 64, 64)

	brandedHTML, err := BuildEditorialThumbnailHTML(ThumbnailTemplateInput{
		Background: bg,
		Title:      "ACE <script>alert(1)</script> EN MIRAGE\n",
		Brand: &playercard.Brand{
			ChannelName: "RecheCS",
			Logo:        logo,
		},
	})
	if err != nil {
		t.Fatalf("build branded HTML: %v", err)
	}
	doc := string(brandedHTML)
	if !strings.Contains(doc, "width:1280px;height:720px") {
		t.Fatal("missing 1280x720 viewport in HTML")
	}
	if !strings.Contains(doc, "@font-face{font-family:'Thumbnail Display'") || !strings.Contains(doc, "@font-face{font-family:'Thumbnail Sans'") {
		t.Fatal("missing embedded HUD/Card fonts in HTML")
	}
	if !strings.Contains(doc, "data:image/jpeg;base64,") {
		t.Fatal("missing background data URI")
	}
	if !strings.Contains(doc, "RecheCS") || !strings.Contains(doc, `class="brand-logo"`) {
		t.Fatal("missing brand kit channel name or logo")
	}
	if strings.Contains(doc, "<script>alert(1)</script>") {
		t.Fatal("title was not HTML-escaped")
	}
	if !strings.Contains(doc, "ACE &lt;script&gt;alert(1)&lt;/script&gt; EN MIRAGE") {
		t.Fatalf("expected escaped headline in HTML")
	}

	plainHTML, err := BuildEditorialThumbnailHTML(ThumbnailTemplateInput{
		Background: bg,
		Title:      "CLUTCH 1V4 CON AWP EN INFERNO EN LA RONDA DECISIVA DEL PARTIDO",
		Brand:      nil,
	})
	if err != nil {
		t.Fatalf("build unbranded HTML: %v", err)
	}
	plainDoc := string(plainHTML)
	if strings.Contains(plainDoc, `class="brand"`) {
		t.Fatal("expected no brand block when brand kit is empty")
	}
	if !strings.Contains(plainDoc, `class="headline size-sm"`) {
		t.Fatal("expected long headline to adopt smaller size class")
	}

	if _, err := BuildEditorialThumbnailHTML(ThumbnailTemplateInput{Background: []byte("not-an-image")}); err == nil {
		t.Fatal("expected error for invalid background image")
	}
}

func TestRenderEditorialThumbnailJPEGHandlesMissingRendererAndExports1280x720(t *testing.T) {
	bg := sampleJPEGBytes(t, 1280, 720)
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", "")
	_, err := RenderEditorialThumbnailJPEG(context.Background(), "ffmpeg", ThumbnailTemplateInput{
		Background: bg,
		Title:      "ACE EN MIRAGE",
	})
	if !errors.Is(err, ErrOverlayRendererUnavailable) {
		t.Fatalf("missing renderer err = %v, want ErrOverlayRendererUnavailable", err)
	}

	ffmpeg, err := exec.LookPath("ffmpeg")
	if err != nil {
		t.Skip("ffmpeg not on PATH")
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("ZV_OVERLAY_RENDERER_PATH", self)
	t.Setenv("ZV_OVERLAY_RENDERER_APP", "")

	out, err := RenderEditorialThumbnailJPEG(context.Background(), ffmpeg, ThumbnailTemplateInput{
		Background: bg,
		Title:      "4K DE ALEX EN MIRAGE",
		Brand: &playercard.Brand{
			ChannelName: "Mi Canal",
			Logo:        samplePNGBytes(t, 48, 48),
		},
	})
	if err != nil {
		t.Fatalf("render editorial thumbnail: %v", err)
	}
	if len(out) == 0 || len(out) > YouTubeThumbnailMaxBytes {
		t.Fatalf("rendered jpeg size = %d bytes", len(out))
	}
	decoded, err := jpeg.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatalf("decode jpeg: %v", err)
	}
	if decoded.Bounds().Dx() != YouTubeThumbnailWidth || decoded.Bounds().Dy() != YouTubeThumbnailHeight {
		t.Fatalf("dims = %dx%d, want 1280x720", decoded.Bounds().Dx(), decoded.Bounds().Dy())
	}
}
