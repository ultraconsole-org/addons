import { Checkbox, Switch } from "@heroui/react";
import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { t } from "./ctx";
import { EASE } from "./Graph";
import { KIND_DEFAULT, KIND_GROUPS, conditions, kindLabel, profileLabel, stepLabel, varsOf, type Event, type Kind, type Meta, type Step } from "./model";

export const fieldCls =
  "h-9 rounded-md border border-line-strong bg-[#0f0f0f] px-2.5 text-[13px] text-foreground outline-none transition-[border-color,box-shadow] duration-150 [color-scheme:dark] placeholder:text-[#6b6a66] focus:border-accent focus:shadow-[0_0_0_3px_rgb(57_135_229/0.18)]";

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs text-muted">{label}</span>
      {children}
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </label>
  );
}

export function Sel({ value, onChange, options, className = "", groups }: { value: string; onChange: (v: string) => void; options?: [string, string][]; groups?: { label: string; options: [string, string][] }[]; className?: string }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${fieldCls} pr-8 ${className}`}>
      {options?.map(([v, l]) => (
        <option key={v} value={v} className="bg-[#141414]">
          {l}
        </option>
      ))}
      {groups?.map((g) => (
        <optgroup key={g.label} label={g.label} className="bg-[#141414]">
          {g.options.map(([v, l]) => (
            <option key={v} value={v} className="bg-[#141414]">
              {l}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function Toggle({ on, onChange, label, children, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: string; children?: ReactNode; disabled?: boolean }) {
  return (
    <Switch isSelected={on} onChange={onChange} aria-label={label} isDisabled={disabled}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        {children}
      </Switch.Content>
    </Switch>
  );
}

function Box({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <Checkbox isSelected={on} onChange={set} aria-label={label}>
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
      </Checkbox.Content>
    </Checkbox>
  );
}

const COOLDOWNS: [number, () => string][] = [
  [0, () => t("None", "Ninguno")],
  [30, () => "30 s"],
  [60, () => "1 min"],
  [300, () => "5 min"],
  [900, () => "15 min"],
  [1800, () => "30 min"],
  [3600, () => t("1 hour", "1 hora")],
  [21600, () => t("6 hours", "6 horas")],
  [86400, () => t("1 day", "1 día")],
];

/** When it fires, which servers it watches and where it runs. */
export function TriggerEditor({ ev, meta, onChange }: { ev: Event; meta: Meta; onChange: (e: Event) => void }) {
  const tr = ev.trigger;
  const targets = meta.servers.filter((s) => s.canTarget);
  const all = ev.sources.length === 0;
  const setKind = (k: Kind) => onChange({ ...ev, trigger: KIND_DEFAULT[k] ? { ...KIND_DEFAULT[k]! } : { kind: k } });
  const toggleSource = (id: string, v: boolean) => {
    const cur = all ? meta.servers.map((s) => s.id) : ev.sources;
    const next = v ? [...new Set([...cur, id])] : cur.filter((x) => x !== id);
    if (next.length === 0) return;
    onChange({ ...ev, sources: next.length === meta.servers.length ? [] : next });
  };
  const manual = tr.kind === "manual";
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <Row label={t("When", "Cuando")}>
          <Sel value={tr.kind} onChange={(v) => setKind(v as Kind)} className="w-64" groups={KIND_GROUPS().map((g) => ({ label: g.label, options: g.kinds.filter((k) => meta.kinds.includes(k)).map((k) => [k, kindLabel(k)] as [string, string]) }))} />
        </Row>
        <AnimatePresence mode="popLayout" initial={false}>
          {(tr.kind === "players_above" || tr.kind === "tps_low" || tr.kind === "cpu_high" || tr.kind === "ram_high") && (
            <motion.span key={tr.kind} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: EASE }} className="flex items-center gap-2">
              <input
                type="number"
                aria-label={t("Limit", "Límite")}
                value={tr.value ?? 0}
                min={tr.kind === "players_above" ? 0 : 1}
                max={tr.kind === "tps_low" ? 20 : tr.kind === "players_above" ? 10000 : 100}
                step={tr.kind === "tps_low" ? 0.5 : 1}
                onChange={(e) => onChange({ ...ev, trigger: { ...tr, value: Number(e.target.value) } })}
                className={`${fieldCls} w-24 tabular-nums`}
              />
              <span className="text-[13px] text-subtle">{tr.kind === "players_above" ? t("players", "jugadores") : tr.kind === "tps_low" ? "TPS" : "%"}</span>
            </motion.span>
          )}
          {tr.kind === "console_match" && (
            <motion.span key="text" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: EASE }}>
              <input
                value={tr.text ?? ""}
                maxLength={200}
                spellCheck={false}
                aria-label={t("Text to look for", "Texto a buscar")}
                placeholder={t("Text in the line, e.g. OutOfMemoryError", "Texto de la línea, p. ej. OutOfMemoryError")}
                onChange={(e) => onChange({ ...ev, trigger: { ...tr, text: e.target.value } })}
                className={`${fieldCls} w-80 font-mono`}
              />
            </motion.span>
          )}
        </AnimatePresence>
      </div>

      {!manual && (
        <Row label={t("On these servers", "En estos servidores")}>
          <div className="flex flex-wrap gap-x-5 gap-y-2.5 pt-0.5">
            <label className="flex cursor-pointer items-center gap-2 text-[13px]">
              <Box on={all} set={(v) => v && onChange({ ...ev, sources: [] })} label={t("All servers", "Todos los servidores")} />
              {t("All, including new ones", "Todos, también los nuevos")}
            </label>
            {meta.servers.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-2 text-[13px]">
                <Box on={all || ev.sources.includes(s.id)} set={(v) => toggleSource(s.id, v)} label={s.name} />
                {s.name}
              </label>
            ))}
          </div>
        </Row>
      )}

      <div className="flex flex-wrap items-end gap-4">
        <Row label={t("Run the steps on", "Ejecutar los pasos en")}>
          <Sel
            value={ev.target}
            onChange={(v) => onChange({ ...ev, target: v })}
            className="w-64"
            options={[...(manual ? [] : [["", t("The server that fired it", "El servidor que lo disparó")] as [string, string]]), ...(manual ? [["", t("Pick when running", "Elegir al ejecutar")] as [string, string]] : []), ...targets.map((s) => [s.id, s.name] as [string, string])]}
          />
        </Row>
        {!manual && (
          <Row label={t("Cooldown", "Enfriamiento")}>
            <Sel value={String(ev.cooldown)} onChange={(v) => onChange({ ...ev, cooldown: Number(v) })} className="w-40" options={[...COOLDOWNS.map(([s, l]) => [String(s), l()] as [string, string]), ...(COOLDOWNS.some(([s]) => s === ev.cooldown) ? [] : [[String(ev.cooldown), `${ev.cooldown} s`] as [string, string]])]} />
          </Row>
        )}
        <Row label={t("Time limit per run", "Límite por ejecución")}>
          <span className="flex items-center gap-2">
            <input type="number" min={0} max={1440} value={ev.limit} onChange={(e) => onChange({ ...ev, limit: Math.max(0, Math.min(1440, Number(e.target.value) || 0)) })} className={`${fieldCls} w-24 tabular-nums`} />
            <span className="text-[13px] text-subtle">{ev.limit ? "min" : t("min · 0 uses the panel's", "min · 0 usa el del panel")}</span>
          </span>
        </Row>
      </div>
      {!manual && <p className="text-xs text-subtle">{t("It doesn't fire again on a server while it is still running there, nor during the cooldown.", "No se vuelve a disparar en un servidor mientras siga corriendo ahí, ni durante el enfriamiento.")}</p>}
    </div>
  );
}

export function StepEditor({ s, onChange, profiles, vars }: { s: Step; onChange: (s: Step) => void; profiles: [string, string][]; vars: string[] }) {
  const set = (k: string, v: string | number | boolean) => onChange({ ...s, cfg: { ...s.cfg, [k]: v } });
  const c = s.cfg;
  const takesText = s.type === "message" || s.type === "command" || s.type === "webhook";
  return (
    <div className="flex flex-col gap-4">
      <Row label={t("Step name", "Nombre del paso")}>
        <input value={s.name} onChange={(e) => onChange({ ...s, name: e.target.value })} maxLength={60} className={`${fieldCls} w-72`} />
      </Row>
      {s.type === "message" && (
        <Row label={t("Message (say)", "Mensaje (say)")}>
          <input value={String(c.text ?? "")} onChange={(e) => set("text", e.target.value)} placeholder={t("Welcome, {player}!", "¡Bienvenido, {player}!")} className={`${fieldCls} w-full max-w-xl`} />
        </Row>
      )}
      {s.type === "command" && (
        <>
          <Row label={t("Commands, one per line", "Comandos, uno por línea")}>
            <textarea value={String(c.cmd ?? "")} onChange={(e) => set("cmd", e.target.value)} rows={4} spellCheck={false} placeholder="save-all" className={`${fieldCls} h-auto w-full max-w-xl py-2 font-mono leading-relaxed`} />
          </Row>
          <div className="flex flex-wrap items-end gap-3">
            <Row label={t("Wait for this text in the console (optional)", "Esperar este texto en la consola (opcional)")}>
              <input value={String(c.expect ?? "")} onChange={(e) => set("expect", e.target.value)} placeholder="Task started" spellCheck={false} className={`${fieldCls} w-80 font-mono`} />
            </Row>
            <Row label={t("Fail if it doesn't show up in", "Fallar si no aparece en")}>
              <span className="flex items-center gap-2">
                <input type="number" min={1} disabled={!String(c.expect ?? "").trim()} value={Number(c.timeout ?? 60)} onChange={(e) => set("timeout", Math.max(1, Number(e.target.value) || 1))} className={`${fieldCls} w-24 tabular-nums disabled:opacity-40`} />
                <span className="text-[13px] text-subtle">{t("seconds", "segundos")}</span>
              </span>
            </Row>
          </div>
        </>
      )}
      {s.type === "wait" && (
        <div className="flex items-end gap-3">
          <Row label={t("Wait", "Esperar")}>
            <input type="number" min={1} value={Number(c.amount)} onChange={(e) => set("amount", Math.max(1, Number(e.target.value) || 1))} className={`${fieldCls} w-24 tabular-nums`} />
          </Row>
          <Sel value={String(c.unit)} onChange={(v) => set("unit", v)} options={[["s", t("seconds", "segundos")], ["min", t("minutes", "minutos")], ["h", t("hours", "horas")]]} className="w-32" />
        </div>
      )}
      {s.type === "backup" && (
        <Row label={t("Backup profile", "Perfil de respaldo")}>
          <Sel value={String(c.profile)} onChange={(v) => set("profile", v)} options={profiles.map(([k, l]) => [k, profileLabel(k, l)] as [string, string])} className="w-72" />
        </Row>
      )}
      {s.type === "condition" && (
        <div className="flex flex-wrap gap-3">
          <Row label={t("Condition", "Condición")}>
            <Sel value={String(c.when)} onChange={(v) => set("when", v)} options={conditions()} className="w-64" />
          </Row>
          <Row label={t("If it isn't met", "Si no se cumple")}>
            <Sel value={String(c.otherwise)} onChange={(v) => set("otherwise", v)} options={[["skip", t("Skip the rest", "Omitir el resto")], ["skip-next-3", t("Skip the next 3", "Omitir los 3 siguientes")], ["fail", t("Mark as failed", "Marcar como fallido")]]} className="w-56" />
          </Row>
        </div>
      )}
      {s.type === "webhook" && (
        <>
          <Row label={t("Webhook URL", "URL del webhook")}>
            <input value={String(c.url ?? "")} onChange={(e) => set("url", e.target.value)} placeholder="https://discord.com/api/webhooks/…" spellCheck={false} className={`${fieldCls} w-full max-w-xl font-mono`} />
          </Row>
          <Row label={t("Message", "Mensaje")}>
            <input value={String(c.text ?? "")} onChange={(e) => set("text", e.target.value)} placeholder={t("{server} crashed", "{server} se cayó")} className={`${fieldCls} w-full max-w-xl`} />
          </Row>
        </>
      )}
      {s.type === "restart" && (
        <Toggle on={!!c.waitOnline} onChange={(v) => set("waitOnline", v)}>
          <span className="text-[13px]">{t("Wait until it's back online", "Esperar a que vuelva a estar en línea")}</span>
        </Toggle>
      )}
      {(s.type === "save" || s.type === "stop" || s.type === "start") && <p className="text-[13px] text-subtle">{t(`${stepLabel(s.type)} has no extra options.`, `${stepLabel(s.type)} no tiene opciones extra.`)}</p>}
      {takesText && (
        <p className="text-xs text-subtle">
          {t("You can use", "Puedes usar")} {vars.map((v, i) => (
            <span key={v}>
              {i > 0 && ", "}
              <code className="font-mono text-muted">{v}</code>
            </span>
          ))}
          .
        </p>
      )}
    </div>
  );
}

export const kindVars = varsOf;
