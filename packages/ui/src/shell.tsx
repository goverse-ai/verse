import type { ReactNode } from "react";

export type ShellItem = {
  id: string;
  label: string;
};

export type ShellVariant = "web" | "desktop";

export function Shell({
  name,
  host,
  title,
  screen,
  items,
  onNavigate,
  variant = "desktop",
  children,
}: {
  name: string;
  host: string;
  title: string;
  screen: string;
  items: ShellItem[];
  onNavigate: (id: string) => void;
  variant?: ShellVariant;
  children: ReactNode;
}) {
  if (variant === "web") {
    return (
      <WebShell name={name} screen={screen} items={items} onNavigate={onNavigate}>
        {children}
      </WebShell>
    );
  }
  return (
    <DesktopShell
      name={name}
      host={host}
      title={title}
      screen={screen}
      items={items}
      onNavigate={onNavigate}
    >
      {children}
    </DesktopShell>
  );
}

function WebShell({
  name,
  screen,
  items,
  onNavigate,
  children,
}: {
  name: string;
  screen: string;
  items: ShellItem[];
  onNavigate: (id: string) => void;
  children: ReactNode;
}) {
  const current = items.find((item) => item.id === screen);
  return (
    <div className="flex h-full min-h-0 flex-col bg-background md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-rule bg-window md:w-56 md:border-r md:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 md:block">
          <p className="m-0 text-lg font-semibold tracking-tight text-paper">{name}</p>
          <p className="m-0 text-xs text-muted md:mt-1">local host</p>
        </div>
        <nav className="flex flex-wrap gap-1 px-2 pb-3 md:flex-col md:px-2">
          {items.map((item) => (
            <NavButton
              key={item.id}
              active={screen === item.id}
              label={titleCase(item.label)}
              onClick={() => onNavigate(item.id)}
              layout="web"
            />
          ))}
        </nav>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="border-b border-rule px-4 py-3">
          <h1 className="m-0 text-base font-medium text-paper">
            {current ? titleCase(current.label) : titleCase(screen)}
          </h1>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">{children}</div>
      </div>
    </div>
  );
}

function DesktopShell({
  name,
  host,
  title,
  screen,
  items,
  onNavigate,
  children,
}: {
  name: string;
  host: string;
  title: string;
  screen: string;
  items: ShellItem[];
  onNavigate: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <main className="flex h-full min-h-0 flex-col bg-background">
      <header className="border-b border-rule bg-window px-4 py-3">
        <p className="m-0 font-mono text-sm break-all">
          <span className="text-brass">{name}</span>
          <span className="text-muted">@{host}</span>
          <span className="text-signal">:~</span>
          <span className="text-paper">$</span>
          <span className="ml-3 text-muted">{title}</span>
        </p>
        <nav className="mt-2 flex flex-wrap gap-1">
          {items.map((item) => (
            <NavButton
              key={item.id}
              active={screen === item.id}
              label={titleCase(item.label)}
              onClick={() => onNavigate(item.id)}
              layout="desktop"
            />
          ))}
        </nav>
      </header>
      <div className="flex min-h-0 flex-1 flex-col p-3">{children}</div>
    </main>
  );
}

function NavButton({
  active,
  label,
  onClick,
  layout,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  layout: ShellVariant;
}) {
  const base =
    layout === "web"
      ? "inline-flex min-h-11 items-center px-3 text-sm md:w-full"
      : "inline-flex min-h-11 items-center px-3 text-sm";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} ${
        active ? "bg-row text-signal" : "text-muted hover:bg-row hover:text-paper"
      }`}
    >
      {label}
    </button>
  );
}

function titleCase(value: string): string {
  if (!value) return value;
  return value.charAt(0).toUpperCase() + value.slice(1);
}
