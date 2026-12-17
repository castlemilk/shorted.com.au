package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/castlemilk/shorted.com.au/services/pkg/health"
	"github.com/castlemilk/shorted.com.au/services/pkg/log"
	shortedotel "github.com/castlemilk/shorted.com.au/services/pkg/otel"
	"github.com/castlemilk/shorted.com.au/services/shorts/cmd/server/config"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/ingest"
	"github.com/castlemilk/shorted.com.au/services/shorts/internal/services/shorts"
	"golang.org/x/sync/errgroup"
)

func main() {
	ctx := context.Background()
	logger := log.NewLogger()
	logger.SetLevel("debug")
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("failed to load configuration: %v", err)
	}

	// SHORTS_SERVE_MODE=ingest runs the dedicated housing crawl ingest and nothing
	// else: its own pool, CrawlIngestService and health, with no public services. It
	// is the same image as the public API, deployed as a separate service.
	if os.Getenv(ingest.EnvServeMode) == ingest.ServeModeIngest {
		sigCtx, stop := signal.NotifyContext(ctx, syscall.SIGTERM, syscall.SIGINT)
		defer stop()
		if err := ingest.Serve(sigCtx, fmt.Sprintf(":%d", cfg.AppSpec.Port)); err != nil {
			log.Errorf("housing ingest exited with error: %v", err)
			os.Exit(1)
		}
		return
	}

	// Initialize OpenTelemetry (traces + metrics via OTLP).
	// If OTEL_EXPORTER_OTLP_ENDPOINT is not set, this is a no-op.
	otelShutdown, otelErr := shortedotel.InitProvider(ctx, "shorted-api")
	if otelErr != nil {
		log.Errorf("failed to initialize OpenTelemetry: %v", otelErr)
	} else {
		defer func() {
			if err := otelShutdown(ctx); err != nil {
				log.Errorf("error shutting down OpenTelemetry: %v", err)
			}
		}()
	}

	healthServer, err := health.NewHTTPServer()
	if err != nil {
		log.Errorf("error setting up health server: %v", err)
		os.Exit(1)
	}
	// opsMux := http.NewServeMux()
	// opsAddr := fmt.Sprintf(":%d", cfg.OpsSpec.Port)
	// opsServer := &http.Server{
	// 	Addr:    opsAddr,
	// 	Handler: opsMux,
	// }
	// registerOps(cfg, opsMux, healthServer)
	s, sErr := shorts.New(ctx, cfg.AppSpec)
	if sErr != nil {
		log.Errorf("error creating shorts service: %v", sErr)
		os.Exit(1)
	}
	g, gCtx := errgroup.WithContext(ctx)
	healthServer.SetAlive(true)
	if metricsPort := strings.TrimSpace(os.Getenv("METRICS_PORT")); metricsPort != "" && metricsPort != "0" {
		metricsMux := http.NewServeMux()
		metricsMux.Handle("/metrics", shortedotel.MetricsHandler())
		metricsMux.HandleFunc("/healthz", func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("OK"))
		})
		metricsAddr := ":" + metricsPort
		metricsServer := &http.Server{
			Addr:              metricsAddr,
			Handler:           metricsMux,
			ReadHeaderTimeout: 5 * time.Second,
		}
		g.Go(func() error {
			log.Infof("starting internal metrics server at %s", metricsAddr)
			errCh := make(chan error, 1)
			go func() {
				if err := metricsServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
					errCh <- err
					return
				}
				errCh <- nil
			}()
			select {
			case err := <-errCh:
				return err
			case <-gCtx.Done():
				shutCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				_ = metricsServer.Shutdown(shutCtx)
				return nil
			}
		})
	}
	serverAddr := fmt.Sprintf(":%d", cfg.AppSpec.Port)
	g.Go(func() error {
		log.Infof("starting server server at %s", serverAddr)
		// gCtx, not ctx: the signal listener's error cancels gCtx, and Serve
		// must see that to stop — with the background ctx it never returned,
		// g.Wait blocked forever, and SIGTERM was ignored until SIGKILL.
		return s.Serve(gCtx, logger, serverAddr)
	})
	g.Go(signalListener(gCtx))
	//TODO: do some work normally before setting ready
	healthServer.SetReady(true)

	runErr := g.Wait()

	// Flush buffered rate-limit quota increments before the process exits.
	// SIGTERM on Cloud Run is routine (every deploy, every scale-down), so
	// this is the normal path, not an edge case.
	if closeErr := s.Close(); closeErr != nil {
		log.Errorf("error closing shorts service: %v", closeErr)
	}

	log.Errorf("agent terminated with error: %v", runErr)
}

func signalListener(ctx context.Context) func() error {
	return func() error {
		signalC := make(chan os.Signal, 1)
		defer close(signalC)
		// SIGTERM is Cloud Run's stop signal; SIGINT is Ctrl-C in local dev.
		signal.Notify(signalC, syscall.SIGTERM, syscall.SIGINT)
		defer signal.Stop(signalC)

		select {
		// app recives sigterm
		case sig := <-signalC:
			return fmt.Errorf("received %s", sig)
		// outer context finished
		case <-ctx.Done():
			return nil
		}
	}
}
