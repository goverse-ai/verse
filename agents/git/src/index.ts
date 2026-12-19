import type { ToolPack } from "@verse/shared";
import { readContract } from "../bot/lib/contract.js";
import { allowedRoots, DEFAULT_ROOT, resolveInsideRoots } from "../bot/lib/policy.js";
import {
  needsStrongModel,
  type ParsedCall,
  parseCall,
  profileFor,
  runCall,
  TOOL_DEFINITIONS,
} from "./dispatch.js";

export function gitPack(): ToolPack {
  return {
    slug: "git",
    contractVersion: 2,
    tools: TOOL_DEFINITIONS,
    read: () => {
      const contract = readContract();
      return { specialist: contract.specialist, contractVersion: contract.contractVersion };
    },
    needsStrongModel: (call) => needsStrongModel(call as ParsedCall),
    parseCall,
    runCall: (call, ctx) =>
      runCall(call as ParsedCall, {
        stateRoot: ctx.stateRoot,
        personApproved: ctx.personApproved,
        evalSession: ctx.evalSession === true,
        profile: profileFor(ctx.stateRoot),
      }),
  };
}

export { loadSystemPrompt } from "./prompt.js";
export { allowedRoots, DEFAULT_ROOT, resolveInsideRoots };
