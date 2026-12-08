package store

import (
	"context"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

type ChannelStyleRepository interface {
	GetChannelStyle(ctx context.Context) (channelstyle.Style, error)
	SaveChannelStyle(ctx context.Context, style channelstyle.Style) (channelstyle.Style, error)
}
