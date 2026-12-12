import { resolve } from "node:path";
import { defineConfig } from "vite";

/** Builds standalone MV3 background service worker and Outlook content script (no shared chunks). */
const target = process.env.EXT_SCRIPT === "background" ? "background" : "content-outlook";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist-ext",
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, `src/extension/${target}.ts`),
      formats: ["iife"],
      name: target === "background" ? "HhdBackground" : "HhdContentOutlook",
      fileName: () => `${target}.js`,
    },
    rollupOptions: {
      output: {
        extend: false,
      },
    },
  },
});
