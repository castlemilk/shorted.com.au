package app

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/castlemilk/shorted.com.au/services/housing-archive/internal/browser"
	"github.com/gorilla/websocket"
)

// newProductionDeletePurge constructs process and loopback HTTP adapters only
// for an applied takedown. No Playwright, browser launch or remote HTTP factory
// is involved.
func newProductionDeletePurge() dedicatedPurgeFunc {
	client := &http.Client{Transport: &http.Transport{Proxy: nil}, Timeout: liveInspectorTimeout}
	return func(ctx context.Context, request browser.DedicatedPurgeRequest) (browser.DedicatedPurgeSummary, error) {
		request.Inspectors = browser.DedicatedPurgeInspectors{
			Profile:   inspectDeleteDedicatedProfile,
			Processes: inspectDeleteDedicatedProcesses,
			CDP: func(ctx context.Context) (browser.DedicatedCDPInspection, error) {
				return inspectDeleteDedicatedCDP(ctx, liveCDPEndpoint(), client)
			},
			CloseCDP: func(ctx context.Context) error {
				return closeDeleteDedicatedCDP(ctx, liveCDPEndpoint(), client)
			},
			Signal: signalDeleteDedicatedProcess,
		}
		return browser.PurgeDedicated(ctx, request)
	}
}

func inspectDeleteDedicatedProfile(_ context.Context, profilePath string) (browser.ProfileInspection, error) {
	info, err := os.Lstat(profilePath)
	if os.IsNotExist(err) {
		return browser.ProfileInspection{}, nil
	}
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return browser.ProfileInspection{}, errors.New("unsafe Chrome profile")
	}
	resolved, err := filepath.EvalSymlinks(profilePath)
	if err != nil || resolved != profilePath {
		return browser.ProfileInspection{}, errors.New("chrome profile path is not exact")
	}
	ownerPID := 0
	lockTarget, err := os.Readlink(filepath.Join(profilePath, "SingletonLock"))
	if err == nil {
		ownerPID, err = parseLiveProfileLockOwner(lockTarget)
		if err != nil {
			return browser.ProfileInspection{}, err
		}
	} else if !os.IsNotExist(err) {
		return browser.ProfileInspection{}, errors.New("chrome profile owner unavailable")
	}
	return browser.ProfileInspection{
		Found: true, ExactPath: profilePath, OwnerPID: ownerPID,
		Dedicated: filepath.Base(profilePath) == liveChromeProfileName,
		Personal:  strings.Contains(profilePath, "/Library/Application Support/Google/Chrome"),
	}, nil
}

func inspectDeleteDedicatedProcesses(ctx context.Context) ([]browser.DedicatedProcess, error) {
	output, err := runLiveInspectorCommand(ctx, "/bin/ps", "-ax", "-ww", "-o", "pid=,args=")
	if err != nil {
		return nil, err
	}
	var processes []browser.DedicatedProcess
	for line := range strings.SplitSeq(string(output), "\n") {
		fields := strings.Fields(strings.TrimSpace(line))
		if len(fields) < 2 {
			continue
		}
		pid, err := strconv.Atoi(fields[0])
		if err != nil || pid <= 0 {
			return nil, errors.New("invalid process-list PID")
		}
		command := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(line), fields[0]))
		process, err := parseLivePSProcess(command, pid)
		if err != nil {
			return nil, err
		}
		if process.ProfileDir == "" {
			continue
		}
		processes = append(processes, browser.DedicatedProcess{
			PID: pid, ExecutablePath: process.ExecutablePath, ProfileDir: process.ProfileDir,
			Main: !strings.Contains(command, "--type="),
		})
	}
	return processes, nil
}

