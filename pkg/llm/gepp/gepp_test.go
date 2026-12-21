package gepp

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-go-golems/geppetto/pkg/steps/ai/providers/pi"
	"github.com/go-go-golems/slop-computer/pkg/llm"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// provider is a scripted OpenAI Chat Completions server: each request gets
// the next response, and its body is kept.
type provider struct {
	t      *testing.T
	mu     sync.Mutex
	script []func(w http.ResponseWriter)
	bodies []map[string]any
	header []http.Header
}

func (p *provider) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	p.mu.Lock()
	p.bodies = append(p.bodies, body)
	p.header = append(p.header, r.Header.Clone())
	i := len(p.bodies) - 1
	p.mu.Unlock()
	if i >= len(p.script) {
		p.t.Errorf("unexpected request %d", i)
		http.Error(w, "no script", 500)
		return
	}
	p.script[i](w)
}

func chunk(delta map[string]any, finish string) string {
	c := map[string]any{"index": 0, "delta": delta}
	if finish != "" {
		c["finish_reason"] = finish
	}
	b, _ := json.Marshal(map[string]any{"id": "c", "model": "m", "choices": []any{c}})
	return string(b)
}

func stream(chunks ...string) func(w http.ResponseWriter) {
	return func(w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		for _, c := range chunks {
			_, _ = io.WriteString(w, "data: "+c+"\n\n")
		}
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
	}
}

func text(parts ...string) func(w http.ResponseWriter) {
	var cs []string
	for _, p := range parts {
		cs = append(cs, chunk(map[string]any{"content": p}, ""))
	}
	cs = append(cs, chunk(map[string]any{}, "stop"), usage(10, 5))
	return stream(cs...)
}

func usage(in, out int) string {
	b, _ := json.Marshal(map[string]any{"id": "c", "model": "m", "choices": []any{}, "usage": map[string]any{"prompt_tokens": in, "completion_tokens": out, "total_tokens": in + out}})
	return string(b)
}

func toolCalls(say string, calls ...[3]string) func(w http.ResponseWriter) {
	var cs []string
	if say != "" {
		cs = append(cs, chunk(map[string]any{"content": say}, ""))
	}
	for i, c := range calls {
		cs = append(cs, chunk(map[string]any{"tool_calls": []any{map[string]any{"index": i, "id": c[0], "type": "function",
			"function": map[string]any{"name": c[1], "arguments": c[2]}}}}, ""))
	}
	cs = append(cs, chunk(map[string]any{}, "tool_calls"), usage(10, 7))
	return stream(cs...)
}

func status(code int, body string) func(w http.ResponseWriter) {
	return func(w http.ResponseWriter) { http.Error(w, body, code) }
}

func writeJSON(t *testing.T, path string, v any) {
	b, err := json.Marshal(v)
	require.NoError(t, err)
	require.NoError(t, os.WriteFile(path, b, 0o600))
}

// setup returns a backend whose lunaroute provider is the scripted server.
func setup(t *testing.T, tiers map[string]string, script ...func(w http.ResponseWriter)) (*Backend, *provider) {
	t.Helper()
	return setupAPI(t, "openai-completions", tiers, script...)
}

// setupAPI is setup with the provider's wire API chosen (Pi's "api" field).
func setupAPI(t *testing.T, api string, tiers map[string]string, script ...func(w http.ResponseWriter)) (*Backend, *provider) {
	t.Helper()
	p, dir := agentDir(t, api, script...)
	b, err := New(Config{AgentDir: dir, Tiers: tiers, Options: []pi.Option{pi.WithLocalProviders()}})
	require.NoError(t, err)
	return b, p
}

// agentDir writes a Pi agent directory whose lunaroute provider is a
// scripted server on 127.0.0.1 over plain HTTP.
func agentDir(t *testing.T, api string, script ...func(w http.ResponseWriter)) (*provider, string) {
	t.Helper()
	p := &provider{t: t, script: script}
	srv := httptest.NewServer(p)
	t.Cleanup(srv.Close)
	dir := t.TempDir()
	writeJSON(t, filepath.Join(dir, "settings.json"), map[string]any{"defaultProvider": "lunaroute", "defaultModel": "big", "defaultThinkingLevel": "medium", "enabledModels": []string{"lunaroute/big"}})
	writeJSON(t, filepath.Join(dir, "models.json"), map[string]any{"providers": map[string]any{"lunaroute": map[string]any{
		"baseUrl": srv.URL + "/v1", "api": api, "apiKey": "test-key",
		"models": []any{
			map[string]any{"id": "big", "reasoning": true, "input": []string{"text"}, "maxTokens": 100000},
			map[string]any{"id": "small", "reasoning": true, "input": []string{"text", "image"}, "maxTokens": 1000},
		},
	}}})
	return p, dir
}

