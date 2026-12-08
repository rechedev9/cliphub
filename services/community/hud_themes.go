package main

import (
	"context"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/community"
	"github.com/rechedev9/cliphub/internal/customhud"
	"github.com/rechedev9/cliphub/internal/hudthemes"
)

const (
	defaultHUDGalleryLimit = 24
	maxHUDGalleryLimit     = 100
)

type curatedHUDThemeSeed struct {
	id          string
	slug        string
	base        string
	name        string
	author      string
	description string
	ct          string
	t           string
	background  string
	radius      int
}

var curatedHUDThemeSeeds = []curatedHUDThemeSeed{
	{
		id:          "00000000-0000-4000-8000-000000000101",
		slug:        "hielo-nordico",
		base:        "arena",
		name:        "Hielo Nórdico",
		author:      "ClipHub",
		description: "Azul glacial y coral sobre pizarra fría con esquinas sutiles.",
		ct:          "7EE8FA",
		t:           "FF7A59",
		background:  "0D1724",
		radius:      4,
	},
	{
		id:          "00000000-0000-4000-8000-000000000102",
		slug:        "filo-carmesi",
		base:        "apex",
		name:        "Filo Carmesí",
		author:      "ClipHub",
		description: "Cian eléctrico y carmesí intenso con cortes rectos de competición.",
		ct:          "63D2FF",
		t:           "FF3B5C",
		background:  "12131A",
		radius:      0,
	},
	{
		id:          "00000000-0000-4000-8000-000000000103",
		slug:        "menta-neon",
		base:        "prism",
		name:        "Menta Neón",
		author:      "ClipHub",
		description: "Lavanda y verde menta con placas redondeadas de alto contraste.",
		ct:          "8C7AE6",
		t:           "00E5B0",
		background:  "141122",
		radius:      6,
	},
	{
		id:          "00000000-0000-4000-8000-000000000104",
		slug:        "lima-tactica",
		base:        "carbon",
		name:        "Lima Táctica",
		author:      "ClipHub",
		description: "Blanco hielo y lima brillante sobre grafito oscuro.",
		ct:          "D7E3FC",
		t:           "B8F53B",
		background:  "111614",
		radius:      2,
	},
	{
		id:          "00000000-0000-4000-8000-000000000105",
		slug:        "oro-imperial",
		base:        "royale",
		name:        "Oro Imperial",
		author:      "ClipHub",
		description: "Azul real y dorado clásico para resúmenes de torneo.",
		ct:          "6FB6FF",
		t:           "F5C451",
		background:  "0B1424",
		radius:      4,
	},
	{
		id:          "00000000-0000-4000-8000-000000000106",
		slug:        "escenario-lan",
		base:        "tournament",
		name:        "Escenario LAN",
		author:      "ClipHub",
		description: "Cian vivo y naranja de retransmisión LAN en disposición de torneo.",
		ct:          "38BDF8",
		t:           "FB923C",
		background:  "111015",
		radius:      8,
	},
}

func isCatalogHUD(id string) bool {
	_, ok := customhud.Lookup(id)
	return ok
}

