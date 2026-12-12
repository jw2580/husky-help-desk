import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Builds the Chrome MV3 Side Panel HTML bundle + copies public/manifest.json -> dist-ext/. */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: "public",
  base: "./",
  build: {
    outDir: "dist-ext",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, "sidepanel.html"),
      },
      output: {
        entryFileNames: "assets/[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name].[ext]",
      },
    },
  },
});
