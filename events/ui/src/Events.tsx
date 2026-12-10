import { Button, Dropdown, Label, Spinner, Tooltip } from "@heroui/react";
import { IconArrowLeft, IconChevronRight, IconDots, IconPencil, IconPlayerPlay, IconPlayerStop, IconPlus, IconTemplate, IconTrash } from "@tabler/icons-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Confirm, RunSteps, statusText } from "./common";
import { can, ctx, t } from "./ctx";
import { Sel, StepEditor, Toggle, TriggerEditor, fieldCls } from "./Editors";
import { EASE, Graph, StatusIcon } from "./Graph";
import { TEMPLATES, allSteps, cooldownText, fmtWhen, kindLabel, missing, newStep, runDur, stepLabel, triggerText, varsOf, type Event, type Meta, type RunRow } from "./model";

/* ---------- Data ---------- */

function useData() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const [m, e] = await Promise.all([meta ? Promise.resolve(meta) : ctx.api.get<Meta>("/meta"), ctx.api.get<Event[]>("/events")]);
      setMeta(m);
      setEvents(e);
      setError("");
    } catch (e) {
      setError(ctx.messageOf(e));
    }
  }, [meta]);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [load]);
  return { meta, events, error, load, setEvents };
}

const body = (e: Event) => ({ name: e.name, on: e.on, trigger: e.trigger, sources: e.sources, target: e.target, stages: e.stages, cooldown: e.cooldown, limit: e.limit });

function serverText(e: Event, meta: Meta) {
  const name = (id: string) => meta.servers.find((s) => s.id === id)?.name ?? id;
  if (e.trigger.kind === "manual") return e.target ? name(e.target) : t("Any server", "Cualquier servidor");
  const src = e.sources.length === 0 ? t("All servers", "Todos los servidores") : e.sources.map(name).join(", ");
  return e.target ? `${src} → ${name(e.target)}` : src;
}

/* ---------- Run by hand ---------- */

function useRun(meta: Meta | null, reload: () => Promise<void>) {
  const [pick, setPick] = useState<Event | null>(null);
  const [server, setServer] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (e: Event, srv: string) => {
    setBusy(true);
    try {
      await ctx.api.post(`/events/${e.id}/run`, { server: srv });
      ctx.toast.success(t(`${e.name} is running`, `${e.name} se está ejecutando`));
      await reload();
      setPick(null);
    } catch (err) {
      ctx.toast.danger(t("It couldn't run", "No se pudo ejecutar"), ctx.messageOf(err));
    }
    setBusy(false);
  };
  const run = (e: Event) => {
    if (e.target) return void go(e, e.target);
    const first = meta?.servers.find((s) => s.canTarget && (e.sources.length === 0 || e.sources.includes(s.id)));
    setServer(first?.id ?? "");
    setPick(e);
  };
  const dialog = (
    <Confirm open={!!pick} title={t(`Run ${pick?.name ?? ""}`, `Ejecutar ${pick?.name ?? ""}`)} action={t("Run", "Ejecutar")} busy={busy} onClose={() => setPick(null)} onConfirm={() => pick && server && void go(pick, server)}>
      <label className="flex flex-col gap-1.5">
        <span className="text-xs">{t("On which server", "En qué servidor")}</span>
        <Sel value={server} onChange={setServer} className="w-full" options={(meta?.servers ?? []).filter((s) => s.canTarget).map((s) => [s.id, s.name] as [string, string])} />
      </label>
    </Confirm>
  );
  return { run, dialog, busy };
}

/* ---------- List ---------- */