type recorder struct {
	mu     sync.Mutex
	events []llm.Event
}

func (r *recorder) emit(e llm.Event) { r.mu.Lock(); r.events = append(r.events, e); r.mu.Unlock() }

func (r *recorder) of(typ string) []llm.Event {
	r.mu.Lock()
	defer r.mu.Unlock()
	var out []llm.Event
	for _, e := range r.events {
		if e.Type == typ {
			out = append(out, e)
		}
	}
	return out
}

func (r *recorder) last(typ string) llm.Event {
	es := r.of(typ)
	if len(es) == 0 {
		return llm.Event{}
	}
	return es[len(es)-1]
}

func req(input string, o llm.Options, tools ...llm.Tool) llm.Request {
	in, _ := json.Marshal(input)
	if strings.HasPrefix(input, "[") {
		in = json.RawMessage(input)
	}
	if o.ModelTier == "" {
		o.ModelTier = "default"
	}
	return llm.Request{CallID: "sc1", Input: in, Options: o, Tools: tools, MaxRounds: 10}
}

var weather = llm.Tool{Name: "get_weather", Description: "Weather for a city", InputSchema: json.RawMessage(`{"type":"object","properties":{"city":{"type":"string"}},"required":["city"]}`)}

func noTools(context.Context, llm.Event) (llm.ToolResult, error) {
	return llm.ToolResult{}, fmt.Errorf("no tools")
}

func TestTextStreamsAndResult(t *testing.T) {
	b, p := setup(t, nil, text("Hel", "lo"))
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("hi", llm.Options{}), rec.emit, noTools))

	texts := rec.of("text")
	require.Len(t, texts, 2)
	assert.Equal(t, llm.Event{Type: "text", CallID: "sc1", Text: "Hel", Delta: "Hel"}, texts[0])
	assert.Equal(t, "Hello", texts[1].Text)
	res := rec.last("result").Result
	require.NotNil(t, res)
	assert.Equal(t, "Hello", res.Text)
	assert.Equal(t, "Hello", *res.FinalText)
	assert.Equal(t, "default", res.ModelTierApplied)
	assert.Equal(t, "lunaroute/big", res.ModelUsed)
	assert.False(t, res.Truncated)
	u := rec.last("usage").Usage
	require.NotNil(t, u)
	assert.Equal(t, llm.Usage{Input: 10, Output: 5, Model: "lunaroute/big"}, *u)

	body := p.bodies[0]
	assert.Equal(t, "big", body["model"])
	assert.Equal(t, "medium", body["reasoning_effort"], "tier default with no effort uses settings' defaultThinkingLevel")
	assert.EqualValues(t, 65536, body["max_completion_tokens"], "min(model max, call budget)")
	assert.Equal(t, "Bearer test-key", p.header[0].Get("Authorization"))
	assert.Equal(t, "slop", p.header[0].Get("lunaroute-agent"))
	assert.NotContains(t, body, "tools")
}

