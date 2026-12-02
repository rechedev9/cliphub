package store

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/job"
)

func (r *SQLiteJobRepository) ReleaseFailed(ctx context.Context, id uuid.UUID, next job.Status) error {
	now := time.Now().UTC()
	result, err := r.db.ExecContext(ctx, `
		UPDATE jobs
		SET data = json_remove(
				json_set(data, '$.status', ?, '$.updated_at', ?),
				'$.failure_reason',
				'$.failure_code'
			),
			status = ?,
			updated_at = ?
		WHERE id = ? AND status = ?`,
		next.String(), now.Format(time.RFC3339Nano), next.String(), now.UnixNano(), id.String(), job.StatusFailed.String(),
	)
	if err != nil {
		return fmt.Errorf("release failed job: %w", err)
	}
	updated, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("count released jobs: %w", err)
	}
	if updated == 1 {
		return nil
	}
	var status string
	err = r.db.QueryRowContext(ctx, `SELECT status FROM jobs WHERE id = ?`, id.String()).Scan(&status)
	if err == sql.ErrNoRows {
		return job.ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("read job after release: %w", err)
	}
	return job.ErrConflict
}
