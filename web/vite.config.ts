import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Web sandbox build (excludes Chrome extension manifest.json from public/). */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: false,
  optimizeDeps: {
    entries: ["index.html"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: false,
    fs: {
      allow: [resolve(__dirname, "..")],
    },
  },
});
