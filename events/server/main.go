// Events: workflow steps that run when a server does something.
package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/ultraconsole-org/addons/sdk/uc"
)

// The panel loads the module as a library: init runs, main never does.
func main() {}

func init() {
	uc.Serve(&uc.App{
		Init:    initDB,
		Tick:    tick,
		RunDone: runDone,
		Routes: []uc.Route{
			{Pattern: "GET /meta", Perm: "view", Handle: meta},
			{Pattern: "GET /events", Perm: "view", Handle: listEvents},
			{Pattern: "POST /events", Perm: "create", Handle: createEvent},
			{Pattern: "PUT /events/{id}", Perm: "edit", Handle: updateEvent},
			{Pattern: "DELETE /events/{id}", Perm: "delete", Handle: deleteEvent},
			{Pattern: "POST /events/{id}/toggle", Perm: "toggle", Handle: toggleEvent},
			{Pattern: "POST /events/{id}/run", Perm: "run", Handle: runEvent},
			{Pattern: "GET /runs", Perm: "history", Handle: listRuns},
			{Pattern: "GET /runs/{id}", Perm: "history", Handle: getRun},
			{Pattern: "POST /runs/{id}/cancel", Perm: "run", Handle: cancelRun},
		},
	})
}

/* ---------- Model ---------- */

// Trigger kinds. Value is the threshold for the ones that need it; Text is the console match.
var kinds = []string{"server_start", "server_stop", "server_crash", "player_join", "player_leave", "server_full", "server_empty",
	"players_above", "tps_low", "cpu_high", "ram_high", "console_match", "manual"}

type Trigger struct {
	Kind  string  `json:"kind"`
	Value float64 `json:"value,omitempty"`
	Text  string  `json:"text,omitempty"`
}

type Event struct {
	ID       string      `json:"id"`
	Name     string      `json:"name"`
	On       bool        `json:"on"`
	Trigger  Trigger     `json:"trigger"`
	Sources  []string    `json:"sources"` // servers it watches; empty = all
	Target   string      `json:"target"`  // "" = the server that fired it
	Stages   [][]uc.Step `json:"stages"`
	Cooldown int         `json:"cooldown"` // seconds
	Limit    int         `json:"limit"`    // minutes, 0 = the panel's limit
	By       string      `json:"by"`
	Created  int64       `json:"created"`
	Updated  int64       `json:"updated"`
}

// RunRow is a run in the history.
type RunRow struct {
	ID     string  `json:"id"`
	Event  string  `json:"event"`
	Name   string  `json:"name"`
	Server string  `json:"server"`
	Cause  string  `json:"cause"`
	By     string  `json:"by"`
	At     int64   `json:"at"`
	End    int64   `json:"end,omitempty"`
	Status string  `json:"status"`
	Error  string  `json:"error,omitempty"`
	Run    *uc.Run `json:"run,omitempty"`
}

func initDB(string) error {
	for _, q := range []string{
		`CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)`,
		`CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, event TEXT NOT NULL, name TEXT NOT NULL, server TEXT NOT NULL, cause TEXT NOT NULL,
			by TEXT NOT NULL, at INTEGER NOT NULL, end INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '')`,
		`CREATE INDEX IF NOT EXISTS runs_at ON runs (at DESC)`,
		`CREATE INDEX IF NOT EXISTS runs_event ON runs (event, at DESC)`,
	} {
		if _, err := uc.Exec(q); err != nil {
			return err
		}
	}
	// Runs that were in progress when the panel stopped can no longer finish.
	_, err := uc.Exec(`UPDATE runs SET status = 'cancelled', end = ?, error = ? WHERE status = 'running'`, time.Now().UnixMilli(), uc.T("The panel restarted.", "El panel se reinició."))
	loaded = false
	return err
}

var (
	events []*Event
	loaded bool
)

func load() error {
	if loaded {
		return nil
	}
	rows, err := uc.Query(`SELECT data FROM events ORDER BY updated DESC`)
	if err != nil {
		return err
	}
	events = nil
	for i := range rows.Rows {
		var e Event
		if json.Unmarshal([]byte(rows.Str(i, 0)), &e) == nil {
			events = append(events, &e)
		}
	}
	loaded = true
	return nil
}

