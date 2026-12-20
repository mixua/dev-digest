import type { CiInstallation, CiRun, CiTrigger } from '@devdigest/shared';
import type { CiInstallationRow, CiLastRun, CiRunListRow } from './repository.js';

export function toCiInstallation(
  row: CiInstallationRow,
  { outOfDate, lastRun }: { outOfDate: boolean; lastRun: CiLastRun | null },
): CiInstallation {
  return {
    id: row.id,
    agent_id: row.agentId,
    repo: row.repo,
    target_type: row.targetType,
    installed_at: row.installedAt.toISOString(),
    status: row.status,
    pr_url: row.prUrl,
    workflow_version: row.workflowVersion ?? '',
    manifest_hash: row.manifestHash ?? '',
    out_of_date: outOfDate,
    triggers: row.triggers as CiTrigger[],
    post_as: row.postAs,
    ci_fail_on: row.ciFailOn,
    last_run: lastRun ? { verdict: lastRun.verdict, ran_at: lastRun.ranAt.toISOString() } : null,
  };
}

export function toCiRun(row: CiRunListRow): CiRun {
  const critical = row.ciCritical ?? 0;
  const warning = row.ciWarning ?? 0;
  const suggestion = row.ciSuggestion ?? 0;
  return {
    id: row.id,
    ci_installation_id: row.ciInstallationId,
    pr_number: row.ciPrNumber,
    ran_at: row.ranAt.toISOString(),
    status: row.ciVerdict,
    findings_count: row.findingsCount ?? critical + warning + suggestion,
    cost_usd: row.costUsd,
    github_url: row.ciRunUrl,
    source: 'ci',
    agent: row.agentName,
    duration_s: row.durationMs == null ? null : row.durationMs / 1000,
    repo: row.ciRepo,
    commit_sha: row.ciCommitSha,
    agent_id: row.agentId,
    verdict: row.ciVerdict,
    critical,
    warning,
    suggestion,
    duration_ms: row.durationMs,
    error: row.error,
  };
}
