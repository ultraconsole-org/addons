import { Button, Spinner } from "@heroui/react";
import { IconPlayerStop } from "@tabler/icons-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Confirm, RunSteps, statusText } from "./common";
import { can, ctx, t } from "./ctx";
import { Sel } from "./Editors";
import { EASE, StatusIcon } from "./Graph";
import { fmtWhen, runDur, type Meta, type RunRow } from "./model";

/** Every run of every event, newest first. */
export function HistoryPage() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [error, setError] = useState("");
  const [event, setEvent] = useState("");
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState("");
  const [run, setRun] = useState<RunRow | null>(null);
  const [stopping, setStopping] = useState(false);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const [r, m] = await Promise.all([ctx.api.get<RunRow[]>("/runs"), can("view") ? ctx.api.get<Meta>("/meta").catch(() => null) : Promise.resolve(null)]);
        if (!live) return;
        setRuns(r);
        if (m) setMeta(m);
        setError("");
      } catch (e) {
        if (live) setError(ctx.messageOf(e));
      }
    };
    void load();
    const id = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);

  const shown = sel || runs?.[0]?.id || "";
  useEffect(() => {
    if (!shown) return setRun(null);
    let live = true;
    const load = () =>
      ctx.api.get<RunRow>(`/runs/${shown}`).then(
        (r) => live && setRun(r),
        () => {},
      );
    void load();
    const id = setInterval(() => (run?.status === "running" || !run ? load() : undefined), 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [shown, run?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const names = useMemo(() => {
    const m = new Map<string, string>();
    runs?.forEach((r) => m.set(r.event, r.name));
    return [...m.entries()];
  }, [runs]);
  const list = (runs ?? []).filter((r) => (!event || r.event === event) && (!status || r.status === status || (status === "fail" && r.status === "timeout")));
  const server = (id: string) => meta?.servers.find((s) => s.id === id)?.name ?? id;

  if (!runs)
    return error ? (
      <p className="rounded-xl border border-line px-6 py-10 text-center text-[13.5px] text-danger">{error}</p>
    ) : (
      <div className="grid h-40 place-items-center">
        <Spinner size="sm" />
      </div>
    );

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Sel value={event} onChange={setEvent} className="w-56" options={[["", t("All events", "Todos los eventos")], ...names]} />
        <Sel
          value={status}
          onChange={setStatus}
          className="w-44"
          options={[
            ["", t("Any result", "Cualquier resultado")],
            ["running", t("Running", "En curso")],
            ["ok", t("Done", "Completado")],
            ["fail", t("Failed", "Falló")],
            ["cancelled", t("Cancelled", "Cancelado")],
          ]}
        />
        <p className="ml-auto text-xs text-subtle">{t("Keeps the last 1000 runs.", "Guarda las últimas 1000 ejecuciones.")}</p>
      </div>

      {runs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center text-[13.5px] text-muted">{t("No event has fired yet.", "Ningún evento se ha disparado todavía.")}</div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <section className="overflow-hidden rounded-xl border border-line bg-surface">
            <ul className="max-h-[640px] overflow-y-auto p-1.5">
              {list.map((r) => (
                <li key={r.id}>
                  <button onClick={() => setSel(r.id)} className={`relative flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-[13px] ${r.id === shown ? "" : "hover:bg-[#161616]"}`}>
                    {r.id === shown && <motion.span layoutId="hist-sel" className="absolute inset-0 rounded-md bg-[#1a1a1a]" transition={{ duration: 0.2, ease: EASE }} />}
                    <span className="relative">
                      <StatusIcon s={r.status} size={15} />
                    </span>
                    <span className="relative min-w-0 flex-1">
                      <span className="block truncate font-medium">{r.name}</span>
                      <span className="block truncate text-xs text-subtle">
                        {r.cause} · {server(r.server)}
                      </span>
                    </span>
                    <span className="relative text-right text-xs text-subtle tabular-nums">
                      <span className="block">{fmtWhen(r.at)}</span>
                      <span className="block">{r.status === "running" ? "…" : runDur(r)}</span>
                    </span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="py-10 text-center text-[13px] text-subtle">{t("Nothing matches the filters.", "Nada coincide con los filtros.")}</li>}
            </ul>
          </section>

          {run ? (
            <section className="overflow-hidden rounded-xl border border-line bg-[#0c0c0c]">
              <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
                <StatusIcon s={run.status} size={18} />
                <span className="text-[13.5px] font-semibold">{run.name}</span>
                <span className="text-xs text-subtle">
                  {statusText(run.status)} · {server(run.server)} · {fmtWhen(run.at)}
                  {runDur(run) && ` · ${runDur(run)}`}
                </span>
                {run.status === "running" && can("run") && (
                  <Button size="sm" variant="danger-soft" className="ml-auto" onPress={() => setAsk(true)}>
                    <IconPlayerStop /> {t("Stop", "Detener")}
                  </Button>
                )}
              </header>
              <div className="border-b border-line px-4 py-2.5 text-[13px] text-muted">
                {run.cause}
                {run.by && ` · ${run.by}`}
              </div>
              {run.error && <div className="border-b border-line bg-[#1a0f0f] px-4 py-2.5 text-[13px] text-[#f0a8aa]">{run.error}</div>}
              {run.run ? <RunSteps run={run.run} /> : <p className="px-4 py-6 text-[13px] text-subtle">{t("No step ran.", "No se ejecutó ningún paso.")}</p>}
            </section>
          ) : (
            <div className="grid h-40 place-items-center rounded-xl border border-dashed border-line">
              <Spinner size="sm" />
            </div>
          )}
        </div>
      )}

      <Confirm
        open={ask}
        danger
        busy={stopping}
        title={t("Stop the run?", "¿Detener la ejecución?")}
        body={t("The running step is cut and the next ones don't run. What's done isn't undone.", "Se corta el paso que esté corriendo y los siguientes no se ejecutan. Lo que ya se hizo no se deshace.")}
        action={t("Stop", "Detener")}
        onClose={() => setAsk(false)}
        onConfirm={async () => {
          if (!run) return;
          setStopping(true);
          try {
            await ctx.api.post(`/runs/${run.id}/cancel`);
            ctx.toast.success(t("Run stopped", "Ejecución detenida"));
          } catch (e) {
            ctx.toast.danger(t("Couldn't stop it", "No se pudo detener"), ctx.messageOf(e));
          }
          setStopping(false);
          setAsk(false);
        }}
      />
    </>
  );
}
