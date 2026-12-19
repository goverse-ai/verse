import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";

export type DesktopAppId = "home" | "terminal" | "chat" | "hub" | "observe";

export type DesktopApp = {
  id: DesktopAppId;
  label: string;
  mark: string;
  title?: string;
};

type Frame = {
  id: DesktopAppId;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
};

const defaults: Record<DesktopAppId, { w: number; h: number; x: number; y: number }> = {
  home: { w: 520, h: 420, x: 148, y: 48 },
  terminal: { w: 640, h: 500, x: 148, y: 56 },
  chat: { w: 440, h: 540, x: 808, y: 40 },
  hub: { w: 880, h: 640, x: 148, y: 40 },
  observe: { w: 1120, h: 720, x: 120, y: 28 },
};

export function Desktop({
  apps,
  open,
  focused,
  onOpen,
  onClose,
  onFocus,
  children,
}: {
  apps: DesktopApp[];
  open: DesktopAppId[];
  focused: DesktopAppId | null;
  onOpen: (id: DesktopAppId) => void;
  onClose: (id: DesktopAppId) => void;
  onFocus: (id: DesktopAppId) => void;
  children: (id: DesktopAppId) => ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [clock, setClock] = useState(() => stamp());
  const [compact, setCompact] = useState(() => window.innerWidth < 768);
  const drag = useRef<{ id: DesktopAppId; dx: number; dy: number } | null>(null);
  const z = useRef(2);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(stamp()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    function onResize() {
      setCompact(window.innerWidth < 768);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    setFrames((current) => {
      const next = current.filter((frame) => open.includes(frame.id));
      for (const id of open) {
        if (next.some((frame) => frame.id === id)) continue;
        const box = defaults[id];
        const offset = next.length * 28;
        z.current += 1;
        next.push({
          id,
          x: box.x + offset,
          y: box.y + offset,
          w: box.w,
          h: box.h,
          z: z.current,
        });
      }
      return next;
    });
  }, [open]);

  useEffect(() => {
    if (!focused) return;
    setFrames((current) =>
      current.map((frame) => {
        if (frame.id !== focused) return frame;
        z.current += 1;
        return { ...frame, z: z.current };
      }),
    );
  }, [focused]);

  function onPointerDown(id: DesktopAppId, event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || compact) return;
    const frame = frames.find((item) => item.id === id);
    const root = stage.current;
    if (!frame || !root) return;
    onFocus(id);
    const bounds = root.getBoundingClientRect();
    drag.current = {
      id,
      dx: event.clientX - bounds.left - frame.x,
      dy: event.clientY - bounds.top - frame.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const active = drag.current;
    const root = stage.current;
    if (!active || !root) return;
    const bounds = root.getBoundingClientRect();
    setFrames((current) =>
      current.map((frame) => {
        if (frame.id !== active.id) return frame;
        const x = clamp(event.clientX - bounds.left - active.dx, 8, bounds.width - 80);
        const y = clamp(event.clientY - bounds.top - active.dy, 8, bounds.height - 40);
        return { ...frame, x, y };
      }),
    );
  }

  function onPointerUp() {
    drag.current = null;
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-paper">
      <header className="flex h-10 shrink-0 items-center justify-between border-b border-rule bg-window px-3">
        <div className="flex items-center gap-1">
          <span className="px-2 text-sm font-semibold tracking-tight">Verse</span>
          {compact
            ? null
            : apps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => onOpen(app.id)}
                  className={`min-h-8 px-2 text-sm ${
                    open.includes(app.id) ? "text-signal" : "text-muted hover:text-paper"
                  }`}
                >
                  {app.label}
                </button>
              ))}
        </div>
        <p className="m-0 shrink-0 font-mono text-xs text-muted">{clock}</p>
      </header>
      <div ref={stage} className="relative min-h-0 flex-1 overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(1200px 700px at 20% 10%, #243028 0%, transparent 55%), radial-gradient(900px 600px at 90% 80%, #2a2418 0%, transparent 50%), #161815",
          }}
        />
        <nav
          className={
            compact
              ? "absolute top-3 right-3 left-3 z-10 flex flex-wrap gap-2"
              : "absolute top-4 left-3 z-10 flex w-20 flex-col gap-3"
          }
        >
          {apps.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => onOpen(app.id)}
              className="flex min-h-11 flex-col items-center gap-1 text-center"
            >
              <span className="flex h-11 w-11 items-center justify-center border border-rule bg-panel font-mono text-sm text-signal">
                {app.mark}
              </span>
              <span className="text-xs text-paper">{app.label}</span>
            </button>
          ))}
        </nav>
        {frames.map((frame) => {
          const app = apps.find((item) => item.id === frame.id);
          const active = focused === frame.id;
          if (compact && !active) return null;
          return (
            <section
              key={frame.id}
              className="absolute flex flex-col overflow-hidden border border-rule bg-window shadow-lg"
              style={
                compact
                  ? { left: 8, top: 108, right: 8, bottom: 8, zIndex: frame.z }
                  : {
                      left: frame.x,
                      top: frame.y,
                      width: frame.w,
                      height: frame.h,
                      zIndex: frame.z,
                    }
              }
              onPointerDown={() => onFocus(frame.id)}
            >
              <header
                className={`flex h-10 shrink-0 items-center justify-between border-b bg-panel px-2 ${
                  active ? "border-brass" : "border-rule"
                } ${compact ? "" : "cursor-grab active:cursor-grabbing"}`}
                onPointerDown={(event) => onPointerDown(frame.id, event)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
              >
                <p
                  className={`m-0 px-2 text-sm ${
                    frame.id === "terminal"
                      ? "font-mono text-brass"
                      : active
                        ? "text-paper"
                        : "text-muted"
                  }`}
                >
                  {app?.title ?? app?.label ?? frame.id}
                </p>
                <button
                  type="button"
                  aria-label={`Close ${app?.label ?? frame.id}`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onClose(frame.id)}
                  className="inline-flex h-8 w-8 items-center justify-center text-muted hover:text-paper"
                >
                  ×
                </button>
              </header>
              <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3">
                {children(frame.id)}
              </div>
            </section>
          );
        })}
      </div>
      <footer className="flex h-11 shrink-0 items-center gap-1 border-t border-rule bg-window px-2">
        {open.length === 0 ? (
          <p className="m-0 px-2 text-xs text-muted">Open Terminal or Chat from the desktop.</p>
        ) : (
          open.map((id) => {
            const app = apps.find((item) => item.id === id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => onOpen(id)}
                className={`min-h-8 px-3 text-sm ${
                  focused === id ? "bg-row text-signal" : "text-muted hover:bg-row hover:text-paper"
                }`}
              >
                {app?.label ?? id}
              </button>
            );
          })
        )}
      </footer>
    </div>
  );
}

function stamp(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
