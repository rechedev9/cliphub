package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/moments"
)

type SQLitePlayFeedbackRepository struct {
	db *sql.DB
}

func NewSQLitePlayFeedbackRepository(db *sql.DB) *SQLitePlayFeedbackRepository {
	return &SQLitePlayFeedbackRepository{db: db}
}

func (r *SQLitePlayFeedbackRepository) SetPlayFeedback(ctx context.Context, entry moments.PlayFeedback) (moments.PlayFeedback, error) {
	cleaned, err := normalizePlayFeedback(entry)
	if err != nil {
		return moments.PlayFeedback{}, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return moments.PlayFeedback{}, fmt.Errorf("begin play feedback tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var existingImplicit int
	var existingReasonsJSON string
	scanErr := tx.QueryRowContext(ctx,
		`SELECT implicit_rendered, reason_codes_json FROM play_feedback WHERE job_id = ? AND segment_id = ?`,
		cleaned.JobID.String(), cleaned.SegmentID,
	).Scan(&existingImplicit, &existingReasonsJSON)
	if scanErr != nil && !errors.Is(scanErr, sql.ErrNoRows) {
		return moments.PlayFeedback{}, fmt.Errorf("read play feedback: %w", scanErr)
	}

	if cleaned.Rating == 0 && (errors.Is(scanErr, sql.ErrNoRows) || existingImplicit == 0) {
		if _, err := tx.ExecContext(ctx,
			`DELETE FROM play_feedback WHERE job_id = ? AND segment_id = ?`,
			cleaned.JobID.String(), cleaned.SegmentID,
		); err != nil {
			return moments.PlayFeedback{}, fmt.Errorf("delete zero play feedback: %w", err)
		}
		if err := tx.Commit(); err != nil {
			return moments.PlayFeedback{}, fmt.Errorf("commit play feedback: %w", err)
		}
		return copyPlayFeedback(cleaned), nil
	}

	if len(cleaned.ReasonCodes) == 0 && existingReasonsJSON != "" {
		var prev []string
		if err := json.Unmarshal([]byte(existingReasonsJSON), &prev); err == nil {
			cleaned.ReasonCodes = cleanPlayFeedbackReasons(prev)
		}
	}
	cleaned.ImplicitRendered = existingImplicit
	reasonsBytes, err := json.Marshal(cleaned.ReasonCodes)
	if err != nil {
		return moments.PlayFeedback{}, fmt.Errorf("encode play feedback reasons: %w", err)
	}
	if _, err := tx.ExecContext(ctx,
		`INSERT INTO play_feedback (job_id, segment_id, rating, implicit_rendered, reason_codes_json, updated_at)
		VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(job_id, segment_id) DO UPDATE SET
			rating = excluded.rating,
			reason_codes_json = CASE WHEN length(excluded.reason_codes_json) > 2 AND excluded.reason_codes_json != 'null' THEN excluded.reason_codes_json ELSE play_feedback.reason_codes_json END,
			updated_at = excluded.updated_at`,
		cleaned.JobID.String(), cleaned.SegmentID, cleaned.Rating, cleaned.ImplicitRendered, string(reasonsBytes), millis(cleaned.UpdatedAt),
	); err != nil {
		return moments.PlayFeedback{}, fmt.Errorf("upsert play feedback: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return moments.PlayFeedback{}, fmt.Errorf("commit play feedback: %w", err)
	}
	return copyPlayFeedback(cleaned), nil
}

func (r *SQLitePlayFeedbackRepository) DeletePlayFeedback(ctx context.Context, jobID uuid.UUID, segmentID string) error {
	if jobID == uuid.Nil {
		return errors.New("job id is required")
	}
	segmentID = strings.TrimSpace(segmentID)
	if segmentID == "" {
		return errors.New("segment id is required")
	}
	if _, err := r.db.ExecContext(ctx, `DELETE FROM play_feedback WHERE job_id = ? AND segment_id = ?`, jobID.String(), segmentID); err != nil {
		return fmt.Errorf("delete play feedback: %w", err)
	}
	return nil
}

func (r *SQLitePlayFeedbackRepository) ListJobPlayFeedback(ctx context.Context, jobID uuid.UUID) ([]moments.PlayFeedback, error) {
	if jobID == uuid.Nil {
		return nil, errors.New("job id is required")
	}
	rows, err := r.db.QueryContext(ctx,
		`SELECT job_id, segment_id, rating, implicit_rendered, reason_codes_json, updated_at
		FROM play_feedback WHERE job_id = ? ORDER BY segment_id ASC`,
		jobID.String(),
	)
	if err != nil {
		return nil, fmt.Errorf("list job play feedback: %w", err)
	}
	defer rows.Close()
	return scanPlayFeedbackRows(rows)
}

func (r *SQLitePlayFeedbackRepository) ListAllPlayFeedback(ctx context.Context) ([]moments.PlayFeedback, error) {
	rows, err := r.db.QueryContext(ctx,
		`SELECT job_id, segment_id, rating, implicit_rendered, reason_codes_json, updated_at
		FROM play_feedback ORDER BY job_id ASC, segment_id ASC`,
	)
	if err != nil {
		return nil, fmt.Errorf("list all play feedback: %w", err)
	}
	defer rows.Close()
	return scanPlayFeedbackRows(rows)
}

func (r *SQLitePlayFeedbackRepository) RecordRenderedPlays(ctx context.Context, entries []moments.PlayFeedback) error {
	if len(entries) == 0 {
		return nil
	}
	now := millis(time.Now().UTC().Truncate(time.Millisecond))
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin rendered plays tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	seen := make(map[string]bool, len(entries))
	for _, entry := range entries {
		if entry.JobID == uuid.Nil {
			continue
		}
		segID := strings.TrimSpace(entry.SegmentID)
		if segID == "" {
			continue
		}
		key := entry.JobID.String() + ":" + segID
		if seen[key] {
			continue
		}
		seen[key] = true
		reasons := cleanPlayFeedbackReasons(entry.ReasonCodes)
		reasonsBytes, err := json.Marshal(reasons)
		if err != nil {
			return fmt.Errorf("encode rendered play reasons: %w", err)
		}
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO play_feedback (job_id, segment_id, rating, implicit_rendered, reason_codes_json, updated_at)
			VALUES (?, ?, 0, 1, ?, ?)
			ON CONFLICT(job_id, segment_id) DO UPDATE SET
				implicit_rendered = play_feedback.implicit_rendered + 1,
				reason_codes_json = CASE WHEN length(excluded.reason_codes_json) > 2 AND excluded.reason_codes_json != 'null' THEN excluded.reason_codes_json ELSE play_feedback.reason_codes_json END,
				updated_at = excluded.updated_at`,
			entry.JobID.String(), segID, string(reasonsBytes), now,
		); err != nil {
			return fmt.Errorf("record rendered play: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit rendered plays: %w", err)
	}
	return nil
}

func scanPlayFeedbackRows(rows *sql.Rows) ([]moments.PlayFeedback, error) {
	var out []moments.PlayFeedback
	for rows.Next() {
		var (
			rawJobID    string
			segmentID   string
			rating      int
			implicit    int
			reasonsJSON string
			updated     int64
		)
		if err := rows.Scan(&rawJobID, &segmentID, &rating, &implicit, &reasonsJSON, &updated); err != nil {
			return nil, fmt.Errorf("scan play feedback: %w", err)
		}
		jobID, err := uuid.Parse(rawJobID)
		if err != nil {
			return nil, fmt.Errorf("parse play feedback job id: %w", err)
		}
		var reasons []string
		if reasonsJSON != "" && reasonsJSON != "null" {
			_ = json.Unmarshal([]byte(reasonsJSON), &reasons)
		}
		out = append(out, moments.PlayFeedback{
			JobID:            jobID,
			SegmentID:        segmentID,
			Rating:           rating,
			ImplicitRendered: implicit,
			ReasonCodes:      cleanPlayFeedbackReasons(reasons),
			UpdatedAt:        fromMillis(updated),
		})
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate play feedback: %w", err)
	}
	return out, nil
}