func TestToolsOverRounds(t *testing.T) {
	b, p := setup(t, nil,
		toolCalls("Let me check.", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}, [3]string{"call_2", "get_weather", `{"city":"Rome"}`}),
		text("Oslo 17, Rome 25."))
	rec := &recorder{}
	var mu sync.Mutex
	inflight, peak := 0, 0
	exec := func(ctx context.Context, e llm.Event) (llm.ToolResult, error) {
		mu.Lock()
		inflight++
		peak = max(peak, inflight)
		mu.Unlock()
		time.Sleep(50 * time.Millisecond)
		mu.Lock()
		inflight--
		mu.Unlock()
		var in struct{ City string }
		_ = json.Unmarshal(e.Input, &in)
		if in.City == "Rome" {
			return llm.ToolResult{Value: json.RawMessage(`"station offline"`), IsError: true}, nil
		}
		return llm.ToolResult{Value: json.RawMessage(`{"temp":17}`)}, nil
	}
	require.NoError(t, b.Sample(context.Background(), req("weather?", llm.Options{}, weather), rec.emit, exec))

	assert.Equal(t, 2, peak, "both tool calls of a round run at once")
	res := rec.last("result").Result
	require.NotNil(t, res)
	assert.Equal(t, "Let me check.\n\nOslo 17, Rome 25.", res.Text, "rounds are separated by a blank line")
	assert.Equal(t, "Oslo 17, Rome 25.", *res.FinalText)
	assert.Len(t, rec.of("usage"), 2)

	require.Len(t, p.bodies, 2)
	tools0, _ := p.bodies[0]["tools"].([]any)
	require.Len(t, tools0, 1)
	fn := tools0[0].(map[string]any)["function"].(map[string]any)
	assert.Equal(t, "get_weather", fn["name"])
	assert.Equal(t, "object", fn["parameters"].(map[string]any)["type"])
	msgs := p.bodies[1]["messages"].([]any)
	var toolMsgs []map[string]any
	for _, m := range msgs {
		if mm := m.(map[string]any); mm["role"] == "tool" {
			toolMsgs = append(toolMsgs, mm)
		}
	}
	require.Len(t, toolMsgs, 2)
	byID := map[string]any{}
	for _, m := range toolMsgs {
		byID[m["tool_call_id"].(string)] = m["content"]
	}
	// Matched by id: geppetto's Chat Completions reducer does not keep the
	// provider's tool-call order when text precedes the calls.
	assert.Equal(t, `{"temp":17}`, byID["call_1"])
	assert.Equal(t, `{"error":"station offline"}`, byID["call_2"], "an error result reaches the model as an error")
	assert.Less(t, p.bodies[1]["max_completion_tokens"].(float64), float64(65536), "the second round gets what the first left")
}

func TestLastRoundOffersNoTools(t *testing.T) {
	b, p := setup(t, nil,
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text("done"))
	r := req("weather?", llm.Options{}, weather)
	r.MaxRounds = 2
	exec := func(context.Context, llm.Event) (llm.ToolResult, error) {
		return llm.ToolResult{Value: json.RawMessage(`1`)}, nil
	}
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), r, rec.emit, exec))
	assert.Contains(t, p.bodies[0], "tools")
	assert.NotContains(t, p.bodies[1], "tools")
	assert.Equal(t, "done", rec.last("result").Result.Text)
}

func TestFailures(t *testing.T) {
	for name, tc := range map[string]struct {
		script []func(w http.ResponseWriter)
		r      llm.Request
		code   string
		hidden string
	}{
		"unknown tool":     {[]func(w http.ResponseWriter){toolCalls("", [3]string{"c", "rm_rf", `{}`})}, req("x", llm.Options{}, weather), "upstream_error", ""},
		"empty completion": {[]func(w http.ResponseWriter){text()}, req("x", llm.Options{}), "empty_completion", ""},
		"rate limited":     {[]func(w http.ResponseWriter){status(429, "slow down")}, req("x", llm.Options{}), "rate_limited", "slow down"},
		"auth":             {[]func(w http.ResponseWriter){status(401, "bad key sk-123")}, req("x", llm.Options{}), "authentication_error", "sk-123"},
		"upstream":         {[]func(w http.ResponseWriter){status(500, "echo: my secret prompt")}, req("x", llm.Options{}), "upstream_error", "secret"},
		"images": {nil, func() llm.Request {
			r := req("x", llm.Options{})
			r.Images = []llm.Image{{MimeType: "image/jpeg", Data: "AA=="}}
			return r
		}(), "images_unavailable", ""},
	} {
		t.Run(name, func(t *testing.T) {
			b, _ := setup(t, nil, tc.script...)
			rec := &recorder{}
			require.NoError(t, b.Sample(context.Background(), tc.r, rec.emit, noTools))
			e := rec.last("error").Error
			require.NotNil(t, e)
			assert.Equal(t, tc.code, e.Code)
			if tc.hidden != "" {
				assert.NotContains(t, e.Message, tc.hidden, "provider diagnostics never reach the page")
			}
			assert.Empty(t, rec.of("result"))
		})
	}
}

