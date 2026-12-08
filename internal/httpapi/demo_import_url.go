package httpapi

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"

	"github.com/rechedev9/cliphub/internal/demozstd"
	"github.com/rechedev9/cliphub/internal/parser"
	"github.com/rechedev9/cliphub/internal/rules"
)

const (
	demoURLFetchTimeout  = 3 * time.Minute
	maxDemoURLBytes      = 4096
	maxDemoURLRedirects  = 5
	codeInvalidDemoURL   = "invalid_demo_url"
	codeDemoURLBlocked   = "demo_url_blocked"
	codeDemoTooLarge     = "demo_too_large"
	codeDemoFetchFailed  = "demo_fetch_failed"
)

var (
	errDemoURLBlocked = errors.New("demo URL points to a blocked network address")
	demoURLClient     = newSafeDemoURLClient()
	blockedPrefixes   = []netip.Prefix{
		netip.MustParsePrefix("100.64.0.0/10"),
		netip.MustParsePrefix("192.0.0.0/24"),
		netip.MustParsePrefix("192.0.2.0/24"),
		netip.MustParsePrefix("198.18.0.0/15"),
		netip.MustParsePrefix("198.51.100.0/24"),
		netip.MustParsePrefix("203.0.113.0/24"),
		netip.MustParsePrefix("2001:db8::/32"),
	}
)

type importDemoURLRequest struct {
	URL           string `json:"url"`
	TargetSteamID string `json:"target_steamid,omitempty"`
	SeriesID      string `json:"series_id,omitempty"`
}

func (h *Handlers) ImportDemoURL(w http.ResponseWriter, r *http.Request) {
	var req importDemoURLRequest
	if err := decodeSingleJSONBody(w, r, &req, false); err != nil {
		writeError(w, http.StatusBadRequest, "invalid demo import URL JSON")
		return
	}
	parsedURL, err := parseDemoImportURL(req.URL)
	if err != nil {
		if errors.Is(err, errDemoURLBlocked) {
			writeCodedError(w, http.StatusBadRequest, codeDemoURLBlocked, err.Error())
			return
		}
		writeCodedError(w, http.StatusBadRequest, codeInvalidDemoURL, err.Error())
		return
	}

	targetSteamID := strings.TrimSpace(req.TargetSteamID)
	if targetSteamID != "" {
		if _, err := strconv.ParseUint(targetSteamID, 10, 64); err != nil {
			writeError(w, http.StatusBadRequest, "target_steamid must be a 64-bit unsigned integer")
			return
		}
	}

	var seriesID string
	if rawSeries := strings.TrimSpace(req.SeriesID); rawSeries != "" {
		parsedSeries, err := uuid.Parse(rawSeries)
		if err != nil {
			writeError(w, http.StatusBadRequest, "series_id must be a valid UUID")
			return
		}
		seriesID = parsedSeries.String()
	}

	fetchCtx, cancel := context.WithTimeout(r.Context(), demoURLFetchTimeout)
	defer cancel()

	httpReq, err := http.NewRequestWithContext(fetchCtx, http.MethodGet, parsedURL.String(), nil)
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, codeInvalidDemoURL, "could not build download request")
		return
	}

	res, err := demoURLClient.Do(httpReq)
	if err != nil {
		if errors.Is(err, errDemoURLBlocked) {
			writeCodedError(w, http.StatusBadRequest, codeDemoURLBlocked, err.Error())
			return
		}
		writeCodedError(w, http.StatusBadGateway, codeDemoFetchFailed, "could not download demo from URL")
		return
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		writeCodedError(w, http.StatusBadGateway, codeDemoFetchFailed, fmt.Sprintf("demo URL returned status %d", res.StatusCode))
		return
	}
	if res.ContentLength > maxDemoBytes {
		writeCodedError(w, http.StatusBadRequest, codeDemoTooLarge, "demo file exceeds the maximum allowed size")
		return
	}

	fileName := demoFileNameFromResponse(res, parsedURL)
	limited := io.LimitReader(res.Body, maxDemoBytes+1)
	demoSrc, demoFileName, err := demozstd.Open(limited, fileName, maxDemoBytes)
	if err != nil {
		writeCodedError(w, http.StatusBadRequest, codeUnreadableDemo, "could not read downloaded demo")
		return
	}
	defer demoSrc.Close()

	var header [8]byte
	n, err := io.ReadFull(demoSrc, header[:])
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		writeCodedError(w, http.StatusBadRequest, codeUnreadableDemo, "could not read downloaded demo")
		return
	}
	if rejectDemoHeader(w, header[:n], "downloaded") {
		return
	}
	demo := io.MultiReader(bytes.NewReader(header[:n]), demoSrc)

	created, err := h.persistAndEnqueueDemo(r.Context(), demo, demoFileName, targetSteamID, seriesID, rules.Default())
	if errors.Is(err, parser.ErrTruncatedDemo) {
		writeCodedError(w, http.StatusBadRequest, codeTruncatedDemo, "downloaded file is an incomplete CS2 demo")
		return
	}
	if err != nil {
		internalError(w, "admit downloaded demo", err)
		return
	}
	h.recordFunnel("funnel.demo_imported")
	writeJSON(w, http.StatusCreated, map[string]any{
		"id":        created.ID,
		"status":    created.Status,
		"file_name": demoFileName,
	})
}