func save(e *Event) error {
	b, _ := json.Marshal(e)
	_, err := uc.Exec(`INSERT INTO events (id, data, updated) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated = excluded.updated`, e.ID, string(b), e.Updated)
	return err
}

func find(id string) *Event {
	load()
	for _, e := range events {
		if e.ID == id {
			return e
		}
	}
	return nil
}

func newID(p string) string {
	b := make([]byte, 6)
	rand.Read(b)
	return p + hex.EncodeToString(b)
}

/* ---------- Validation ---------- */

func clean(in *Event, u uc.User) error {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || len([]rune(in.Name)) > 60 {
		return fmt.Errorf("%s", uc.T("Give it a name (up to 60 characters).", "Ponle un nombre (hasta 60 caracteres)."))
	}
	if !slices.Contains(kinds, in.Trigger.Kind) {
		return fmt.Errorf("%s", uc.T("Pick what triggers it.", "Elige qué lo dispara."))
	}
	t := &in.Trigger
	switch t.Kind {
	case "players_above":
		if t.Value < 0 || t.Value > 10000 {
			return fmt.Errorf("%s", uc.T("Players must be between 0 and 10000.", "Los jugadores van de 0 a 10000."))
		}
	case "tps_low":
		if t.Value <= 0 || t.Value > 20 {
			return fmt.Errorf("%s", uc.T("TPS must be between 0 and 20.", "El TPS va de 0 a 20."))
		}
	case "cpu_high", "ram_high":
		if t.Value <= 0 || t.Value > 100 {
			return fmt.Errorf("%s", uc.T("The limit must be between 1 and 100%.", "El límite va de 1 a 100 %."))
		}
	case "console_match":
		t.Text = strings.TrimSpace(t.Text)
		if t.Text == "" || len(t.Text) > 200 {
			return fmt.Errorf("%s", uc.T("Write the text to look for (up to 200 characters).", "Escribe el texto a buscar (hasta 200 caracteres)."))
		}
	default:
		t.Value, t.Text = 0, ""
	}
	if in.Cooldown < 0 || in.Cooldown > 7*86400 {
		return fmt.Errorf("%s", uc.T("The cooldown goes up to 7 days.", "El enfriamiento llega hasta 7 días."))
	}
	if in.Limit < 0 || in.Limit > 24*60 {
		return fmt.Errorf("%s", uc.T("The time limit goes up to 24 hours.", "El límite de tiempo llega hasta 24 horas."))
	}
	if len(in.Stages) == 0 {
		return fmt.Errorf("%s", uc.T("Add at least one step.", "Agrega al menos un paso."))
	}
	if in.Sources == nil {
		in.Sources = []string{}
	}
	// Who saves it needs Workflows edit permission on every server it can act on.
	allowed, err := uc.UserServers("tareas.edit")
	if err != nil {
		return err
	}
	all, err := uc.Servers()
	if err != nil {
		return err
	}
	ids := make([]string, 0, len(all))
	for _, s := range all {
		ids = append(ids, s.ID)
	}
	for _, s := range in.Sources {
		if !slices.Contains(ids, s) {
			return fmt.Errorf("%s", uc.T("One of the servers no longer exists.", "Uno de los servidores ya no existe."))
		}
	}
	if in.Target != "" && !slices.Contains(ids, in.Target) {
		return fmt.Errorf("%s", uc.T("The target server no longer exists.", "El servidor de destino ya no existe."))
	}
	acts := in.Sources
	if len(acts) == 0 {
		acts = ids
	}
	if in.Target != "" {
		acts = []string{in.Target}
	}
	if !u.Owner {
		for _, s := range acts {
			if !slices.Contains(allowed, s) {
				return fmt.Errorf("%s", uc.T("You can only run steps on servers where you can edit Workflows.", "Solo puedes ejecutar pasos en servidores donde puedes editar Workflows."))
			}
		}
	}
	return nil
}

/* ---------- HTTP ---------- */

func meta(r *uc.Request) uc.Response {
	all, err := uc.Servers()
	if err != nil {
		return uc.Error(500, "servers", err.Error())
	}
	allowed, _ := uc.UserServers("tareas.edit")
	steps, profiles, _ := uc.WorkflowCatalog()
	type srv struct {
		ID        string `json:"id"`
		Name      string `json:"name"`
		Kind      string `json:"kind"`
		CanTarget bool   `json:"canTarget"`
	}
	list := []srv{}
	for _, s := range all {
		list = append(list, srv{s.ID, s.Name, s.Kind, r.User.Owner || slices.Contains(allowed, s.ID)})
	}
	return uc.JSON(200, map[string]any{"lang": uc.Lang, "perms": r.User.Perms, "owner": r.User.Owner, "servers": list,
		"kinds": kinds, "steps": steps, "profiles": profiles})
}

