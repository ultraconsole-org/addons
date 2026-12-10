import { locale, t } from "./ctx";

export type StepType = "message" | "command" | "wait" | "save" | "backup" | "restart" | "stop" | "start" | "condition" | "webhook";
export type Cfg = Record<string, string | number | boolean>;
export type Step = { id: string; type: StepType; name: string; cfg: Cfg };

export type Kind =
  | "server_start"
  | "server_stop"
  | "server_crash"
  | "player_join"
  | "player_leave"
  | "server_full"
  | "server_empty"
  | "players_above"
  | "tps_low"
  | "cpu_high"
  | "ram_high"
  | "console_match"
  | "manual";
export type Trigger = { kind: Kind; value?: number; text?: string };

export type StepStatus = "pending" | "running" | "ok" | "fail" | "skipped";
export type RunStatus = "running" | "ok" | "fail" | "timeout" | "cancelled" | "skipped";
export type StepRun = { status: StepStatus; logs: string[]; start?: number; end?: number };
export type Run = { id: string; at: number; end?: number; by: string; status: RunStatus; error?: string; limit: number; stages: Step[][]; steps: Record<string, StepRun> };

export type RunRow = { id: string; event: string; name: string; server: string; cause: string; by: string; at: number; end?: number; status: RunStatus; error?: string; run?: Run };

export type Event = {
  id: string;
  name: string;
  on: boolean;
  trigger: Trigger;
  sources: string[];
  target: string;
  stages: Step[][];
  cooldown: number;
  limit: number;
  by?: string;
  created?: number;
  updated?: number;
  last?: RunRow;
  running?: string;
  fires?: number;
};

export type Srv = { id: string; name: string; kind: string; canTarget: boolean };
export type Meta = { lang: string; perms: string[]; owner: boolean; servers: Srv[]; kinds: Kind[]; steps: StepType[]; profiles: [string, string][] };

export const allSteps = (e: { stages: Step[][] }) => e.stages.flat();

/* ---- Triggers ---- */

export const KIND_GROUPS: () => { label: string; kinds: Kind[] }[] = () => [
  { label: t("Server", "Servidor"), kinds: ["server_start", "server_stop", "server_crash"] },
  { label: t("Players", "Jugadores"), kinds: ["player_join", "player_leave", "server_full", "server_empty", "players_above"] },
  { label: t("Performance", "Rendimiento"), kinds: ["tps_low", "cpu_high", "ram_high"] },
  { label: t("Console", "Consola"), kinds: ["console_match"] },
  { label: t("Other", "Otro"), kinds: ["manual"] },
];

export const kindLabel = (k: Kind): string =>
  ({
    server_start: t("Server starts", "El servidor inicia"),
    server_stop: t("Server stops", "El servidor se detiene"),
    server_crash: t("Server crashes", "El servidor se cae"),
    player_join: t("A player joins", "Entra un jugador"),
    player_leave: t("A player leaves", "Sale un jugador"),
    server_full: t("Server is full", "El servidor se llena"),
    server_empty: t("Server is empty", "El servidor queda vacío"),
    players_above: t("Players go above", "Los jugadores pasan de"),
    tps_low: t("TPS drops below", "El TPS baja de"),
    cpu_high: t("CPU goes above", "El CPU pasa de"),
    ram_high: t("RAM goes above", "La RAM pasa de"),
    console_match: t("Console prints", "La consola escribe"),
    manual: t("Only by hand", "Solo a mano"),
  })[k];

export const KIND_DEFAULT: Partial<Record<Kind, Trigger>> = {
  players_above: { kind: "players_above", value: 20 },
  tps_low: { kind: "tps_low", value: 15 },
  cpu_high: { kind: "cpu_high", value: 90 },
  ram_high: { kind: "ram_high", value: 90 },
  console_match: { kind: "console_match", text: "" },
};