func TestCancelDuringTool(t *testing.T) {
	b, _ := setup(t, nil, toolCalls("Checking", [3]string{"c", "get_weather", `{}`}))
	ctx, cancel := context.WithCancel(context.Background())
	exec := func(ctx context.Context, e llm.Event) (llm.ToolResult, error) {
		cancel()
		<-ctx.Done()
		return llm.ToolResult{}, ctx.Err()
	}
	rec := &recorder{}
	err := b.Sample(ctx, req("x", llm.Options{}, weather), rec.emit, exec)
	assert.ErrorIs(t, err, context.Canceled)
	assert.Empty(t, rec.of("error"), "a cancelled call ends without an error event")
	assert.Empty(t, rec.of("result"))
}

func TestModelChoice(t *testing.T) {
	b, p := setup(t, map[string]string{"quick": "lunaroute/small", "complex": "big:high"}, text("a"), text("b"), text("c"), text("d"), text("e"))
	models := b.Models()
	require.GreaterOrEqual(t, len(models), 2)
	assert.Equal(t, llm.Model{Provider: "lunaroute", ID: "small", Name: "small", Reasoning: true, Images: true, Tier: "quick",
		ThinkingLevels: []string{"off", "minimal", "low", "medium", "high", "xhigh"}}, models[0])
	assert.Equal(t, "default", models[1].Tier, "tier models come first, each once")

	run := func(o llm.Options) (*llm.Result, map[string]any) {
		rec := &recorder{}
		require.NoError(t, b.Sample(context.Background(), req("x", o), rec.emit, noTools))
		return rec.last("result").Result, p.bodies[len(p.bodies)-1]
	}
	res, body := run(llm.Options{ModelTier: "quick"})
	assert.Equal(t, "small", body["model"])
	assert.NotContains(t, body, "reasoning_effort", "quick without effort thinks not")
	assert.EqualValues(t, 1000, body["max_completion_tokens"], "the model's maxTokens bounds a round")
	assert.Equal(t, "lunaroute/small", res.ModelUsed)

	_, body = run(llm.Options{ModelTier: "complex"})
	assert.Equal(t, "high", body["reasoning_effort"], "the tier reference's :high")

	_, body = run(llm.Options{ModelTier: "complex", Effort: "low"})
	assert.Equal(t, "low", body["reasoning_effort"], "the page's effort wins")

	res, body = run(llm.Options{ModelTier: "quick", Model: "lunaroute/big"})
	assert.Equal(t, "big", body["model"])
	assert.Equal(t, "lunaroute/big", res.ModelApplied)

	res, body = run(llm.Options{ModelTier: "quick", Model: "nobody/nothing"})
	assert.Equal(t, "small", body["model"], "an unknown model falls back to the tier")
	assert.Empty(t, res.ModelApplied)
}

func TestNewFailsWithoutModels(t *testing.T) {
	_, err := New(Config{AgentDir: t.TempDir()})
	assert.ErrorContains(t, err, "no authenticated model for quick")
	b, _ := setup(t, nil)
	_, err = New(Config{AgentDir: b.dir.Dir, Tiers: map[string]string{"quick": "lunaroute/missing"}, Options: []pi.Option{pi.WithLocalProviders()}})
	assert.ErrorContains(t, err, "lunaroute/missing")
}

func TestBudget(t *testing.T) {
	bu, err := newBudget(0)
	require.NoError(t, err)
	n, _ := bu.next(100000)
	assert.Equal(t, 65536, n)
	bu.consume(65000)
	n, _ = bu.next(100000)
	assert.Equal(t, 536, n)
	bu.consume(536)
	_, err = bu.next(10)
	assert.ErrorIs(t, err, errBudgetUsed)
	_, err = newBudget(70000)
	assert.Error(t, err)
}

func TestImagesJoinTheLastUserTurn(t *testing.T) {
	b, p := setup(t, nil, text("a cat"))
	r := req(`[{"role":"user","content":"hi"},{"role":"assistant","content":"hello"},{"role":"user","content":"what is this?"}]`, llm.Options{Model: "lunaroute/small"})
	r.Images = []llm.Image{{MimeType: "image/jpeg", Data: "/9j/AA=="}}
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), r, rec.emit, noTools))
	require.Equal(t, "a cat", rec.last("result").Result.Text)
	msgs := p.bodies[0]["messages"].([]any)
	require.Len(t, msgs, 3)
	assert.Equal(t, "hi", msgs[0].(map[string]any)["content"])
	assert.Equal(t, "assistant", msgs[1].(map[string]any)["role"])
	parts, ok := msgs[2].(map[string]any)["content"].([]any)
	require.True(t, ok, "the last user turn carries parts: %v", msgs[2])
	raw, _ := json.Marshal(parts)
	assert.Contains(t, string(raw), "what is this?")
	assert.Contains(t, string(raw), "data:image/jpeg;base64,/9j/AA==")
}

