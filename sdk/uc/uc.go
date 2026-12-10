// Package uc is the server-side SDK for UltraConsole addons.
//
// An addon's logic is a WebAssembly module built with the standard Go toolchain:
//
//	GOOS=wasip1 GOARCH=wasm go build -buildmode=c-shared -o server.wasm ./server
//
// The panel runs it sandboxed. The module can only reach the outside world through the calls in this
// package, and each call is checked against the capabilities declared in addon.json.
package uc

import (
	"encoding/json"
	"errors"
	"strings"
	"unsafe"
)

//go:wasmimport uc call
func hostCall(ptr unsafe.Pointer, size uint32) uint32

//go:wasmimport uc result
func hostResult(ptr unsafe.Pointer)

var (
	inbuf  []byte
	outbuf []byte
	app    *App
)

//go:wasmexport uc_alloc
func ucAlloc(size uint32) uint32 {
	if size == 0 {
		size = 1
	}
	inbuf = make([]byte, size)
	return uint32(uintptr(unsafe.Pointer(&inbuf[0])))
}

//go:wasmexport uc_handle
func ucHandle(ptr, size uint32) uint64 {
	if uint32(uintptr(unsafe.Pointer(&inbuf[0]))) != ptr || int(size) > len(inbuf) {
		return 0
	}
	out := dispatch(inbuf[:size])
	inbuf = nil
	if len(out) == 0 {
		outbuf = nil
		return 0
	}
	outbuf = out
	return uint64(uintptr(unsafe.Pointer(&outbuf[0])))<<32 | uint64(len(outbuf))
}

/* ---------- Messages from the panel ---------- */

// App is what an addon implements. Every field is optional.
type App struct {
	// Init runs when the module starts (and again if the panel had to restart it).
	Init func(lang string) error
	// Tick receives the state of every server every 5 seconds (addon.json: "tick": true).
	Tick func(t Tick)
	// RunDone is called when a workflow started with RunWorkflow finishes.
	RunDone func(tag string, run Run)
	// Routes answer the addon's UI: requests to /api/x/<id>/... in the panel.
	Routes []Route
}

// Serve registers the addon. Call it from an init function: the panel loads the module as a library
// (-buildmode=c-shared), so init runs and main never does.
func Serve(a *App) { app = a }

// Lang is the language the addon should use (es or en), as set in its Settings.
var Lang = "en"

type message struct {
	Type    string          `json:"type"`
	Lang    string          `json:"lang"`
	Now     int64           `json:"now"`
	Servers []Server        `json:"servers"`
	Tag     string          `json:"tag"`
	Run     json.RawMessage `json:"run"`
	Req     *Request        `json:"req"`
}

func dispatch(b []byte) (out []byte) {
	defer func() {
		if r := recover(); r != nil {
			Log("panic: " + toString(r))
			out, _ = json.Marshal(Response{Status: 500, Body: mustJSON(map[string]string{"error": "internal", "message": "The addon failed."})})
		}
	}()
	var m message
	if err := json.Unmarshal(b, &m); err != nil {
		return nil
	}
	if app == nil {
		if m.Type == "http" {
			out, _ = json.Marshal(Error(500, "not_registered", "The addon didn't register itself: call uc.Serve from init."))
			return out
		}
		return nil
	}
	if m.Lang != "" {
		Lang = m.Lang
	}
	switch m.Type {
	case "init":
		if app.Init != nil {
			if err := app.Init(Lang); err != nil {
				panic(err)
			}
		}
	case "tick":
		if app.Tick != nil {
			app.Tick(Tick{Now: m.Now, Servers: m.Servers})
		}
	case "run.done":
		if app.RunDone != nil {
			var r Run
			json.Unmarshal(m.Run, &r)
			app.RunDone(m.Tag, r)
		}
	case "http":
		if m.Req == nil {
			return nil
		}
		res := route(m.Req)
		out, _ = json.Marshal(res)
		return out
	}
	return nil
}

func toString(v any) string {
	if e, ok := v.(error); ok {
		return e.Error()
	}
	if s, ok := v.(string); ok {
		return s
	}
	b, _ := json.Marshal(v)
	return string(b)
}

