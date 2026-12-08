package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/autopilot"
)

type SQLiteAutopilotRepository struct {
	db *sql.DB
}

func NewSQLiteAutopilotRepository(db *sql.DB) *SQLiteAutopilotRepository {
	return &SQLiteAutopilotRepository{db: db}
}

func (r *SQLiteAutopilotRepository) UpsertDiscovered(ctx context.Context, match autopilot.Match) (autopilot.Match, bool, error) {
	cleaned, err := normalizeDiscoveredAutopilotMatch(match)
	if err != nil {
		return autopilot.Match{}, false, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return autopilot.Match{}, false, fmt.Errorf("begin autopilot upsert tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	existing, found, err := getAutopilotByExternalTx(ctx, tx, cleaned.Source, cleaned.ExternalID)
	if err != nil {
		return autopilot.Match{}, false, err
	}
	if found {
		updated, err := enrichExistingAutopilotTx(ctx, tx, existing, cleaned)
		if err != nil {
			return autopilot.Match{}, false, err
		}
		if err := tx.Commit(); err != nil {
			return autopilot.Match{}, false, fmt.Errorf("commit autopilot existing tx: %w", err)
		}
		return copyAutopilotMatch(updated), false, nil
	}

	if _, err := tx.ExecContext(ctx,
		`INSERT INTO autopilot_matches (
			id, source, external_id, player_name, map, played_at, share_code,
			faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		cleaned.ID.String(), cleaned.Source, cleaned.ExternalID, cleaned.PlayerName, cleaned.Map,
		millis(cleaned.PlayedAt), cleaned.ShareCode, cleaned.FaceitRoomURL, cleaned.Status,
		nullableUUID(cleaned.JobID), cleaned.ProposedSegmentsJSON, millis(cleaned.DiscoveredAt), millis(cleaned.UpdatedAt),
	); err != nil {
		return autopilot.Match{}, false, fmt.Errorf("insert autopilot match: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return autopilot.Match{}, false, fmt.Errorf("commit autopilot insert tx: %w", err)
	}
	return copyAutopilotMatch(cleaned), true, nil
}

func (r *SQLiteAutopilotRepository) GetAutopilotMatch(ctx context.Context, id uuid.UUID) (autopilot.Match, error) {
	if id == uuid.Nil {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	row := r.db.QueryRowContext(ctx,
		`SELECT id, source, external_id, player_name, map, played_at, share_code,
			faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
		FROM autopilot_matches WHERE id = ?`,
		id.String(),
	)
	m, err := scanAutopilotRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	if err != nil {
		return autopilot.Match{}, fmt.Errorf("get autopilot match: %w", err)
	}
	return copyAutopilotMatch(m), nil
}

func (r *SQLiteAutopilotRepository) ListAutopilotMatches(ctx context.Context, filter autopilot.ListFilter) ([]autopilot.Match, error) {
	cleaned, err := normalizeAutopilotFilter(filter)
	if err != nil {
		return nil, err
	}
	var (
		rows *sql.Rows
	)
	if cleaned.Status != "" {
		rows, err = r.db.QueryContext(ctx,
			`SELECT id, source, external_id, player_name, map, played_at, share_code,
				faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
			FROM autopilot_matches
			WHERE status = ?
			ORDER BY played_at DESC, discovered_at DESC, id ASC
			LIMIT ?`,
			cleaned.Status, cleaned.Limit,
		)
	} else {
		rows, err = r.db.QueryContext(ctx,
			`SELECT id, source, external_id, player_name, map, played_at, share_code,
				faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
			FROM autopilot_matches
			ORDER BY played_at DESC, discovered_at DESC, id ASC
			LIMIT ?`,
			cleaned.Limit,
		)
	}
	if err != nil {
		return nil, fmt.Errorf("list autopilot matches: %w", err)
	}
	defer rows.Close()
	var out []autopilot.Match
	for rows.Next() {
		m, err := scanAutopilotRow(rows)
		if err != nil {
			return nil, fmt.Errorf("scan autopilot match: %w", err)
		}
		out = append(out, copyAutopilotMatch(m))
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate autopilot matches: %w", err)
	}
	return out, nil
}

func (r *SQLiteAutopilotRepository) UpdateAutopilotMatch(ctx context.Context, id uuid.UUID, patch autopilot.Patch) (autopilot.Match, error) {
	if id == uuid.Nil {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	if patch.Status != nil && !autopilot.ValidStatus(*patch.Status) {
		return autopilot.Match{}, fmt.Errorf("invalid autopilot status %q", *patch.Status)
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return autopilot.Match{}, fmt.Errorf("begin autopilot update tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	row := tx.QueryRowContext(ctx,
		`SELECT id, source, external_id, player_name, map, played_at, share_code,
			faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
		FROM autopilot_matches WHERE id = ?`,
		id.String(),
	)
	cur, err := scanAutopilotRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return autopilot.Match{}, autopilot.ErrNotFound
	}
	if err != nil {
		return autopilot.Match{}, fmt.Errorf("read autopilot match for update: %w", err)
	}
	applyAutopilotPatch(&cur, patch)
	if _, err := tx.ExecContext(ctx,
		`UPDATE autopilot_matches
		SET status = ?, job_id = ?, proposed_segments_json = ?, map = ?, player_name = ?, updated_at = ?
		WHERE id = ?`,
		cur.Status, nullableUUID(cur.JobID), cur.ProposedSegmentsJSON, cur.Map, cur.PlayerName, millis(cur.UpdatedAt), cur.ID.String(),
	); err != nil {
		return autopilot.Match{}, fmt.Errorf("update autopilot match: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return autopilot.Match{}, fmt.Errorf("commit autopilot update tx: %w", err)
	}
	return copyAutopilotMatch(cur), nil
}

func getAutopilotByExternalTx(ctx context.Context, tx *sql.Tx, source, externalID string) (autopilot.Match, bool, error) {
	row := tx.QueryRowContext(ctx,
		`SELECT id, source, external_id, player_name, map, played_at, share_code,
			faceit_room_url, status, job_id, proposed_segments_json, discovered_at, updated_at
		FROM autopilot_matches WHERE source = ? AND external_id = ?`,
		source, externalID,
	)
	m, err := scanAutopilotRow(row)
	if errors.Is(err, sql.ErrNoRows) {
		return autopilot.Match{}, false, nil
	}
	if err != nil {
		return autopilot.Match{}, false, fmt.Errorf("read autopilot by external id: %w", err)
	}
	return m, true, nil
}

func enrichExistingAutopilotTx(ctx context.Context, tx *sql.Tx, existing, incoming autopilot.Match) (autopilot.Match, error) {
	changed := false
	if existing.PlayerName == "" && incoming.PlayerName != "" {
		existing.PlayerName = incoming.PlayerName
		changed = true
	}
	if existing.Map == "" && incoming.Map != "" {
		existing.Map = incoming.Map
		changed = true
	}
	if existing.ShareCode == "" && incoming.ShareCode != "" {
		existing.ShareCode = incoming.ShareCode
		changed = true
	}
	if existing.FaceitRoomURL == "" && incoming.FaceitRoomURL != "" {
		existing.FaceitRoomURL = incoming.FaceitRoomURL
		changed = true
	}
	if !changed {
		return existing, nil
	}
	existing.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
	if _, err := tx.ExecContext(ctx,
		`UPDATE autopilot_matches SET player_name = ?, map = ?, share_code = ?, faceit_room_url = ?, updated_at = ? WHERE id = ?`,
		existing.PlayerName, existing.Map, existing.ShareCode, existing.FaceitRoomURL, millis(existing.UpdatedAt), existing.ID.String(),
	); err != nil {
		return autopilot.Match{}, fmt.Errorf("enrich autopilot match: %w", err)
	}
	return existing, nil
}

func applyAutopilotPatch(cur *autopilot.Match, patch autopilot.Patch) {
	if patch.Status != nil {
		cur.Status = *patch.Status
	}
	if patch.ClearJobID {
		cur.JobID = nil
	} else if patch.JobID != nil {
		id := *patch.JobID
		cur.JobID = &id
	}
	if patch.ProposedSegmentsJSON != nil {
		raw := strings.TrimSpace(*patch.ProposedSegmentsJSON)
		if raw == "" {
			raw = "[]"
		}
		cur.ProposedSegmentsJSON = raw
	}
	if patch.Map != nil {
		cur.Map = strings.TrimSpace(*patch.Map)
	}
	if patch.PlayerName != nil {
		cur.PlayerName = strings.TrimSpace(*patch.PlayerName)
	}
	cur.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
}

type autopilotRowScanner interface {
	Scan(dest ...any) error
}

func scanAutopilotRow(scanner autopilotRowScanner) (autopilot.Match, error) {
	var (
		rawID        string
		m            autopilot.Match
		playedAtMS   int64
		jobID        sql.NullString
		discoveredMS int64
		updatedMS    int64
	)
	if err := scanner.Scan(
		&rawID, &m.Source, &m.ExternalID, &m.PlayerName, &m.Map, &playedAtMS,
		&m.ShareCode, &m.FaceitRoomURL, &m.Status, &jobID, &m.ProposedSegmentsJSON,
		&discoveredMS, &updatedMS,
	); err != nil {
		return autopilot.Match{}, err
	}
	id, err := uuid.Parse(rawID)
	if err != nil {
		return autopilot.Match{}, fmt.Errorf("parse autopilot id: %w", err)
	}
	parsedJobID, err := parseNullUUID(jobID)
	if err != nil {
		return autopilot.Match{}, fmt.Errorf("parse autopilot job id: %w", err)
	}
	m.ID = id
	m.JobID = parsedJobID
	m.PlayedAt = fromMillis(playedAtMS)
	m.DiscoveredAt = fromMillis(discoveredMS)
	m.UpdatedAt = fromMillis(updatedMS)
	if m.ProposedSegmentsJSON == "" {
		m.ProposedSegmentsJSON = "[]"
	}
	return m, nil
}
