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

	"github.com/rechedev9/cliphub/internal/publications"
)

type SQLitePublicationRepository struct {
	db *sql.DB
}

func NewSQLitePublicationRepository(db *sql.DB) *SQLitePublicationRepository {
	return &SQLitePublicationRepository{db: db}
}

const publicationColumns = `id, job_id, variant, revision, segment_id, platform, remote_id, url, title, description, tags_json, published_at, status, view_count, like_count, comment_count, avg_view_percentage, stats_updated_at, created_at, updated_at`

func (r *SQLitePublicationRepository) ListVideoPublications(ctx context.Context, filter publications.Filter) ([]publications.Publication, error) {
	var clauses []string
	var args []any
	if v := strings.TrimSpace(filter.JobID); v != "" {
		clauses = append(clauses, "job_id = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(filter.Variant); v != "" {
		clauses = append(clauses, "variant = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(filter.Revision); v != "" {
		clauses = append(clauses, "revision = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(filter.SegmentID); v != "" {
		clauses = append(clauses, "segment_id = ?")
		args = append(args, v)
	}
	if v := strings.TrimSpace(filter.Status); v != "" {
		clauses = append(clauses, "status = ?")
		args = append(args, v)
	}
	query := `SELECT ` + publicationColumns + ` FROM video_publications`
	if len(clauses) > 0 {
		query += ` WHERE ` + strings.Join(clauses, ` AND `)
	}
	query += ` ORDER BY updated_at DESC, id ASC`
	rows, err := r.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list video publications: %w", err)
	}
	defer rows.Close()
	out := []publications.Publication{}
	for rows.Next() {
		item, err := scanPublication(rows)
		if err != nil {
			return nil, fmt.Errorf("scan video publication: %w", err)
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list video publications: %w", err)
	}
	return out, nil
}

func (r *SQLitePublicationRepository) GetVideoPublication(ctx context.Context, id string) (publications.Publication, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.Publication{}, publications.ErrNotFound
	}
	row := r.db.QueryRowContext(ctx, `SELECT `+publicationColumns+` FROM video_publications WHERE id = ?`, trimmed)
	item, err := scanPublication(row)
	if errors.Is(err, sql.ErrNoRows) {
		return publications.Publication{}, publications.ErrNotFound
	}
	if err != nil {
		return publications.Publication{}, fmt.Errorf("get video publication: %w", err)
	}
	return item, nil
}

func (r *SQLitePublicationRepository) UpsertVideoPublication(ctx context.Context, pub publications.Publication) (publications.Publication, error) {
	cleaned, err := pub.Clean()
	if err != nil {
		return publications.Publication{}, err
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("upsert video publication: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	existing, found, err := findExistingPublicationTx(ctx, tx, cleaned)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("upsert video publication lookup: %w", err)
	}
	now := time.Now().UTC().Truncate(time.Millisecond)
	next := mergeUpsertPublication(existing, found, cleaned, now)
	if next.ID == "" {
		next.ID = uuid.NewString()
	}
	tagsRaw, err := json.Marshal(next.Tags)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("encode publication tags: %w", err)
	}
	if found {
		_, err = tx.ExecContext(ctx, `UPDATE video_publications
			SET job_id = ?, variant = ?, revision = ?, segment_id = ?, platform = ?, remote_id = ?, url = ?, title = ?, description = ?, tags_json = ?, published_at = ?, status = ?, view_count = ?, like_count = ?, comment_count = ?, avg_view_percentage = ?, stats_updated_at = ?, updated_at = ?
			WHERE id = ?`,
			next.JobID, next.Variant, next.Revision, next.SegmentID, next.Platform, next.RemoteID, next.URL,
			next.Title, next.Description, string(tagsRaw), nullableMillis(next.PublishedAt), next.Status,
			nullableInt64(next.ViewCount), nullableInt64(next.LikeCount), nullableInt64(next.CommentCount),
			nullableFloat64(next.AvgViewPercentage), nullableMillis(next.StatsUpdatedAt), millis(next.UpdatedAt), next.ID)
	} else {
		_, err = tx.ExecContext(ctx, `INSERT INTO video_publications
			(id, job_id, variant, revision, segment_id, platform, remote_id, url, title, description, tags_json, published_at, status, view_count, like_count, comment_count, avg_view_percentage, stats_updated_at, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			next.ID, next.JobID, next.Variant, next.Revision, next.SegmentID, next.Platform, next.RemoteID, next.URL,
			next.Title, next.Description, string(tagsRaw), nullableMillis(next.PublishedAt), next.Status,
			nullableInt64(next.ViewCount), nullableInt64(next.LikeCount), nullableInt64(next.CommentCount),
			nullableFloat64(next.AvgViewPercentage), nullableMillis(next.StatsUpdatedAt), millis(next.CreatedAt), millis(next.UpdatedAt))
	}
	if err != nil {
		return publications.Publication{}, fmt.Errorf("save video publication: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return publications.Publication{}, fmt.Errorf("commit video publication: %w", err)
	}
	return next.Copy(), nil
}

func (r *SQLitePublicationRepository) DeleteVideoPublication(ctx context.Context, id string) error {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.ErrNotFound
	}
	res, err := r.db.ExecContext(ctx, `DELETE FROM video_publications WHERE id = ?`, trimmed)
	if err != nil {
		return fmt.Errorf("delete video publication: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("delete video publication: %w", err)
	}
	if n == 0 {
		return publications.ErrNotFound
	}
	return nil
}

func (r *SQLitePublicationRepository) UpdatePublicationStats(ctx context.Context, id string, stats publications.Stats) (publications.Publication, error) {
	trimmed := strings.TrimSpace(id)
	if trimmed == "" {
		return publications.Publication{}, publications.ErrNotFound
	}
	updatedAt := time.Now().UTC().Truncate(time.Millisecond)
	statsAt := stats.StatsUpdatedAt.UTC().Truncate(time.Millisecond)
	if statsAt.IsZero() {
		statsAt = updatedAt
	}
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("update publication stats: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `UPDATE video_publications
		SET view_count = ?, like_count = ?, comment_count = ?, avg_view_percentage = ?, stats_updated_at = ?, updated_at = ?
		WHERE id = ?`,
		stats.ViewCount, stats.LikeCount, stats.CommentCount, nullableFloat64(stats.AvgViewPercentage),
		millis(statsAt), millis(updatedAt), trimmed)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("update publication stats: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return publications.Publication{}, fmt.Errorf("update publication stats: %w", err)
	}
	if n == 0 {
		return publications.Publication{}, publications.ErrNotFound
	}
	row := tx.QueryRowContext(ctx, `SELECT `+publicationColumns+` FROM video_publications WHERE id = ?`, trimmed)
	item, err := scanPublication(row)
	if err != nil {
		return publications.Publication{}, fmt.Errorf("read updated publication stats: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return publications.Publication{}, fmt.Errorf("commit publication stats: %w", err)
	}
	return item, nil
}

func findExistingPublicationTx(ctx context.Context, tx *sql.Tx, pub publications.Publication) (publications.Publication, bool, error) {
	if pub.ID != "" {
		row := tx.QueryRowContext(ctx, `SELECT `+publicationColumns+` FROM video_publications WHERE id = ?`, pub.ID)
		item, err := scanPublication(row)
		if err == nil {
			return item, true, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return publications.Publication{}, false, err
		}
	}
	row := tx.QueryRowContext(ctx, `SELECT `+publicationColumns+` FROM video_publications WHERE job_id = ? AND variant = ? AND revision = ? AND segment_id = ?`,
		pub.JobID, pub.Variant, pub.Revision, pub.SegmentID)
	item, err := scanPublication(row)
	if errors.Is(err, sql.ErrNoRows) {
		return publications.Publication{}, false, nil
	}
	if err != nil {
		return publications.Publication{}, false, err
	}
	return item, true, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanPublication(row rowScanner) (publications.Publication, error) {
	var (
		item              publications.Publication
		tagsRaw           string
		publishedAt       sql.NullInt64
		viewCount         sql.NullInt64
		likeCount         sql.NullInt64
		commentCount      sql.NullInt64
		avgViewPercentage sql.NullFloat64
		statsUpdatedAt    sql.NullInt64
		createdAt         int64
		updatedAt         int64
	)
	if err := row.Scan(
		&item.ID, &item.JobID, &item.Variant, &item.Revision, &item.SegmentID,
		&item.Platform, &item.RemoteID, &item.URL, &item.Title, &item.Description,
		&tagsRaw, &publishedAt, &item.Status,
		&viewCount, &likeCount, &commentCount, &avgViewPercentage, &statsUpdatedAt,
		&createdAt, &updatedAt,
	); err != nil {
		return publications.Publication{}, err
	}
	if tagsRaw != "" {
		if err := json.Unmarshal([]byte(tagsRaw), &item.Tags); err != nil {
			return publications.Publication{}, fmt.Errorf("decode tags: %w", err)
		}
	}
	if item.Tags == nil {
		item.Tags = []string{}
	}
	item.PublishedAt = nullMillisToPtr(publishedAt)
	item.ViewCount = nullInt64ToPtr(viewCount)
	item.LikeCount = nullInt64ToPtr(likeCount)
	item.CommentCount = nullInt64ToPtr(commentCount)
	item.AvgViewPercentage = nullFloat64ToPtr(avgViewPercentage)
	item.StatsUpdatedAt = nullMillisToPtr(statsUpdatedAt)
	item.CreatedAt = fromMillis(createdAt)
	item.UpdatedAt = fromMillis(updatedAt)
	return item, nil
}

func mergeUpsertPublication(existing publications.Publication, found bool, cleaned publications.Publication, now time.Time) publications.Publication {
	next := cleaned.Copy()
	next.UpdatedAt = now
	if !found {
		next.CreatedAt = now
		if next.Status == publications.StatusPublished && next.PublishedAt == nil {
			t := now
			next.PublishedAt = &t
		}
		if next.Status == publications.StatusDraft {
			next.PublishedAt = nil
		}
		return next
	}
	next.ID = existing.ID
	next.CreatedAt = existing.CreatedAt
	if next.Status == publications.StatusPublished {
		if next.PublishedAt == nil {
			if existing.PublishedAt != nil && existing.RemoteID == next.RemoteID {
				t := *existing.PublishedAt
				next.PublishedAt = &t
			} else {
				t := now
				next.PublishedAt = &t
			}
		}
	} else if next.PublishedAt == nil {
		next.PublishedAt = nil
	}
	if next.RemoteID != "" && existing.RemoteID == next.RemoteID && next.StatsUpdatedAt == nil {
		next.ViewCount = existing.Copy().ViewCount
		next.LikeCount = existing.Copy().LikeCount
		next.CommentCount = existing.Copy().CommentCount
		next.AvgViewPercentage = existing.Copy().AvgViewPercentage
		next.StatsUpdatedAt = existing.Copy().StatsUpdatedAt
	} else if next.RemoteID == "" || existing.RemoteID != next.RemoteID {
		if next.StatsUpdatedAt == nil {
			next.ViewCount = nil
			next.LikeCount = nil
			next.CommentCount = nil
			next.AvgViewPercentage = nil
		}
	}
	return next
}

func nullableMillis(t *time.Time) sql.NullInt64 {
	if t == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: millis(t.UTC().Truncate(time.Millisecond)), Valid: true}
}

func nullableInt64(v *int64) sql.NullInt64 {
	if v == nil {
		return sql.NullInt64{}
	}
	return sql.NullInt64{Int64: *v, Valid: true}
}

func nullableFloat64(v *float64) sql.NullFloat64 {
	if v == nil {
		return sql.NullFloat64{}
	}
	return sql.NullFloat64{Float64: *v, Valid: true}
}

func nullMillisToPtr(v sql.NullInt64) *time.Time {
	if !v.Valid {
		return nil
	}
	t := fromMillis(v.Int64)
	return &t
}

func nullInt64ToPtr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	val := v.Int64
	return &val
}

func nullFloat64ToPtr(v sql.NullFloat64) *float64 {
	if !v.Valid {
		return nil
	}
	val := v.Float64
	return &val
}
