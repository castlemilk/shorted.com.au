package otel

import (
	"context"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlpmetric/otlpmetrichttp"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	promexporter "go.opentelemetry.io/otel/exporters/prometheus"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	"go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.24.0"
)

// Independent processes must not merge their cumulative counters. Keep one
// identity across SDK reinitialization, shared by metrics and traces.
var processInstanceID = uuid.NewString()

var (
	metricsHandlerMu sync.RWMutex
	metricsHandler   http.Handler = http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "metrics not initialized", http.StatusServiceUnavailable)
	})
)

// MetricsHandler returns an http.Handler serving OpenTelemetry and Go runtime
// metrics in Prometheus text exposition format (/metrics). It always delegates
// to the latest initialized registry so callers can mount it before or after
// InitProvider.
func MetricsHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metricsHandlerMu.RLock()
		h := metricsHandler
		metricsHandlerMu.RUnlock()
		h.ServeHTTP(w, r)
	})
}

func setMetricsHandler(h http.Handler) {
	metricsHandlerMu.Lock()
	metricsHandler = h
	metricsHandlerMu.Unlock()
}

func isPrometheusEnabled() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("OTEL_PROMETHEUS_ENABLED")))
	if v == "true" || v == "1" || v == "yes" {
		return true
	}
	port := strings.TrimSpace(os.Getenv("METRICS_PORT"))
	return port != "" && port != "0"
}

// histogramViews sets bucket boundaries and bounds logo dimensions before
// aggregation. Dropping stock identity at the collector would lose samples
// when different stocks become the same series at the same timestamp.
func histogramViews() []metric.View {
	// RPC duration buckets (milliseconds): focused on API latency ranges
	// 10 buckets → 10 time series per unique label combination
	rpcBuckets := []float64{5, 10, 25, 50, 100, 250, 500, 1000, 2500, 10000}

	// HTTP duration buckets (milliseconds): similar to RPC
	httpBuckets := []float64{5, 10, 25, 50, 100, 250, 500, 1000, 2500, 10000}

	// Sync duration buckets (seconds): jobs run for seconds to hours
	syncBuckets := []float64{1, 5, 10, 30, 60, 120, 300, 600, 1800, 3600}

	// Request/response size buckets (bytes)
	sizeBuckets := []float64{128, 512, 1024, 4096, 16384, 65536, 262144, 1048576}
	logoAttributes := attribute.NewAllowKeysFilter("logo.source", "logo.format", "logo.success")

	return []metric.View{
		// otelconnect RPC duration
		metric.NewView(
			metric.Instrument{Name: "rpc.server.duration"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: rpcBuckets,
			}},
		),
		// otelconnect RPC request size
		metric.NewView(
			metric.Instrument{Name: "rpc.server.request.size"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: sizeBuckets,
			}},
		),
		// otelconnect RPC response size
		metric.NewView(
			metric.Instrument{Name: "rpc.server.response.size"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: sizeBuckets,
			}},
		),
		// Custom HTTP middleware duration
		metric.NewView(
			metric.Instrument{Name: "http.server.duration"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: httpBuckets,
			}},
		),
		// Sync job duration
		metric.NewView(
			metric.Instrument{Name: "shorted.sync.duration"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: syncBuckets,
			}},
		),
		// Stealth HTTP fetch duration (seconds): web scraping latency
		metric.NewView(
			metric.Instrument{Name: "shorted.stealth.fetch_duration"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: []float64{0.1, 0.25, 0.5, 1, 2, 5, 10, 30},
			}},
		),
		metric.NewView(
			metric.Instrument{Name: "shorted.logo.discovery_total"},
			metric.Stream{AttributeFilter: logoAttributes},
		),
		// Keep the attribute filter and existing buckets in one matching view.
		metric.NewView(
			metric.Instrument{Name: "shorted.logo.discovery_duration"},
			metric.Stream{
				AttributeFilter: logoAttributes,
				Aggregation: metric.AggregationExplicitBucketHistogram{
					Boundaries: syncBuckets,
				},
			},
		),
		// Monthly quota consumption (percent of quota). The buckets are dense
		// where a decision gets made — 90/95/99 is where a caller is about to
		// be blocked and where an upsell or a support call comes from — and
		// sparse below that. >100 exists because the limiter overshoots by
		// design across instances (see monthly.go).
		metric.NewView(
			metric.Instrument{Name: "shorted.rate_limit.quota_consumed_ratio"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: []float64{1, 5, 10, 25, 50, 75, 90, 95, 99, 100, 110},
			}},
		),
		// Quota store statement duration (seconds). Off the request path, so
		// the interesting range is "healthy" vs "about to hit the 5s timeout".
		metric.NewView(
			metric.Instrument{Name: "shorted.rate_limit.store_duration"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: []float64{0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5},
			}},
		),
		// Identifiers per flush. One statement covers the whole batch, so this
		// is the batch width, not a statement count.
		metric.NewView(
			metric.Instrument{Name: "shorted.rate_limit.flush_rows"},
			metric.Stream{Aggregation: metric.AggregationExplicitBucketHistogram{
				Boundaries: []float64{1, 5, 10, 25, 50, 100, 250, 500, 1000, 5000},
			}},
		),
	}
}

