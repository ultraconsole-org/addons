package main

import (
	"encoding/json"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/ultraconsole-org/addons/sdk/uc"
)

// Watching: every 5 seconds the panel sends the state of every server. Events compare it with the previous
// state and fire the ones that match. The state lives in memory: after a restart, the first tick only
// records where things are.

var (
	prev    = map[string]uc.Server{}
	names   = map[string]string{}
	offsets = map[string]int64{}           // console read position per server
	lastAt  = map[string]int64{}           // event|server → last time it fired (ms)
	active  = map[string]activeRun{}       // run id → run in progress
	pending = map[string]map[string]bool{} // event → servers it is starting on (between start and the run id)
)

type activeRun struct {
	event  string
	server string
}

func serverName(id string) string {
	if n := names[id]; n != "" {
		return n
	}
	return id
}

type fire struct {
	server string
	cause  string
	vars   map[string]string
}

func tick(t uc.Tick) {
	if err := load(); err != nil {
		return
	}
	cur := map[string]uc.Server{}
	for _, s := range t.Servers {
		cur[s.ID] = s
		names[s.ID] = s.Name
	}
	// Console: only servers that an enabled console event watches.
	lines := map[string][]string{}
	for _, s := range t.Servers {
		if !consoleWatched(s.ID) {
			delete(offsets, s.ID)
			continue
		}
		off, ok := offsets[s.ID]
		if !ok {
			off = -1
		}
		ls, next, err := uc.ConsoleSince(s.ID, off)
		if err != nil {
			continue
		}
		offsets[s.ID] = next
		if ok {
			lines[s.ID] = ls
		}
	}

	for _, e := range events {
		if !e.On || e.Trigger.Kind == "manual" {
			continue
		}
		for _, s := range t.Servers {
			if len(e.Sources) > 0 && !slices.Contains(e.Sources, s.ID) {
				continue
			}
			p, seen := prev[s.ID]
			if !seen && e.Trigger.Kind != "console_match" {
				continue
			}
			for _, f := range match(e, p, s, lines[s.ID]) {
				key := e.ID + "|" + s.ID
				if e.Cooldown > 0 && t.Now-lastAt[key] < int64(e.Cooldown)*1000 {
					continue
				}
				target := e.Target
				if target == "" {
					target = s.ID
				}
				if busy(e.ID, target) {
					continue
				}
				lastAt[key] = t.Now
				if _, err := start(e, target, s.ID, f.cause, "", f.vars); err != nil {
					uc.Log(fmt.Sprintf("event %s: %v", e.Name, err))
				}
				break
			}
		}
	}
	prev = cur
}

func consoleWatched(id string) bool {
	for _, e := range events {
		if e.On && e.Trigger.Kind == "console_match" && (len(e.Sources) == 0 || slices.Contains(e.Sources, id)) {
			return true
		}
	}
	return false
}

func ramPct(s uc.Server) float64 {
	if s.RAMMB <= 0 {
		return 0
	}
	return float64(s.MemMB) / float64(s.RAMMB) * 100
}

func num(v float64) string { return strconv.FormatFloat(v, 'f', -1, 64) }

// match returns what fired for this server (usually one; several for players joining at once).
func match(e *Event, p, s uc.Server, lines []string) []fire {
	v := e.Trigger.Value
	base := func(cause string) fire {
		return fire{server: s.ID, cause: cause, vars: map[string]string{"server": s.Name, "players": strconv.Itoa(s.Players), "max": strconv.Itoa(s.Max), "tps": num(s.TPS)}}
	}
	one := func(cause string) []fire { return []fire{base(cause)} }
	switch e.Trigger.Kind {
	case "server_start":
		if s.State == "online" && p.State != "online" && p.State != "" {
			return one(uc.T("Server started", "El servidor inició"))
		}
	case "server_stop":
		if s.State == "offline" && p.State != "offline" && !s.Crashed {
			return one(uc.T("Server stopped", "El servidor se detuvo"))
		}
	case "server_crash":
		if s.Crashed && !p.Crashed {
			return one(uc.T("Server crashed", "El servidor se cayó"))
		}
	case "player_join", "player_leave":
		a, b := p.Names, s.Names
		if e.Trigger.Kind == "player_leave" {
			a, b = s.Names, p.Names
		}
		var out []fire
		for _, n := range b {
			if !slices.Contains(a, n) {
				f := base(uc.T(n+" joined", n+" entró"))
				if e.Trigger.Kind == "player_leave" {
					f.cause = uc.T(n+" left", n+" salió")
				}
				f.vars["player"] = n
				out = append(out, f)
			}
		}
		if out == nil && len(a) == 0 && len(b) == 0 {
			// Without names (some servers hide them), the count tells.
			if (e.Trigger.Kind == "player_join" && s.Players > p.Players) || (e.Trigger.Kind == "player_leave" && s.Players < p.Players && s.State == "online") {
				return one(uc.T("Player count changed", "Cambió el número de jugadores"))
			}
		}
		return out
	case "server_full":
		if s.Max > 0 && s.Players >= s.Max && p.Players < s.Max {
			return one(uc.T("Server is full", "El servidor se llenó"))
		}
	case "server_empty":
		if s.State == "online" && s.Players == 0 && p.Players > 0 {
			return one(uc.T("Server is empty", "El servidor quedó vacío"))
		}
	case "players_above":
		if float64(s.Players) > v && float64(p.Players) <= v {
			return one(uc.T("More than "+num(v)+" players", "Más de "+num(v)+" jugadores"))
		}
	case "tps_low":
		if s.State == "online" && s.TPS > 0 && s.TPS < v && !(p.TPS > 0 && p.TPS < v) {
			return one(uc.T("TPS dropped to "+num(s.TPS), "El TPS bajó a "+num(s.TPS)))
		}
	case "cpu_high":
		if s.CPU > v && p.CPU <= v {
			return one(uc.T(fmt.Sprintf("CPU at %.0f%%", s.CPU), fmt.Sprintf("CPU al %.0f %%", s.CPU)))
		}
	case "ram_high":
		if ramPct(s) > v && ramPct(p) <= v {
			return one(uc.T(fmt.Sprintf("RAM at %.0f%%", ramPct(s)), fmt.Sprintf("RAM al %.0f %%", ramPct(s))))
		}
	case "console_match":
		needle := strings.ToLower(e.Trigger.Text)
		for _, ln := range lines {
			if strings.Contains(strings.ToLower(ln), needle) {
				f := base(uc.T("Console: ", "Consola: ") + clip(ln, 120))
				f.vars["line"] = ln
				return []fire{f}
			}
		}
	}
	return nil
}

