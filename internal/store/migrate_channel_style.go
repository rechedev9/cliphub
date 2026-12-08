package store

import (
	"database/sql"
	"fmt"
)

func migrateV40ChannelStyle(tx *sql.Tx) error {
	if _, err := tx.Exec(`CREATE TABLE IF NOT EXISTS channel_style (
		id         INTEGER PRIMARY KEY CHECK (id = 1),
		data       TEXT    NOT NULL,
		updated_at INTEGER NOT NULL
	)`); err != nil {
		return fmt.Errorf("channel style: %w", err)
	}
	return nil
}
