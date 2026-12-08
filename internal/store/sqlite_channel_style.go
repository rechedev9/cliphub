package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

type SQLiteChannelStyleRepository struct {
	db *sql.DB
}

func NewSQLiteChannelStyleRepository(db *sql.DB) *SQLiteChannelStyleRepository {
	return &SQLiteChannelStyleRepository{db: db}
}

func (r *SQLiteChannelStyleRepository) GetChannelStyle(ctx context.Context) (channelstyle.Style, error) {
	var (
		raw     string
		updated int64
	)
	err := r.db.QueryRowContext(ctx, `SELECT data, updated_at FROM channel_style WHERE id = 1`).Scan(&raw, &updated)
	if errors.Is(err, sql.ErrNoRows) {
		return channelstyle.Default(), nil
	}
	if err != nil {
		return channelstyle.Style{}, fmt.Errorf("get channel style: %w", err)
	}
	var style channelstyle.Style
	if err := json.Unmarshal([]byte(raw), &style); err != nil {
		return channelstyle.Style{}, fmt.Errorf("decode channel style: %w", err)
	}
	style.UpdatedAt = fromMillis(updated)
	return style, nil
}

func (r *SQLiteChannelStyleRepository) SaveChannelStyle(ctx context.Context, style channelstyle.Style) (channelstyle.Style, error) {
	cleaned, err := style.Clean()
	if err != nil {
		return channelstyle.Style{}, err
	}
	cleaned.UpdatedAt = time.Time{}
	raw, err := json.Marshal(cleaned)
	if err != nil {
		return channelstyle.Style{}, fmt.Errorf("encode channel style: %w", err)
	}
	cleaned.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
	if _, err := r.db.ExecContext(ctx, `INSERT INTO channel_style (id, data, updated_at)
		VALUES (1, ?, ?)
		ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
		string(raw), millis(cleaned.UpdatedAt)); err != nil {
		return channelstyle.Style{}, fmt.Errorf("save channel style: %w", err)
	}
	return cleaned.Copy(), nil
}