func mustJSON(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

/* ---------- Calls to the panel ---------- */

// ErrNoReply means the panel did not answer the call.
var ErrNoReply = errors.New("the panel did not answer")

// Call runs an operation in the panel. Most addons use the typed helpers below.
func Call(op string, args any, out any) error {
	b, err := json.Marshal(map[string]any{"op": op, "args": args})
	if err != nil {
		return err
	}
	n := hostCall(unsafe.Pointer(&b[0]), uint32(len(b)))
	if n == 0 {
		return ErrNoReply
	}
	buf := make([]byte, n)
	hostResult(unsafe.Pointer(&buf[0]))
	var r struct {
		Ok    json.RawMessage `json:"ok"`
		Error string          `json:"error"`
	}
	if err := json.Unmarshal(buf, &r); err != nil {
		return err
	}
	if r.Error != "" {
		return errors.New(r.Error)
	}
	if out != nil && len(r.Ok) > 0 {
		return json.Unmarshal(r.Ok, out)
	}
	return nil
}

// Log writes to the panel's log.
func Log(msg string) { Call("log", msg, nil) }

// Result of Exec.
type Result struct {
	Changes int64 `json:"changes"`
	LastID  int64 `json:"lastId"`
}

// Exec runs a statement in the addon's own SQLite database (capability "db").
func Exec(sql string, args ...any) (Result, error) {
	var r Result
	if args == nil {
		args = []any{}
	}
	err := Call("db.exec", map[string]any{"sql": sql, "args": args}, &r)
	return r, err
}

// Rows of a query. Numbers come back as float64, text as string, NULL as nil.
type Rows struct {
	Cols []string `json:"cols"`
	Rows [][]any  `json:"rows"`
}

// Query reads from the addon's own SQLite database (capability "db").
func Query(sql string, args ...any) (*Rows, error) {
	var r Rows
	if args == nil {
		args = []any{}
	}
	err := Call("db.query", map[string]any{"sql": sql, "args": args}, &r)
	return &r, err
}

// Str returns column c of row i as a string.
func (r *Rows) Str(i, c int) string {
	if s, ok := r.Rows[i][c].(string); ok {
		return s
	}
	return ""
}

// Int returns column c of row i as an int64.
func (r *Rows) Int(i, c int) int64 {
	if f, ok := r.Rows[i][c].(float64); ok {
		return int64(f)
	}
	return 0
}

// Server is the state of a server (capability "servers.read").
type Server struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Kind    string   `json:"kind"`
	State   string   `json:"state"` // online, starting, stopping, restarting, offline
	Crashed bool     `json:"crashed"`
	Players int      `json:"players"`
	Max     int      `json:"max"`
	Names   []string `json:"names"`
	CPU     float64  `json:"cpu"` // % of the machine
	MemMB   int      `json:"memMB"`
	RAMMB   int      `json:"ramMB"`
	TPS     float64  `json:"tps"`
	Ready   bool     `json:"ready"`
}

// Tick carries every server's state.
type Tick struct {
	Now     int64
	Servers []Server
}

// Servers lists every server with its state (capability "servers.read").
func Servers() ([]Server, error) {
	var s []Server
	err := Call("servers.list", nil, &s)
	return s, err
}

// UserServers lists the servers where the user of the current request has a page permission, such as
// "tareas.edit". Only valid while answering a request.
func UserServers(perm string) ([]string, error) {
	var s []string
	err := Call("user.servers", perm, &s)
	return s, err
}

// ConsoleSince returns the console lines written since off (capability "console.read"). Start with -1.
func ConsoleSince(server string, off int64) ([]string, int64, error) {
	var r struct {
		Lines []string `json:"lines"`
		Off   int64    `json:"off"`
	}
	err := Call("console.since", map[string]any{"server": server, "off": off}, &r)
	return r.Lines, r.Off, err
}

// Step of a workflow, the same as in the panel's Workflows.
type Step struct {
	ID   string         `json:"id"`
	Type string         `json:"type"`
	Name string         `json:"name"`
	Cfg  map[string]any `json:"cfg"`
}

type StepRun struct {
	Status string   `json:"status"`
	Logs   []string `json:"logs"`
	Start  int64    `json:"start,omitempty"`
	End    int64    `json:"end,omitempty"`
}

// Run of a workflow.
type Run struct {
	ID     string              `json:"id"`
	At     int64               `json:"at"`
	End    int64               `json:"end,omitempty"`
	By     string              `json:"by"`
	Status string              `json:"status"` // running, ok, fail, timeout, cancelled, skipped
	Error  string              `json:"error,omitempty"`
	Limit  int                 `json:"limit"`
	Stages [][]Step            `json:"stages"`
	Steps  map[string]*StepRun `json:"steps"`
}

