import { Chat, Home, Shell, type ShellItem } from "@verse/ui";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";

const items: ShellItem[] = [
  { id: "home", label: "home" },
  { id: "terminal", label: "terminal" },
];

function App() {
  const [screen, setScreen] = useState("home");
  return (
    <Shell
      name="git"
      host="local"
      title="git"
      screen={screen}
      items={items}
      onNavigate={setScreen}
      variant="desktop"
    >
      <div className={screen === "home" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <Home
          intro="Git only. This window mounts the git agent. Approve pauses one call."
          onOpenChat={() => setScreen("terminal")}
          openLabel="Open terminal"
        />
      </div>
      <div className={screen === "terminal" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <Chat look="terminal" prompt="git@local:~$" placeholder="ask git" />
      </div>
    </Shell>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("root element is missing");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
