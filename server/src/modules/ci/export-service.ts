import { zipSync, strToU8 } from 'fflate';
import type { Agent, CiExport, CiExportInput, CiFile, CiInstallation, CiPreview, CiPreviewInput, Skill } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { toAgentDto } from '../agents/helpers.js';
import { toSkillDto } from '../skills/helpers.js';
import {
  ciProviderUnsupported,
  githubNotConfigured,
  githubWorkflowScopeMissing,
  repoNotFound,
  runnerBundleMissing,
  workflowInsecure,
} from './errors.js';
import { buildFileSet } from './files.js';
import { buildManifest, sha256 } from './manifest.js';
import { toCiInstallation } from './mappers.js';
import { CiRepository } from './repository.js';
import { RunnerBundleMissingError } from './runner-bundle.js';
import { slugify, uniqueSlugs } from './slug.js';
import { validateWorkflow } from './workflow-validate.js';

const BRANCH = 'devdigest/ci';
const statusOf = (e: unknown) => (e as { status?: number } | null)?.status;

/** Export-to-CI orchestration: preview, export (PR or zip), installations list. */
export class CiExportService {
  constructor(
    private readonly container: Container,
    private readonly repo = new CiRepository(container.db),
    private readonly runnerDir?: string,
  ) {}

  private async load(workspaceId: string, agentId: string, requireOpenRouter = true) {
    const row = await this.container.agentsRepo.getById(workspaceId, agentId);
    if (!row) throw new NotFoundError('Agent not found');
    const agent = toAgentDto(row);
    if (requireOpenRouter && agent.provider !== 'openrouter') throw ciProviderUnsupported();
    const linked = await this.container.agentsRepo.linkedSkills(agentId);
    const skills = linked.map((l) => toSkillDto(l.skill)).filter((s) => s.enabled);
    return { agent, skills };
  }

  private fileSet(agent: Agent, skills: Skill[], options: CiPreviewInput & Pick<CiExportInput, 'workflow_override'>) {
    try {
      return buildFileSet({ agent, skills, options, runnerDir: this.runnerDir });
    } catch (e) {
      if (e instanceof RunnerBundleMissingError) throw runnerBundleMissing();
      throw e;
    }
  }

  /** Read-only: no DB write, no GitHub call. Returns runner stats, not contents. */
  async preview(workspaceId: string, agentId: string, input: CiPreviewInput): Promise<CiPreview> {
    const { agent, skills } = await this.load(workspaceId, agentId);
    const set = this.fileSet(agent, skills, input);
    return { files: set.files, runner: set.runner, workflow_generated: set.workflowGenerated };
  }

  async export(workspaceId: string, agentId: string, input: CiExportInput): Promise<CiExport> {
    const { agent, skills } = await this.load(workspaceId, agentId);
    const set = this.fileSet(agent, skills, input);
    const violations = validateWorkflow(set.workflow);
    if (violations.length > 0) throw workflowInsecure(violations);
    const connected = await this.repo.findConnectedRepo(workspaceId, input.repo);
    if (!connected) throw repoNotFound(input.repo);

    const allFiles: CiFile[] = [...set.files, ...set.runnerFiles];
    const base = {
      agentId,
      repo: connected.fullName,
      targetType: 'gha' as const,
      workflowVersion: sha256(set.workflow),
      manifestHash: set.manifest.hash,
      manifestName: agent.name,
      triggers: input.triggers,
      postAs: input.post_as,
      ciFailOn: input.ci_fail_on ?? agent.ci_fail_on,
    };

    if (input.action === 'files') {
      const zip = zipSync(Object.fromEntries(allFiles.map((f) => [f.path, strToU8(f.contents)])));
      // best-effort read (no writes): lets ingest validate repository_id later
      let repositoryId: number | null = null;
      try {
        const [o, n] = connected.fullName.split('/') as [string, string];
        repositoryId = (await (await this.container.github()).getRepository({ owner: o, name: n })).id;
      } catch {
        // no token / API failure: zip still works, ingest backfills the id
      }
      const row = await this.repo.upsertInstallation({ ...base, status: 'manual', prUrl: null, repositoryId });
      return {
        installation: toCiInstallation(row, { outOfDate: false, lastRun: null }),
        files: set.files,
        pr_url: null,
        zip: { name: `devdigest-ci-${slugify(agent.name, 'agent')}.zip`, base64: Buffer.from(zip).toString('base64') },
      };
    }

    let gh;
    try {
      gh = await this.container.github();
    } catch (e) {
      if (e instanceof ConfigError) throw githubNotConfigured();
      throw e;
    }
    const [owner, name] = connected.fullName.split('/') as [string, string];
    const ref = { owner, name };
    const title = `Add DevDigest CI review: ${agent.name}`;

    let meta;
    try {
      meta = await gh.getRepository(ref);
    } catch (e) {
      if (statusOf(e) === 404) throw repoNotFound(connected.fullName);
      throw e;
    }
    if (meta.tokenScopes && !meta.tokenScopes.includes('workflow')) throw githubWorkflowScopeMissing();

    try {
      await gh.commitFiles(ref, { branch: BRANCH, base: meta.defaultBranch, message: title, files: allFiles });
    } catch (e) {
      const s = statusOf(e);
      if (s && [403, 404, 422].includes(s) && /workflow/i.test((e as Error).message)) {
        throw githubWorkflowScopeMissing();
      }
      throw e;
    }
    const pr =
      (await gh.findOpenPr(ref, BRANCH)) ??
      (await gh.openPullRequest(ref, {
        title,
        head: BRANCH,
        base: meta.defaultBranch,
        body: prBody(agent.name, set.files, set.runner.files),
      }));

    const row = await this.repo.upsertInstallation({ ...base, status: 'pr_open', prUrl: pr.url, repositoryId: meta.id });
    return {
      installation: toCiInstallation(row, { outOfDate: false, lastRun: null }),
      files: set.files,
      pr_url: pr.url,
      zip: null,
    };
  }

  async listInstallations(workspaceId: string, agentId: string): Promise<CiInstallation[]> {
    const { agent, skills } = await this.load(workspaceId, agentId, false);
    const slugs = uniqueSlugs(skills.map((s) => s.name), 'skill');
    const rows = await this.repo.listInstallationsForAgent(workspaceId, agentId);
    return rows.map(({ installation, lastRun }) => {
      // Q1: compare against the manifest as it would be exported with the installed fail-on.
      const current = buildManifest(agent, slugs, installation.ciFailOn).hash;
      return toCiInstallation(installation, { outOfDate: current !== installation.manifestHash, lastRun });
    });
  }
}

function prBody(agentName: string, files: CiFile[], runnerFiles: number): string {
  return [
    `Installs the DevDigest agent **${agentName}** as a GitHub Actions review.`,
    '',
    '### Files',
    ...files.map((f) => `- \`${f.path}\``),
    `- bundled runner (${runnerFiles} files) in \`.devdigest/runner/\``,
    '',
    '### Next steps',
    '- Add the `OPENROUTER_API_KEY` secret (Settings → Secrets and variables → Actions).',
    '- Make the `DevDigest Review` check required to block merges.',
    '- If this repo already has another DevDigest workflow (e.g. `.github/workflows/devdigest.yml`) or old `.devdigest/agents/*.yaml`, delete them in this PR to avoid duplicate reviews.',
    '- Reviews run with the base branch\'s `.devdigest/` — this PR is not reviewed by the agent it installs.',
    '- If you post as GitHub review: enable Settings → Actions → General → Allow GitHub Actions to create and approve pull requests (or choose PR comment).',
  ].join('\n');
}
