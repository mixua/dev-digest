/**
 * devdigest_get_blast_radius — what else a PR may affect, from the repo index.
 *
 * Layer: presentation/transport. Thin — Zod-validate → resolve → fetch → shape.
 * Degraded index is a warning in the payload, NOT an isError result.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ApiError, type DevDigestClient } from '../http/client.js';
import type { resolvePullId } from '../core/resolve.js';
import type { shapeBlast } from '../core/blast.js';
import { toolOk, toolError } from '../format.js';

const inputSchema = {
  repo: z
    .string()
    .describe(
      "Repository as 'owner/name' (e.g. 'octocat/hello'), or just the name if unambiguous.",
    ),
  pr: z
    .number()
    .int()
    .describe('Pull request number (e.g. 42).'),
};

export type GetBlastRadiusDeps = {
  resolvePullId: typeof resolvePullId;
  shapeBlast: typeof shapeBlast;
};

export function registerGetBlastRadius(
  server: McpServer,
  client: DevDigestClient,
  deps: GetBlastRadiusDeps,
): void {
  server.registerTool(
    'devdigest_get_blast_radius',
    {
      description:
        "Use to see what else a PR may affect: changed symbols, their callers (file:line), and impacted HTTP endpoints/crons, from the precomputed repo index. No LLM, read-only. Args: repo ('owner/name') and pr (PR number). Returns summary, degraded/reason, and downstream: symbol → callers file:line → endpoints/crons.",
      inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ repo, pr }) => {
      try {
        const resolved = await deps.resolvePullId(client, repo, pr);
        if ('error' in resolved) {
          return toolError(resolved.error);
        }
        const blast = await client.getBlast(resolved.pullId);
        return toolOk(deps.shapeBlast(blast, { repo, pr, repoId: resolved.repoId }));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          return toolError(
            `PR #${pr} not found in DevDigest; list PRs via GitHub MCP / gh pr list, sync the repo in DevDigest, then retry.`,
          );
        }
        const message = err instanceof Error ? err.message : String(err);
        return toolError(
          `DevDigest API error: ${message}. Ensure the API is running at http://localhost:3001 (run ./scripts/dev.sh).`,
        );
      }
    },
  );
}
