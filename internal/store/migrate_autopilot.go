package store

import (
	"database/sql"
	"fmt"
)

func migrateV43AutopilotMatches(tx *sql.Tx) error {
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS autopilot_matches (
			id                     TEXT    PRIMARY KEY,
			source                 TEXT    NOT NULL CHECK (source IN ('steam', 'faceit')),
			external_id            TEXT    NOT NULL,
			player_name            TEXT    NOT NULL DEFAULT '',
			map                    TEXT    NOT NULL DEFAULT '',
			played_at              INTEGER NOT NULL DEFAULT 0,
			share_code             TEXT    NOT NULL DEFAULT '',
			faceit_room_url        TEXT    NOT NULL DEFAULT '',
			status                 TEXT    NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'imported', 'dismissed')),
			job_id                 TEXT,
			proposed_segments_json TEXT    NOT NULL DEFAULT '[]',
			discovered_at          INTEGER NOT NULL,
			updated_at             INTEGER NOT NULL,
			UNIQUE (source, external_id)
		)`,
		`CREATE INDEX IF NOT EXISTS autopilot_matches_status ON autopilot_matches(status, played_at DESC, discovered_at DESC)`,
		`CREATE INDEX IF NOT EXISTS autopilot_matches_job ON autopilot_matches(job_id)`,
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return fmt.Errorf("autopilot matches: %w", err)
		}
	}
	return nil
}