// meterFunc is an llm.Meter from a function; it records each estimate.
type meterFunc struct {
	mu   sync.Mutex
	ests []llm.Estimate
	fn   func(round int, est llm.Estimate) (int64, error)
}

func (m *meterFunc) Before(_ context.Context, round int, est llm.Estimate) (int64, error) {
	m.mu.Lock()
	m.ests = append(m.ests, est)
	m.mu.Unlock()
	return m.fn(round, est)
}

// A refused hold ends the call with the meter's quota_exceeded code (not
// upstream_error), before the provider is contacted.
func TestMeterRefusalKeepsQuotaCode(t *testing.T) {
	b, p := setup(t, nil, text("never"))
	r := req("hi", llm.Options{})
	r.Meter = &meterFunc{fn: func(int, llm.Estimate) (int64, error) {
		return 0, &llm.Failure{Code: "quota_exceeded", Message: "token budget used up for this month"}
	}}
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), r, rec.emit, noTools))
	e := rec.last("error").Error
	require.NotNil(t, e)
	assert.Equal(t, "quota_exceeded", e.Code)
	assert.Empty(t, p.bodies, "the provider is not contacted")
}

// A round that offers tools holds their definitions too (they are sent
// with it); the last round, which offers none, does not.
func TestMeterHoldsToolDefinitions(t *testing.T) {
	b, _ := setup(t, nil,
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text("done"))
	m := &meterFunc{fn: func(int, llm.Estimate) (int64, error) { return 0, nil }}
	r := req("weather?", llm.Options{}, weather)
	r.MaxRounds = 2
	r.Meter = m
	exec := func(context.Context, llm.Event) (llm.ToolResult, error) {
		return llm.ToolResult{Value: json.RawMessage(`1`)}, nil
	}
	require.NoError(t, b.Sample(context.Background(), r, (&recorder{}).emit, exec))
	require.Len(t, m.ests, 2)

	plain := &meterFunc{fn: func(int, llm.Estimate) (int64, error) { return 0, nil }}
	b2, _ := setup(t, nil, text("done"))
	r2 := req("weather?", llm.Options{})
	r2.Meter = plain
	require.NoError(t, b2.Sample(context.Background(), r2, (&recorder{}).emit, noTools))

	defs := int64(len(weather.Name) + len(weather.Description) + len(weather.InputSchema))
	assert.GreaterOrEqual(t, m.ests[0].InputTokens-plain.ests[0].InputTokens, defs, "round 0 offers the tool: its definition is held")
	assert.Less(t, m.ests[1].InputTokens-plain.ests[0].InputTokens, defs+int64(200), "the last round offers no tools: only its grown context")
}

// A model that used its tools and then ended without a word is asked once,
// without tools, for its reply; one that is silent again is an error.
func TestSilentEndAsksForAReply(t *testing.T) {
	exec := func(context.Context, llm.Event) (llm.ToolResult, error) {
		return llm.ToolResult{Value: json.RawMessage(`1`)}, nil
	}
	b, p := setup(t, nil,
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text(),
		text("It is 17 degrees in Oslo."))
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("weather?", llm.Options{}, weather), rec.emit, exec))
	assert.Equal(t, "It is 17 degrees in Oslo.", *rec.last("result").Result.FinalText)
	require.Len(t, p.bodies, 3)
	assert.NotContains(t, p.bodies[2], "tools", "the reply is asked for without tools")
	assert.Contains(t, fmt.Sprint(p.bodies[2]["messages"]), "you ended without replying")

	b, _ = setup(t, nil,
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text(),
		text())
	rec = &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("weather?", llm.Options{}, weather), rec.emit, exec))
	require.NotNil(t, rec.last("error").Error)
	assert.Equal(t, "empty_completion", rec.last("error").Error.Code)
}