type eventView struct {
	*Event
	Last    *RunRow `json:"last,omitempty"`
	Running string  `json:"running,omitempty"`
	Fires   int     `json:"fires"`
}

func listEvents(r *uc.Request) uc.Response {
	if err := load(); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	last := map[string]*RunRow{}
	counts := map[string]int{}
	rows, err := uc.Query(`SELECT r.id, r.event, r.status, r.at, r.end, r.server, r.error, c.n FROM runs r
		JOIN (SELECT event, MAX(at) AS at, COUNT(*) AS n FROM runs GROUP BY event) c ON c.event = r.event AND c.at = r.at`)
	if err == nil {
		for i := range rows.Rows {
			last[rows.Str(i, 1)] = &RunRow{ID: rows.Str(i, 0), Event: rows.Str(i, 1), Status: rows.Str(i, 2), At: rows.Int(i, 3), End: rows.Int(i, 4), Server: rows.Str(i, 5), Error: rows.Str(i, 6)}
			counts[rows.Str(i, 1)] = int(rows.Int(i, 7))
		}
	}
	out := []eventView{}
	for _, e := range events {
		v := eventView{Event: e, Last: last[e.ID], Fires: counts[e.ID]}
		for id, a := range active {
			if a.event == e.ID {
				v.Running = id
			}
		}
		out = append(out, v)
	}
	return uc.JSON(200, out)
}

func createEvent(r *uc.Request) uc.Response {
	var e Event
	if err := r.Decode(&e); err != nil {
		return uc.Error(400, "body", uc.T("Invalid request.", "Petición no válida."))
	}
	if err := load(); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	if len(events) >= 200 {
		return uc.Error(400, "limit", uc.T("You can have up to 200 events.", "Puedes tener hasta 200 eventos."))
	}
	if err := clean(&e, r.User); err != nil {
		return uc.Error(400, "invalid", err.Error())
	}
	now := time.Now().UnixMilli()
	e.ID, e.By, e.Created, e.Updated = newID("e"), r.User.Email, now, now
	if err := save(&e); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	events = append([]*Event{&e}, events...)
	return uc.JSON(200, e)
}

func updateEvent(r *uc.Request) uc.Response {
	cur := find(r.Params["id"])
	if cur == nil {
		return uc.Error(404, "not_found", uc.T("That event no longer exists.", "Ese evento ya no existe."))
	}
	var e Event
	if err := r.Decode(&e); err != nil {
		return uc.Error(400, "body", uc.T("Invalid request.", "Petición no válida."))
	}
	// Turning it on or off is its own permission.
	if e.On != cur.On && !r.User.Can("toggle") {
		e.On = cur.On
	}
	if err := clean(&e, r.User); err != nil {
		return uc.Error(400, "invalid", err.Error())
	}
	e.ID, e.By, e.Created, e.Updated = cur.ID, cur.By, cur.Created, time.Now().UnixMilli()
	if err := save(&e); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	*cur = e
	return uc.JSON(200, e)
}

func deleteEvent(r *uc.Request) uc.Response {
	id := r.Params["id"]
	if find(id) == nil {
		return uc.Error(404, "not_found", uc.T("That event no longer exists.", "Ese evento ya no existe."))
	}
	if _, err := uc.Exec(`DELETE FROM events WHERE id = ?`, id); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	uc.Exec(`DELETE FROM runs WHERE event = ? AND status != 'running'`, id)
	events = slices.DeleteFunc(events, func(e *Event) bool { return e.ID == id })
	return uc.JSON(200, map[string]bool{"ok": true})
}

func toggleEvent(r *uc.Request) uc.Response {
	e := find(r.Params["id"])
	if e == nil {
		return uc.Error(404, "not_found", uc.T("That event no longer exists.", "Ese evento ya no existe."))
	}
	var b struct {
		On bool `json:"on"`
	}
	if err := r.Decode(&b); err != nil {
		return uc.Error(400, "body", uc.T("Invalid request.", "Petición no válida."))
	}
	e.On, e.Updated = b.On, time.Now().UnixMilli()
	if err := save(e); err != nil {
		return uc.Error(500, "db", err.Error())
	}
	return uc.JSON(200, e)
}

