package fetch

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const (
	defaultMediaResponseHeaderTimeout = 15 * time.Second
	defaultMediaReadTimeout           = 45 * time.Second
	defaultMediaDialTimeout           = 10 * time.Second
)

// MediaHostPolicy is an exploration-predeclared exact CDN host. A Referer is
// permitted only when RequireReferer is set, and its exact HTTPS host must also
// be predeclared independently in RefererHost.
type MediaHostPolicy struct {
	Host           string
	RequireReferer bool
	RefererHost    string
}

// MediaTransportConfig contains only transport construction inputs. Resolver
// and DialContext are injectable so acquisition policy can be tested without
// external sockets. The unexported seams are same-package test fakes.
type MediaTransportConfig struct {
	Hosts                 []MediaHostPolicy
	Resolver              *net.Resolver
	DialContext           func(context.Context, string, string) (net.Conn, error)
	ResponseHeaderTimeout time.Duration
	ReadTimeout           time.Duration

	// LookupIP and RoundTripper are deterministic adapter seams for synthetic
	// acquisition tests. Requests still pass through exact-host, public-IP and
	// header validation; no live socket is required by a synthetic RoundTripper.
	LookupIP     func(context.Context, string) ([]net.IPAddr, error)
	RoundTripper http.RoundTripper

	lookupIP     func(context.Context, string) ([]net.IPAddr, error)
	roundTripper http.RoundTripper
}

// HTTPMediaFetcher performs bounded HTTPS media requests without browser
// credentials, ambient proxy settings, compression or cookie state.
type HTTPMediaFetcher struct {
	policies    map[string]MediaHostPolicy
	client      *http.Client
	transport   *http.Transport
	lookupIP    func(context.Context, string) ([]net.IPAddr, error)
	dial        func(context.Context, string, string) (net.Conn, error)
	readTimeout time.Duration
}

var _ MediaFetcher = (*HTTPMediaFetcher)(nil)

// NewHTTPMediaFetcher constructs an exact-host transport. Every round trip
// resolves and validates DNS, and the transport resolves and validates again in
// DialContext immediately before the destination is passed to the dialer.
func NewHTTPMediaFetcher(config MediaTransportConfig) (*HTTPMediaFetcher, error) {
	policies, err := normalizeMediaHostPolicies(config.Hosts)
	if err != nil {
		return nil, err
	}
	resolver := config.Resolver
	if resolver == nil {
		resolver = net.DefaultResolver
	}
	lookup := config.LookupIP
	if lookup == nil {
		lookup = config.lookupIP
	}
	if lookup == nil {
		lookup = resolver.LookupIPAddr
	}
	dial := config.DialContext
	if dial == nil {
		dialer := &net.Dialer{Timeout: defaultMediaDialTimeout, KeepAlive: 30 * time.Second}
		dial = dialer.DialContext
	}
	headerTimeout := config.ResponseHeaderTimeout
	if headerTimeout <= 0 {
		headerTimeout = defaultMediaResponseHeaderTimeout
	}
	readTimeout := config.ReadTimeout
	if readTimeout <= 0 {
		readTimeout = defaultMediaReadTimeout
	}

	fetcher := &HTTPMediaFetcher{
		policies:    policies,
		lookupIP:    lookup,
		dial:        dial,
		readTimeout: readTimeout,
	}
	transport := &http.Transport{
		Proxy:                 nil,
		DialContext:           fetcher.dialContext,
		ForceAttemptHTTP2:     false,
		MaxIdleConns:          4,
		MaxIdleConnsPerHost:   1,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   defaultMediaDialTimeout,
		ResponseHeaderTimeout: headerTimeout,
		ExpectContinueTimeout: time.Second,
		DisableCompression:    true,
	}
	base := config.RoundTripper
	if base == nil {
		base = config.roundTripper
	}
	if base == nil {
		base = transport
	}
	fetcher.transport = transport
	fetcher.client = &http.Client{
		Transport:     &mediaValidatingRoundTripper{fetcher: fetcher, base: base},
		CheckRedirect: fetcher.checkRedirect,
		Jar:           nil,
	}
	return fetcher, nil
}

type mediaValidatingRoundTripper struct {
	fetcher *HTTPMediaFetcher
	base    http.RoundTripper
}

func (roundTripper *mediaValidatingRoundTripper) RoundTrip(request *http.Request) (*http.Response, error) {
	if err := roundTripper.fetcher.validateRequest(request); err != nil {
		return nil, err
	}
	host, err := normalizeMediaHostname(request.URL.Hostname())
	if err != nil {
		return nil, NewErrorForOperation(ClassHostRefused, OperationMedia, err)
	}
	if _, err := roundTripper.fetcher.lookupPublicIPs(request.Context(), host); err != nil {
		return nil, err
	}
	return roundTripper.base.RoundTrip(request)
}

