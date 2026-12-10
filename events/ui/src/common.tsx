import { AlertDialog, Button, Spinner } from "@heroui/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { t } from "./ctx";
import { EASE, StatusIcon } from "./Graph";
import { stepDur, stepLabel, type Run } from "./model";
import { IconChevronRight } from "@tabler/icons-react";

export function Confirm({ open, title, body, action, danger, busy, onConfirm, onClose, children }: { open: boolean; title: string; body?: string; action: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void; children?: React.ReactNode }) {
  return (
    <AlertDialog.Backdrop isOpen={open} onOpenChange={(v) => !v && onClose()}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[420px]">
          <AlertDialog.Header>
            {danger && <AlertDialog.Icon status="danger" />}
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body className="flex flex-col gap-4 text-sm text-muted">
            {body && <p>{body}</p>}
            {children}
          </AlertDialog.Body>
          <AlertDialog.Footer>
            <Button variant="secondary" onPress={onClose}>
              {t("Cancel", "Cancelar")}
            </Button>
            <Button variant={danger ? "danger" : "primary"} isDisabled={busy} onPress={onConfirm}>
              {busy && <Spinner size="sm" color="current" />}
              {action}
            </Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

const errLine = /^(Error|Cortado|Cancelado|Interrumpido|Cut|Cancelled|Interrupted)/;

/** Steps of a run with their output. */
export function RunSteps({ run }: { run: Run }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const auto = (id: string) => ["running", "fail"].includes(run.steps[id]?.status ?? "");
  const isOpen = (id: string) => (auto(id) ? !open.has(id) : open.has(id));
  const toggle = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <ul>
      {(run.stages ?? [])
        .flatMap((stage, si) => stage.map((s, k) => ({ s, label: stage.length > 1 ? `${si + 1}${String.fromCharCode(97 + k)}` : `${si + 1}` })))
        .map(({ s, label }) => {
          const sr = run.steps[s.id] ?? { status: "pending", logs: [] };
          const o = isOpen(s.id);
          return (
            <li key={s.id} className="border-b border-line last:border-b-0">
              <button onClick={() => toggle(s.id)} disabled={!sr.logs.length} className="flex h-11 w-full items-center gap-3 px-4 text-left text-[13px] hover:bg-[#131313] disabled:hover:bg-transparent">
                <motion.span animate={{ rotate: o ? 90 : 0 }} transition={{ duration: 0.15 }} className={sr.logs.length ? "text-subtle" : "text-transparent"}>
                  <IconChevronRight className="size-3.5" />
                </motion.span>
                <StatusIcon s={sr.status} size={14} />
                <span className="w-5 text-xs text-[#55554f] tabular-nums">{label}</span>
                <span className={sr.status === "skipped" ? "text-subtle" : ""}>{s.name}</span>
                <span className="text-xs text-[#55554f]">{stepLabel(s.type)}</span>
                <span className="ms-auto text-xs text-subtle tabular-nums">{sr.status === "skipped" ? t("skipped", "omitido") : stepDur(sr)}</span>
              </button>
              <AnimatePresence initial={false}>
                {o && sr.logs.length > 0 && (
                  <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.2, ease: EASE }} className="overflow-hidden">
                    <div className="mx-4 mb-3 max-h-80 overflow-y-auto rounded-md bg-[#080808] py-2 font-mono text-[12px] leading-[1.7]">
                      {sr.logs.map((l, j) => (
                        <div key={j} className={`flex gap-3 px-3 ${errLine.test(l) ? "text-[#f0a8aa]" : "text-[#cfcfcf]"}`}>
                          <span className="w-5 shrink-0 text-right text-[#3f3f3c] select-none">{j + 1}</span>
                          <span className="break-all whitespace-pre-wrap">{l}</span>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
    </ul>
  );
}

export const statusText = (s: string) =>
  ({
    running: t("Running", "En curso"),
    ok: t("Done", "Completado"),
    fail: t("Failed", "Falló"),
    timeout: t("Timed out", "Se cortó por tiempo"),
    cancelled: t("Cancelled", "Cancelado"),
    skipped: t("Didn't run", "No corrió"),
  })[s] ?? s;