func runEvent(r *uc.Request) uc.Response {
	e := find(r.Params["id"])
	if e == nil {
		return uc.Error(404, "not_found", uc.T("That event no longer exists.", "Ese evento ya no existe."))
	}
	var b struct {
		Server string `json:"server"`
	}
	r.Decode(&b)
	server := e.Target
	if server == "" {
		server = b.Server
	}
	if server == "" {
		return uc.Error(400, "server", uc.T("Pick the server to run it on.", "Elige en qué servidor ejecutarlo."))
	}
	if !r.User.Owner {
		allowed, err := uc.UserServers("tareas.run")
		if err != nil || !slices.Contains(allowed, server) {
			return uc.Error(403, "forbidden", uc.T("You can't run Workflows on that server.", "No puedes ejecutar Workflows en ese servidor."))
		}
	}
	row, err := start(e, server, server, uc.T("Run by hand", "Ejecutado a mano"), r.User.Email, map[string]string{"server": serverName(server)})
	if err != nil {
		return uc.Error(409, "run", err.Error())
	}
	return uc.JSON(200, row)
}

func listRuns(r *uc.Request) uc.Response {
	q := `SELECT id, event, name, server, cause, by, at, end, status, error FROM runs`
	args := []any{}
	if ev := r.Query["event"]; ev != "" {
		q += ` WHERE event = ?`
		args = append(args, ev)
	}
	q += ` ORDER BY at DESC LIMIT 200`
	rows, err := uc.Query(q, args...)
	if err != nil {
		return uc.Error(500, "db", err.Error())
	}
	out := []RunRow{}
	for i := range rows.Rows {
		out = append(out, RunRow{ID: rows.Str(i, 0), Event: rows.Str(i, 1), Name: rows.Str(i, 2), Server: rows.Str(i, 3), Cause: rows.Str(i, 4),
			By: rows.Str(i, 5), At: rows.Int(i, 6), End: rows.Int(i, 7), Status: rows.Str(i, 8), Error: rows.Str(i, 9)})
	}
	return uc.JSON(200, out)
}

func getRun(r *uc.Request) uc.Response {
	id := r.Params["id"]
	rows, err := uc.Query(`SELECT id, event, name, server, cause, by, at, end, status, error, data FROM runs WHERE id = ?`, id)
	if err != nil {
		return uc.Error(500, "db", err.Error())
	}
	if len(rows.Rows) == 0 {
		return uc.Error(404, "not_found", uc.T("That run no longer exists.", "Esa ejecución ya no existe."))
	}
	row := RunRow{ID: rows.Str(0, 0), Event: rows.Str(0, 1), Name: rows.Str(0, 2), Server: rows.Str(0, 3), Cause: rows.Str(0, 4),
		By: rows.Str(0, 5), At: rows.Int(0, 6), End: rows.Int(0, 7), Status: rows.Str(0, 8), Error: rows.Str(0, 9)}
	if row.Status == "running" {
		if live, err := uc.WorkflowRun(row.ID); err == nil && live != nil {
			row.Run = live
		}
	}
	if row.Run == nil && rows.Str(0, 10) != "" {
		var run uc.Run
		if json.Unmarshal([]byte(rows.Str(0, 10)), &run) == nil {
			row.Run = &run
		}
	}
	return uc.JSON(200, row)
}

func cancelRun(r *uc.Request) uc.Response {
	id := r.Params["id"]
	a, ok := active[id]
	if !ok {
		return uc.Error(409, "not_running", uc.T("That run already finished.", "Esa ejecución ya terminó."))
	}
	if !r.User.Owner {
		allowed, err := uc.UserServers("tareas.run")
		if err != nil || !slices.Contains(allowed, a.server) {
			return uc.Error(403, "forbidden", uc.T("You can't cancel Workflows on that server.", "No puedes cancelar Workflows en ese servidor."))
		}
	}
	if err := uc.CancelWorkflow(id); err != nil {
		return uc.Error(409, "cancel", err.Error())
	}
	return uc.JSON(200, map[string]bool{"ok": true})
}