func (fetcher *HTTPMediaFetcher) checkRedirect(request *http.Request, via []*http.Request) error {
	if err := CheckRedirectCount(len(via)); err != nil {
		return NewErrorForOperation(ClassTooManyRedirects, OperationMedia, err)
	}
	// Check the generated request before rebuilding its small allowlisted header
	// set, so injected browser credentials cannot be silently laundered.
	if err := validateMediaHeaderNames(request.Header); err != nil {
		return err
	}
	accept := ""
	if len(via) != 0 {
		accept = via[0].Header.Get("Accept")
	}
	request.Header = make(http.Header)
	request.Header.Set("Accept", accept)
	request.Header.Set("Accept-Encoding", "identity")
	request.Header["User-Agent"] = []string{""}
	policy, err := fetcher.policyForURL(request.URL)
	if err != nil {
		return NewErrorForOperation(ClassHostRefused, OperationMedia, err)
	}
	if policy.RequireReferer && len(via) != 0 && via[0].Header.Get("Referer") != "" {
		request.Header.Set("Referer", via[0].Header.Get("Referer"))
	}
	return fetcher.validateRequest(request)
}

func (fetcher *HTTPMediaFetcher) validateRequest(request *http.Request) error {
	if request == nil || request.URL == nil || request.Method != http.MethodGet {
		return NewPublicErrorForOperation(ClassHostRefused, OperationMedia)
	}
	policy, err := fetcher.policyForURL(request.URL)
	if err != nil {
		return NewErrorForOperation(ClassHostRefused, OperationMedia, err)
	}
	if err := validateMediaHeaderNames(request.Header); err != nil {
		return err
	}
	if values := request.Header.Values("Accept-Encoding"); len(values) != 1 || !strings.EqualFold(strings.TrimSpace(values[0]), "identity") {
		return NewPublicErrorForOperation(ClassHostRefused, OperationMedia)
	}
	if values := request.Header.Values("Accept"); len(values) != 1 || strings.TrimSpace(values[0]) == "" {
		return NewPublicErrorForOperation(ClassHostRefused, OperationMedia)
	}
	if err := validateMediaReferer(policy, request.Header.Values("Referer")); err != nil {
		return NewErrorForOperation(ClassHostRefused, OperationMedia, err)
	}
	return nil
}

func validateMediaHeaderNames(header http.Header) error {
	for name, values := range header {
		switch http.CanonicalHeaderKey(name) {
		case "Accept", "Accept-Encoding", "Referer":
		case "User-Agent":
			// An explicitly empty User-Agent suppresses net/http's default. Any
			// actual browser or other User-Agent is outside the request policy.
			if len(values) != 1 || values[0] != "" {
				return NewPublicErrorForOperation(ClassHostRefused, OperationMedia)
			}
		default:
			return NewPublicErrorForOperation(ClassHostRefused, OperationMedia)
		}
	}
	return nil
}

func validateMediaReferer(policy MediaHostPolicy, values []string) error {
	if !policy.RequireReferer {
		if len(values) != 0 {
			return errors.New("referer not required by exact host policy")
		}
		return nil
	}
	if len(values) != 1 || values[0] == "" {
		return errors.New("predeclared host policy requires one referer")
	}
	parsed, err := url.Parse(values[0])
	if err != nil {
		return err
	}
	host, err := exactHTTPSHost(parsed, policy.RefererHost)
	if err != nil || host != policy.RefererHost || parsed.Fragment != "" || parsed.RawFragment != "" {
		return errors.New("referer does not match predeclared HTTPS host")
	}
	return nil
}

func (fetcher *HTTPMediaFetcher) policyForURL(parsed *url.URL) (MediaHostPolicy, error) {
	if parsed == nil || parsed.Opaque != "" || parsed.User != nil || parsed.Fragment != "" || parsed.RawFragment != "" {
		return MediaHostPolicy{}, errors.New("ambiguous media URL")
	}
	for expectedHost := range fetcher.policies {
		host, err := exactHTTPSHost(parsed, expectedHost)
		if err == nil {
			return fetcher.policies[host], nil
		}
	}
	return MediaHostPolicy{}, errors.New("media URL is not an exact predeclared HTTPS host")
}

func exactHTTPSHost(parsed *url.URL, expectedHost string) (string, error) {
	if parsed == nil || !strings.EqualFold(parsed.Scheme, "https") || parsed.Opaque != "" || parsed.User != nil {
		return "", errors.New("HTTPS URL without userinfo required")
	}
	if port := parsed.Port(); port != "" && port != "443" {
		return "", errors.New("non-default media port refused")
	}
	host, err := normalizeMediaHostname(parsed.Hostname())
	if err != nil || host != expectedHost {
		return "", errors.New("exact host mismatch")
	}
	return host, nil
}