func seedCuratedHUDThemes(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	at := "2026-12-01T00:00:00Z"
	for _, seed := range curatedHUDThemeSeeds {
		if !isCatalogHUD(seed.base) {
			return fmt.Errorf("curated hud theme %q has unknown base %q", seed.slug, seed.base)
		}
		radius := seed.radius
		style, err := (hudthemes.Style{
			Name:       seed.name,
			CT:         seed.ct,
			T:          seed.t,
			Background: seed.background,
			Radius:     &radius,
		}).Clean()
		if err != nil {
			return fmt.Errorf("curated hud theme %q: %w", seed.slug, err)
		}
		styleJSON, err := json.Marshal(style)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(
			`INSERT INTO hud_themes (id, slug, base, name, author, description, style_json, status, created_at, approved_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(slug) DO NOTHING`,
			seed.id, seed.slug, seed.base, style.Name, seed.author, seed.description, string(styleJSON), community.HUDThemeStatusCurated, at, at,
		); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *store) listHUDThemesByStatus(ctx context.Context, statuses []string, base, query string, page, limit int, orderBy string) (community.HUDThemeGalleryResponse, error) {
	placeholders := make([]string, len(statuses))
	args := make([]any, 0, len(statuses)+4)
	for i, st := range statuses {
		placeholders[i] = "?"
		args = append(args, st)
	}
	where := []string{"status IN (" + strings.Join(placeholders, ",") + ")"}
	if base != "" {
		where = append(where, "base = ?")
		args = append(args, base)
	}
	if query != "" {
		like := "%" + escapeLike(strings.ToLower(query)) + "%"
		where = append(where, "(LOWER(name) LIKE ? ESCAPE '\\' OR LOWER(author) LIKE ? ESCAPE '\\' OR LOWER(description) LIKE ? ESCAPE '\\')")
		args = append(args, like, like, like)
	}
	clause := strings.Join(where, " AND ")
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM hud_themes WHERE `+clause, args...).Scan(&total); err != nil {
		return community.HUDThemeGalleryResponse{}, err
	}
	pages := max(1, (total+limit-1)/limit)
	if page > pages {
		page = pages
	}
	offset := (page - 1) * limit
	queryArgs := append(append([]any(nil), args...), limit, offset)
	rows, err := s.db.QueryContext(
		ctx,
		`SELECT id, slug, base, name, author, description, style_json, status, created_at, approved_at
		 FROM hud_themes
		 WHERE `+clause+`
		 ORDER BY `+orderBy+`
		 LIMIT ? OFFSET ?`,
		queryArgs...,
	)
	if err != nil {
		return community.HUDThemeGalleryResponse{}, err
	}
	defer rows.Close()
	themes := []community.CommunityHUDTheme{}
	for rows.Next() {
		item, err := scanCommunityHUDTheme(rows)
		if err != nil {
			return community.HUDThemeGalleryResponse{}, err
		}
		themes = append(themes, item)
	}
	if err := rows.Err(); err != nil {
		return community.HUDThemeGalleryResponse{}, err
	}
	return community.HUDThemeGalleryResponse{Themes: themes, Total: total, Page: page, Pages: pages}, nil
}

func escapeLike(s string) string {
	s = strings.ReplaceAll(s, `\`, `\\`)
	s = strings.ReplaceAll(s, `%`, `\%`)
	return strings.ReplaceAll(s, `_`, `\_`)
}

func scanCommunityHUDTheme(row interface{ Scan(...any) error }) (community.CommunityHUDTheme, error) {
	var (
		out       community.CommunityHUDTheme
		styleJSON string
	)
	if err := row.Scan(&out.ID, &out.Slug, &out.Base, &out.Name, &out.Author, &out.Description, &styleJSON, &out.Status, &out.CreatedAt, &out.ApprovedAt); err != nil {
		return community.CommunityHUDTheme{}, err
	}
	var style hudthemes.Style
	if err := json.Unmarshal([]byte(styleJSON), &style); err != nil {
		return community.CommunityHUDTheme{}, err
	}
	out.CT = style.CT
	out.T = style.T
	out.Background = style.Background
	out.Radius = style.Radius
	return out, nil
}

func (s *store) createPendingHUDTheme(ctx context.Context, sub community.HUDThemeSubmission) (community.CommunityHUDTheme, error) {
	id := uuid.NewString()
	slug := makeHUDThemeSlug(sub.Name, id)
	style := hudthemes.Style{
		Name:       sub.Name,
		CT:         sub.CT,
		T:          sub.T,
		Background: sub.Background,
		Radius:     sub.Radius,
	}
	styleJSON, err := json.Marshal(style)
	if err != nil {
		return community.CommunityHUDTheme{}, err
	}
	createdAt := now()
	if _, err := s.db.ExecContext(
		ctx,
		`INSERT INTO hud_themes (id, slug, base, name, author, description, style_json, status, created_at, approved_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '')`,
		id, slug, sub.Base, sub.Name, sub.Author, sub.Description, string(styleJSON), community.HUDThemeStatusPending, createdAt,
	); err != nil {
		return community.CommunityHUDTheme{}, err
	}
	return community.CommunityHUDTheme{
		ID:          id,
		Slug:        slug,
		Base:        sub.Base,
		Name:        sub.Name,
		Author:      sub.Author,
		Description: sub.Description,
		CT:          sub.CT,
		T:           sub.T,
		Background:  sub.Background,
		Radius:      sub.Radius,
		Status:      community.HUDThemeStatusPending,
		CreatedAt:   createdAt,
	}, nil
}

func (s *store) moderateHUDTheme(ctx context.Context, id, action string) (community.CommunityHUDTheme, error) {
	status := community.HUDThemeStatusRejected
	approvedAt := ""
	if action == community.HUDThemeModerateApprove {
		status = community.HUDThemeStatusApproved
		approvedAt = now()
	}
	res, err := s.db.ExecContext(
		ctx,
		`UPDATE hud_themes SET status = ?, approved_at = ? WHERE id = ?`,
		status, approvedAt, id,
	)
	if err != nil {
		return community.CommunityHUDTheme{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return community.CommunityHUDTheme{}, err
	}
	if n == 0 {
		return community.CommunityHUDTheme{}, sql.ErrNoRows
	}
	return scanCommunityHUDTheme(s.db.QueryRowContext(
		ctx,
		`SELECT id, slug, base, name, author, description, style_json, status, created_at, approved_at
		 FROM hud_themes WHERE id = ?`,
		id,
	))
}

func makeHUDThemeSlug(name, id string) string {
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
		if b.Len() >= 32 {
			break
		}
	}
	prefix := strings.Trim(b.String(), "-")
	if prefix == "" {
		prefix = "tema"
	}
	suffix := id
	if len(suffix) > 8 {
		suffix = suffix[:8]
	}
	return prefix + "-" + suffix
}

func parseHUDGalleryPaging(r *http.Request) (page int, limit int, err error) {
	page = 1
	limit = defaultHUDGalleryLimit
	q := r.URL.Query()
	if raw := strings.TrimSpace(q.Get("page")); raw != "" {
		v, convErr := strconv.Atoi(raw)
		if convErr != nil || v < 1 {
			return 0, 0, errors.New("page must be at least 1")
		}
		page = v
	}
	if raw := strings.TrimSpace(q.Get("limit")); raw != "" {
		v, convErr := strconv.Atoi(raw)
		if convErr != nil || v < 1 || v > maxHUDGalleryLimit {
			return 0, 0, fmt.Errorf("limit must be between 1 and %d", maxHUDGalleryLimit)
		}
		limit = v
	}
	return page, limit, nil
}

func (a *api) handleListHUDThemes(w http.ResponseWriter, r *http.Request) {
	page, limit, err := parseHUDGalleryPaging(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	base := strings.TrimSpace(r.URL.Query().Get("base"))
	if base != "" && !isCatalogHUD(base) {
		writeError(w, http.StatusBadRequest, "base must be a HUD design id from the catalog")
		return
	}
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	resp, err := a.store.listHUDThemesByStatus(
		r.Context(),
		[]string{community.HUDThemeStatusCurated, community.HUDThemeStatusApproved},
		base,
		query,
		page,
		limit,
		`CASE WHEN status = 'curated' THEN 0 ELSE 1 END, approved_at DESC, created_at DESC`,
	)
	if err != nil {
		a.internal(w, "list_hud_themes", err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *api) handleSubmitHUDTheme(w http.ResponseWriter, r *http.Request) {
	if !a.hudLimiter.allow(clientIP(r)) {
		writeError(w, http.StatusTooManyRequests, "too many requests")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, community.MaxHUDThemeSubmitBytes)
	var sub community.HUDThemeSubmission
	if err := decodeStrictJSON(r.Body, &sub); err != nil {
		writeError(w, http.StatusBadRequest, "invalid HUD theme JSON")
		return
	}
	cleaned, err := community.CleanHUDThemeSubmission(sub, isCatalogHUD)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	created, err := a.store.createPendingHUDTheme(r.Context(), cleaned)
	if err != nil {
		a.internal(w, "submit_hud_theme", err)
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (a *api) requireAdmin(w http.ResponseWriter, r *http.Request) bool {
	if a.adminToken == "" {
		writeError(w, http.StatusServiceUnavailable, "admin moderation is not configured")
		return false
	}
	scheme, token, ok := strings.Cut(strings.TrimSpace(r.Header.Get("Authorization")), " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") {
		w.Header().Set("WWW-Authenticate", `Bearer realm="cliphub-community"`)
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return false
	}
	token = strings.TrimSpace(token)
	if len(token) != len(a.adminToken) || subtle.ConstantTimeCompare([]byte(token), []byte(a.adminToken)) != 1 {
		w.Header().Set("WWW-Authenticate", `Bearer realm="cliphub-community"`)
		writeError(w, http.StatusUnauthorized, "unauthorized")
		return false
	}
	return true
}

func (a *api) handleListPendingHUDThemes(w http.ResponseWriter, r *http.Request) {
	if !a.requireAdmin(w, r) {
		return
	}
	page, limit, err := parseHUDGalleryPaging(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	resp, err := a.store.listHUDThemesByStatus(
		r.Context(),
		[]string{community.HUDThemeStatusPending},
		"",
		"",
		page,
		limit,
		`created_at ASC`,
	)
	if err != nil {
		a.internal(w, "list_pending_hud_themes", err)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (a *api) handleModerateHUDTheme(w http.ResponseWriter, r *http.Request) {
	if !a.requireAdmin(w, r) {
		return
	}
	rawID := r.PathValue("id")
	id, err := uuid.Parse(rawID)
	if err != nil || id.String() != rawID {
		writeError(w, http.StatusBadRequest, "invalid HUD theme id")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	var req community.HUDThemeModerateRequest
	if err := decodeStrictJSON(r.Body, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid moderation JSON")
		return
	}
	action := strings.TrimSpace(strings.ToLower(req.Action))
	if action != community.HUDThemeModerateApprove && action != community.HUDThemeModerateReject {
		writeError(w, http.StatusBadRequest, "action must be approve or reject")
		return
	}
	updated, err := a.store.moderateHUDTheme(r.Context(), id.String(), action)
	if errors.Is(err, sql.ErrNoRows) {
		writeError(w, http.StatusNotFound, "HUD theme not found")
		return
	}
	if err != nil {
		a.internal(w, "moderate_hud_theme", err)
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func decodeStrictJSON(body io.Reader, dst any) error {
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return err
	}
	var extra any
	if err := dec.Decode(&extra); err != io.EOF {
		return errors.New("trailing JSON")
	}
	return nil
}

var _ = time.RFC3339
