package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"

	"github.com/rechedev9/cliphub/internal/feedback"
)

const (
	sourcePerHour    = 10
	sourcePerDay     = 20
	messagesPerDay   = 200
	logRetention     = 30 * 24 * time.Hour
	messageRetention = 365 * 24 * time.Hour
	statusNew        = "new"
	statusDone       = "done"
	referenceLength  = 8
)

const schema = `
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=10000;
PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS feedback (
	id             TEXT PRIMARY KEY,
	received_at    TEXT NOT NULL,
	status         TEXT NOT NULL,
	kind           TEXT NOT NULL,
	message        TEXT NOT NULL,
	contact        TEXT NOT NULL,
	studio_version TEXT NOT NULL,
	support_code   TEXT NOT NULL,
	log            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_received ON feedback (received_at);
`

var (
	errInboxFull = errors.New("feedback: daily limit reached")
	errNotFound  = errors.New("no message has that reference")
	errAmbiguous = errors.New("more than one message starts with that reference; use more characters")
)

type entry struct {
	ID            string `json:"id"`
	Reference     string `json:"reference"`
	ReceivedAt    string `json:"received_at"`
	Status        string `json:"status"`
	Kind          string `json:"kind"`
	Message       string `json:"message"`
	Contact       string `json:"contact,omitempty"`
	StudioVersion string `json:"studio_version,omitempty"`
	SupportCode   string `json:"support_code,omitempty"`
	Log           string `json:"log,omitempty"`
}

func referenceOf(id string) string {
	return strings.ToUpper(id[:referenceLength])
}

func (s *store) add(ctx context.Context, sub feedback.Submission, at time.Time) (string, error) {
	id := uuid.NewString()
	res, err := s.db.ExecContext(ctx,
		`INSERT INTO feedback (id, received_at, status, kind, message, contact, studio_version, support_code, log)
		 SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
		 WHERE (SELECT COUNT(*) FROM feedback WHERE received_at > ?) < ?`,
		id, at.UTC().Format(time.RFC3339), statusNew, sub.Kind, sub.Message, sub.Contact, sub.StudioVersion, sub.SupportCode, sub.Log,
		at.UTC().Add(-24*time.Hour).Format(time.RFC3339), messagesPerDay)
	if err != nil {
		return "", err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return "", err
	}
	if n == 0 {
		return "", errInboxFull
	}
	return id, nil
}

func (s *store) list(ctx context.Context, all bool) ([]entry, error) {
	return s.query(ctx, `status = ? OR ?`, statusNew, all)
}

func (s *store) oldestNew(ctx context.Context, limit int) (int, []entry, error) {
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM feedback WHERE status = ?`, statusNew).Scan(&total); err != nil {
		return 0, nil, err
	}
	entries, err := s.query(ctx, `id IN (SELECT id FROM feedback WHERE status = ? ORDER BY received_at, id LIMIT ?)`, statusNew, limit)
	return total, entries, err
}

func (s *store) find(ctx context.Context, reference string) (entry, error) {
	prefix := strings.ToLower(strings.TrimSpace(reference))
	if len(prefix) < referenceLength {
		return entry{}, errNotFound
	}
	found, err := s.query(ctx, `substr(id, 1, ?) = ?`, len(prefix), prefix)
	switch {
	case err != nil:
		return entry{}, err
	case len(found) == 0:
		return entry{}, errNotFound
	case len(found) > 1:
		return entry{}, errAmbiguous
	}
	return found[0], nil
}

func (s *store) query(ctx context.Context, where string, args ...any) ([]entry, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT id, received_at, status, kind, message, contact, studio_version, support_code, log
		 FROM feedback WHERE `+where+` ORDER BY received_at, id`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []entry{}
	for rows.Next() {
		var e entry
		if err := rows.Scan(&e.ID, &e.ReceivedAt, &e.Status, &e.Kind, &e.Message, &e.Contact, &e.StudioVersion, &e.SupportCode, &e.Log); err != nil {
			return nil, err
		}
		e.Reference = referenceOf(e.ID)
		out = append(out, e)
	}
	return out, rows.Err()
}

func (s *store) setStatus(ctx context.Context, id, status string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE feedback SET status = ? WHERE id = ?`, status, id)
	return err
}

func (s *store) remove(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM feedback WHERE id = ?`, id)
	if err != nil {
		return err
	}
	return s.truncateWAL(ctx)
}

func (s *store) truncateWAL(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`)
	return err
}

func (s *store) purge(ctx context.Context, at time.Time) (int64, error) {
	if _, err := s.db.ExecContext(ctx, `UPDATE feedback SET log = '' WHERE log <> '' AND received_at < ?`,
		at.UTC().Add(-logRetention).Format(time.RFC3339)); err != nil {
		return 0, err
	}
	res, err := s.db.ExecContext(ctx, `DELETE FROM feedback WHERE received_at < ?`, at.UTC().Add(-messageRetention).Format(time.RFC3339))
	if err != nil {
		return 0, err
	}
	if err := s.truncateWAL(ctx); err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

type store struct {
	db *sql.DB
}

func openStore(ctx context.Context, path string) (*store, error) {
	if path == "" {
		return nil, errors.New("CLIPHUB_FEEDBACK_DATABASE is required")
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	if err := file.Close(); err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	db.SetMaxOpenConns(1)
	if _, err := db.ExecContext(ctx, schema); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("initialize database: %w", err)
	}
	return &store{db: db}, nil
}

func (s *store) Close() error {
	return s.db.Close()
}
