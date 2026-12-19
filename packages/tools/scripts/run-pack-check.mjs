import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("out", { recursive: true });
await build({
  entryPoints: ["scripts/pack-check.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["playwright"],
  outfile: "out/pack-check.mjs",
});

const child = spawn(process.execPath, ["out/pack-check.mjs"], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
