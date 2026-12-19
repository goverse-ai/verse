import type { ToolDefinition, ToolPack } from "@verse/shared";

export const KNOWN_PACKS: Record<string, number> = {
  git: 2,
  filesystem: 1,
  terminal: 1,
  browser: 1,
  desktop: 1,
  skill: 1,
  mcp: 1,
  hub: 1,
  memory: 1,
  todo: 1,
  a2a: 1,
};

const KNOWN = KNOWN_PACKS;

export type MountedPacks = {
  packs: { slug: string; contractVersion: number }[];
  tools: ToolDefinition[];
  mounted: ToolPack[];
  skipped: string[];
  refused: string | null;
};

export function mountPacks(hostPacks: readonly ToolPack[] = []): MountedPacks {
  const packs: MountedPacks["packs"] = [];
  const tools: ToolDefinition[] = [];
  const mounted: ToolPack[] = [];
  const reasons: string[] = [];
  const seen = new Set<string>();
  const toolNames = new Set<string>();
  for (const pack of hostPacks) {
    if (seen.has(pack.slug)) {
      reasons.push(`Refused duplicate pack ${pack.slug}.`);
      continue;
    }
    const expected = KNOWN[pack.slug];
    if (expected === undefined || expected !== pack.contractVersion) {
      reasons.push(`Refused ${pack.slug} contract version ${pack.contractVersion}.`);
      continue;
    }
    const contract = pack.read();
    if (contract.specialist !== pack.slug || contract.contractVersion !== pack.contractVersion) {
      reasons.push(`Refused ${contract.specialist} contract version ${contract.contractVersion}.`);
      continue;
    }
    const clash = pack.tools.find((tool) => toolNames.has(tool.function.name));
    if (clash) {
      reasons.push(`Refused ${pack.slug} because ${clash.function.name} is already mounted.`);
      continue;
    }
    seen.add(pack.slug);
    for (const tool of pack.tools) toolNames.add(tool.function.name);
    packs.push({ slug: pack.slug, contractVersion: pack.contractVersion });
    tools.push(...pack.tools);
    mounted.push(pack);
  }
  return {
    packs,
    tools,
    mounted,
    skipped: reasons,
    refused: packs.length === 0 ? reasons.join(" ") || "No pack is mounted." : null,
  };
}
