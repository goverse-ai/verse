import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("out", { recursive: true });
await build({
  entryPoints: ["scripts/policy-check.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  outfile: "out/policy-check.mjs",
});

const child = spawn(process.execPath, ["out/policy-check.mjs"], { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