export function triggerText(tr: Trigger): string {
  switch (tr.kind) {
    case "players_above":
      return `${kindLabel(tr.kind)} ${tr.value}`;
    case "tps_low":
      return `${kindLabel(tr.kind)} ${tr.value}`;
    case "cpu_high":
    case "ram_high":
      return `${kindLabel(tr.kind)} ${tr.value} %`;
    case "console_match":
      return `${kindLabel(tr.kind)} “${tr.text}”`;
    default:
      return kindLabel(tr.kind);
  }
}

/** Placeholders the steps can use, by trigger. */
export function varsOf(k: Kind): string[] {
  const base = ["{server}", "{players}", "{max}", "{tps}"];
  if (k === "player_join" || k === "player_leave") return ["{player}", ...base];
  if (k === "console_match") return ["{line}", ...base];
  if (k === "manual") return ["{server}"];
  return base;
}

/* ---- Time ---- */

export function fmtWhen(ms: number): string {
  const day = (x: number) => new Date(x).toDateString();
  const time = new Date(ms).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit", hour12: false });
  if (day(ms) === day(Date.now())) return `${t("Today", "Hoy")} ${time}`;
  if (day(ms) === day(Date.now() - 86_400_000)) return `${t("Yesterday", "Ayer")} ${time}`;
  return `${new Date(ms).toLocaleDateString(locale(), { day: "numeric", month: "short" })} ${time}`;
}

export function durText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${s % 60} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}
export const stepDur = (r?: StepRun) => (r?.start && r.end ? durText(r.end - r.start) : undefined);
export const runDur = (r: { at: number; end?: number }) => (r.end ? durText(r.end - r.at) : undefined);

export function cooldownText(s: number): string {
  if (!s) return t("no cooldown", "sin enfriamiento");
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  return `${Math.round(s / 360) / 10} h`;
}

/* ---- Steps ---- */

export const STEP_COLOR: Record<StepType, string> = {
  message: "#f2b72c",
  command: "#b48ef2",
  wait: "#7d7c76",
  save: "#5fd1a8",
  backup: "#199e70",
  restart: "#3987e5",
  stop: "#e5484d",
  start: "#199e70",
  condition: "#8eb8f2",
  webhook: "#d95926",
};

export const STEP_DEFAULTS: Record<StepType, Cfg> = {
  message: { text: "" },
  command: { cmd: "", expect: "", timeout: 60 },
  wait: { amount: 1, unit: "min" },
  save: {},
  backup: { profile: "worlds" },
  restart: { waitOnline: true },
  stop: {},
  start: {},
  condition: { when: "players", otherwise: "skip" },
  webhook: { url: "", text: "" },
};

export const stepLabel = (s: StepType) =>
  ({
    message: t("Message", "Mensaje"),
    command: t("Command", "Comando"),
    wait: t("Wait", "Esperar"),
    save: t("Save world", "Guardar mundo"),
    backup: t("Backup", "Respaldo"),
    restart: t("Restart", "Reiniciar"),
    stop: t("Stop", "Detener"),
    start: t("Start", "Iniciar"),
    condition: t("Condition", "Condición"),
    webhook: t("Webhook", "Webhook"),
  })[s];

export const conditions = (): [string, string][] => [
  ["players", t("If players are online", "Si hay jugadores conectados")],
  ["noplayers", t("If nobody is online", "Si no hay nadie conectado")],
  ["tps", t("If TPS is below 18", "Si el TPS es menor a 18")],
  ["online", t("If the server is online", "Si el servidor está en línea")],
];

export const profileLabel = (p: string, fallback: string) =>
  ({ worlds: t("Worlds only", "Solo mundos"), config: t("Config only", "Solo configuración"), all: t("Whole server", "Todo el servidor"), plan: t("Like the automatic backup", "Como el respaldo automático") })[p] ?? fallback;

