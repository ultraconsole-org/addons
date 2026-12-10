/* What the panel passes to the addon's UI, and the language helpers. */

export type Api = {
  get: <T>(p: string) => Promise<T>;
  post: <T>(p: string, b?: unknown) => Promise<T>;
  put: <T>(p: string, b?: unknown) => Promise<T>;
  del: <T>(p: string) => Promise<T>;
};

export type Ctx = {
  id: string;
  lang: "es" | "en";
  tab: string;
  perms: string[];
  owner: boolean;
  api: Api;
  navigate: (tab: string) => void;
  toast: { success: (m: string, d?: string) => void; danger: (m: string, d?: string) => void };
  messageOf: (e: unknown) => string;
};

export let ctx: Ctx;
export const setCtx = (c: Ctx) => {
  ctx = c;
};

/** English or Spanish, by the language set in the addon's Settings. */
export const t = (en: string, es: string) => (ctx?.lang === "es" ? es : en);
export const can = (p: string) => ctx.owner || ctx.perms.includes(p);
export const locale = () => (ctx?.lang === "es" ? "es-MX" : "en-US");
