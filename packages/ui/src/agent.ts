import type { AgentClient } from "@verse/shared";

declare global {
  interface Window {
    agent: AgentClient;
  }
}