// WorkflowCatalog returns the step types and backup profiles the panel accepts (capability "workflows.run").
func WorkflowCatalog() (steps []string, profiles [][2]string, err error) {
	var r struct {
		Steps    []string    `json:"steps"`
		Profiles [][2]string `json:"profiles"`
	}
	err = Call("workflow.catalog", nil, &r)
	return r.Steps, r.Profiles, err
}

// RunWorkflow runs stages on a server, the same engine as Workflows: the steps of a stage run in parallel,
// stages one after another. RunDone receives tag when it ends (capability "workflows.run").
func RunWorkflow(server, name, by string, stages [][]Step, limitMin int, tag string) (*Run, error) {
	var r Run
	err := Call("workflow.run", map[string]any{"server": server, "name": name, "by": by, "stages": stages, "limit": limitMin, "tag": tag}, &r)
	if err != nil {
		return nil, err
	}
	return &r, nil
}

// WorkflowRun returns a run while it is in progress (nil once finished).
func WorkflowRun(id string) (*Run, error) {
	var r *Run
	err := Call("workflow.get", id, &r)
	return r, err
}

// CancelWorkflow stops a run in progress.
func CancelWorkflow(id string) error { return Call("workflow.cancel", id, nil) }

// Notify sends a panel notification (capability "notify"). Kind: info, warning or error.
func Notify(server, kind, title, body, key string) error {
	return Call("notify", map[string]any{"server": server, "kind": kind, "title": title, "body": body, "key": key}, nil)
}

/* ---------- HTTP ---------- */

// User who made the request. Perms are this addon's permission keys the user has.
type User struct {
	ID    string   `json:"id"`
	Email string   `json:"email"`
	Name  string   `json:"name"`
	Owner bool     `json:"owner"`
	Perms []string `json:"perms"`
}

// Can says whether the user has one of this addon's permissions.
func (u User) Can(perm string) bool {
	if u.Owner {
		return true
	}
	for _, p := range u.Perms {
		if p == perm {
			return true
		}
	}
	return false
}

type Request struct {
	Method string            `json:"method"`
	Path   string            `json:"path"`
	Query  map[string]string `json:"query"`
	Body   json.RawMessage   `json:"body"`
	User   User              `json:"user"`
	Params map[string]string `json:"-"`
}

// Decode reads the JSON body.
func (r *Request) Decode(v any) error {
	if len(r.Body) == 0 {
		return errors.New("empty body")
	}
	return json.Unmarshal(r.Body, v)
}

type Response struct {
	Status int             `json:"status"`
	Body   json.RawMessage `json:"body"`
}

// JSON answers with a status and a value.
func JSON(status int, v any) Response { return Response{Status: status, Body: mustJSON(v)} }

// Error answers {error, message}; the panel shows message to the user.
func Error(status int, code, msg string) Response {
	return JSON(status, map[string]string{"error": code, "message": msg})
}

// Route: Pattern is "METHOD /path/{param}".
type Route struct {
	Pattern string
	Perm    string // optional: permission the user needs
	Handle  func(r *Request) Response
}

func route(req *Request) Response {
	parts := split(req.Path)
	for _, rt := range app.Routes {
		method, path, _ := strings.Cut(rt.Pattern, " ")
		if method != req.Method {
			continue
		}
		want := split(path)
		if len(want) != len(parts) {
			continue
		}
		params := map[string]string{}
		ok := true
		for i, w := range want {
			if strings.HasPrefix(w, "{") && strings.HasSuffix(w, "}") {
				params[w[1:len(w)-1]] = parts[i]
			} else if w != parts[i] {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		if rt.Perm != "" && !req.User.Can(rt.Perm) {
			return Error(403, "forbidden", T("You don't have permission to do that.", "No tienes permiso para hacer eso."))
		}
		req.Params = params
		return rt.Handle(req)
	}
	return Error(404, "not_found", T("Not found.", "No existe."))
}

func split(p string) []string {
	p = strings.Trim(p, "/")
	if p == "" {
		return nil
	}
	return strings.Split(p, "/")
}

// T picks the English or Spanish text by the addon's language.
func T(en, es string) string {
	if Lang == "es" {
		return es
	}
	return en
}
