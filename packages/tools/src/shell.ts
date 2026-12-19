import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type ShellResult = { code: number; stdout: string; stderr: string };

export function shellEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  delete env.OPENROUTER_API_KEY;
  delete env.OPENAI_API_KEY;
  delete env.CURSOR_API_KEY;
  delete env.CURSOR_API_KEY_FILE;
  delete env.CURSOR_SERVICE_ACCOUNT_KEY;
  return env;
}

export function powershellPath(): string {
  const root = process.env.SystemRoot || "C:\\Windows";
  return `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`;
}

export function encodePowerShell(script: string): string {
  return Buffer.from(script, "utf16le").toString("base64");
}

export async function runPowerShell(
  script: string,
  env: NodeJS.ProcessEnv,
  timeout: number,
  cwd?: string,
): Promise<ShellResult> {
  try {
    const result = await execFileAsync(
      powershellPath(),
      ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodePowerShell(script)],
      {
        cwd,
        env,
        timeout,
        windowsHide: true,
        maxBuffer: 200_000,
      },
    );
    return { code: 0, stdout: String(result.stdout ?? ""), stderr: String(result.stderr ?? "") };
  } catch (error) {
    const failed = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      killed?: boolean;
    };
    if (failed.killed || failed.code === "ETIMEDOUT") {
      return { code: 124, stdout: String(failed.stdout ?? ""), stderr: "The command timed out." };
    }
    const code = typeof failed.code === "number" ? failed.code : 1;
    return {
      code,
      stdout: String(failed.stdout ?? ""),
      stderr: String(failed.stderr || failed.message || "PowerShell failed."),
    };
  }
}