// InitProvider sets up the OTel SDK with dual metric export:
//   - Prometheus pull exporter (/metrics via MetricsHandler()) whenever OTLP is
//     configured OR OTEL_PROMETHEUS_ENABLED=true OR METRICS_PORT is set.
//   - OTLP HTTP push exporters (traces + metrics) whenever
//     OTEL_EXPORTER_OTLP_ENDPOINT is set.
//
// It reads standard OTEL_* environment variables automatically and returns a
// shutdown function to flush on exit. When neither OTLP nor Prometheus is
// configured, it returns a no-op shutdown so local tests keep no-op providers.
func InitProvider(ctx context.Context, serviceName string) (func(context.Context) error, error) {
	// Always initialize custom metrics so nil guards at call sites are not needed
	// when OTel is not fully configured. The global no-op MeterProvider handles this.
	InitCustomMetrics()

	otlpEnabled := os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") != ""
	promEnabled := otlpEnabled || isPrometheusEnabled()
	if !otlpEnabled && !promEnabled {
		return func(context.Context) error { return nil }, nil
	}

	// Determine deployment environment from ENVIRONMENT env var
	environment := os.Getenv("ENVIRONMENT")
	if environment == "" {
		environment = "development"
	}

	// Read optional service version from environment (e.g., git SHA)
	serviceVersion := os.Getenv("SERVICE_VERSION")

	// Build the resource with service name, version, and deployment environment
	res, err := resource.New(ctx,
		resource.WithAttributes(
			semconv.ServiceName(serviceName),
			semconv.ServiceInstanceID(processInstanceID),
			semconv.ServiceVersion(serviceVersion),
			attribute.String("deployment.environment", environment),
		),
		resource.WithHost(),
	)
	if err != nil {
		return nil, err
	}

	// Enable W3C TraceContext + Baggage propagation for distributed tracing.
	// Without this, trace context is not propagated across service boundaries.
	otel.SetTextMapPropagator(
		propagation.NewCompositeTextMapPropagator(
			propagation.TraceContext{},
			propagation.Baggage{},
		),
	)

	var tp *trace.TracerProvider
	if otlpEnabled {
		// Set up the OTLP trace exporter.
		// The exporter reads OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_EXPORTER_OTLP_HEADERS,
		// and OTEL_EXPORTER_OTLP_PROTOCOL from the environment automatically.
		traceExporter, err := otlptracehttp.New(ctx)
		if err != nil {
			return nil, err
		}

		// Create a TracerProvider with a BatchSpanProcessor (default batching config)
		tp = trace.NewTracerProvider(
			trace.WithBatcher(traceExporter),
			trace.WithResource(res),
		)
		otel.SetTracerProvider(tp)
	}

	// Build MeterProvider options: Prometheus pull reader + optional OTLP push
	// reader + shared resource + histogram views for cardinality control.
	mpOpts := []metric.Option{
		metric.WithResource(res),
	}

	reg := prometheus.NewRegistry()
	reg.MustRegister(
		collectors.NewGoCollector(),
		collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}),
	)
	promReader, err := promexporter.New(
		promexporter.WithRegisterer(reg),
		promexporter.WithResourceAsConstantLabels(attribute.NewAllowKeysFilter(semconv.ServiceNameKey)),
	)
	if err != nil {
		if tp != nil {
			_ = tp.Shutdown(ctx)
		}
		return nil, err
	}
	mpOpts = append(mpOpts, metric.WithReader(promReader))

	if otlpEnabled {
		// Set up the OTLP metric exporter with a 30-second periodic reader
		metricExporter, err := otlpmetrichttp.New(ctx)
		if err != nil {
			if tp != nil {
				_ = tp.Shutdown(ctx)
			}
			return nil, err
		}
		mpOpts = append(mpOpts, metric.WithReader(metric.NewPeriodicReader(metricExporter, metric.WithInterval(30*time.Second))))
	}

	for _, v := range histogramViews() {
		mpOpts = append(mpOpts, metric.WithView(v))
	}

	mp := metric.NewMeterProvider(mpOpts...)
	otel.SetMeterProvider(mp)
	setMetricsHandler(promhttp.HandlerFor(reg, promhttp.HandlerOpts{}))

	// Re-initialize custom metrics now that real MeterProvider is set
	InitCustomMetrics()

	// Return a shutdown function that flushes both providers
	shutdown := func(ctx context.Context) error {
		var tpErr error
		if tp != nil {
			// Flush traces first (typically more time-sensitive)
			tpErr = tp.Shutdown(ctx)
		}
		mpErr := mp.Shutdown(ctx)
		if tpErr != nil {
			return tpErr
		}
		return mpErr
	}

	return shutdown, nil
}