func normalizeMediaHostPolicies(configured []MediaHostPolicy) (map[string]MediaHostPolicy, error) {
	if len(configured) == 0 {
		return nil, errors.New("media host policy is empty")
	}
	policies := make(map[string]MediaHostPolicy, len(configured))
	for _, policy := range configured {
		host, err := normalizeMediaHostname(policy.Host)
		if err != nil {
			return nil, err
		}
		if _, duplicate := policies[host]; duplicate {
			return nil, errors.New("duplicate normalized media host")
		}
		if policy.RefererHost != "" {
			policy.RefererHost, err = normalizeMediaHostname(policy.RefererHost)
			if err != nil {
				return nil, err
			}
			policy.RequireReferer = true
		}
		if policy.RequireReferer && policy.RefererHost == "" {
			return nil, errors.New("required referer needs a predeclared host")
		}
		policy.Host = host
		policies[host] = policy
	}
	return policies, nil
}

func normalizeMediaHostname(raw string) (string, error) {
	if raw == "" || len(raw) > 254 || raw != strings.TrimSpace(raw) {
		return "", errors.New("invalid media hostname")
	}
	host := strings.ToLower(raw)
	host = strings.TrimSuffix(host, ".")
	if len(host) == 0 || len(host) > 253 || strings.Contains(host, "..") {
		return "", errors.New("invalid normalized media hostname")
	}
	if _, err := netip.ParseAddr(host); err == nil {
		return "", errors.New("IP literal media hosts are not allowed")
	}
	labels := strings.Split(host, ".")
	if len(labels) < 2 {
		return "", errors.New("media hostname must be fully qualified")
	}
	for _, label := range labels {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return "", errors.New("invalid media hostname label")
		}
		for _, character := range label {
			if (character < 'a' || character > 'z') && (character < '0' || character > '9') && character != '-' {
				return "", errors.New("invalid media hostname character")
			}
		}
	}
	return host, nil
}

func (fetcher *HTTPMediaFetcher) lookupPublicIPs(ctx context.Context, host string) ([]netip.Addr, error) {
	if err := ctx.Err(); err != nil {
		return nil, NewErrorForOperation(ClassTimeout, OperationMedia, err)
	}
	answers, err := fetcher.lookupIP(ctx, host)
	if err != nil {
		if ctx.Err() != nil {
			return nil, NewErrorForOperation(ClassTimeout, OperationMedia, err)
		}
		return nil, NewErrorForOperation(ClassDNSRefused, OperationMedia, err)
	}
	if len(answers) == 0 {
		return nil, NewPublicErrorForOperation(ClassDNSRefused, OperationMedia)
	}
	addresses := make([]netip.Addr, 0, len(answers))
	for _, answer := range answers {
		address, ok := publicMediaIP(answer)
		if !ok {
			return nil, NewPublicErrorForOperation(ClassDNSRefused, OperationMedia)
		}
		addresses = append(addresses, address)
	}
	return addresses, nil
}

func publicMediaIP(answer net.IPAddr) (netip.Addr, bool) {
	if answer.Zone != "" {
		return netip.Addr{}, false
	}
	address, ok := netip.AddrFromSlice(answer.IP)
	if !ok {
		return netip.Addr{}, false
	}
	address = address.Unmap()
	if !address.IsValid() || !address.IsGlobalUnicast() || address.IsLoopback() || address.IsPrivate() ||
		address.IsLinkLocalUnicast() || address.IsLinkLocalMulticast() || address.IsInterfaceLocalMulticast() ||
		address.IsMulticast() || address.IsUnspecified() {
		return netip.Addr{}, false
	}
	return address, true
}

func (fetcher *HTTPMediaFetcher) dialContext(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil || port != "443" {
		return nil, NewErrorForOperation(ClassDNSRefused, OperationMedia, fmt.Errorf("invalid media dial destination"))
	}
	host, err = normalizeMediaHostname(host)
	if err != nil {
		return nil, NewErrorForOperation(ClassDNSRefused, OperationMedia, err)
	}
	if _, allowed := fetcher.policies[host]; !allowed {
		return nil, NewPublicErrorForOperation(ClassDNSRefused, OperationMedia)
	}
	addresses, err := fetcher.lookupPublicIPs(ctx, host)
	if err != nil {
		return nil, err
	}
	// Resolve once per dial attempt and try each already validated answer. The
	// address is checked again immediately before every underlying dial call.
	for _, destination := range addresses {
		if !destination.IsValid() || !destination.IsGlobalUnicast() || destination.IsLoopback() ||
			destination.IsPrivate() || destination.IsLinkLocalUnicast() || destination.IsUnspecified() {
			return nil, NewPublicErrorForOperation(ClassDNSRefused, OperationMedia)
		}
		connection, dialErr := fetcher.dial(ctx, network, net.JoinHostPort(destination.String(), port))
		if dialErr == nil {
			return connection, nil
		}
		if ctx.Err() != nil {
			return nil, NewErrorForOperation(ClassTimeout, OperationMedia, ctx.Err())
		}
		err = dialErr
	}
	if err == nil {
		err = errors.New("no media dial destination")
	}
	return nil, NewErrorForOperation(ClassBodyUnavailable, OperationMedia, err)
}
