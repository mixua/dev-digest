import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { parse, stringify } from 'yaml';
import { AgentManifest } from '@devdigest/shared';
import type { Agent, CiFailOn } from '@devdigest/shared';

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Serialize the agent config (no secrets) to the manifest YAML + content hash (AC-15, AC-47). */
export function buildManifest(
  agent: Agent,
  skillSlugs: string[],
  ciFailOn?: CiFailOn,
): { manifest: AgentManifest; yaml: string; hash: string } {
  const manifest = AgentManifest.parse({
    name: agent.name,
    version: agent.version,
    provider: agent.provider,
    model: agent.model,
    system_prompt: agent.system_prompt,
    skills: skillSlugs,
    strategy: agent.strategy,
    ci_fail_on: ciFailOn ?? agent.ci_fail_on,
  });
  const text = stringify(manifest);
  if (!isDeepStrictEqual(AgentManifest.parse(parse(text)), manifest)) {
    throw new Error('agent manifest failed YAML round-trip');
  }
  return { manifest, yaml: text, hash: sha256(text) };
}
