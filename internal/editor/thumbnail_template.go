package editor

import (
	"bytes"
	"context"
	"embed"
	"encoding/base64"
	"errors"
	"fmt"
	"html/template"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/rechedev9/cliphub/internal/htmlstill"
	"github.com/rechedev9/cliphub/internal/mediafont"
	"github.com/rechedev9/cliphub/internal/playercard"
)

//go:embed templates/thumbnail_editorial.html
var thumbnailTemplates embed.FS

const (
	ThumbnailTemplateNone      = "none"
	ThumbnailTemplateEditorial = "editorial"
	maxThumbnailImageBytes     = 10 << 20
	maxThumbnailTitleRunes     = 120
)

var ErrOverlayRendererUnavailable = errors.New("overlay renderer unavailable (ZV_OVERLAY_RENDERER_PATH)")

type ThumbnailTemplateInput struct {
	Background []byte
	Title      string
	Brand      *playercard.Brand
}

type thumbnailFontFace struct {
	Family string
	Weight int
	URL    template.URL
}

type thumbnailTemplateView struct {
	Fonts          []thumbnailFontFace
	Width          int
	Height         int
	Background     template.URL
	Title          string
	TitleSizeClass string
	BrandChannel   string
	BrandLogo      template.URL
}

func NormalizeThumbnailTemplate(raw string) (string, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case "", ThumbnailTemplateNone:
		return ThumbnailTemplateNone, nil
	case ThumbnailTemplateEditorial:
		return ThumbnailTemplateEditorial, nil
	default:
		return "", fmt.Errorf("template must be %s or %s", ThumbnailTemplateNone, ThumbnailTemplateEditorial)
	}
}

func sanitizeThumbnailText(raw string, maxRunes int) string {
	var b strings.Builder
	lastSpace := false
	count := 0
	for _, r := range strings.TrimSpace(raw) {
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			if b.Len() > 0 && !lastSpace {
				b.WriteByte(' ')
				lastSpace = true
				count++
			}
			continue
		}
		if maxRunes > 0 && count >= maxRunes {
			break
		}
		b.WriteRune(r)
		lastSpace = false
		count++
	}
	return strings.TrimSpace(b.String())
}

func thumbnailImageDataURL(data []byte) template.URL {
	if len(data) == 0 || len(data) > maxThumbnailImageBytes {
		return ""
	}
	mime := http.DetectContentType(data)
	if mime != "image/png" && mime != "image/jpeg" && mime != "image/webp" {
		return ""
	}
	return template.URL("data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(data))
}

func thumbnailHeadlineSizeClass(title string) string {
	n := utf8.RuneCountInString(title)
	switch {
	case n > 48:
		return "size-sm"
	case n > 26:
		return "size-md"
	default:
		return ""
	}
}

func thumbnailFontFaces() ([]thumbnailFontFace, error) {
	faces, err := mediafont.HUDFaces()
	if err != nil {
		return nil, err
	}
	out := make([]thumbnailFontFace, 0, len(faces))
	for _, face := range faces {
		family := "Thumbnail Sans"
		if face.Weight >= 800 {
			family = "Thumbnail Display"
		}
		out = append(out, thumbnailFontFace{
			Family: family,
			Weight: face.Weight,
			URL:    template.URL("data:font/ttf;base64," + base64.StdEncoding.EncodeToString(face.Data)),
		})
	}
	return out, nil
}

func BuildEditorialThumbnailHTML(in ThumbnailTemplateInput) ([]byte, error) {
	bgURL := thumbnailImageDataURL(in.Background)
	if bgURL == "" {
		return nil, fmt.Errorf("thumbnail background image is missing or unsupported")
	}
	fonts, err := thumbnailFontFaces()
	if err != nil {
		return nil, fmt.Errorf("load thumbnail fonts: %w", err)
	}
	title := sanitizeThumbnailText(in.Title, maxThumbnailTitleRunes)
	view := thumbnailTemplateView{
		Fonts:          fonts,
		Width:          YouTubeThumbnailWidth,
		Height:         YouTubeThumbnailHeight,
		Background:     bgURL,
		Title:          title,
		TitleSizeClass: thumbnailHeadlineSizeClass(title),
	}
	if in.Brand != nil {
		view.BrandChannel = sanitizeThumbnailText(in.Brand.ChannelName, 40)
		view.BrandLogo = thumbnailImageDataURL(in.Brand.Logo)
	}
	tpl, err := template.ParseFS(thumbnailTemplates, "templates/thumbnail_editorial.html")
	if err != nil {
		return nil, fmt.Errorf("parse thumbnail template: %w", err)
	}
	var buf bytes.Buffer
	if err := tpl.Execute(&buf, view); err != nil {
		return nil, fmt.Errorf("execute thumbnail template: %w", err)
	}
	return buf.Bytes(), nil
}

func RenderEditorialThumbnailJPEG(ctx context.Context, ffmpegPath string, in ThumbnailTemplateInput) ([]byte, error) {
	html, err := BuildEditorialThumbnailHTML(in)
	if err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp("", "cliphub-thumb-tpl-*")
	if err != nil {
		return nil, fmt.Errorf("create thumbnail template dir: %w", err)
	}
	defer os.RemoveAll(dir)

	pngPath := filepath.Join(dir, "thumbnail.png")
	if err := htmlstill.Render(html, pngPath, htmlstill.YouTubeThumbnail); err != nil {
		if strings.Contains(err.Error(), "ZV_OVERLAY_RENDERER_PATH") {
			return nil, fmt.Errorf("%w: %v", ErrOverlayRendererUnavailable, err)
		}
		return nil, err
	}
	return ExportYouTubeThumbnailJPEG(ctx, ffmpegPath, pngPath, false, 0)
}
