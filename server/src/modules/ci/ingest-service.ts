import type { Container } from '../../platform/container.js';
import { ConfigError } from '../../platform/errors.js';
import type { CiRefreshResult, CiRun } from '@devdigest/shared';
import type { RepoRef, WorkflowRunMeta } from '@devdigest/shared';
import { CiRepository, CI_RUNS_PER_AGENT, CI_RUNS_PER_WORKSPACE } from './repository.js';
import type { CiInstallationRow, InsertAgentRun } from './repository.js';
import { toCiRun } from './mappers.js';
import { ARTIFACT_NAME, WORKFLOW_FILE } from './workflow.js';
import {
  MAX_ZIP_BYTES,
  buildCiTrace,
  buildFailedTrace,
  unzipArtifact,
  validateArtifact,
  verdictFromCounts,
} from './ingest-validate.js';

type Row = { run: InsertAgentRun; trace: unknown };
type Logger = { info: (o: object, msg?: string) => void };

const RUNS_PER_LIST = 30;

function repoRef(full: string): RepoRef {
  const [owner = '', name = ''] = full.split('/');
  return { owner, name };
}

export class CiIngestService {
  constructor(
    private readonly container: Container,
    private readonly repo: CiRepository = new CiRepository(container.db),
    private readonly logger?: Logger,
  ) {}

  async listRuns(workspaceId: string, opts: { agentId?: string } = {}): Promise<CiRun[]> {
    const limit = opts.agentId ? CI_RUNS_PER_AGENT : CI_RUNS_PER_WORKSPACE;
    const rows = await this.repo.listCiRuns(workspaceId, { agentId: opts.agentId, limit });
    return rows.map(toCiRun);
  }

  async refresh(workspaceId: string): Promise<CiRefreshResult> {
    let gh;
    try {
      gh = await this.container.github();
    } catch (err) {
      if (err instanceof ConfigError) {
        return { ingested: 0, rejected: [], degraded: true, message: 'GitHub token not configured' };
      }
      throw err;
    }

    const rejected: CiRefreshResult['rejected'] = [];
    let ingested = 0;
    let degraded = false;
    const messages: string[] = [];

    for (const { installation } of await this.repo.listInstallationsForWorkspace(workspaceId)) {
      try {
        const rows = await this.collect(gh, installation, workspaceId, rejected);
        const n = await this.repo.insertCiRuns(rows);
        if (n > 0) await this.repo.markActive(installation.id);
        ingested += n;
      } catch (err) {
        degraded = true;
        // message only: never token/artifact content (AC-47)
        messages.push(`${installation.repo}: ${err instanceof Error ? err.message : 'request failed'}`);
      }
    }

    this.logger?.info({ ingested, rejected: rejected.length, degraded }, 'ci refresh');
    return { ingested, rejected, degraded, message: messages.length ? messages.join('; ') : null };
  }

  private async collect(
    gh: Awaited<ReturnType<Container['github']>>,
    inst: CiInstallationRow,
    workspaceId: string,
    rejected: CiRefreshResult['rejected'],
  ): Promise<Row[]> {
    const ref = repoRef(inst.repo);
    if (inst.repositoryId == null) {
      const { id } = await gh.getRepository(ref);
      await this.repo.setRepositoryId(inst.id, id);
      inst = { ...inst, repositoryId: id };
    }
    const runs = await gh.listWorkflowRuns(ref, WORKFLOW_FILE, {
      createdAfter: inst.installedAt.toISOString(),
      perPage: RUNS_PER_LIST,
    });
    const known = await this.repo.knownRunKeys(inst.id);
    const rows: Row[] = [];
    const reject = (run: WorkflowRunMeta, reason: string) => rejected.push({ run_id: run.id, reason });
    const traceInst = {
      agentName: inst.manifestName ?? inst.repo,
      repo: inst.repo,
      repositoryId: inst.repositoryId ?? 0,
    };
    const workflowVersion = inst.workflowVersion ?? '';

    for (const run of runs) {
      if (known.has(`${run.id}:${run.attempt}`)) continue;
      if (run.event !== 'pull_request') {
        reject(run, 'event_not_pull_request');
        continue;
      }
      if (inst.repositoryId != null && run.repositoryId !== inst.repositoryId) {
        reject(run, 'repository_mismatch');
        continue;
      }
      const base = {
        workspaceId,
        agentId: inst.agentId,
        prId: null,
        source: 'ci' as const,
        ciInstallationId: inst.id,
        ciRepo: inst.repo,
        ciCommitSha: run.headSha,
        ciRunId: run.id,
        ciRunAttempt: run.attempt,
        ciRunUrl: run.htmlUrl,
        ranAt: new Date(run.updatedAt),
      };

      const artifact = (await gh.listRunArtifacts(ref, run.id)).find(
        (a) => a.name === ARTIFACT_NAME && !a.expired,
      );
      if (!artifact) {
        if (run.conclusion === 'failure' || run.conclusion === 'timed_out') {
          const error = `No result artifact (job ${run.conclusion})`;
          const prNumber = run.prNumbers[0] ?? null;
          const start = run.runStartedAt ?? run.createdAt;
          rows.push({
            run: {
              ...base,
              status: 'failed',
              ciVerdict: 'failed',
              ciPrNumber: prNumber,
              error,
              durationMs: Math.max(0, new Date(run.updatedAt).getTime() - new Date(start).getTime()),
            },
            trace: buildFailedTrace({ installation: traceInst, run, prNumber, error, workflowVersion }),
          });
        }
        continue;
      }
      if (artifact.sizeInBytes > MAX_ZIP_BYTES) {
        reject(run, 'artifact_too_large');
        continue;
      }
      const zip = await gh.downloadArtifact(ref, artifact.id);
      if (zip.byteLength > MAX_ZIP_BYTES) {
        reject(run, 'artifact_too_large');
        continue;
      }
      const unzipped = unzipArtifact(zip);
      if (!unzipped.ok) {
        reject(run, unzipped.reason);
        continue;
      }
      const v = validateArtifact({
        entries: unzipped.entries,
        run,
        installation: { repositoryId: inst.repositoryId, manifestName: inst.manifestName },
      });
      if (!v.ok) {
        reject(run, v.reason);
        continue;
      }
      const { entry, meta, manifest } = v;
      const { blockers, verdict } = verdictFromCounts(entry, inst.ciFailOn);
      rows.push({
        run: {
          ...base,
          status: 'done',
          ciVerdict: verdict,
          ciPrNumber: meta.pr_number,
          findingsCount: entry.findings_count,
          ciCritical: entry.critical ?? 0,
          ciWarning: entry.warning ?? 0,
          ciSuggestion: entry.suggestion ?? 0,
          blockers,
          costUsd: entry.cost_usd,
          durationMs: entry.duration_ms ?? null,
          provider: manifest?.parsed.provider ?? null,
          model: manifest?.parsed.model ?? null,
        },
        trace: buildCiTrace({
          installation: traceInst,
          run,
          meta,
          entry,
          manifest,
          workflowVersion,
          skills: manifest?.parsed.skills,
        }),
      });
    }
    return rows;
  }
}
