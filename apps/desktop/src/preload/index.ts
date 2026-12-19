import { createAgentClient } from "@verse/shared";
import { contextBridge } from "electron";

contextBridge.exposeInMainWorld("agent", createAgentClient());
