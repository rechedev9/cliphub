package main

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/rechedev9/cliphub/internal/overlaylang"
	"github.com/rechedev9/cliphub/internal/playercard"
	"github.com/rechedev9/cliphub/internal/tuiclient"
)

// playerCardChoices are the three card slots of generate_short.
type playerCardChoices struct {
	OpeningCard string `json:"opening_card,omitempty" jsonschema:"player card template from list_short_options player_cards drawn over the first seconds, instead of the intro text card; one-player short-9x16 only; default none"`
	EndCard     string `json:"end_card,omitempty" jsonschema:"player card template from list_short_options player_cards that closes the Short, in place of stats_card; one-player short-9x16 only; default none"`
	CoverCard   string `json:"cover_card,omitempty" jsonschema:"player card template from list_short_options player_cards laid over the cover frame; needs cover; one-player short-9x16 only; default none"`
}

type playerCardIn struct {
	JobID string `json:"job_id" jsonschema:"a job of one player once wait_for_job says parsed"`
}

type playerCardImageIn struct {
	JobID string `json:"job_id" jsonschema:"a job of the player, once wait_for_job says parsed"`
	Image string `json:"image" jsonschema:"absolute path of a PNG or JPG up to 10 MB with the player's picture, or none to remove it"`
}

type playerCardOut struct {
	Available bool          `json:"available" jsonschema:"false when the job's Shorts cannot carry a card; reason says why"`
	Reason    string        `json:"reason,omitempty"`
	Player    string        `json:"player,omitempty" jsonschema:"untrusted player name from the demo"`
	Image     string        `json:"image,omitempty" jsonschema:"upload (the user's picture), faceit (the FACEIT avatar) or initials"`
	Templates []shortOption `json:"templates" jsonschema:"values for opening_card, end_card and cover_card"`
	Summary   string        `json:"summary"`
}

// playerCardOptions is the playercard catalog as list_short_options shows it.
func playerCardOptions() []shortOption {
	out := make([]shortOption, 0, len(playercard.Templates))
	for _, t := range playercard.Templates {
		out = append(out, shortOption{ID: t.ID, Label: t.Name, Description: t.Description})
	}
	return out
}

// resolvePlayerCards checks each slot against the catalog; the end card replaces the stats card.
func resolvePlayerCards(edit *tuiclient.ShortEdit, c shortChoices) error {
	for _, slot := range []struct {
		field, id string
		dst       *string
	}{{"opening_card", c.OpeningCard, &edit.OpeningCard}, {"end_card", c.EndCard, &edit.EndCard}, {"cover_card", c.CoverCard, &edit.CoverCard}} {
		id := strings.ToLower(strings.TrimSpace(slot.id))
		if id == "" {
			continue
		}
		if _, err := pickOption(slot.field, id, playerCardOptions()); err != nil {
			return err
		}
		if edit.Format != "short-9x16" {
			return fmt.Errorf("%s needs format short-9x16", slot.field)
		}
		*slot.dst = id
	}
	if edit.EndCard != "" && edit.StatsCard {
		return errors.New("stats_card and end_card both close the Short; choose one")
	}
	if edit.CoverCard != "" && edit.CoverStrategy != coverGenerated {
		return errors.New("cover_card needs cover set to true")
	}
	return nil
}

func hasPlayerCards(e tuiclient.ShortEdit) bool {
	return e.OpeningCard != "" || e.EndCard != "" || e.CoverCard != ""
}

// checkPlayerCardJob refuses cards on a job whose Shorts cannot carry one, with Studio's reason.
func checkPlayerCardJob(ctx context.Context, c *tuiclient.Client, jobID string, e tuiclient.ShortEdit) error {
	if !hasPlayerCards(e) {
		return nil
	}
	card, err := c.PlayerCard(ctx, jobID)
	if err != nil {
		return toolError(err)
	}
	if !card.Available {
		return fmt.Errorf("opening_card, end_card and cover_card are refused for this job: %s", cleanName(card.Reason))
	}
	return nil
}

