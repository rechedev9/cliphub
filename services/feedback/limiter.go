package main

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const maxTrackedSources = 50000

type sourceLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	start  time.Time
	seen   map[string]int
}

func newSourceLimiter(limit int, window time.Duration) *sourceLimiter {
	return &sourceLimiter{limit: limit, window: window, seen: map[string]int{}}
}

func (l *sourceLimiter) allow(source string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if now.Sub(l.start) >= l.window {
		l.start = now
		clear(l.seen)
	}
	if l.seen[source] >= l.limit || (l.seen[source] == 0 && len(l.seen) >= maxTrackedSources) {
		return false
	}
	l.seen[source]++
	return true
}

func requestSource(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		host = r.RemoteAddr
	}
	ip := net.ParseIP(host)
	if forwarded := r.Header.Get("X-Forwarded-For"); forwarded != "" && ip != nil && ip.IsLoopback() {
		parts := strings.Split(forwarded, ",")
		host = strings.TrimSpace(parts[len(parts)-1])
		ip = net.ParseIP(host)
	}
	if ip == nil || ip.To4() != nil {
		return host
	}
	return ip.Mask(net.CIDRMask(48, 128)).String()
}
