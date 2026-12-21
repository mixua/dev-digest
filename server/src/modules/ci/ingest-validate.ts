// Pure ingest validation for CI artifacts (trust boundary: spec AC-36..AC-40, AC-47).
// Artifact content is attacker-influenceable: only parsed numbers/names leave this file; nothing is executed or rendered.
import { createHash } from 'node:crypto';
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { parse as parseYaml } from 'yaml';
import { countBlockers } from '@devdigest/reviewer-core';
import type { Finding } from '@devdigest/shared';
import {
  AgentManifest,
  CiResultArtifact,
  CiRunMetadata,
  type CiFailOn,
  type CiRunProvenance,
} from '@devdigest/shared';
import type { WorkflowRunMeta } from '@devdigest/shared';

export const MAX_ZIP_BYTES = 1_048_576;
export const MAX_ENTRY_BYTES = 262_144;
const MAX_MANIFEST_ENTRIES = 20;
const MAX_TOTAL_BYTES = MAX_ENTRY_BYTES * (2 + MAX_MANIFEST_ENTRIES);
const RESULT_FILE = 'devdigest-result.json';
const RUN_FILE = 'devdigest-run.json';
const MANIFEST_RE = /^\.devdigest\/agents\/[^/\\]+\.ya?ml$/;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const isWanted = (name: string) => name === RESULT_FILE || name === RUN_FILE || MANIFEST_RE.test(name);

export type UnzipResult =
  | { ok: true; entries: Map<string, string> }
  | { ok: false; reason: 'artifact_too_large' | 'artifact_unreadable' };

// Deflate expands <= ~1032x, so 512 B input slices keep any single inflate step under ~512 KB.
const PUSH_SLICE = 512;

export function unzipArtifact(zip: Uint8Array): UnzipResult {
  if (zip.byteLength > MAX_ZIP_BYTES) return { ok: false, reason: 'artifact_too_large' };
  let tooLarge = false;
  let seen = false;
  let duplicate = false;
  let grand = 0;
  let manifests = 0;
  const wanted = new Set<string>();
  const chunks = new Map<string, Uint8Array[]>();
  const sizes = new Map<string, number>();
  try {
    const unzip = new Unzip((file) => {
      seen = true;
      if (!isWanted(file.name)) return;
      if (wanted.has(file.name)) {
        duplicate = true; // abort before any inflate
        return;
      }
      wanted.add(file.name);
      if (file.name !== RESULT_FILE && file.name !== RUN_FILE && ++manifests > MAX_MANIFEST_ENTRIES) return;
      if (file.originalSize !== undefined && file.originalSize > MAX_ENTRY_BYTES) {
        tooLarge = true;
        return;
      }
      const parts: Uint8Array[] = [];
      chunks.set(file.name, parts);
      let total = 0;
      file.ondata = (err, data) => {
        if (err || tooLarge) return;
        total += data.byteLength;
        grand += data.byteLength;
        if (total > MAX_ENTRY_BYTES || grand > MAX_TOTAL_BYTES) {
          tooLarge = true;
          chunks.delete(file.name);
          return;
        }
        parts.push(data);
        sizes.set(file.name, total);
      };
      file.start();
    });
    unzip.register(UnzipInflate);
    unzip.register(UnzipPassThrough);
    for (let i = 0; i < zip.byteLength && !tooLarge && !duplicate; i += PUSH_SLICE) {
      unzip.push(zip.subarray(i, i + PUSH_SLICE), i + PUSH_SLICE >= zip.byteLength);
    }
  } catch {
    return tooLarge ? { ok: false, reason: 'artifact_too_large' } : { ok: false, reason: 'artifact_unreadable' };
  }
  if (duplicate) return { ok: false, reason: 'artifact_unreadable' };
  if (tooLarge) return { ok: false, reason: 'artifact_too_large' };
  if (!seen) return { ok: false, reason: 'artifact_unreadable' };
  const entries = new Map<string, string>();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const [name, parts] of chunks) {
    const bytes = new Uint8Array(sizes.get(name) ?? 0);
    let off = 0;
    for (const c of parts) {
      bytes.set(c, off);
      off += c.byteLength;
    }
    try {
      entries.set(name, decoder.decode(bytes));
    } catch {
      return { ok: false, reason: 'artifact_unreadable' };
    }
  }
  return { ok: true, entries };
}

export interface ValidatedManifest {
  parsed: AgentManifest;
  hash: string;
}

export type ValidateResult =
  | { ok: true; entry: CiResultArtifact; meta: CiRunMetadata; manifest: ValidatedManifest | null }
  | { ok: false; reason: string };

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function validateArtifact(input: {
  entries: Map<string, string>;
  run: WorkflowRunMeta;
  installation: { repositoryId: number | null; manifestName: string | null };
}): ValidateResult {
  const { entries, run, installation } = input;
  const fail = (reason: string): ValidateResult => ({ ok: false, reason });

  if (installation.repositoryId == null || run.repositoryId !== installation.repositoryId) {
    return fail('repository_mismatch');
  }
  if (run.event !== 'pull_request') return fail('event_not_pull_request');

  const metaP = CiRunMetadata.safeParse(parseJson(entries.get(RUN_FILE)));
  if (!metaP.success) return fail('metadata_invalid');
  const meta = metaP.data;
  if (meta.commit_sha !== run.headSha) return fail('commit_sha_mismatch');
  if (meta.repository_id !== installation.repositoryId) return fail('repository_mismatch');
  if (meta.run_id !== run.id) return fail('run_id_mismatch');
  if (run.prNumbers.length > 0 && !run.prNumbers.includes(meta.pr_number)) return fail('pr_mismatch');

  const raw = parseJson(entries.get(RESULT_FILE));
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [];
  if (list.length === 0) return fail('result_invalid');
  const parsed = list.map((x) => CiResultArtifact.safeParse(x));
  if (parsed.some((p) => !p.success)) return fail('result_invalid');
  const results = parsed.flatMap((p) => (p.success ? [p.data] : []));

  const entry = results.find((r) => r.agent === installation.manifestName && r.pr_number === meta.pr_number);
  if (!entry) return fail('agent_not_found');

  let manifest: ValidatedManifest | null = null;
  for (const [name, text] of entries) {
    if (!MANIFEST_RE.test(name)) continue;
    let doc: unknown;
    try {
      doc = parseYaml(text);
    } catch {
      continue;
    }
    const m = AgentManifest.safeParse(doc);
    if (m.success && m.data.name === installation.manifestName) {
      manifest = { parsed: m.data, hash: sha256(text) };
      break;
    }
  }
  return { ok: true, entry, meta, manifest };
}

