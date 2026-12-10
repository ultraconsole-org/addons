// Vite plugin for UltraConsole addon UIs.
//
// The panel already has React on the page and shares it in window.UltraConsole.modules. This plugin swaps
// the addon's imports of those modules for small shims that read from there, so the addon uses the same
// React as the panel (hooks, context and portals work) and its bundle stays small.
//
// The shims export the same names as the real modules; they are read from the installed packages at build
// time.

import { createRequire } from "node:module";
import { join } from "node:path";

export const SHARED = ["react", "react/jsx-runtime", "react-dom", "react-dom/client"];
const PREFIX = "\0uc-shared:";

export default function ultraconsole() {
  const require = createRequire(join(process.cwd(), "package.json"));
  return {
    name: "ultraconsole-shared",
    enforce: "pre",
    resolveId(id) {
      if (SHARED.includes(id)) return PREFIX + id;
      return null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const name = id.slice(PREFIX.length);
      const keys = Object.keys(require(name)).filter((k) => k !== "default" && k !== "__esModule" && /^[A-Za-z_$][\w$]*$/.test(k));
      return [
        `const host = globalThis.UltraConsole;`,
        `if (!host || !host.modules || !host.modules[${JSON.stringify(name)}]) throw new Error("This addon needs a newer UltraConsole panel.");`,
        `const m = host.modules[${JSON.stringify(name)}];`,
        `export default (m.default ?? m);`,
        ...keys.map((k) => `export const ${k} = m.${k};`),
      ].join("\n");
    },
  };
}
