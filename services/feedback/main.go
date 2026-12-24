package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

const defaultAddress = "127.0.0.1:8161"

func main() {
	if err := run(os.Args[1:]); err != nil {
		log.Printf("feedback stage=service class=fatal error=%v", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 {
		return errors.New("usage: cliphub-feedback serve | inbox [-all] [-json] [-show|-done|-delete REF]")
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	s, err := openStore(ctx, os.Getenv("CLIPHUB_FEEDBACK_DATABASE"))
	if err != nil {
		return err
	}
	defer s.Close()
	switch args[0] {
	case "serve":
		address := os.Getenv("CLIPHUB_FEEDBACK_ADDR")
		if address == "" {
			address = defaultAddress
		}
		reader, err := parseReaderKey(os.Getenv("CLIPHUB_FEEDBACK_READER_SHA256"))
		if err != nil {
			log.Printf("feedback stage=reader class=disabled error=%v", err)
		}
		return serve(ctx, newAPI(s, reader), address)
	case "inbox":
		return runInbox(ctx, s, args[1:], os.Stdout)
	}
	return fmt.Errorf("unknown command %q", args[0])
}

func serve(ctx context.Context, a *api, address string) error {
	host, _, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("address: %w", err)
	}
	if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
		return errors.New("address must use a numeric loopback host")
	}
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	server := &http.Server{
		Handler:           a.routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      15 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
	}
	go purgeDaily(ctx, a.store)
	failed := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			failed <- err
		}
	}()
	log.Printf("feedback stage=service class=started address=%s", listener.Addr())
	select {
	case <-ctx.Done():
	case err := <-failed:
		return err
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdown)
}

func purgeDaily(ctx context.Context, s *store) {
	for {
		if n, err := s.purge(ctx, time.Now()); err != nil && !errors.Is(err, context.Canceled) {
			log.Printf("feedback stage=retention class=failed error=%v", err)
		} else if n > 0 {
			log.Printf("feedback stage=retention class=deleted messages=%d", n)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(24 * time.Hour):
		}
	}
}