export function stepDetail(s: Step): string {
  const c = s.cfg;
  switch (s.type) {
    case "message":
      return c.text ? `say ${c.text}` : "";
    case "command":
      return c.expect ? `${String(c.cmd).split("\n")[0]} → “${c.expect}”` : String(c.cmd ?? "").split("\n")[0];
    case "wait":
      return `${c.amount} ${c.unit === "s" ? "s" : c.unit === "min" ? "min" : "h"}`;
    case "backup":
      return profileLabel(String(c.profile), String(c.profile));
    case "condition":
      return conditions().find(([k]) => k === c.when)?.[1] ?? "";
    case "webhook":
      return String(c.text ?? "");
    case "restart":
      return c.waitOnline ? t("Waits until online", "Espera a que esté en línea") : t("Doesn't wait", "Sin esperar");
    case "save":
      return "save-all flush";
    case "stop":
      return t("Waits until it stops", "Espera a que se apague");
    case "start":
      return t("Waits until online", "Espera a que esté en línea");
  }
}

let sid = 1;
const uid = () => `s${Date.now().toString(36)}${(sid++).toString(36)}`;
export const newStep = (type: StepType): Step => ({ id: uid(), type, name: stepLabel(type), cfg: { ...STEP_DEFAULTS[type] } });
const S = (type: StepType, name: string, cfg: Cfg = {}): Step => ({ id: uid(), type, name, cfg: { ...STEP_DEFAULTS[type], ...cfg } });

/** What's missing before it can be saved, in plain words. */
export function missing(s: Step): string | null {
  const c = s.cfg;
  if (s.type === "message" && !String(c.text ?? "").trim()) return t(`Write the message of “${s.name}”`, `Escribe el mensaje de «${s.name}»`);
  if (s.type === "command" && !String(c.cmd ?? "").trim()) return t(`Write the command of “${s.name}”`, `Escribe el comando de «${s.name}»`);
  if (s.type === "webhook" && !/^https?:\/\/\S+/.test(String(c.url ?? "").trim())) return t(`Add the URL of “${s.name}”`, `Pon la URL de «${s.name}»`);
  if (s.type === "webhook" && !String(c.text ?? "").trim()) return t(`Write the message of “${s.name}”`, `Escribe el mensaje de «${s.name}»`);
  return null;
}

export const blank = (): Event => ({ id: "", name: t("New event", "Nuevo evento"), on: true, trigger: { kind: "server_crash" }, sources: [], target: "", stages: [], cooldown: 60, limit: 0 });

export const TEMPLATES = (): { name: string; make: () => Event }[] => [
  {
    name: t("Restart after a crash", "Reiniciar tras una caída"),
    make: () => ({ ...blank(), name: t("Restart after a crash", "Reiniciar tras una caída"), trigger: { kind: "server_crash" }, cooldown: 300, stages: [[S("wait", t("Wait", "Esperar"), { amount: 10, unit: "s" })], [S("start", t("Start", "Iniciar"))], [S("webhook", t("Notify Discord", "Avisar a Discord"), { text: t("{server} crashed and was restarted", "{server} se cayó y se reinició") })]] }),
  },
  {
    name: t("Welcome players", "Dar la bienvenida"),
    make: () => ({ ...blank(), name: t("Welcome players", "Dar la bienvenida"), trigger: { kind: "player_join" }, cooldown: 0, stages: [[S("message", t("Welcome", "Bienvenida"), { text: t("Welcome, {player}!", "¡Bienvenido, {player}!") })]] }),
  },
  {
    name: t("Save when TPS drops", "Guardar si baja el TPS"),
    make: () => ({ ...blank(), name: t("Save when TPS drops", "Guardar si baja el TPS"), trigger: { kind: "tps_low", value: 15 }, cooldown: 600, stages: [[S("save", t("Save world", "Guardar mundo")), S("message", t("Warning", "Aviso"), { text: t("The server is lagging, saving the world", "El servidor va lento, guardando el mundo") })]] }),
  },
  {
    name: t("Backup when it empties", "Respaldo al quedar vacío"),
    make: () => ({ ...blank(), name: t("Backup when it empties", "Respaldo al quedar vacío"), trigger: { kind: "server_empty" }, cooldown: 3600, stages: [[S("backup", t("Backup", "Respaldo"), { profile: "worlds" })]] }),
  },
  { name: t("Blank", "En blanco"), make: () => blank() },
];