function List({ data, onOpen, onNew }: { data: ReturnType<typeof useData>; onOpen: (id: string, edit?: boolean) => void; onNew: (i: number) => void }) {
  const { meta, events, error } = data;
  const runner = useRun(meta, data.load);
  const [del, setDel] = useState<Event | null>(null);
  const [busy, setBusy] = useState(false);
  const toggle = async (e: Event, on: boolean) => {
    data.setEvents((l) => l?.map((x) => (x.id === e.id ? { ...x, on } : x)) ?? l);
    try {
      await ctx.api.post(`/events/${e.id}/toggle`, { on });
      ctx.toast.success(on ? t(`${e.name} is on`, `${e.name} activado`) : t(`${e.name} is off`, `${e.name} desactivado`));
    } catch (err) {
      ctx.toast.danger(t("Couldn't change it", "No se pudo cambiar"), ctx.messageOf(err));
    }
    await data.load();
  };
  const templates = TEMPLATES();

  if (!events || !meta)
    return error ? (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-line px-6 py-10 text-center">
        <p className="text-[13.5px] text-danger">{error}</p>
        <Button size="sm" variant="secondary" onPress={() => void data.load()}>
          {t("Retry", "Reintentar")}
        </Button>
      </div>
    ) : (
      <div className="grid h-40 place-items-center">
        <Spinner size="sm" />
      </div>
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-[13px] text-muted">
          <span className="text-foreground tabular-nums">{events.filter((e) => e.on && e.trigger.kind !== "manual").length}</span> {t("listening", "escuchando")}
        </p>
        {can("create") && (
          <Dropdown>
            <Button size="sm" variant="primary" className="ml-auto">
              <IconPlus /> {t("New event", "Nuevo evento")}
            </Button>
            <Dropdown.Popover className="min-w-60">
              <Dropdown.Menu onAction={(k) => onNew(Number(k))}>
                {templates.map((tp, i) => (
                  <Dropdown.Item key={tp.name} id={String(i)} textValue={tp.name}>
                    <IconTemplate className="size-4 text-muted" />
                    <Label>{tp.name}</Label>
                  </Dropdown.Item>
                ))}
              </Dropdown.Menu>
            </Dropdown.Popover>
          </Dropdown>
        )}
      </div>

      {events.length === 0 ? (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
          <p className="text-[13.5px] font-medium">{t("No events yet", "Todavía no hay eventos")}</p>
          {can("create") && (
            <div className="flex flex-wrap justify-center gap-2">
              {templates.map((tp, i) => (
                <Button key={tp.name} size="sm" variant="secondary" onPress={() => onNew(i)}>
                  <IconTemplate /> {tp.name}
                </Button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-line bg-surface">
          <AnimatePresence initial={false}>
            {events.map((e) => {
              const r = e.last;
              const manual = e.trigger.kind === "manual";
              return (
                <motion.li
                  key={e.id}
                  layout
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: EASE }}
                  className="group grid grid-cols-[20px_minmax(0,1.5fr)_minmax(0,1fr)_150px_auto] items-center gap-5 border-b border-line px-5 py-4 last:border-b-0 hover:bg-[#141414]"
                >
                  <StatusIcon s={e.running ? "running" : r ? r.status : "pending"} size={16} />
                  <button onClick={() => onOpen(e.id)} className={`min-w-0 text-left ${e.on || manual ? "" : "opacity-55"}`}>
                    <span className="block truncate text-[13.5px] font-medium group-hover:underline">{e.name}</span>
                    <span className="block truncate text-xs text-subtle">{triggerText(e.trigger)}</span>
                  </button>
                  <span className="min-w-0 text-[13px]">
                    <span className="block text-xs text-subtle">{t("Servers", "Servidores")}</span>
                    <span className="block truncate">{serverText(e, meta)}</span>
                  </span>
                  <span className="text-[13px]">
                    <span className="block text-xs text-subtle">{t("Last", "Última")}</span>
                    <span className={`tabular-nums ${r && ["fail", "timeout"].includes(r.status) ? "text-danger" : e.running ? "text-warning" : ""}`}>{e.running ? t("Running", "En curso") : r ? fmtWhen(r.at) : t("Never", "Nunca")}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {can("run") && (
                      <Button size="sm" variant="ghost" isIconOnly aria-label={t(`Run ${e.name}`, `Ejecutar ${e.name}`)} isDisabled={!!e.running} onPress={() => runner.run(e)}>
                        <IconPlayerPlay />
                      </Button>
                    )}
                    {manual || !can("toggle") ? <span className="w-9" /> : <Toggle label={e.on ? t(`Turn off ${e.name}`, `Desactivar ${e.name}`) : t(`Turn on ${e.name}`, `Activar ${e.name}`)} on={e.on} onChange={(v) => void toggle(e, v)} />}
                    {(can("edit") || can("delete")) && (
                      <Dropdown>
                        <Button size="sm" variant="ghost" isIconOnly aria-label={t(`More options for ${e.name}`, `Más opciones de ${e.name}`)}>
                          <IconDots />
                        </Button>
                        <Dropdown.Popover className="min-w-44">
                          <Dropdown.Menu onAction={(k) => (k === "edit" ? onOpen(e.id, true) : setDel(e))} disabledKeys={[...(can("edit") ? [] : ["edit"]), ...(can("delete") ? [] : ["delete"])]}>
                            <Dropdown.Item id="edit" textValue={t("Edit", "Editar")}>
                              <IconPencil className="size-4 text-muted" />
                              <Label>{t("Edit", "Editar")}</Label>
                            </Dropdown.Item>
                            <Dropdown.Item id="delete" textValue={t("Delete", "Eliminar")} variant="danger">
                              <IconTrash className="size-4" />
                              <Label>{t("Delete", "Eliminar")}</Label>
                            </Dropdown.Item>
                          </Dropdown.Menu>
                        </Dropdown.Popover>
                      </Dropdown>
                    )}
                    <button aria-label={t(`Open ${e.name}`, `Abrir ${e.name}`)} onClick={() => onOpen(e.id)} className="grid size-7 place-items-center rounded-md text-subtle hover:text-foreground">
                      <IconChevronRight className="size-4" />
                    </button>
                  </span>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
      {runner.dialog}
      <Confirm
        open={!!del}
        danger
        busy={busy}
        title={t(`Delete ${del?.name ?? ""}?`, `¿Eliminar ${del?.name ?? ""}?`)}
        body={t("Its history is deleted too. This can't be undone.", "También se borra su historial. No se puede deshacer.")}
        action={t("Delete", "Eliminar")}
        onClose={() => setDel(null)}
        onConfirm={async () => {
          if (!del) return;
          setBusy(true);
          try {
            await ctx.api.del(`/events/${del.id}`);
            ctx.toast.success(t(`${del.name} deleted`, `${del.name} eliminado`));
            await data.load();
            setDel(null);
          } catch (err) {
            ctx.toast.danger(t("Couldn't delete it", "No se pudo eliminar"), ctx.messageOf(err));
          }
          setBusy(false);
        }}
      />
    </>
  );
}

/* ---------- Detail and editor ---------- */

const shape = (e: Event) => JSON.stringify(body(e));

function Detail({ data, ev, isNew, startEditing, onBack, onCreated }: { data: ReturnType<typeof useData>; ev: Event; isNew: boolean; startEditing: boolean; onBack: () => void; onCreated: (e: Event) => void }) {
  const meta = data.meta!;
  const canEdit = isNew ? can("create") : can("edit");
  const [editing, setEditing] = useState((isNew || startEditing) && canEdit);
  const [draft, setDraft] = useState<Event>(ev);
  const [sel, setSel] = useState<string | null>(isNew || startEditing ? "trigger" : null);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState<null | "delete" | "discard" | "cancel">(null);
  const [busy, setBusy] = useState(false);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [runId, setRunId] = useState<string>("");
  const [run, setRun] = useState<RunRow | null>(null);
  const runner = useRun(meta, data.load);
  const view = editing ? draft : ev;
  const dirty = editing && !isNew && shape(draft) !== shape(ev);

  // History of this event, if the user can see it.
  useEffect(() => {
    if (isNew || !can("history")) return;
    let live = true;
    const load = () =>
      ctx.api.get<RunRow[]>(`/runs?event=${encodeURIComponent(ev.id)}`).then(
        (r) => live && setRuns(r),
        () => {},
      );
    void load();
    const id = setInterval(load, 3000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [ev.id, isNew]);
  useEffect(() => {
    if (ev.running) setRunId(ev.running);
  }, [ev.running]);
  const shown = runId || runs[0]?.id || "";
  useEffect(() => {
    if (!shown || !can("history")) return setRun(null);
    let live = true;
    const load = () =>
      ctx.api.get<RunRow>(`/runs/${shown}`).then(
        (r) => live && setRun(r),
        () => {},
      );
    void load();
    const id = setInterval(() => run?.status === "running" || !run ? load() : undefined, 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [shown, run?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const step = allSteps(view).find((s) => s.id === sel);
  const steps = allSteps(draft);
  const firstMissing = steps.map((s) => missing(s)).find(Boolean);
  const blocker = !draft.name.trim()
    ? t("Give it a name", "Ponle un nombre")
    : draft.trigger.kind === "console_match" && !draft.trigger.text?.trim()
      ? t("Write the text to look for", "Escribe el texto a buscar")
      : steps.length === 0
        ? t("Add at least one step", "Agrega al menos un paso")
        : (firstMissing ?? null);

  const save = async () => {
    if (blocker) return;
    setSaving(true);
    try {
      if (isNew) {
        const e = await ctx.api.post<Event>("/events", body(draft));
        ctx.toast.success(t("Event created", "Evento creado"), triggerText(e.trigger));
        await data.load();
        onCreated(e);
      } else {
        const e = await ctx.api.put<Event>(`/events/${ev.id}`, body(draft));
        ctx.toast.success(t("Event saved", "Evento guardado"), triggerText(e.trigger));
        await data.load();
        setEditing(false);
        setSel(null);
      }
    } catch (err) {
      ctx.toast.danger(t("Couldn't save", "No se pudo guardar"), ctx.messageOf(err));
    }
    setSaving(false);
  };
  const stopEditing = () => {
    if (isNew) return onBack();
    setEditing(false);
    setDraft(ev);
    setSel(null);
  };
  const graphEv = !editing && run?.run?.stages?.length ? { ...view, stages: run.run.stages } : view;

  return (
    <>
      <div>
        <button onClick={() => (dirty ? setAsk("discard") : onBack())} className="mb-3 flex items-center gap-1.5 text-[13px] text-muted transition-colors hover:text-foreground">
          <IconArrowLeft className="size-4" /> {t("Events", "Eventos")}
        </button>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          {editing ? (
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={60} className={`${fieldCls} h-10 w-80 text-xl font-semibold`} aria-label={t("Event name", "Nombre del evento")} />
          ) : (
            <h2 className="text-xl font-semibold tracking-tight">{ev.name}</h2>
          )}
          {!editing && ev.trigger.kind !== "manual" && can("toggle") && (
            <Toggle
              label={ev.on ? t("Turn off", "Desactivar") : t("Turn on", "Activar")}
              on={ev.on}
              onChange={async (on) => {
                try {
                  await ctx.api.post(`/events/${ev.id}/toggle`, { on });
                  ctx.toast.success(on ? t("Listening", "Escuchando") : t("Turned off", "Desactivado"));
                  await data.load();
                } catch (err) {
                  ctx.toast.danger(t("Couldn't change it", "No se pudo cambiar"), ctx.messageOf(err));
                }
              }}
            >
              <span className={`text-[13px] ${ev.on ? "text-success" : "text-subtle"}`}>{ev.on ? t("Listening", "Escuchando") : t("Off", "Desactivado")}</span>
            </Toggle>
          )}
          <div className="ml-auto flex gap-2">
            {editing ? (
              <>
                <Button size="sm" variant="ghost" onPress={() => (dirty ? setAsk("discard") : stopEditing())}>
                  {t("Cancel", "Cancelar")}
                </Button>
                <Tooltip delay={200} isDisabled={!blocker}>
                  <span tabIndex={blocker ? 0 : -1}>
                    <Button size="sm" variant="primary" isDisabled={!!blocker || saving} onPress={() => void save()}>
                      {saving && <Spinner size="sm" color="current" />}
                      {isNew ? t("Create event", "Crear evento") : t("Save", "Guardar")}
                    </Button>
                  </span>
                  <Tooltip.Content className="text-xs">{blocker}</Tooltip.Content>
                </Tooltip>
              </>
            ) : (
              <>
                {can("delete") && (
                  <Button size="sm" variant="ghost" isIconOnly aria-label={t("Delete event", "Eliminar evento")} onPress={() => setAsk("delete")}>
                    <IconTrash />
                  </Button>
                )}
                {can("edit") && (
                  <Button size="sm" variant="secondary" onPress={() => (setDraft(ev), setEditing(true), setSel("trigger"))}>
                    <IconPencil /> {t("Edit", "Editar")}
                  </Button>
                )}
                {!can("run") ? null : ev.running ? (
                  <Button size="sm" variant="danger-soft" onPress={() => setAsk("cancel")}>
                    <IconPlayerStop /> {t("Stop run", "Detener ejecución")}
                  </Button>
                ) : (
                  <Button size="sm" variant="primary" onPress={() => runner.run(ev)}>
                    <IconPlayerPlay /> {t("Run now", "Ejecutar ahora")}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[13px] text-muted">
          <span>{triggerText(view.trigger)}</span>
          <span className="text-[#3a3a3a]">·</span>
          <span>{serverText(view, meta)}</span>
          {view.trigger.kind !== "manual" && (
            <>
              <span className="text-[#3a3a3a]">·</span>
              <span>
                {t("cooldown", "enfriamiento")} {cooldownText(view.cooldown)}
              </span>
            </>
          )}
        </p>
      </div>

      <Graph
        ev={graphEv}
        run={editing ? undefined : run?.run}
        editing={editing}
        types={meta.steps}
        selected={editing ? sel : null}
        onSelect={(x) => editing && setSel(x)}
        onInsertStage={(i, ty) => {
          const s = newStep(ty);
          setDraft((d) => ({ ...d, stages: [...d.stages.slice(0, i), [s], ...d.stages.slice(i)] }));
          setSel(s.id);
        }}
        onAddParallel={(si, ty) => {
          const s = newStep(ty);
          setDraft((d) => ({ ...d, stages: d.stages.map((st, j) => (j === si ? [...st, s] : st)) }));
          setSel(s.id);
        }}
        onRemove={(id) => {
          setDraft((d) => ({ ...d, stages: d.stages.map((st) => st.filter((s) => s.id !== id)).filter((st) => st.length > 0) }));
          if (sel === id) setSel("trigger");
        }}
      />

      <AnimatePresence mode="wait" initial={false}>
        {editing ? (
          <motion.section key={`ed-${sel}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2, ease: EASE }} className="rounded-xl border border-line bg-surface">
            <header className="flex h-12 items-center border-b border-line px-5 text-[13.5px] font-semibold">{sel === "trigger" ? t("When it runs", "Cuándo se ejecuta") : step ? `${t("Step", "Paso")}: ${stepLabel(step.type)}` : t("Pick a step", "Selecciona un paso")}</header>
            <div className="p-5">
              {sel === "trigger" && <TriggerEditor ev={draft} meta={meta} onChange={setDraft} />}
              {step && <StepEditor s={step} profiles={meta.profiles} vars={varsOf(draft.trigger.kind)} onChange={(s) => setDraft((d) => ({ ...d, stages: d.stages.map((st) => st.map((x) => (x.id === s.id ? s : x))) }))} />}
            </div>
          </motion.section>
        ) : can("history") && !isNew ? (
          <motion.div key="runs" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
            <section className="overflow-hidden rounded-xl border border-line bg-surface">
              <header className="flex h-11 items-center border-b border-line px-4 text-[13px] font-semibold">{t("Runs", "Ejecuciones")}</header>
              <ul className="max-h-[420px] overflow-y-auto p-1.5">
                {runs.map((r) => (
                  <li key={r.id}>
                    <button onClick={() => setRunId(r.id)} className={`relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[13px] ${r.id === shown ? "" : "hover:bg-[#161616]"}`}>
                      {r.id === shown && <motion.span layoutId="run-sel" className="absolute inset-0 rounded-md bg-[#1a1a1a]" transition={{ duration: 0.2, ease: EASE }} />}
                      <span className="relative">
                        <StatusIcon s={r.status} size={15} />
                      </span>
                      <span className="relative min-w-0 flex-1">
                        <span className="block truncate">{r.cause}</span>
                        <span className="block truncate text-xs text-subtle">
                          {meta.servers.find((s) => s.id === r.server)?.name ?? r.server} · {fmtWhen(r.at)}
                        </span>
                      </span>
                      <span className="relative text-xs text-subtle tabular-nums">{r.status === "running" ? "…" : runDur(r)}</span>
                    </button>
                  </li>
                ))}
                {runs.length === 0 && <li className="py-10 text-center text-[13px] text-subtle">{t("It hasn't fired yet", "Aún no se ha disparado")}</li>}
              </ul>
            </section>
            {run?.run ? (
              <section className="overflow-hidden rounded-xl border border-line bg-[#0c0c0c]">
                <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                  <StatusIcon s={run.status} size={18} />
                  <span className="text-[13.5px] font-semibold">{statusText(run.status)}</span>
                  <span className="text-xs text-subtle">
                    {run.cause} · {run.by || t("Event", "Evento")} · {fmtWhen(run.at)}
                    {runDur(run) && ` · ${runDur(run)}`}
                  </span>
                </header>
                {run.error && <div className="border-b border-line bg-[#1a0f0f] px-4 py-2.5 text-[13px] text-[#f0a8aa]">{run.error}</div>}
                <RunSteps run={run.run} />
              </section>
            ) : run ? (
              <div className="rounded-xl border border-line bg-[#0c0c0c] px-4 py-6 text-[13px]">
                <p className="text-danger">{statusText(run.status)}</p>
                {run.error && <p className="mt-1 text-muted">{run.error}</p>}
              </div>
            ) : (
              <div className="grid h-40 place-items-center rounded-xl border border-dashed border-line text-[13px] text-subtle">{t("It hasn't run yet", "Aún no se ha ejecutado")}</div>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {runner.dialog}
      <Confirm
        open={ask === "delete"}
        danger
        busy={busy}
        title={t(`Delete ${ev.name}?`, `¿Eliminar ${ev.name}?`)}
        body={t("Its history is deleted too. This can't be undone.", "También se borra su historial. No se puede deshacer.")}
        action={t("Delete", "Eliminar")}
        onClose={() => setAsk(null)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await ctx.api.del(`/events/${ev.id}`);
            ctx.toast.success(t(`${ev.name} deleted`, `${ev.name} eliminado`));
            await data.load();
            setAsk(null);
            onBack();
          } catch (err) {
            ctx.toast.danger(t("Couldn't delete it", "No se pudo eliminar"), ctx.messageOf(err));
          }
          setBusy(false);
        }}
      />
      <Confirm
        open={ask === "cancel"}
        danger
        busy={busy}
        title={t("Stop the run?", "¿Detener la ejecución?")}
        body={t("The running step is cut and the next ones don't run. What's done isn't undone.", "Se corta el paso que esté corriendo y los siguientes no se ejecutan. Lo que ya se hizo no se deshace.")}
        action={t("Stop", "Detener")}
        onClose={() => setAsk(null)}
        onConfirm={async () => {
          if (!ev.running) return setAsk(null);
          setBusy(true);
          try {
            await ctx.api.post(`/runs/${ev.running}/cancel`);
            ctx.toast.success(t("Run stopped", "Ejecución detenida"));
            await data.load();
          } catch (err) {
            ctx.toast.danger(t("Couldn't stop it", "No se pudo detener"), ctx.messageOf(err));
          }
          setBusy(false);
          setAsk(null);
        }}
      />
      <Confirm
        open={ask === "discard"}
        title={t("Discard changes?", "¿Descartar los cambios?")}
        body={t("What you changed in this event isn't saved.", "Lo que cambiaste en este evento no se guarda.")}
        action={t("Discard", "Descartar")}
        onClose={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          stopEditing();
        }}
      />
    </>
  );
}

type Open = { id: string; edit: boolean } | { draft: Event };

export function EventsPage() {
  const data = useData();
  const [open, setOpen] = useState<Open | null>(null);
  const ev = open && "id" in open ? data.events?.find((e) => e.id === open.id) : undefined;
  if (open && "draft" in open && data.meta)
    return <Detail key="new" data={data} ev={open.draft} isNew startEditing onBack={() => setOpen(null)} onCreated={(e) => setOpen({ id: e.id, edit: false })} />;
  if (open && "id" in open && ev && data.meta) return <Detail key={ev.id} data={data} ev={ev} isNew={false} startEditing={open.edit} onBack={() => setOpen(null)} onCreated={() => {}} />;
  return <List data={data} onOpen={(id, edit) => setOpen({ id, edit: !!edit })} onNew={(i) => setOpen({ draft: TEMPLATES()[i].make() })} />;
}

export { kindLabel };
