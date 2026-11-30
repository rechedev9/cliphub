package terminalstate

import (
	"bytes"
	"context"
	"io"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/rechedev9/cliphub/internal/storage"
)

type Files struct {
	backoff time.Duration
	mu      sync.Mutex
	kept    map[string][]byte
}

func NewFiles(backoff time.Duration) *Files {
	return &Files{backoff: backoff, kept: map[string][]byte{}}
}

func (f *Files) Put(store storage.Storage, key string, data []byte) error {
	if f == nil {
		return store.Put(key, bytes.NewReader(data))
	}
	err := retry(context.Background(), f.backoff, func() error { return store.Put(key, bytes.NewReader(data)) })
	f.mu.Lock()
	defer f.mu.Unlock()
	if err == nil {
		delete(f.kept, key)
		return nil
	}
	f.kept[key] = bytes.Clone(data)
	log.Printf("storage: %s kept in memory after %d writes failed: %v", key, writeAttempts, err)
	recordKeptInMemory("", "state_kept_in_memory", err)
	return nil
}

func (f *Files) Forget(prefix string) {
	if f == nil {
		return
	}
	folder := strings.TrimSuffix(prefix, "/") + "/"
	f.mu.Lock()
	defer f.mu.Unlock()
	for key := range f.kept {
		if key == prefix || strings.HasPrefix(key, folder) {
			delete(f.kept, key)
		}
	}
}

func (f *Files) Open(store storage.Storage, key string) (io.ReadCloser, error) {
	if f != nil {
		f.mu.Lock()
		data, ok := f.kept[key]
		f.mu.Unlock()
		if ok {
			return io.NopCloser(bytes.NewReader(data)), nil
		}
	}
	return store.Open(key)
}
