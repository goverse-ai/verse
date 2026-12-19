import type { StoreKind, StoreOption } from "@verse/shared";
import { useState } from "react";
import { btnPrimary, chipLive, chipMuted, panelClass } from "./styles";

export function Onboarding({
  options,
  onChosen,
}: {
  options: StoreOption[];
  onChosen: () => void;
}) {
  const [picked, setPicked] = useState<StoreKind>("sqlite");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await window.agent.chooseStore(picked);
      if (!response.ok) {
        setError(response.message || "could not save the store");
        return;
      }
      onChosen();
    } catch {
      setError("could not save the store");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={panelClass}>
      <p className="m-0 text-xs font-medium tracking-wide text-muted uppercase">Store</p>
      <h1 className="mt-2 mb-0 text-xl font-semibold text-paper">Where should sessions live?</h1>
      <p className="mt-3 text-sm leading-6 text-paper">
        Choose where Verse keeps sessions on this machine. SQLite is the default. Memory keeps
        nothing after a restart. The model key stays out of the store.
      </p>
      <div className="mt-4 grid gap-3">
        {options.map((option) => {
          const selected = option.available && option.kind === picked;
          return (
            <button
              key={option.kind}
              type="button"
              disabled={!option.available || busy}
              onClick={() => {
                if (option.kind === "sqlite" || option.kind === "memory") setPicked(option.kind);
              }}
              className={`border px-4 py-3 text-left ${
                selected ? "border-brass bg-row" : "border-rule bg-window"
              } ${option.available ? "hover:border-brass" : "opacity-60"}`}
            >
              <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-paper">
                {option.label}
                {option.recommended ? <span className={chipLive}>default</span> : null}
                {!option.available ? <span className={chipMuted}>later</span> : null}
              </p>
              <p className="mt-2 mb-0 text-sm text-muted">{option.detail}</p>
            </button>
          );
        })}
      </div>
      {error ? <p className="mt-3 text-bad">{error}</p> : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className={`mt-4 ${btnPrimary}`}
      >
        Keep this store
      </button>
    </section>
  );
}