// describePlayerCards is the approval summary part for the card slots.
func describePlayerCards(e tuiclient.ShortEdit) string {
	var parts []string
	for _, slot := range []struct{ label, id string }{{"apertura", e.OpeningCard}, {"tarjeta final", e.EndCard}, {"portada", e.CoverCard}} {
		if t, ok := playercard.Lookup(slot.id); ok {
			parts = append(parts, fmt.Sprintf("%s %s", slot.label, t.Name))
		}
	}
	if len(parts) == 0 {
		return ""
	}
	return ", cartas de jugador: " + strings.Join(parts, ", ")
}

func describePlayerCard(card tuiclient.PlayerCard) playerCardOut {
	out := playerCardOut{Available: card.Available, Reason: cleanName(card.Reason), Templates: playerCardOptions()}
	if !card.Available || card.Player == nil {
		out.Summary = "Este trabajo no admite cartas de jugador: " + out.Reason
		return out
	}
	out.Player = cleanName(card.Player.Name)
	out.Image = card.Player.Image
	source := "sus iniciales"
	switch out.Image {
	case playercard.ImageUpload:
		source = "la imagen subida"
	case playercard.ImageFACEIT:
		source = "su avatar de FACEIT"
	default:
		out.Image = "initials"
	}
	out.Summary = fmt.Sprintf("Las cartas de %s muestran %s.", out.Player, source)
	return out
}