export function verdictFromCounts(
  entry: Pick<CiResultArtifact, 'critical' | 'warning' | 'suggestion'>,
  failOn: CiFailOn,
): { blockers: number; verdict: 'passed' | 'blocked' } {
  const items: { severity: string }[] = [];
  const add = (severity: string, n: number | null | undefined) => {
    for (let i = 0; i < Math.min(Math.max(n ?? 0, 0), 10_000); i++) items.push({ severity });
  };
  add('CRITICAL', entry.critical);
  add('WARNING', entry.warning);
  add('SUGGESTION', entry.suggestion);
  const blockers = countBlockers(items as Finding[], failOn); // severity-only stand-ins: the gate reads severity alone (G6)
  return { blockers, verdict: blockers > 0 ? 'blocked' : 'passed' };
}

/** RunTrace fields + CI provenance; model/provider nullable (G5). */
export interface CiRunTrace {
  config: {
    agent: string;
    version: string | null;
    provider: string | null;
    model: string | null;
    pr: number | null;
    source: 'ci';
  };
  stats: {
    duration_ms: number;
    tokens_in: number;
    tokens_out: number;
    cost_usd: number | null;
    findings: number;
    grounding: string;
  };
  prompt_assembly: { system: string; user: string };
  tool_calls: never[];
  raw_output: string;
  memory_pulled: never[];
  specs_read: never[];
  log: { t: string; kind: 'info' | 'error'; msg: string }[];
  manifest: 'ok' | 'missing';
  ci: CiRunProvenance;
}

export interface TraceInstallation {
  agentName: string;
  repo: string; // owner/name
  repositoryId: number;
}

function provenance(
  installation: TraceInstallation,
  run: WorkflowRunMeta,
  workflowVersion: string,
  extra: { runnerVersion?: string | null; manifest?: ValidatedManifest | null; skills: string[] },
): CiRunProvenance {
  return {
    commit_sha: run.headSha,
    repository_id: installation.repositoryId,
    repo: installation.repo,
    run_id: run.id,
    run_attempt: run.attempt,
    run_url: run.htmlUrl,
    ...(extra.runnerVersion ? { runner_version: extra.runnerVersion } : {}),
    ...(extra.manifest ? { manifest_hash: extra.manifest.hash } : {}),
    dependencies: { skills: extra.skills, workflow_version: workflowVersion },
  };
}

export function buildCiTrace(input: {
  installation: TraceInstallation;
  run: WorkflowRunMeta;
  meta: CiRunMetadata;
  entry: CiResultArtifact;
  manifest: ValidatedManifest | null;
  workflowVersion: string;
  skills?: string[];
}): CiRunTrace {
  const { installation, run, meta, entry, manifest, workflowVersion } = input;
  return {
    config: {
      agent: installation.agentName,
      version: manifest ? `${manifest.parsed.version ?? '?'}+${manifest.hash.slice(0, 7)}` : null,
      provider: manifest?.parsed.provider ?? null,
      model: manifest?.parsed.model ?? null,
      pr: meta.pr_number,
      source: 'ci',
    },
    stats: {
      duration_ms: entry.duration_ms ?? 0,
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: entry.cost_usd,
      findings: entry.findings_count,
      grounding: 'ci',
    },
    prompt_assembly: { system: '', user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [{ t: '00.00', kind: 'info', msg: `Ingested from GitHub Actions run ${run.id} attempt ${run.attempt}` }],
    manifest: manifest ? 'ok' : 'missing',
    ci: provenance(installation, run, workflowVersion, {
      runnerVersion: entry.version,
      manifest,
      skills: input.skills ?? manifest?.parsed.skills ?? [],
    }),
  };
}

/** AC-38: run finished without a usable artifact. */
export function buildFailedTrace(input: {
  installation: TraceInstallation;
  run: WorkflowRunMeta;
  prNumber: number | null;
  error: string;
  workflowVersion: string;
}): CiRunTrace {
  const { installation, run, prNumber, error, workflowVersion } = input;
  return {
    config: { agent: installation.agentName, version: null, provider: null, model: null, pr: prNumber, source: 'ci' },
    stats: { duration_ms: 0, tokens_in: 0, tokens_out: 0, cost_usd: null, findings: 0, grounding: 'ci' },
    prompt_assembly: { system: '', user: '' },
    tool_calls: [],
    raw_output: '',
    memory_pulled: [],
    specs_read: [],
    log: [{ t: '00.00', kind: 'error', msg: error }],
    manifest: 'missing',
    ci: provenance(installation, run, workflowVersion, { skills: [] }),
  };
}
