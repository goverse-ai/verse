import type { StoreOption } from "@verse/shared";
import { useEffect, useState } from "react";
import { Chat } from "./chat";
import { Desktop, type DesktopApp, type DesktopAppId } from "./desktop";
import { Home } from "./home";
import { Hub } from "./hub";
import { Observe } from "./observe";
import { Onboarding } from "./onboarding";

const apps: DesktopApp[] = [
  { id: "home", label: "Home", mark: "Hm" },
  { id: "terminal", label: "Terminal", mark: ">_", title: "verse@local:~$" },
  { id: "chat", label: "Chat", mark: "Ch" },
  { id: "hub", label: "Hub", mark: "Hb" },
  { id: "observe", label: "Observe", mark: "Ob" },
];

const intro =
  "One conversation. git handles version control. filesystem, terminal, browser, and desktop run on this machine. Approve pauses one call.";

export function Operator() {
  const [ready, setReady] = useState(false);
  const [needsStore, setNeedsStore] = useState(true);
  const [options, setOptions] = useState<StoreOption[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<DesktopAppId[]>(["terminal"]);
  const [focused, setFocused] = useState<DesktopAppId | null>("terminal");

  useEffect(() => {
    void window.agent
      .store()
      .then((store) => {
        setOptions(store.options);
        setNeedsStore(!store.chosen);
        setReady(true);
      })
      .catch(() => {
        setError("could not read the store");
        setReady(true);
      });
  }, []);

  function openApp(id: DesktopAppId) {
    setOpen((current) => (current.includes(id) ? current : [...current, id]));
    setFocused(id);
  }

  function closeApp(id: DesktopAppId) {
    setOpen((current) => current.filter((item) => item !== id));
    setFocused((current) => (current === id ? null : current));
  }

  if (!ready) {
    return <p className="p-4 text-muted">reading store</p>;
  }

  if (needsStore) {
    return (
      <main className="flex min-h-full items-start justify-center px-4 py-8">
        <div className="w-full max-w-xl">
          {error ? <p className="text-bad">{error}</p> : null}
          <Onboarding
            options={options}
            onChosen={() => {
              setNeedsStore(false);
            }}
          />
        </div>
      </main>
    );
  }

  return (
    <Desktop
      apps={apps}
      open={open}
      focused={focused}
      onOpen={openApp}
      onClose={closeApp}
      onFocus={setFocused}
    >
      {(id) => {
        if (id === "home") {
          return (
            <Home intro={intro} onOpenChat={() => openApp("terminal")} openLabel="Open terminal" />
          );
        }
        if (id === "terminal") {
          return <Chat look="terminal" />;
        }
        if (id === "chat") {
          return <Chat look="app" />;
        }
        if (id === "hub") {
          return <Hub />;
        }
        return <Observe />;
      }}
    </Desktop>
  );
}