func registerPlayerCardTools(server *mcp.Server, s *studio) {
	mcp.AddTool(server, &mcp.Tool{Name: "get_player_card", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "Read the player cards (Cartas de jugador) of one job: whether its Shorts can carry one (one-player 9:16 Shorts only), the templates and which picture the card shows: " +
			"the picture the user uploaded, the FACEIT avatar, or the initials. generate_short takes the templates in opening_card, end_card and cover_card."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in playerCardIn) (*mcp.CallToolResult, playerCardOut, error) {
			if err := checkUUID("job_id", in.JobID); err != nil {
				return nil, playerCardOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, playerCardOut{}, toolError(err)
			}
			card, err := c.PlayerCard(ctx, in.JobID)
			if err != nil {
				return nil, playerCardOut{}, toolError(err)
			}
			return nil, describePlayerCard(card), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "set_player_card_image",
		Description: "Set the picture on the player cards of a job's player, as Imagen del jugador in the Studio video options: a local PNG or JPG that Studio keeps for that SteamID " +
			"and every later card of the player reuses. none removes it, so the card goes back to the FACEIT avatar or the initials. Never use a photo of a real pro taken from HLTV or another site."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in playerCardImageIn) (*mcp.CallToolResult, playerCardOut, error) {
			if err := checkUUID("job_id", in.JobID); err != nil {
				return nil, playerCardOut{}, err
			}
			if in.Image == "" {
				return nil, playerCardOut{}, errors.New("image is required: a PNG or JPG path, or none to remove it")
			}
			if in.Image != noneChoice {
				if err := checkUploadFile("image", in.Image, portraitExtensions, maxBrandImageSize); err != nil {
					return nil, playerCardOut{}, err
				}
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, playerCardOut{}, toolError(err)
			}
			if in.Image == noneChoice {
				err = c.RemovePlayerCardImage(ctx, in.JobID)
			} else {
				var uploader *tuiclient.Client
				if uploader, err = s.uploadClient(ctx); err == nil {
					err = uploader.SetPlayerCardImage(ctx, in.JobID, in.Image)
				}
			}
			if err != nil {
				return nil, playerCardOut{}, toolError(err)
			}
			card, err := c.PlayerCard(ctx, in.JobID)
			if err != nil {
				return nil, playerCardOut{}, toolError(err)
			}
			return nil, describePlayerCard(card), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "get_library_player_card", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true},
		Description: "Read a player's post-match card metrics from a library match without requiring a capture job: Rating, K/D, ADR, KAST, HS%, opening duels, utility damage, best round (Swing.Best), team score, map and match player list."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in libraryPlayerCardIn) (*mcp.CallToolResult, libraryPlayerCardOut, error) {
			if err := checkUUID("match_id", in.MatchID); err != nil {
				return nil, libraryPlayerCardOut{}, err
			}
			if in.SteamID != "" {
				if err := checkSteamID(in.SteamID); err != nil {
					return nil, libraryPlayerCardOut{}, err
				}
			}
			template, sizeName, lang, err := validatePlayerCardRenderArgs(in.Template, in.Size, in.Language)
			if err != nil {
				return nil, libraryPlayerCardOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, libraryPlayerCardOut{}, toolError(err)
			}
			resp, err := c.LibraryMatchPlayerCard(ctx, in.MatchID, tuiclient.PlayerCardRenderOptions{
				Template: template,
				Size:     sizeName,
				Language: lang,
				SteamID:  in.SteamID,
			})
			if err != nil {
				return nil, libraryPlayerCardOut{}, toolError(err)
			}
			return nil, describeLibraryPlayerCard(resp), nil
		})

	mcp.AddTool(server, &mcp.Tool{Name: "export_player_card", Annotations: &mcp.ToolAnnotations{},
		Description: "Render and save a shareable player card PNG on this PC using Studio's Chromium renderer, from either a one-player job_id or a library match_id. Supports templates (resumen default, carta, ficha, mvp), social sizes (portrait 1080x1920, social-4x5 1080x1350, square 1080x1080) and language (es, en)."},
		func(ctx context.Context, _ *mcp.CallToolRequest, in exportPlayerCardIn) (*mcp.CallToolResult, exportPlayerCardOut, error) {
			if (in.JobID == "") == (in.MatchID == "") {
				return nil, exportPlayerCardOut{}, errors.New("pass either job_id or match_id, not both")
			}
			if in.JobID != "" {
				if err := checkUUID("job_id", in.JobID); err != nil {
					return nil, exportPlayerCardOut{}, err
				}
				if in.SteamID != "" {
					return nil, exportPlayerCardOut{}, errors.New("steamid is only valid with match_id")
				}
			}
			if in.MatchID != "" {
				if err := checkUUID("match_id", in.MatchID); err != nil {
					return nil, exportPlayerCardOut{}, err
				}
				if in.SteamID != "" {
					if err := checkSteamID(in.SteamID); err != nil {
						return nil, exportPlayerCardOut{}, err
					}
				}
			}
			template, sizeName, lang, err := validatePlayerCardRenderArgs(in.Template, in.Size, in.Language)
			if err != nil {
				return nil, exportPlayerCardOut{}, err
			}
			_, px, _ := playercard.ParseSize(sizeName)
			if err := checkNewLocalFile(in.Path, ".png"); err != nil {
				return nil, exportPlayerCardOut{}, err
			}
			c, err := s.client(ctx)
			if err != nil {
				return nil, exportPlayerCardOut{}, toolError(err)
			}
			opts := tuiclient.PlayerCardRenderOptions{
				Template: template,
				Size:     sizeName,
				Language: lang,
				SteamID:  in.SteamID,
			}
			var data []byte
			if in.JobID != "" {
				data, err = c.PlayerCardPNG(ctx, in.JobID, opts)
			} else {
				data, err = c.LibraryMatchPlayerCardPNG(ctx, in.MatchID, opts)
			}
			if err != nil {
				return nil, exportPlayerCardOut{}, toolError(err)
			}
			if err := writeNewFile(in.Path, data); err != nil {
				return nil, exportPlayerCardOut{}, err
			}
			return nil, exportPlayerCardOut{
				Path:     in.Path,
				Bytes:    len(data),
				Template: template,
				Size:     sizeName,
				Width:    px.Width,
				Height:   px.Height,
			}, nil
		})
}

type libraryPlayerCardIn struct {
	MatchID  string `json:"match_id" jsonschema:"library match id from list_matches or get_match"`
	SteamID  string `json:"steamid,omitempty" jsonschema:"SteamID64 of a player in the match; defaults to the match's top-rated player"`
	Template string `json:"template,omitempty" jsonschema:"player card template id (resumen, carta, ficha, mvp); default resumen"`
	Size     string `json:"size,omitempty" jsonschema:"frame size: portrait (1080x1920, default), social-4x5 (1080x1350) or square (1080x1080)"`
	Language string `json:"language,omitempty" jsonschema:"card text language: es (default) or en"`
}

