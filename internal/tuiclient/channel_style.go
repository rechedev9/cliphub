package tuiclient

import (
	"context"
	"net/http"

	"github.com/rechedev9/cliphub/internal/channelstyle"
)

const channelStylePath = "/api/channel-style"

func (c *Client) GetChannelStyle(ctx context.Context) (channelstyle.Style, error) {
	var out channelstyle.Style
	err := c.getJSON(ctx, channelStylePath, &out)
	return out, err
}

func (c *Client) SaveChannelStyle(ctx context.Context, style channelstyle.Style) (channelstyle.Style, error) {
	var out channelstyle.Style
	err := c.doJSON(ctx, http.MethodPut, channelStylePath, style, &out)
	return out, err
}