// A tool call written as text ("<tool_call>…") ran nothing: the model is
// told so and the round runs again, so the turn does not end mid-task.
func TestToolCallAsTextIsRetried(t *testing.T) {
	exec := func(context.Context, llm.Event) (llm.ToolResult, error) {
		return llm.ToolResult{Value: json.RawMessage(`17`)}, nil
	}
	b, p := setup(t, nil,
		text("Let me check.\n<tool_call>get_weather\n<arg_key>city</arg_key><arg_value>Oslo</arg_value></tool_call>"),
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text("It is 17 degrees in Oslo."))
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("weather?", llm.Options{}, weather), rec.emit, exec))
	assert.Equal(t, "It is 17 degrees in Oslo.", *rec.last("result").Result.FinalText)
	require.Len(t, p.bodies, 3)
	assert.Contains(t, fmt.Sprint(p.bodies[1]["messages"]), "wrote a tool call as text")
	assert.Contains(t, p.bodies[1], "tools", "the retried round still offers the tools")
}

// A turn whose tool results outgrow the budget gets one round without
// tools to reply, instead of failing mid-answer.
func TestOverBudgetTurnReplies(t *testing.T) {
	big := json.RawMessage(`"` + strings.Repeat("x", 530<<10) + `"`)
	exec := func(context.Context, llm.Event) (llm.ToolResult, error) { return llm.ToolResult{Value: big}, nil }
	b, p := setup(t, nil,
		toolCalls("", [3]string{"call_1", "get_weather", `{"city":"Oslo"}`}),
		text("I read the forecast; it was long. Oslo is 17 degrees."))
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("weather?", llm.Options{}, weather), rec.emit, exec))
	require.NotNil(t, rec.last("result"), "no error: %v", rec.last("error"))
	assert.Equal(t, "I read the forecast; it was long. Oslo is 17 degrees.", *rec.last("result").Result.FinalText)
	require.Len(t, p.bodies, 2)
	assert.NotContains(t, p.bodies[1], "tools")
	assert.Contains(t, fmt.Sprint(p.bodies[1]["messages"]), "used up its room")
}

// A call with images on a tier whose model can't read them runs on the
// configured vision model; a vision model that can't read images is refused
// at start.
func TestVisionModelTakesImages(t *testing.T) {
	b, p := setup(t, map[string]string{"vision": "lunaroute/small"}, text("a chart"))
	r := req("what is this?", llm.Options{})
	r.Images = []llm.Image{{MimeType: "image/jpeg", Data: "/9j/AA=="}}
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), r, rec.emit, noTools))
	require.Nil(t, rec.last("error").Error, "no error")
	assert.Equal(t, "a chart", rec.last("result").Result.Text)
	assert.Equal(t, "small", p.bodies[0]["model"])

	dir := t.TempDir()
	writeJSON(t, filepath.Join(dir, "settings.json"), map[string]any{"defaultProvider": "lunaroute", "defaultModel": "big"})
	writeJSON(t, filepath.Join(dir, "models.json"), map[string]any{"providers": map[string]any{"lunaroute": map[string]any{
		"baseUrl": "http://127.0.0.1:9/v1", "api": "openai-completions", "apiKey": "test-key",
		"models": []any{map[string]any{"id": "big", "reasoning": true, "input": []string{"text"}, "maxTokens": 100000}},
	}}})
	_, err := New(Config{AgentDir: dir, Tiers: map[string]string{"vision": "lunaroute/big"}, Options: []pi.Option{pi.WithLocalProviders()}})
	require.Error(t, err)
	assert.Contains(t, err.Error(), "cannot read images")
}

// A provider on plain HTTP or a local network (here 127.0.0.1) is refused
// unless the server opts in with Config.LocalProviders (slop.yaml
// pi.local_providers); the refusal happens before any request is sent.
func TestLocalProvidersAreOptIn(t *testing.T) {
	p, dir := agentDir(t, "openai-completions", text("ok"))

	b, err := New(Config{AgentDir: dir})
	require.NoError(t, err, "the catalog loads; only calls are refused")
	rec := &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("hi", llm.Options{}), rec.emit, noTools))
	e := rec.last("error").Error
	require.NotNil(t, e)
	assert.Equal(t, "upstream_error", e.Code)
	assert.Empty(t, rec.of("result"))
	assert.Empty(t, p.bodies, "nothing reaches a local provider without the opt-in")

	b, err = New(Config{AgentDir: dir, LocalProviders: true})
	require.NoError(t, err)
	rec = &recorder{}
	require.NoError(t, b.Sample(context.Background(), req("hi", llm.Options{}), rec.emit, noTools))
	require.Nil(t, rec.last("error").Error)
	assert.Equal(t, "ok", rec.last("result").Result.Text)
	assert.Len(t, p.bodies, 1)
}
