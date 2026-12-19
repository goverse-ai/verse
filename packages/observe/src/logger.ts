import type { LogLevel, LogRecord } from "@verse/shared";
import { redactText, redactValue } from "./redact.js";

export type LogSink = (record: LogRecord) => void | Promise<void>;

export type Logger = {
  debug: (msg: string, fields?: Record<string, unknown>) => void;
  info: (msg: string, fields?: Record<string, unknown>) => void;
  warn: (msg: string, fields?: Record<string, unknown>) => void;
  error: (msg: string, fields?: Record<string, unknown>) => void;
  child: (bind: LogBind) => Logger;
};

export type LogBind = {
  conversationId?: string;
  turnId?: string;
  spanId?: string;
  agentId?: string;
};

export function createLogger(options: {
  component: string;
  sink?: LogSink;
  bind?: LogBind;
  minLevel?: LogLevel;
}): Logger {
  const min = rank(options.minLevel ?? "info");
  const write = (level: LogLevel, msg: string, fields?: Record<string, unknown>) => {
    if (rank(level) < min) return;
    const record: LogRecord = {
      ts: new Date().toISOString(),
      level,
      component: options.component,
      msg: redactText(msg),
      conversationId: options.bind?.conversationId,
      turnId: options.bind?.turnId,
      spanId: options.bind?.spanId,
      agentId: options.bind?.agentId,
      fields: fields ? (redactValue(fields) as Record<string, unknown>) : undefined,
    };
    const line = JSON.stringify(record);
    if (level === "error") console.error(line);
    else console.log(line);
    void Promise.resolve(options.sink?.(record)).catch(() => undefined);
  };
  return {
    debug: (msg, fields) => write("debug", msg, fields),
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
    child: (bind) =>
      createLogger({
        component: options.component,
        sink: options.sink,
        minLevel: options.minLevel,
        bind: { ...options.bind, ...bind },
      }),
  };
}

function rank(level: LogLevel): number {
  if (level === "debug") return 10;
  if (level === "info") return 20;
  if (level === "warn") return 30;
  return 40;
}