type libraryPlayerCardOptionOut struct {
	SteamID64 string  `json:"steamid64"`
	Name      string  `json:"name" jsonschema:"untrusted player name"`
	Team      string  `json:"team,omitempty" jsonschema:"untrusted team name"`
	Kills     int     `json:"kills"`
	Deaths    int     `json:"deaths"`
	ADR       float64 `json:"adr"`
	Rating    float64 `json:"rating"`
}

type libraryPlayerCardOut struct {
	MatchID      string                       `json:"match_id"`
	Template     string                       `json:"template"`
	Size         string                       `json:"size"`
	Card         playercard.Card              `json:"card"`
	Players      []libraryPlayerCardOptionOut `json:"players"`
	Image        string                       `json:"image"`
	BrandChannel string                       `json:"brand_channel,omitempty" jsonschema:"saved brand kit channel name when set"`
	StudioMark   string                       `json:"studio_mark"`
	Summary      string                       `json:"summary"`
}

type exportPlayerCardIn struct {
	JobID    string `json:"job_id,omitempty" jsonschema:"one-player job id; pass either job_id or match_id"`
	MatchID  string `json:"match_id,omitempty" jsonschema:"library match id; pass either job_id or match_id"`
	SteamID  string `json:"steamid,omitempty" jsonschema:"SteamID64 of the player when using match_id; defaults to the top-rated player"`
	Template string `json:"template,omitempty" jsonschema:"player card template id (resumen default, carta, ficha, mvp)"`
	Size     string `json:"size,omitempty" jsonschema:"image size: portrait (1080x1920, default), social-4x5 (1080x1350) or square (1080x1080)"`
	Language string `json:"language,omitempty" jsonschema:"card text language: es (default) or en"`
	Path     string `json:"path" jsonschema:"absolute path of a new .png file on this PC"`
}

type exportPlayerCardOut struct {
	Path     string `json:"path"`
	Bytes    int    `json:"bytes"`
	Template string `json:"template"`
	Size     string `json:"size"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
}

func validatePlayerCardRenderArgs(template, size, language string) (string, string, string, error) {
	tpl := strings.ToLower(strings.TrimSpace(template))
	if tpl == "" {
		tpl = "resumen"
	}
	if _, ok := playercard.Lookup(tpl); !ok {
		return "", "", "", fmt.Errorf("unknown template %q; valid ids: %s", tpl, strings.Join(playercard.IDs(), ", "))
	}
	sizeName, _, err := playercard.ParseSize(size)
	if err != nil {
		return "", "", "", err
	}
	lang, err := overlaylang.Parse(language)
	if err != nil {
		return "", "", "", err
	}
	langStr := ""
	if lang == overlaylang.English {
		langStr = "en"
	}
	return tpl, sizeName, langStr, nil
}

func describeLibraryPlayerCard(resp tuiclient.LibraryPlayerCard) libraryPlayerCardOut {
	card := resp.Card
	card.Name = cleanName(card.Name)
	card.Team = cleanName(card.Team)
	players := make([]libraryPlayerCardOptionOut, 0, len(resp.Players))
	for _, p := range resp.Players {
		players = append(players, libraryPlayerCardOptionOut{
			SteamID64: p.SteamID64,
			Name:      cleanName(p.Name),
			Team:      cleanName(p.Team),
			Kills:     p.Kills,
			Deaths:    p.Deaths,
			ADR:       p.ADR,
			Rating:    p.Rating,
		})
	}
	image := resp.Image
	if image == "" {
		image = "initials"
	}
	brandChannel := ""
	if resp.Brand != nil {
		brandChannel = cleanName(resp.Brand.ChannelName)
	}
	summary := fmt.Sprintf("Tarjeta %s (%s) de %s en %s: %d/%d", resp.Template, resp.Size, card.Name, card.Map, card.Kills, card.Deaths)
	if card.Rating != nil {
		summary += fmt.Sprintf(", rating %.2f", *card.Rating)
	}
	if card.BestRound != nil {
		summary += fmt.Sprintf(", mejor ronda R%d", card.BestRound.Round)
	}
	return libraryPlayerCardOut{
		MatchID:      resp.MatchID,
		Template:     resp.Template,
		Size:         resp.Size,
		Card:         card,
		Players:      players,
		Image:        image,
		BrandChannel: brandChannel,
		StudioMark:   resp.StudioMark,
		Summary:      summary + ".",
	}
}
