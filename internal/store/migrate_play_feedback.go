package store

import (
	"database/sql"
	"fmt"
)

func migrateV41PlayFeedback(tx *sql.Tx) error {
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS play_feedback (
		job_id            TEXT    NOT NULL,
		segment_id        TEXT    NOT NULL,
		rating            INTEGER NOT NULL DEFAULT 0 CHECK (rating IN (-1, 0, 1)),
		implicit_rendered INTEGER NOT NULL DEFAULT 0,
		reason_codes_json TEXT    NOT NULL DEFAULT '[]',
		updated_at        INTEGER NOT NULL,
		PRIMARY KEY (job_id, segment_id)
	)`); err != nil {
		return fmt.Errorf("play feedback: %w", err)
	}
	return nil
}
