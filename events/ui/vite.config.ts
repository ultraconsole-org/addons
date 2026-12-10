import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import ultraconsole from "../../sdk/vite/index.mjs";

// Builds ui.js (an ES module that exports mount) and ui.css into dist/.
export default defineConfig({
  plugins: [ultraconsole(), react(), tailwindcss()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    cssCodeSplit: false,
    lib: { entry: "src/index.tsx", formats: ["es"], fileName: () => "ui.js", cssFileName: "ui" },
  },
});