func inspectDeleteDedicatedCDP(ctx context.Context, endpoint string, client liveHTTPDoer) (browser.DedicatedCDPInspection, error) {
	if client == nil || !liveLoopbackHTTPEndpoint(endpoint) {
		return browser.DedicatedCDPInspection{}, errors.New("invalid delete CDP endpoint")
	}
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return browser.DedicatedCDPInspection{}, err
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil || port <= 0 {
		return browser.DedicatedCDPInspection{}, errors.New("invalid delete CDP port")
	}
	listeners, err := inspectDeleteListeners(ctx, port)
	if err != nil {
		return browser.DedicatedCDPInspection{}, err
	}
	if len(listeners) == 0 {
		return browser.DedicatedCDPInspection{}, nil
	}
	if len(listeners) != 1 || !listeners[0].Loopback || listeners[0].PID <= 0 {
		return browser.DedicatedCDPInspection{}, errors.New("ambiguous delete CDP listener")
	}
	endpointInspection, err := inspectLiveCDPEndpoint(ctx, endpoint, client)
	if err != nil || !endpointInspection.Found {
		return browser.DedicatedCDPInspection{}, errors.New("delete CDP identity unavailable")
	}
	process, err := inspectLivePS(ctx, listeners[0].PID)
	if err != nil || !process.Found {
		return browser.DedicatedCDPInspection{}, errors.New("delete CDP process unavailable")
	}
	return browser.DedicatedCDPInspection{
		Running: true, Loopback: listeners[0].Loopback, Browser: endpointInspection.Browser,
		ProfileDir: process.ProfileDir, OwnerPID: listeners[0].PID,
	}, nil
}

func inspectDeleteListeners(ctx context.Context, port int) ([]browser.ListenerInspection, error) {
	commandContext, cancel := context.WithTimeout(ctx, liveInspectorTimeout)
	defer cancel()
	output, err := exec.CommandContext(commandContext, "/usr/sbin/lsof", "-nP", "-iTCP:"+strconv.Itoa(port), "-sTCP:LISTEN", "-Fpn").Output()
	if err != nil {
		var exitError *exec.ExitError
		if errors.As(err, &exitError) && exitError.ExitCode() == 1 && len(output) == 0 {
			return nil, nil
		}
		return nil, errors.New("delete listener inspection failed")
	}
	return parseLiveLsofListeners(string(output), port)
}

func closeDeleteDedicatedCDP(ctx context.Context, endpoint string, client liveHTTPDoer) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(endpoint, "/")+"/json/version", nil)
	if err != nil {
		return err
	}
	response, err := client.Do(request)
	if err != nil || response == nil || response.Body == nil || response.StatusCode != http.StatusOK {
		if response != nil && response.Body != nil {
			_ = response.Body.Close()
		}
		return errors.New("delete CDP close inspection failed")
	}
	defer func() { _ = response.Body.Close() }()
	var document struct {
		WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 64*1024)).Decode(&document); err != nil {
		return err
	}
	websocketURL, err := url.Parse(document.WebSocketDebuggerURL)
	if err != nil || websocketURL.Hostname() == "" {
		return errors.New("delete CDP websocket unavailable")
	}
	switch strings.ToLower(websocketURL.Hostname()) {
	case "127.0.0.1", "localhost", "::1":
	default:
		return errors.New("delete CDP websocket is not loopback")
	}
	dialer := websocket.Dialer{HandshakeTimeout: liveInspectorTimeout}
	connection, _, err := dialer.DialContext(ctx, document.WebSocketDebuggerURL, nil)
	if err != nil {
		return err
	}
	defer func() { _ = connection.Close() }()
	_ = connection.SetWriteDeadline(time.Now().Add(liveInspectorTimeout))
	if err := connection.WriteJSON(map[string]any{"id": 1, "method": "Browser.close"}); err != nil {
		return err
	}
	_ = connection.SetReadDeadline(time.Now().Add(liveInspectorTimeout))
	_, _, _ = connection.ReadMessage()
	return nil
}

func signalDeleteDedicatedProcess(ctx context.Context, pid int) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if pid <= 0 {
		return errors.New("invalid dedicated signal PID")
	}
	return syscall.Kill(pid, syscall.SIGTERM)
}
