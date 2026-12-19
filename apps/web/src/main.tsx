import { createAgentClient } from "@verse/shared";
import { Operator } from "@verse/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./app.css";

window.agent = createAgentClient();

const root = document.getElementById("root");
if (!root) throw new Error("root element is missing");
createRoot(root).render(
  <StrictMode>
    <Operator />
  </StrictMode>,
);
