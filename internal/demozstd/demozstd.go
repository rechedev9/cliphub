package demozstd

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"strings"

	"github.com/klauspost/compress/zstd"
)

var magic = []byte{0x28, 0xb5, 0x2f, 0xfd}

// maxWindow covers zstd --long=27 and --ultra -22; a frame asking for more fails before
// the decoder allocates its window.
const maxWindow = 128 << 20

const MaxDemoBytes = 2 << 30

var ErrTooLarge = errors.New("demo_too_large: the demo is larger than the size limit")

type reader struct {
	src        io.Reader
	closer     io.Closer
	decompress bool
	left       int64
}

func (r *reader) Read(p []byte) (int, error) {
	n, err := r.read(p)
	if int64(n) > r.left || errors.Is(err, zstd.ErrDecoderSizeExceeded) {
		return 0, ErrTooLarge
	}
	r.left -= int64(n)
	return n, err
}

func (r *reader) read(p []byte) (n int, err error) {
	if !r.decompress {
		return r.src.Read(p)
	}
	// GHSA-fpmh-frq8-7rj8 panics inside the decoder Read. traceHTTP logs the
	// panic and re-panics, so only this Read can answer the upload with an error.
	// Plain demos leave decompress false and still panic if their reader does.
	defer func() {
		if rec := recover(); rec != nil {
			err = fmt.Errorf("decompress zstd demo: %v", rec)
		}
	}()
	return r.src.Read(p)
}

func (r *reader) Close() error {
	if r.closer == nil {
		return nil
	}
	return r.closer.Close()
}

func Open(src io.Reader, fileName string, maxBytes int64) (io.ReadCloser, string, error) {
	if maxBytes < 1 {
		return nil, "", fmt.Errorf("demo size limit must be positive")
	}
	buffered := bufio.NewReader(src)
	head, err := buffered.Peek(len(magic))
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return nil, "", fmt.Errorf("read upload header: %w", err)
	}
	name := DisplayName(fileName)
	if !bytes.Equal(head, magic) {
		return &reader{src: buffered, left: maxBytes}, name, nil
	}
	dec, err := zstd.NewReader(buffered, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(uint64(maxBytes)+1<<20),
		zstd.WithDecoderMaxWindow(maxWindow), zstd.WithDecoderLowmem(true))
	if err != nil {
		return nil, "", fmt.Errorf("open zstd demo: %w", err)
	}
	return &reader{src: dec, left: maxBytes, closer: closerFunc(dec.Close), decompress: true}, name, nil
}

func DisplayName(fileName string) string {
	trimmed := strings.TrimSpace(fileName)
	if len(trimmed) >= 4 && strings.EqualFold(trimmed[len(trimmed)-4:], ".zst") {
		return strings.TrimSpace(trimmed[:len(trimmed)-4])
	}
	return trimmed
}

type closerFunc func()

func (fn closerFunc) Close() error {
	fn()
	return nil
}