func clip(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n]) + "…"
}

func busy(event, server string) bool {
	for _, a := range active {
		if a.event == event && a.server == server {
			return true
		}
	}
	return pending[event][server]
}

// fill replaces {player}, {server}, {line}… in the steps' text.
func fill(stages [][]uc.Step, vars map[string]string) [][]uc.Step {
	b, _ := json.Marshal(stages)
	var out [][]uc.Step
	json.Unmarshal(b, &out)
	for _, st := range out {
		for i := range st {
			for k, v := range st[i].Cfg {
				if s, ok := v.(string); ok && strings.Contains(s, "{") {
					for name, val := range vars {
						s = strings.ReplaceAll(s, "{"+name+"}", val)
					}
					st[i].Cfg[k] = s
				}
			}
		}
	}
	return out
}

// start runs an event's steps on a server and records it in the history.
func start(e *Event, server, source, cause, by string, vars map[string]string) (*RunRow, error) {
	if busy(e.ID, server) {
		return nil, fmt.Errorf("%s", uc.T("It is already running on that server.", "Ya se está ejecutando en ese servidor."))
	}
	if pending[e.ID] == nil {
		pending[e.ID] = map[string]bool{}
	}
	pending[e.ID][server] = true
	defer delete(pending[e.ID], server)
	who := by
	if who == "" {
		who = uc.T("Event", "Evento")
	}
	run, err := uc.RunWorkflow(server, e.Name, who, fill(e.Stages, vars), e.Limit, e.ID)
	now := time.Now().UnixMilli()
	row := &RunRow{Event: e.ID, Name: e.Name, Server: server, Cause: cause, By: by, At: now, Status: "running"}
	if source != server {
		row.Cause += " · " + serverName(source)
	}
	if err != nil {
		row.ID, row.Status, row.Error, row.End = newID("r"), "fail", err.Error(), now
	} else {
		row.ID = run.ID
		row.Run = run
		active[run.ID] = activeRun{event: e.ID, server: server}
	}
	if _, dberr := uc.Exec(`INSERT INTO runs (id, event, name, server, cause, by, at, end, status, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		row.ID, row.Event, row.Name, row.Server, row.Cause, row.By, row.At, row.End, row.Status, row.Error); dberr != nil {
		uc.Log("events: " + dberr.Error())
	}
	trim()
	if err != nil {
		uc.Notify(server, "error", uc.T("Event “"+e.Name+"” could not run", "El evento «"+e.Name+"» no se pudo ejecutar"), err.Error(), e.ID)
		return row, err
	}
	return row, nil
}

func runDone(tag string, run uc.Run) {
	a, ok := active[run.ID]
	delete(active, run.ID)
	b, _ := json.Marshal(run)
	end := run.End
	if end == 0 {
		end = time.Now().UnixMilli()
	}
	uc.Exec(`UPDATE runs SET status = ?, end = ?, error = ?, data = ? WHERE id = ?`, run.Status, end, run.Error, string(b), run.ID)
	if !ok || run.Status == "ok" || run.Status == "cancelled" || run.Status == "skipped" {
		return
	}
	e := find(tag)
	name := tag
	if e != nil {
		name = e.Name
	}
	msg := run.Error
	if msg == "" {
		msg = uc.T("A step failed. Open the history to see its output.", "Un paso falló. Abre el historial para ver su salida.")
	}
	uc.Notify(a.server, "error", uc.T("Event “"+name+"” failed", "El evento «"+name+"» falló"), msg, tag)
}

// trim keeps the last 1000 runs.
func trim() {
	uc.Exec(`DELETE FROM runs WHERE status != 'running' AND id NOT IN (SELECT id FROM runs ORDER BY at DESC LIMIT 1000)`)
}
