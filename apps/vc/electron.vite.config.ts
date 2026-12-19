import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const appRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  main: {
    build: {
      externalizeDeps: {
        exclude: [
          "@verse/agent-core",
          "@verse/memory",
          "@verse/providers",
          "@verse/security",
          "@verse/shared",
          "@verse/git",
        ],
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: { exclude: ["@verse/shared"] },
      rollupOptions: {
        output: {
          entryFileNames: "index.mjs",
        },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    server: {
      fs: {
        allow: [
          appRoot,
          resolve(appRoot, "../../packages/ui"),
          resolve(appRoot, "../../packages/shared"),
        ],
      },
    },
  },
});
