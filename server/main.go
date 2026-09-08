package main

import (
	"context"
	"embed"
	"log"
	"net"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"snapshare/server/internal/api"
	"snapshare/server/internal/config"
	"snapshare/server/internal/store"
	"snapshare/server/internal/webfs"
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("config: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	st, err := store.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("db: %v", err)
	}
	defer st.Close()

	// 기동 전 스키마 마이그레이션 적용 (기존 drizzle-kit 배포 파이프라인 대체)
	if err := st.Migrate(ctx, migrationsFS); err != nil {
		log.Fatalf("migrate: %v", err)
	}

	mux := http.NewServeMux()
	apiServer := &api.Server{Cfg: cfg, Store: st}
	apiServer.Register(mux)
	mux.Handle("/", webfs.New(cfg.StaticDir, st.SlugExists))

	requestCtx, cancelRequests := context.WithCancel(context.Background())
	defer cancelRequests()
	server := &http.Server{
		BaseContext: func(net.Listener) context.Context { return requestCtx },
		Addr:        ":" + cfg.Port,
		Handler:     mux,
		// 요청(헤더+본문) 읽기 제한 — 본문을 천천히 흘리는 slow-loris 차단.
		// API 본문은 전부 소형 JSON 이라 60초면 충분하다.
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       60 * time.Second,
		IdleTimeout:       120 * time.Second,
		// WriteTimeout 없음 — Drive 파일 프록시 스트리밍이 오래 걸릴 수 있다
	}

	go func() {
		log.Printf("snap-share server listening on :%s (static: %s)", cfg.Port, cfg.StaticDir)
		if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-ctx.Done()
	log.Println("shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		log.Printf("graceful shutdown: %v", err)
	}
	cancelRequests()
	if err := server.Close(); err != nil {
		log.Printf("close server: %v", err)
	}
}
