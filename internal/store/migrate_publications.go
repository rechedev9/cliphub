package store

import (
	"database/sql"
	"fmt"
)

func migrateV41VideoPublications(tx *sql.Tx) error {
	for _, stmt := range []string{
		`CREATE TABLE IF NOT EXISTS video_publications (
			id                  TEXT    PRIMARY KEY,
			job_id              TEXT    NOT NULL,
			variant             TEXT    NOT NULL,
			revision            TEXT    NOT NULL DEFAULT '',
			segment_id          TEXT    NOT NULL DEFAULT '',
			platform            TEXT    NOT NULL DEFAULT 'youtube',
			remote_id           TEXT    NOT NULL DEFAULT '',
			url                 TEXT    NOT NULL DEFAULT '',
			title               TEXT    NOT NULL DEFAULT '',
			description         TEXT    NOT NULL DEFAULT '',
			tags_json           TEXT    NOT NULL DEFAULT '[]',
			published_at        INTEGER,
			status              TEXT    NOT NULL DEFAULT 'draft',
			view_count          INTEGER,
			like_count          INTEGER,
			comment_count       INTEGER,
			avg_view_percentage REAL,
			stats_updated_at    INTEGER,
			created_at          INTEGER NOT NULL,
			updated_at          INTEGER NOT NULL
		)`,
		`CREATE UNIQUE INDEX IF NOT EXISTS video_publications_target ON video_publications(job_id, variant, revision, segment_id)`,
		`CREATE INDEX IF NOT EXISTS video_publications_updated ON video_publications(updated_at DESC, id ASC)`,
	} {
		if _, err := tx.Exec(stmt); err != nil {
			return fmt.Errorf("video publications: %w", err)
		}
	}
	return nil
}
