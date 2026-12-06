/**
 * BlastService — reads the precomputed repo index (no parse, no LLM) and maps it
 * to the BlastRadius contract. Cross-module access goes through container.repoIntel.
 */
import { BlastRadius } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { mapBlastResult } from './mapper.js';

type Logger = { info(obj: object, msg: string): void };

export class BlastService {
  constructor(private container: Container, private logger?: Logger) {}

  private get repo() {
    return this.container.reviewRepo;
  }

  async getPrBlastRadius(workspaceId: string, prId: string): Promise<BlastRadius> {
    const started = Date.now();
    const pull = await this.repo.getPull(workspaceId, prId);
    if (!pull) {
      throw new NotFoundError(
        `PR ${prId} not found; list PRs via GitHub MCP / gh pr list, then pass DevDigest PR id`,
      );
    }
    const changedFiles = (await this.repo.getPrFiles(prId)).map((f) => f.path);
    const { repoIntel, config } = this.container;
    const [result, state] = await Promise.all([
      repoIntel.getBlastRadius(pull.repoId, changedFiles),
      repoIntel.getIndexState(pull.repoId),
    ]);
    const out = BlastRadius.parse(
      mapBlastResult(result, {
        flagOn: config.repoIntelEnabled,
        indexStatus: state.status,
        indexReason: state.degradedReason,
      }),
    );
    this.logger?.info(
      {
        prId,
        repoId: pull.repoId,
        changedFiles: changedFiles.length,
        indexSource: result.degraded ? 'fallback' : 'persistent_index',
        indexStatus: state.status,
        degraded: out.degraded,
        reason: out.degraded_reason,
        callers: out.downstream.reduce((n, g) => n + g.callers.length, 0),
        durationMs: Date.now() - started,
      },
      !result.degraded
        ? 'blast: read precomputed index (no parse, no LLM)'
        : 'blast: index unavailable, degraded ripgrep fallback (no LLM)',
    );
    return out;
  }
}
