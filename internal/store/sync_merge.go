package store

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"strconv"
)

var (
	ErrSyncConflict      = errors.New("unresolved edits on both devices")
	ErrSyncStale         = errors.New("workspace changed during sync")
	ErrSyncMissingParent = errors.New("a received row needs a parent from a later page")
	ErrSyncDeletedParent = fmt.Errorf("%w: deleted here and extended on another device", ErrSyncConflict)
)

type SyncLink struct {
	Scope  string
	Pushed int64
	More   bool
}

func (l SyncLink) key(c SyncChange) string {
	return fmt.Sprintf("base:%x", sha256.Sum256([]byte(l.Scope+"\x00"+syncRowID(c))))
}

func (l SyncLink) checkPendingRows(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, `SELECT tbl,row_key FROM sync_changes WHERE seq IN (
		SELECT MAX(seq) FROM sync_changes WHERE seq>? GROUP BY tbl,row_key
	) AND op='upsert'`, l.Pushed)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var table, key string
		if err := rows.Scan(&table, &key); err != nil {
			return err
		}
		parts, err := parseSyncKey(key)
		if err != nil {
			return err
		}
		if _, ok, err := currentSyncRow(ctx, tx, table, parts); err != nil {
			return err
		} else if !ok {
			return fmt.Errorf("%w: %s", ErrSyncConflict, table)
		}
	}
	return rows.Err()
}

func fieldDigest(value any) string {
	raw, _ := json.Marshal(value)
	return fmt.Sprintf("%x", sha256.Sum256(raw))
}

func mergeAdoptedTitle(ctx context.Context, tx *sql.Tx, change SyncChange, adoption SyncAdoption) (SyncChange, error) {
	if adoption.Table != "library_demos" {
		return change, nil
	}
	var local string
	if err := tx.QueryRowContext(ctx, `SELECT title FROM library_demos WHERE id = ?`, adoption.To).Scan(&local); err != nil {
		return change, err
	}
	remote, _ := change.Row["title"].(string)
	if local == "" || local == remote {
		return change, nil
	}
	if remote != "" {
		return change, fmt.Errorf("%w: library_demos.title", ErrSyncConflict)
	}
	change.Row = maps.Clone(change.Row)
	change.Row["title"] = local
	return change, nil
}

func (l SyncLink) missingParent(ctx context.Context, tx *sql.Tx, change SyncChange) error {
	rows, err := tx.QueryContext(ctx, `SELECT "table", "from" FROM pragma_foreign_key_list(?) WHERE on_delete <> 'SET NULL'`, change.Table)
	if err != nil {
		return err
	}
	defer rows.Close()
	parents := map[string]any{}
	for rows.Next() {
		var table, column string
		if err := rows.Scan(&table, &column); err != nil {
			return err
		}
		parents[table] = change.Row[column]
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for table, id := range parents {
		var deleted bool
		if err := tx.QueryRowContext(ctx, `SELECT COALESCE((SELECT op = 'delete' FROM sync_changes
			WHERE tbl = ? AND row_key = json_array(?) AND seq > ? ORDER BY seq DESC LIMIT 1), 0)`, table, id, l.Pushed).Scan(&deleted); err != nil {
			return err
		}
		if deleted {
			return fmt.Errorf("%w: %s", ErrSyncDeletedParent, change.Table)
		}
	}
	if l.More {
		return fmt.Errorf("%w: %s", ErrSyncMissingParent, change.Table)
	}
	return nil
}

func (l SyncLink) remember(ctx context.Context, tx *sql.Tx, c SyncChange) error {
	if c.Op == "delete" {
		_, err := tx.ExecContext(ctx, `DELETE FROM sync_meta WHERE key = ?`, l.key(c))
		return err
	}
	hashes := make(map[string]string, len(c.Row))
	for k, v := range c.Row {
		hashes[k] = fieldDigest(v)
	}
	raw, err := json.Marshal(hashes)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO sync_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, l.key(c), string(raw))
	return err
}

func (s *SyncLog) Acknowledge(ctx context.Context, link SyncLink, changes []SyncChange) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	for _, c := range changes {
		if err := link.remember(ctx, tx, c); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (l SyncLink) merge(ctx context.Context, tx *sql.Tx, remote SyncChange, before int64) (SyncChange, error) {
	var pending bool
	raw, err := json.Marshal(remote.Key)
	if err != nil {
		return remote, err
	}
	keys, err := parseSyncKey(string(raw))
	if err != nil {
		return remote, err
	}
	args := append([]any{remote.Table, l.Pushed, before}, keys...)
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM sync_changes WHERE tbl=? AND seq>? AND seq<=? AND row_key=json_array(`+placeholders(len(keys))+`))`, args...).Scan(&pending); err != nil {
		return remote, err
	}
	if !pending {
		return remote, nil
	}
	local, found, err := currentSyncRow(ctx, tx, remote.Table, keys)
	if err != nil {
		return remote, err
	}
	if !found && remote.Op == "delete" {
		return remote, nil
	}
	if !found || remote.Op == "delete" {
		return remote, fmt.Errorf("%w: %s", ErrSyncConflict, remote.Table)
	}
	var data string
	err = tx.QueryRowContext(ctx, `SELECT value FROM sync_meta WHERE key=?`, l.key(remote)).Scan(&data)
	var base map[string]string
	if err == nil {
		if err := json.Unmarshal([]byte(data), &base); err != nil {
			return remote, err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return remote, err
	}
	if base == nil && remote.Table == "library_team_aliases" {
		return remote, nil
	}
	merged := remote
	merged.Row = maps.Clone(remote.Row)
	for col, v := range local {
		other, ok := remote.Row[col]
		localHash, remoteHash := fieldDigest(v), fieldDigest(other)
		if !ok || localHash == remoteHash || localHash == base[col] {
			continue
		}
		if col == "updated_at" {
			a, errA := strconv.ParseInt(fmt.Sprint(v), 10, 64)
			b, errB := strconv.ParseInt(fmt.Sprint(other), 10, 64)
			if errA == nil && errB == nil {
				merged.Row[col] = max(a, b)
				continue
			}
		}
		if remoteHash != base[col] {
			return remote, fmt.Errorf("%w: %s.%s", ErrSyncConflict, remote.Table, col)
		}
		merged.Row[col] = v
	}
	return merged, nil
}
