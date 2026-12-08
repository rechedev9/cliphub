package store

import (
	"context"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

type MemoryChannelStyleRepository struct {
	mu    sync.RWMutex
	style channelstyle.Style
	saved bool
}

func NewMemoryChannelStyleRepository() *MemoryChannelStyleRepository {
	return &MemoryChannelStyleRepository{}
}

func (r *MemoryChannelStyleRepository) GetChannelStyle(ctx context.Context) (channelstyle.Style, error) {
	if err := ctx.Err(); err != nil {
		return channelstyle.Style{}, err
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	if !r.saved {
		return channelstyle.Default(), nil
	}
	return r.style.Copy(), nil
}

func (r *MemoryChannelStyleRepository) SaveChannelStyle(ctx context.Context, style channelstyle.Style) (channelstyle.Style, error) {
	if err := ctx.Err(); err != nil {
		return channelstyle.Style{}, err
	}
	cleaned, err := style.Clean()
	if err != nil {
		return channelstyle.Style{}, err
	}
	cleaned.UpdatedAt = time.Now().UTC().Truncate(time.Millisecond)
	r.mu.Lock()
	defer r.mu.Unlock()
	r.style, r.saved = cleaned, true
	return cleaned.Copy(), nil
}