func parseDemoImportURL(raw string) (*url.URL, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || len(trimmed) > maxDemoURLBytes {
		return nil, errors.New("demo URL is required")
	}
	if strings.ContainsFunc(trimmed, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) }) {
		return nil, errors.New("demo URL contains invalid characters")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return nil, errors.New("demo URL is invalid")
	}
	if err := validateDemoImportURL(parsed); err != nil {
		return nil, err
	}
	return parsed, nil
}

func validateDemoImportURL(u *url.URL) error {
	if u == nil || !strings.EqualFold(u.Scheme, "https") {
		return errors.New("demo URL must use HTTPS")
	}
	if u.User != nil {
		return errors.New("demo URL must not include credentials")
	}
	host := strings.TrimSpace(u.Hostname())
	if host == "" {
		return errors.New("demo URL host is required")
	}
	if u.Fragment != "" {
		return errors.New("demo URL must not contain a fragment")
	}
	if strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(host), ".localhost") || strings.HasSuffix(strings.ToLower(host), ".local") {
		return errDemoURLBlocked
	}
	if addr, err := netip.ParseAddr(host); err == nil && !isPublicRoutableAddr(addr) {
		return errDemoURLBlocked
	}
	return nil
}

func isPublicRoutableAddr(addr netip.Addr) bool {
	addr = addr.Unmap()
	if !addr.IsValid() || !addr.IsGlobalUnicast() {
		return false
	}
	if addr.IsLoopback() || addr.IsPrivate() || addr.IsLinkLocalUnicast() || addr.IsLinkLocalMulticast() || addr.IsMulticast() || addr.IsUnspecified() {
		return false
	}
	for _, prefix := range blockedPrefixes {
		if prefix.Contains(addr) {
			return false
		}
	}
	return true
}

func newSafeDemoURLClient() *http.Client {
	dialer := &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: 30 * time.Second,
	}
	transport := &http.Transport{
		Proxy:                 nil,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
		ExpectContinueTimeout: time.Second,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			if ip, err := netip.ParseAddr(host); err == nil {
				if !isPublicRoutableAddr(ip) {
					return nil, errDemoURLBlocked
				}
				return dialer.DialContext(ctx, network, net.JoinHostPort(ip.Unmap().String(), port))
			}
			ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
			if err != nil {
				return nil, err
			}
			var allowed []netip.Addr
			for _, ip := range ips {
				if !isPublicRoutableAddr(ip) {
					return nil, errDemoURLBlocked
				}
				allowed = append(allowed, ip.Unmap())
			}
			if len(allowed) == 0 {
				return nil, errDemoURLBlocked
			}
			var lastErr error
			for _, ip := range allowed {
				conn, dialErr := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
				if dialErr == nil {
					return conn, nil
				}
				lastErr = dialErr
			}
			return nil, lastErr
		},
	}
	return &http.Client{
		Transport: transport,
		Timeout:   demoURLFetchTimeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxDemoURLRedirects {
				return errors.New("too many redirects")
			}
			return validateDemoImportURL(req.URL)
		},
	}
}

func demoFileNameFromResponse(res *http.Response, parsedURL *url.URL) string {
	if cd := res.Header.Get("Content-Disposition"); cd != "" {
		if _, params, err := mime.ParseMediaType(cd); err == nil {
			if name := sanitizeDemoFileName(params["filename"]); name != "" {
				return name
			}
		}
	}
	if base := sanitizeDemoFileName(path.Base(parsedURL.Path)); base != "" && base != "." && base != "/" {
		return base
	}
	return "imported.dem"
}
