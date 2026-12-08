package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

// store is the service's SQLite file. The server reads it while the daily
// indexer writes it, so it runs in WAL mode with a busy timeout.
type store struct {
	db *sql.DB
}

const schema = `
CREATE TABLE IF NOT EXISTS pro_demos (
	dataset    TEXT NOT NULL,
	path       TEXT NOT NULL,
	sha256     TEXT NOT NULL,
	size       INTEGER NOT NULL,
	event      TEXT NOT NULL,
	status     TEXT NOT NULL,
	attempts   INTEGER NOT NULL DEFAULT 0,
	error      TEXT NOT NULL DEFAULT '',
	summary    TEXT,
	indexed_at TEXT NOT NULL,
	PRIMARY KEY (dataset, path)
);
CREATE TABLE IF NOT EXISTS pro_reference (
	map     TEXT PRIMARY KEY,
	body    BLOB NOT NULL,
	etag    TEXT NOT NULL,
	built_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pro_match_maps (
	match_id         INTEGER NOT NULL,
	entry            TEXT NOT NULL,
	file             TEXT NOT NULL,
	size             INTEGER NOT NULL,
	mod_time         TEXT NOT NULL,
	sha256           TEXT NOT NULL,
	map              TEXT NOT NULL,
	rounds           INTEGER NOT NULL,
	first_round      INTEGER NOT NULL DEFAULT 0,
	analysis_version INTEGER NOT NULL,
	event            TEXT NOT NULL,
	played_at        TEXT NOT NULL,
	teams            TEXT NOT NULL,
	synced_at        TEXT NOT NULL,
	series           TEXT NOT NULL DEFAULT '',
	PRIMARY KEY (match_id, entry)
);
CREATE TABLE IF NOT EXISTS ranking_lines (
	install_id TEXT NOT NULL,
	map        TEXT NOT NULL,
	rounds     INTEGER NOT NULL,
	matches    INTEGER NOT NULL,
	vals       TEXT NOT NULL,
	updated_at TEXT NOT NULL,
	PRIMARY KEY (install_id, map)
);
CREATE INDEX IF NOT EXISTS ranking_lines_map ON ranking_lines (map);
CREATE TABLE IF NOT EXISTS ranking_submits (
	install_id TEXT NOT NULL,
	day        TEXT NOT NULL,
	count      INTEGER NOT NULL,
	PRIMARY KEY (install_id, day)
);
CREATE TABLE IF NOT EXISTS hud_themes (
	id          TEXT PRIMARY KEY,
	slug        TEXT NOT NULL UNIQUE,
	base        TEXT NOT NULL,
	name        TEXT NOT NULL,
	author      TEXT NOT NULL DEFAULT '',
	description TEXT NOT NULL DEFAULT '',
	style_json  TEXT NOT NULL,
	status      TEXT NOT NULL,
	created_at  TEXT NOT NULL,
	approved_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS hud_themes_status ON hud_themes (status, created_at);
`

func openStore(path string) (*store, error) {
	if path == "" {
		return nil, errors.New("database path is required")
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("create database directory: %w", err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	db.SetMaxOpenConns(1)
	for _, stmt := range []string{"PRAGMA journal_mode=WAL", "PRAGMA synchronous=NORMAL", "PRAGMA busy_timeout=10000", "PRAGMA foreign_keys=ON", schema} {
		if _, err := db.Exec(stmt); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("initialize database: %w", err)
		}
	}
	if err := addSeriesColumn(db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("initialize database: %w", err)
	}
	if err := seedCuratedHUDThemes(db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("seed hud themes: %w", err)
	}
	if err := os.Chmod(path, 0o600); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("restrict database: %w", err)
	}
	return &store{db: db}, nil
}

// addSeriesColumn adds the series of a catalog made before it and clears the file
// stamps, so the next pro-matches run reads every analysis again.
func addSeriesColumn(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var n int
	if err := tx.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('pro_match_maps') WHERE name = 'series'`).Scan(&n); err != nil || n > 0 {
		return err
	}
	// Another process may add it between the check and the ALTER; its column is as good as ours.
	if _, err := tx.Exec(`ALTER TABLE pro_match_maps ADD COLUMN series TEXT NOT NULL DEFAULT ''`); err != nil {
		if strings.Contains(err.Error(), "duplicate column") {
			return nil
		}
		return err
	}
	if _, err := tx.Exec(`UPDATE pro_match_maps SET mod_time = ''`); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *store) Close() error { return s.db.Close() }

func now() string { return time.Now().UTC().Format(time.RFC3339) }

// referenceBody returns the stored payload of one key ("index", "all" or a map).
func (s *store) referenceBody(ctx context.Context, key string) ([]byte, string, error) {
	var body []byte
	var etag string
	err := s.db.QueryRowContext(ctx, `SELECT body, etag FROM pro_reference WHERE map = ?`, key).Scan(&body, &etag)
	return body, etag, err
}

// replaceReference swaps every pro reference payload in one transaction; the
// lineup payloads that share the table are rebuilt on their own.
func (s *store) replaceReference(ctx context.Context, payloads map[string][]byte) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if _, err := tx.ExecContext(ctx, `DELETE FROM pro_reference WHERE map NOT LIKE 'lineups:%' AND map NOT LIKE 'pro-players:%'`); err != nil {
		return err
	}
	at := now()
	for key, body := range payloads {
		if _, err := tx.ExecContext(ctx, `INSERT INTO pro_reference (map, body, etag, built_at) VALUES (?, ?, ?, ?)`, key, body, etagOf(body), at); err != nil {
			return err
		}
	}
	return tx.Commit()
}
