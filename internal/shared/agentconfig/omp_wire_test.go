package agentconfig_test

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/kl3inIT/hypomnema/internal/shared/agentconfig"
)

// Scenario (issue #2661; reviewer finding on PR #2669): a test that captures the request body omp itself sends,
// not a reading of the YAML we write. With HYPOMNEMA_TEST_OMP naming a real omp binary (omp 19.5.1), omp runs
// a turn through a stub chat upstream: launched at medium on a low|high|max ladder declared by OmpModels, its
// turn request carries tools and reasoning_effort high. Without the effortMap the same launch sends low.
// The stub answers the probes omp makes on a fresh agent directory as chat completions, so the turn is the
// request carrying tools.
func TestOmpWireRunsMediumAtHighOnALadderWithoutIt(t *testing.T) {
	t.Parallel()

	omp := os.Getenv("HYPOMNEMA_TEST_OMP")
	if omp == "" {
		t.Skip("set HYPOMNEMA_TEST_OMP to a real omp binary to capture its request body")
	}

	cli, err := exec.LookPath(omp)
	require.NoError(t, err)
	cli, err = filepath.Abs(cli)
	require.NoError(t, err)

	var mu sync.Mutex

	var bodies []map[string]any

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			return
		}

		var body map[string]any
		if json.Unmarshal(raw, &body) == nil {
			mu.Lock()
			bodies = append(bodies, body)
			mu.Unlock()
		}

		w.Header().Set("Content-Type", "text/event-stream")
		_, _ = io.WriteString(w, "data: "+`{"id":"1","object":"chat.completion.chunk","model":"m",`+
			`"choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":null}]}`+"\n\n"+
			"data: "+`{"id":"1","object":"chat.completion.chunk","model":"m",`+
			`"choices":[{"index":0,"delta":{},"finish_reason":"stop"}],`+
			`"usage":{"prompt_tokens":10,"completion_tokens":2,"total_tokens":12}}`+"\n\n"+
			"data: [DONE]\n\n")
	}))
	t.Cleanup(upstream.Close)

	run := func(t *testing.T, models string) {
		t.Helper()

		dir := t.TempDir()
		agent := filepath.Join(dir, "agent")
		work := filepath.Join(dir, "work")
		require.NoError(t, os.MkdirAll(agent, 0o750))
		require.NoError(t, os.MkdirAll(work, 0o750))
		require.NoError(t, os.WriteFile(filepath.Join(agent, "models.yml"), []byte(models), 0o600))
		require.NoError(t, os.WriteFile(filepath.Join(agent, "config.yml"),
			[]byte("web_search:\n  enabled: false\ngenerate_image:\n  enabled: false\n"), 0o600))

		mu.Lock()
		bodies = nil
		mu.Unlock()

		cmd := exec.CommandContext(t.Context(), cli, "-p", "say ok", //nolint:gosec // cli is the operator-named omp binary
			"--model", "hypomnema/deepseek-v4.1-flash-free", "--thinking", "medium",
			"--offline", "--no-skills", "--no-extensions", "--no-rules", "--no-context-files", "--no-title")
		cmd.Dir = work
		cmd.Env = append(os.Environ(),
			"PI_CODING_AGENT_DIR="+agent, "PI_NO_PTY=1", "HOME="+dir, "XDG_CACHE_HOME="+filepath.Join(dir, "cache"))

		out, err := cmd.CombinedOutput()
		require.NoError(t, err, string(out))
		assert.Contains(t, string(out), "ok", string(out))
	}

	turn := func(t *testing.T) map[string]any {
		t.Helper()

		mu.Lock()
		defer mu.Unlock()

		for _, body := range bodies {
			if tools, _ := body["tools"].([]any); len(tools) > 0 {
				return body
			}
		}

		t.Fatalf("no request carried tools; bodies: %v", bodies)

		return nil
	}

	gateway := func() agentconfig.Gateway {
		return agentconfig.Gateway{URL: upstream.URL + "/v1", Key: "testkey", Model: "deepseek-v4.1-flash-free",
			Reasoning: true, Efforts: []string{"low", "high", "max"}}
	}

	run(t, agentconfig.OmpModels(gateway()))
	assert.Equal(t, "high", turn(t)["reasoning_effort"], "the turn body with the effortMap")

	run(t, strings.Replace(agentconfig.OmpModels(gateway()), "          effortMap: {medium: high}\n", "", 1))
	assert.Equal(t, "low", turn(t)["reasoning_effort"],
		"the same launch without the effortMap, omp's own clamp step down")
}
